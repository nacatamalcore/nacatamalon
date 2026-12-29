import { describe, expect, it } from 'bun:test';
import { drawMesh as drawGpu } from '../src/render/webgpu/mesh/draw_meshes';
import { flushMeshBatch as flushGpu, FEWEST_TOGETHER, newMeshBatch } from '../src/render/webgpu/mesh/mesh_batch';
import { newPassState } from '../src/render/webgpu/frame/pass_state';
import { meshShaderFor } from '../src/render/webgpu/mesh/mesh_shader';
import { drawMesh as drawGl, endMeshRun, newMeshRun, BATCH_SIZES } from '../src/render/webgl2/mesh/draw_meshes';
import { meshFragmentGlsl, meshVertexGlsl } from '../src/render/webgl2/mesh/mesh_shader';
import { fillCameraSpace, newCameraSpace } from '../src/render/shared/compute_mvp_3d';
import { newKeptSights } from '../src/render/shared/kept_sight';
import { newSentSlots } from '../src/render/shared/sent_slots';
import type { TDrawMesh } from '../src/render/interface';
import type { TMeshPipeline as TGpuMeshes } from '../src/render/webgpu/mesh/types/t_mesh_pipeline';
import type { TMeshPipeline as TGlMeshes } from '../src/render/webgl2/mesh/types/t_mesh_pipeline';

/**
 * Models alike side by side are drawn together, each an instance reading its own slot, on both
 * cards: how many draws a run makes, what breaks one, and that a run too short is drawn as models
 * alone always were. That every scene looks the same as before is checked in a browser (the perf
 * loop's pixel shots).
 */

const at = (x = 0) => ({ x, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 });

/** A buffer as both cards' resources hold one: the card's own object inside. */
const buffer = (name: string) => ({ gpuBuffer: { name }, glBuffer: { name } });

const cube = { vertexBuffer: buffer('cube corners'), colorBuffer: buffer('cube colours'), indexBuffer: buffer('cube points'), indexCount: 36, indexType: 'uint16' as const, skinBuffer: null, detailBuffer: null };
const ball = { vertexBuffer: buffer('ball corners'), colorBuffer: buffer('ball colours'), indexBuffer: buffer('ball points'), indexCount: 240, indexType: 'uint16' as const, skinBuffer: null, detailBuffer: null };

const model = (geometry: typeof cube, x: number, material: Partial<TDrawMesh['material']> = {}): TDrawMesh => ({
    type: 'mesh',
    geometry: geometry as unknown as TDrawMesh['geometry'],
    transform: at(x),
    skeleton: null,
    material: {
        id: 'm', name: null,
        fragment: null, fragmentGlsl: null, vertex: null, vertexGlsl: null,
        uniforms: null, uniformSig: null,
        texture: null,
        tint: { r: 1, g: 1, b: 1, a: 1 },
        emissive: { r: 0, g: 0, b: 0, a: 1 },
        specular: { r: 0, g: 0, b: 0, a: 1 },
        shininess: 32,
        alpha: 1,
        ...material,
    },
});

const space = newCameraSpace();
fillCameraSpace(space, null, 320, 240);

describe('models drawn together on WebGPU', () => {
    const setup = () => {
        const calls: Array<[string, ...unknown[]]> = [];
        const pass = new Proxy({}, { get: (_, name) => (...args: unknown[]) => { calls.push([String(name), ...args]); } }) as unknown as GPURenderPassEncoder;
        const device = {
            limits: { maxStorageBufferBindingSize: 128 * 1024 * 1024 },
            createBindGroup: (descriptor: GPUBindGroupDescriptor) => ({ label: descriptor.label }),
        } as unknown as GPUDevice;
        const pipe = (name: string) => ({ name }) as unknown as GPURenderPipeline;
        const set = { pipeline: pipe('alone'), transparentPipeline: pipe('alone, see-through'), skinnedPipeline: pipe('bent'), transparentSkinnedPipeline: pipe('bent, see-through') };
        const pair = { pipeline: pipe('together'), transparentPipeline: pipe('together, see-through') };
        const meshes = {
            ...set,
            sided: () => set,
            secondUv: () => set,
            batched: () => pair,
            joints: { upload: () => ({}) },
            jointBindGroups: new Map(),
            batch: newMeshBatch(),
            drawState: newPassState(),
            layouts: {},
            lights: { bindGroups: [{ label: 'lights' }] },
            meshes: { buffer: {}, data: new Float32Array(64 * 64), capacity: 64, bindGroups: [], slotsGroup: null, sent: newSentSlots(64) },
            sights: newKeptSights(),
            whiteBindGroups: { nearest: { label: 'white' }, linear: { label: 'white, smooth' } },
            defaultSmooth: false,
            materials: {},
        } as unknown as TGpuMeshes;
        let slot = 0;
        const draw = (mesh: TDrawMesh) => {
            if (drawGpu(device, pass, meshes, mesh, space, [], 0, slot, 320, 240, 0)) slot++;
        };
        const draws = () => calls.filter(([name]) => name === 'drawIndexed');
        return { calls, meshes, draw, draws };
    };

    it('draws a run of models alike as one draw, its first slot its first instance', () => {
        const { meshes, draw, draws } = setup();
        for (let i = 0; i < 6; i++) draw(model(cube, i, { tint: { r: i / 6, g: 1, b: 1, a: 1 } }));
        expect(draws()).toEqual([]);
        flushGpu(meshes);
        expect(draws()).toEqual([['drawIndexed', 36, 6, 0, 0, 0]]);
    });

    it('draws a run shorter than the fewest alone, one model after another', () => {
        const { meshes, draw, draws } = setup();
        for (let i = 0; i < FEWEST_TOGETHER - 1; i++) draw(model(cube, i));
        flushGpu(meshes);
        expect(draws()).toEqual(Array.from({ length: FEWEST_TOGETHER - 1 }, () => ['drawIndexed', 36]));
    });

    it('starts another run at a model with another shape, and goes on past it', () => {
        const { meshes, draw, draws } = setup();
        for (let i = 0; i < 4; i++) draw(model(cube, i));
        draw(model(ball, 9));
        for (let i = 0; i < 5; i++) draw(model(cube, i));
        flushGpu(meshes);
        expect(draws()).toEqual([['drawIndexed', 36, 4, 0, 0, 0], ['drawIndexed', 240], ['drawIndexed', 36, 5, 0, 0, 5]]);
    });

    it('breaks a run where the way of drawing changes', () => {
        const { meshes, draw, draws } = setup();
        for (let i = 0; i < 4; i++) draw(model(cube, i));
        for (let i = 0; i < 4; i++) draw(model(cube, i, { alpha: 0.5 }));
        flushGpu(meshes);
        expect(draws()).toEqual([['drawIndexed', 36, 4, 0, 0, 0], ['drawIndexed', 36, 4, 0, 0, 4]]);
    });

    it('draws a model that bends alone, after the run before it', () => {
        const { meshes, draw, draws } = setup();
        for (let i = 0; i < 4; i++) draw(model(cube, i));
        const bent = { ...model({ ...cube, skinBuffer: buffer('bones') } as unknown as typeof cube, 0), skeleton: { key: 'rig', jointMatrices: new Float32Array(16) } };
        draw(bent);
        expect(draws()).toEqual([['drawIndexed', 36, 4, 0, 0, 0], ['drawIndexed', 36]]);
        flushGpu(meshes);
        expect(draws().length).toBe(2);
    });
});

describe('models drawn together on WebGL2', () => {
    const setup = (batchSize: number = BATCH_SIZES.at(-1)!) => {
        const calls: Array<[string, ...unknown[]]> = [];
        let made = 0;
        const gl = new Proxy({}, {
            get: (_, name) => {
                const key = String(name);
                // The card's names for things are numbers; anything it makes is an object of its own.
                if (key === key.toUpperCase()) return key.length;
                return (...args: unknown[]) => {
                    calls.push([key, ...args]);
                    return key.startsWith('create') ? { made: made++ } : undefined;
                };
            },
        }) as unknown as WebGL2RenderingContext;
        const programs_ = new Map<string, WebGLProgram>();
        const program = (name: string) => {
            if (!programs_.has(name)) programs_.set(name, { name } as unknown as WebGLProgram);
            return programs_.get(name)!;
        };
        const set = { program: program('alone'), skinnedProgram: program('bent') };
        const meshes = {
            ...set,
            sided: () => set,
            secondUv: () => set,
            batched: (_cull: string, _uv: boolean, size: number) => program(`together ${size}`),
            batchSize,
            run: newMeshRun(),
            vertexArrays: new WeakMap(),
            skinnedVertexArrays: new WeakMap(),
            instancedVertexArrays: new WeakMap(),
            arraysMade: 0,
            uniforms: { name: 'slots' },
            lights: { name: 'lights' },
            slotBytes: 256,
            wrapSamplers: new Map([['nearest', {}]]),
            whiteTexture: { name: 'white' },
            blankShadow: { name: 'no shadow' },
            defaultSmooth: false,
            materials: {},
        } as unknown as TGlMeshes;
        // Any way of reading answers with the same sampler.
        const sampler = {} as WebGLSampler;
        meshes.wrapSamplers.get = () => sampler;
        let slot = 0;
        const draw = (mesh: TDrawMesh) => {
            if (drawGl(gl, meshes, mesh, space, 320, 240, 0, null, slot)) slot++;
        };
        const draws = () => calls.filter(([name]) => name.startsWith('drawElements')).map(([name, , , , , count]) => name === 'drawElementsInstanced' ? count : 1);
        const programs = () => calls.filter(([name]) => name === 'useProgram').map(([, used]) => (used as { name: string }).name);
        const ranges = () => calls.filter(([name]) => name === 'bindBufferRange').map(([, , , , offset, size]) => [offset, size]);
        return { gl, meshes, draw, draws, programs, ranges };
    };

    it('draws a run of models alike as one draw, from a block the smallest size that holds it', () => {
        const { gl, meshes, draw, draws, programs, ranges } = setup();
        for (let i = 0; i < 6; i++) draw(model(cube, i));
        expect(draws()).toEqual([]);
        endMeshRun(gl, meshes);
        expect(draws()).toEqual([6]);
        expect(programs().at(-1)).toBe('together 16');
        expect(ranges()).toEqual([[0, 16 * 256]]);
    });

    it('draws a run shorter than the fewest alone, each pointed at its own slot', () => {
        const { gl, meshes, draw, draws, programs, ranges } = setup();
        for (let i = 0; i < 3; i++) draw(model(cube, i));
        endMeshRun(gl, meshes);
        expect(draws()).toEqual([1, 1, 1]);
        expect(programs().at(-1)).toBe('alone');
        expect(ranges()).toEqual([[0, 256], [256, 256], [512, 256]]);
    });

    it('starts a new run once one holds as many as a block can', () => {
        const { gl, meshes, draw, draws } = setup(48);
        for (let i = 0; i < 70; i++) draw(model(cube, i));
        endMeshRun(gl, meshes);
        expect(draws()).toEqual([48, 22]);
    });

    it('starts another run at a model with another shape', () => {
        const { gl, meshes, draw, draws, ranges } = setup();
        for (let i = 0; i < 4; i++) draw(model(cube, i));
        draw(model(ball, 9));
        for (let i = 0; i < 5; i++) draw(model(cube, i));
        endMeshRun(gl, meshes);
        expect(draws()).toEqual([4, 1, 5]);
        expect(ranges()).toEqual([[0, 4 * 256], [4 * 256, 256], [5 * 256, 16 * 256]]);
    });

    it('draws every model alone from then on when the card cannot build the program for a run', () => {
        const { gl, meshes, draw, draws, programs } = setup();
        meshes.batched = () => { throw new Error('did not link'); };
        const warn = console.warn;
        console.warn = () => {};
        for (let i = 0; i < 5; i++) draw(model(cube, i));
        endMeshRun(gl, meshes);
        console.warn = warn;
        expect(draws()).toEqual([1, 1, 1, 1, 1]);
        expect(programs().at(-1)).toBe('alone');
        expect(meshes.batchSize).toBe(0);
        // Nothing left over for the next frame.
        expect(meshes.run.batch.count).toBe(0);
    });

    it('comes in sizes that fit the smallest block a card promises', () => {
        // 16 KiB, the least a card may hold, is 64 slots.
        expect(Math.max(...BATCH_SIZES)).toBeLessThanOrEqual(64);
    });

    it('comes in no size of 50 or more, which loses the context on Windows (D3D11)', () => {
        expect(Math.max(...BATCH_SIZES)).toBeLessThan(50);
    });
});

describe('the shaders that draw models together', () => {
    it('read their numbers by instance on WebGPU, and hand the slot on flat', () => {
        const code = meshShaderFor('none', true, true);
        expect(code).toContain('var<storage, read> meshSlots: array<Uniforms>');
        expect(code).toContain('@builtin(instance_index) slot: u32');
        // Past the two sides' light (8 to 10) and the second coordinate (11).
        expect(code).toContain('@location(12) @interpolate(flat) slot: u32');
        expect(meshShaderFor('back', false, false)).not.toContain('meshSlots');
    });

    it('read theirs from a block of slots on WebGL2', () => {
        expect(meshVertexGlsl('back', false, 16)).toContain('MeshNumbers slot[16];');
        expect(meshVertexGlsl('back', false, 16)).toContain('uniforms = meshSlots.slot[gl_InstanceID];');
        expect(meshFragmentGlsl('back', false, 16)).toContain('flat in int vSlot;');
        expect(meshVertexGlsl('back')).not.toContain('meshSlots');
    });
});
