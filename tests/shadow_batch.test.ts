import { describe, expect, it, spyOn } from 'bun:test';
import { newKeptSights } from '../src/render/shared/kept_sight';
import { FEWEST_TOGETHER } from '../src/render/webgpu/mesh/mesh_batch';
import { SHADOW_TOGETHER_WGSL } from '../src/render/webgpu/shadow/shadow_shader';
import { createShadowPipeline as createGlShadows, MOST_CASTERS_TOGETHER } from '../src/render/webgl2/shadow/shadow_pipeline';
import { shadowTogetherVertexGlsl } from '../src/render/webgl2/shadow/shadow_shader';
import type { TDrawMesh } from '../src/render/interface';
import type { TMeshPipeline as TGpuMeshes } from '../src/render/webgpu/mesh/types/t_mesh_pipeline';
import type { TMeshPipeline as TGlMeshes } from '../src/render/webgl2/mesh/types/t_mesh_pipeline';
import type { TShadowMap } from '../src/render/webgl2/shadow/shadow_map';

/**
 * Casters alike side by side go into the shadow map together, each an instance with its own place, on
 * both cards: how many draws a run makes, what ends one, and that one too short is drawn as casters
 * alone always were. That the map comes out the same is checked by the captures (`bun run captures`).
 */

// The names the WebGPU half reads off the global.
Object.assign(globalThis, {
    GPUShaderStage: { VERTEX: 1, FRAGMENT: 2 },
    GPUBufferUsage: { COPY_DST: 8, UNIFORM: 64, STORAGE: 128 },
});
const { createShadowPipeline: createGpuShadows } = await import('../src/render/webgpu/shadow/shadow_pipeline');

const buffer = (name: string) => ({ gpuBuffer: { name }, glBuffer: { name } });
const shape = (name: string, indexCount: number) => ({
    vertexBuffer: buffer(`${name} corners`), colorBuffer: buffer(`${name} colours`), indexBuffer: buffer(`${name} points`),
    indexCount, indexType: 'uint16' as const, skinBuffer: null as unknown, detailBuffer: null,
});
const cube = shape('cube', 36);
const ball = shape('ball', 240);

const caster = (geometry: typeof cube, material: Record<string, unknown> = {}): TDrawMesh => ({
    type: 'mesh',
    geometry,
    transform: { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 },
    skeleton: null,
    material: {
        id: 'm', name: null, fragment: null, fragmentGlsl: null, vertex: null, vertexGlsl: null, uniforms: null, uniformSig: null,
        texture: null, tint: { r: 1, g: 1, b: 1, a: 1 }, alpha: 1, ...material,
    },
}) as unknown as TDrawMesh;

/** The placement of the `n`th caster: told apart by its first number. */
const placed = (n: number) => new Float32Array(16).fill(n);

const times = (count: number, draw: () => void) => { for (let i = 0; i < count; i++) draw(); };

describe('casters drawn together on WebGPU', () => {
    const setup = (maxStorageBufferBindingSize = 128 * 1024 * 1024) => {
        const calls: Array<[string, ...unknown[]]> = [];
        const passOf = () => new Proxy({}, { get: (_, name) => (...args: unknown[]) => { calls.push([String(name), ...args]); } }) as unknown as GPURenderPassEncoder;
        const writes: Float32Array[] = [];
        const labelled = (descriptor: { label?: string }) => ({ label: descriptor.label, destroy: () => {} });
        const device = {
            limits: { maxStorageBufferBindingSize },
            createBindGroupLayout: labelled, createBindGroup: labelled, createShaderModule: labelled, createPipelineLayout: labelled,
            createRenderPipeline: labelled, createBuffer: labelled,
            queue: { writeBuffer: (_to: unknown, _at: number, data: Float32Array, from: number, size: number) => { writes.push(data.slice(from, from + size)); } },
        } as unknown as GPUDevice;
        const meshes = { joints: { upload: () => ({}) }, layouts: {}, sights: newKeptSights(), whiteBindGroups: { nearest: { label: 'white' } }, defaultSmooth: false } as unknown as TGpuMeshes;
        const shadows = createGpuShadows(device);
        let pass = passOf();
        let slot = 0;
        return {
            shadows, writes, calls,
            draw: (mesh: TDrawMesh) => { if (shadows.draw(pass, meshes, mesh, new Float32Array(16), placed(slot), slot)) slot++; },
            nextMap: () => { shadows.endRun(); pass = passOf(); },
            draws: () => calls.filter(([name]) => name === 'drawIndexed').map(([, ...args]) => args),
            pipelines: () => calls.filter(([name]) => name === 'setPipeline').map(([, made]) => (made as { label: string }).label),
        };
    };

    it('draws a crowd as one draw, its first slot its first instance', () => {
        const { shadows, draw, draws, pipelines } = setup();
        times(6, () => draw(caster(cube)));
        expect(draws()).toEqual([]);
        shadows.endRun();
        expect(draws()).toEqual([[36, 6, 0, 0, 0]]);
        expect(pipelines()).toEqual(['shadow together, cull back']);
    });

    it('does not mind the colour, which a shadow has none of', () => {
        const { shadows, draw, draws } = setup();
        for (let i = 0; i < 6; i++) draw(caster(cube, { id: `m${i}`, tint: { r: i / 6, g: 0, b: 0, a: 1 }, alpha: 1 - i / 10 }));
        shadows.endRun();
        expect(draws()).toEqual([[36, 6, 0, 0, 0]]);
    });

    it('draws a run shorter than the fewest alone, each from its own slot', () => {
        const { shadows, draw, draws, pipelines, calls } = setup();
        times(FEWEST_TOGETHER - 1, () => draw(caster(cube)));
        shadows.endRun();
        expect(draws()).toEqual(Array.from({ length: FEWEST_TOGETHER - 1 }, () => [36]));
        expect(pipelines()).toEqual(['shadow']);
        expect(calls.filter(([name]) => name === 'setBindGroup').map(([, , group]) => (group as { label: string }).label))
            .toEqual(['shadow uniforms 0', 'shadow uniforms 1', 'shadow uniforms 2']);
    });

    it('ends a run at another shape and at another side thrown away', () => {
        const { shadows, draw, draws } = setup();
        times(4, () => draw(caster(cube)));
        draw(caster(ball));
        times(5, () => draw(caster(cube)));
        times(4, () => draw(caster(cube, { cull: 'none' })));
        shadows.endRun();
        expect(draws()).toEqual([[36, 4, 0, 0, 0], [240], [36, 5, 0, 0, 5], [36, 4, 0, 0, 10]]);
    });

    it('draws one that bends alone, after the run before it', () => {
        const { shadows, draw, draws } = setup();
        times(4, () => draw(caster(cube)));
        draw({ ...caster({ ...cube, skinBuffer: buffer('bones') }), skeleton: { key: 'rig', jointMatrices: new Float32Array(16) } } as unknown as TDrawMesh);
        expect(draws()).toEqual([[36, 4, 0, 0, 0], [36]]);
        times(4, () => draw(caster(cube)));
        shadows.endRun();
        expect(draws().at(-1)).toEqual([36, 4, 0, 0, 5]);
    });

    it('never carries a run over to the next map, whose light is another', () => {
        const { shadows, draw, draws, nextMap } = setup();
        times(4, () => draw(caster(cube)));
        nextMap();
        times(4, () => draw(caster(cube)));
        shadows.endRun();
        expect(draws()).toEqual([[36, 4, 0, 0, 0], [36, 4, 0, 0, 4]]);
    });

    it('drops the run of a frame that stopped half way', () => {
        const { shadows, draw, draws } = setup();
        times(5, () => draw(caster(cube)));
        shadows.beginFrame(5);
        shadows.endRun();
        expect(draws()).toEqual([]);
    });

    it('draws every caster alone where the card cannot read all their slots as one list', () => {
        const { shadows, draw, draws } = setup(1024);
        times(5, () => draw(caster(cube)));
        shadows.endRun();
        expect(draws()).toEqual([[36], [36], [36], [36], [36]]);
    });

    it('sends each its own place, in the slot its instance reads', () => {
        const { shadows, draw, writes } = setup();
        times(5, () => draw(caster(cube)));
        shadows.endRun();
        shadows.flush(5);
        expect([0, 1, 2, 3, 4].map((i) => writes[0]![i * 64 + 16])).toEqual([0, 1, 2, 3, 4]);
    });
});

describe('casters drawn together on WebGL2', () => {
    const setup = (links = true) => {
        const calls: Array<[string, ...unknown[]]> = [];
        let made = 0;
        const gl = new Proxy({}, {
            get: (_, name) => {
                const key = String(name);
                // A constant is its own name.
                if (/^[A-Z0-9_]+$/.test(key)) return key;
                return (...args: unknown[]) => {
                    // The matrices are written over by the next run: kept as they were sent.
                    calls.push([key, ...args.map((arg) => arg instanceof Float32Array ? arg.slice() : arg)]);
                    if (key === 'getUniformLocation') return args[1];
                    if (key === 'getProgramParameter') return links || made < 9;
                    return key.startsWith('create') ? { made: made++ } : key.startsWith('get') ? true : undefined;
                };
            },
        }) as unknown as WebGL2RenderingContext;
        const meshes = { vertexArrays: new WeakMap(), skinnedVertexArrays: new WeakMap(), instancedVertexArrays: new WeakMap(), arraysMade: 0, joints: { upload: () => ({}) } } as unknown as TGlMeshes;
        const shadows = createGlShadows(gl);
        shadows.begin({ texture: {}, framebuffer: {} } as unknown as TShadowMap, new Float32Array(16));
        let n = 0;
        return {
            shadows, calls,
            draw: (mesh: TDrawMesh) => { shadows.draw(meshes, mesh, placed(n++)); },
            draws: () => calls.filter(([name]) => name.startsWith('drawElements')).map(([name, , , , , count]) => name === 'drawElementsInstanced' ? count : 1),
            sent: () => calls.filter(([name, to]) => name === 'uniformMatrix4fv' && to !== 'uLightViewProj'),
        };
    };

    it('draws a crowd in goes of 48 at most', () => {
        const { shadows, draw, draws } = setup();
        times(100, () => draw(caster(cube)));
        shadows.end();
        expect(MOST_CASTERS_TOGETHER).toBe(48);
        expect(draws()).toEqual([48, 48, 4]);
    });

    it('sends each run its own places, and only as many as it holds', () => {
        const { shadows, draw, sent } = setup();
        times(53, () => draw(caster(cube)));
        shadows.end();
        const [first, second] = sent();
        expect(first![1]).toBe('uModels');
        expect([first![4], first![5]]).toEqual([0, 48 * 16]);
        expect([second![4], second![5]]).toEqual([0, 5 * 16]);
        expect([0, 1, 4].map((i) => (second![3] as Float32Array)[i * 16])).toEqual([48, 49, 52]);
    });

    it('draws a run shorter than the fewest alone, each with its own place', () => {
        const { shadows, draw, draws, sent } = setup();
        times(3, () => draw(caster(cube)));
        shadows.end();
        expect(draws()).toEqual([1, 1, 1]);
        expect(sent().map(([, to, , data, at]) => [to, (data as Float32Array)[at as number]])).toEqual([['uModel', 0], ['uModel', 1], ['uModel', 2]]);
    });

    it('ends a run at another shape and at another side thrown away, which is set for its own run only', () => {
        const { shadows, draw, draws, calls } = setup();
        times(4, () => draw(caster(cube)));
        draw(caster(ball));
        times(5, () => draw(caster(cube, { cull: 'none' })));
        shadows.end();
        expect(draws()).toEqual([4, 1, 5]);
        const off = calls.findIndex(([name, what]) => name === 'disable' && what === 'CULL_FACE');
        expect(calls.slice(0, off).filter(([name]) => name.startsWith('drawElements'))).toHaveLength(2);
    });

    it('draws what it has gathered before a plugin draws into the map', () => {
        const { shadows, draw, draws, calls } = setup();
        times(6, () => draw(caster(cube)));
        shadows.rest();
        expect(draws()).toEqual([6]);
        expect(calls.at(-1)).toEqual(['bindVertexArray', null]);
        shadows.end();
        expect(draws()).toEqual([6]);
    });

    it('drops the run of a frame that stopped half way', () => {
        const { shadows, draw, draws } = setup();
        times(6, () => draw(caster(cube)));
        shadows.begin({ texture: {}, framebuffer: {} } as unknown as TShadowMap, new Float32Array(16));
        shadows.end();
        expect(draws()).toEqual([]);
    });

    it('draws every caster alone when the card cannot build the program for a run, said once', () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        const { shadows, draw, draws } = setup(false);
        times(5, () => draw(caster(cube)));
        draw(caster(ball));
        times(4, () => draw(caster(cube)));
        shadows.end();
        expect(draws()).toEqual(new Array(10).fill(1));
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });
});

describe('the shaders that draw casters together', () => {
    it('read a slot as long as the one a caster alone reads', () => {
        // Two matrices and eight rows of four numbers: the 256 bytes from one slot to the next.
        expect(SHADOW_TOGETHER_WGSL).toContain('rest: array<vec4<f32>, 8>');
        expect(SHADOW_TOGETHER_WGSL).toContain('@builtin(instance_index) slot: u32');
    });

    it('fit in what every card gives a corner stage on WebGL2, and use no block', () => {
        const code = shadowTogetherVertexGlsl(MOST_CASTERS_TOGETHER);
        expect(code).toContain('uniform mat4 uModels[48];');
        // 256 rows of four numbers is the least a card may give; a matrix is four.
        expect((MOST_CASTERS_TOGETHER + 1) * 4).toBeLessThanOrEqual(256);
        // A block that is one list of 50 or more loses the context on Windows (D3D11).
        expect(code).not.toContain('std140');
    });
});
