import { newPassState } from '../frame/pass_state';
import { LIGHT_UNIFORM_FLOATS, MESH_UNIFORM_FLOATS } from '../../shared';
import { MESH_SHADER, meshShaderFor } from './mesh_shader';
import { SHADOW_FORMAT } from '../shadow/shadow_map';
import { SKINNED_SHADER, skinnedShaderFor } from './skinned_shader';
import { createJointPalette } from './joint_palette';
import { createMeshMaterials } from '../material/mesh_materials';
import { instancedShaderFor } from './instanced_shader';
import { newMeshBatch } from './mesh_batch';
import { describeMeshPipeline, makeMeshPipeline, MESH_BONES, MESH_COLORS, MESH_CORNERS, MESH_DETAIL, MESH_INSTANCES } from './pipeline_state';
import type { TInstancedMeshPipelines, TMeshPipeline, TSidedMeshPipelines } from './types/t_mesh_pipeline';
import { newKeptSights } from '../../shared/kept_sight';
import { newSentSlots } from '../../shared/sent_slots';
import { TEXTURE_WRAPS, wrapKey } from '../../shared/texture_wrap';
import type { TTextureWrap } from '../../../materials/types/t_material';

/**
 * Bytes between one model's numbers and the next. Not chosen: the card will only point at an
 * offset that is a multiple of this. Sixty-four numbers is exactly 256 bytes, so nothing is wasted.
 *
 * @internal
 */
export const MESH_STRIDE = 256;

/**
 * The same for a scene's lights: its block rounded up to the next 256 bytes, worked out from its size
 * so the two cannot drift apart. Thirty-two lights and the rest are 2192 bytes, nine slots' worth.
 *
 * @internal
 */
export const LIGHT_STRIDE = Math.ceil((LIGHT_UNIFORM_FLOATS * 4) / 256) * 256;

const INITIAL_MESHES = 16;

/**
 * What the models' slots are: read one at a time as a uniform block by a model drawn alone, all at
 * once as a list by a run drawn together, and written from the CPU.
 *
 * @internal
 */
export const meshSlotsUsage = (): number => GPUBufferUsage.UNIFORM | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;

/**
 * The card's name for each thing a picture can do past its edge.
 */
const ADDRESS_MODE: Record<TTextureWrap, GPUAddressMode> = {
    repeat: 'repeat',
    clamp: 'clamp-to-edge',
    mirror: 'mirror-repeat',
};

const INITIAL_VIEWS = 2;


/**
 * Creates the pipeline that draws models.
 *
 * Three groups, and each one changes at a different rate: the lights once a scene, the picture once
 * a run of models that share one, and the placement once a model. Splitting them that way is what
 * keeps a scene's lights costing one upload a frame instead of one per model.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createMeshPipeline = (
    device: GPUDevice,
    format: GPUTextureFormat,
    samples: number,
    samplers: { nearest: GPUSampler; linear: GPUSampler },
    defaultSmooth: boolean,
    whiteTexture: GPUTexture,
): TMeshPipeline => {
    // Spelled out rather than worked out from the shader, because the two pipelines below share
    // their first three groups: a bind group made once has to be usable by both, and one worked out
    // for each would be two of everything that cannot be told apart by looking.
    const lightsLayout = device.createBindGroupLayout({
        label: 'mesh lights layout',
        entries: [
            { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
            // The shadow map, in the group that already means "how this view is lit". A layout is
            // fixed once and for all, so these two are always here and a scene that casts nothing
            // binds a single step of depth instead: four bytes, so that there is one layout and one
            // pipeline rather than two of each.
            { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
            { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        ],
    });
    const textureLayout = device.createBindGroupLayout({
        label: 'mesh texture layout',
        entries: [
            { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
            { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
            // The picture the glow comes through, read with the same sampler as the colour. White
            // when there is none, so the glow is its colour all over, as it was before pictures.
            { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
            // Where the light from all around is kept out, and its own sampler: the same filter, its own
            // edges, which a model file may give it apart from the colour's. White when there is none.
            { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
            { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        ],
    });
    const uniformsLayout = device.createBindGroupLayout({
        label: 'mesh uniforms layout',
        entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });
    // Every slot at once, for models drawn together: each reads its own by its instance number.
    const slotsLayout = device.createBindGroupLayout({
        label: 'mesh slots layout',
        entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }],
    });
    const jointsLayout = device.createBindGroupLayout({
        label: 'skeleton layout',
        entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }],
    });

    const describe = (label: string, module: GPUShaderModule, layout: GPUPipelineLayout, buffers: GPUVertexBufferLayout[], writesDepth = true, cull: GPUCullMode = 'back'): GPURenderPipelineDescriptor =>
        describeMeshPipeline(label, module, layout, buffers, format, samples, writesDepth, cull);


    const CORNERS = MESH_CORNERS;
    const COLORS = MESH_COLORS;

    /**
     * And, for a model that bends, a third run beside them: which four bones carry the corner, and
     * how much of it each one owns.
     *
     * A run of its own so that the first stays exactly what it always was: a shape that does not
     * bend pays nothing, and the same shape could be drawn either way.
     */
    const BONES = MESH_BONES;

    const module = device.createShaderModule({ label: 'mesh shader', code: MESH_SHADER });
    const layouts = { lights: lightsLayout, texture: textureLayout, uniforms: uniformsLayout, joints: jointsLayout, slots: slotsLayout };

    const meshLayout = device.createPipelineLayout({ bindGroupLayouts: [lightsLayout, textureLayout, uniformsLayout] });
    const pipeline = makeMeshPipeline(device, describe('mesh pipeline', module, meshLayout, [CORNERS, COLORS]));
    const transparentPipeline = makeMeshPipeline(device, describe('see-through mesh pipeline', module, meshLayout, [CORNERS, COLORS], false));

    const skinnedModule = device.createShaderModule({ label: 'skinned mesh shader', code: SKINNED_SHADER });
    const skinnedLayout = device.createPipelineLayout({ bindGroupLayouts: [lightsLayout, textureLayout, uniformsLayout, jointsLayout] });
    const skinnedPipeline = makeMeshPipeline(device, describe('skinned mesh pipeline', skinnedModule, skinnedLayout, [CORNERS, COLORS, BONES]));
    const transparentSkinnedPipeline = makeMeshPipeline(device, describe('see-through skinned mesh pipeline', skinnedModule, skinnedLayout, [CORNERS, COLORS, BONES], false));

    // The other sides, made the first time a model asks for one. Their shaders differ too: one seen
    // from inside is lit from inside, and one seen from both sides is lit on both.
    const sides = new Map<'front' | 'none', TSidedMeshPipelines>();
    const sided = (cull: 'front' | 'none'): TSidedMeshPipelines => {
        let made = sides.get(cull);
        if (made === undefined) {
            const still = device.createShaderModule({ label: `mesh shader, cull ${cull}`, code: meshShaderFor(cull) });
            const bending = device.createShaderModule({ label: `skinned mesh shader, cull ${cull}`, code: skinnedShaderFor(cull) });
            made = {
                pipeline: makeMeshPipeline(device, describe(`mesh pipeline, cull ${cull}`, still, meshLayout, [CORNERS, COLORS], true, cull)),
                transparentPipeline: makeMeshPipeline(device, describe(`see-through mesh pipeline, cull ${cull}`, still, meshLayout, [CORNERS, COLORS], false, cull)),
                skinnedPipeline: makeMeshPipeline(device, describe(`skinned mesh pipeline, cull ${cull}`, bending, skinnedLayout, [CORNERS, COLORS, BONES], true, cull)),
                transparentSkinnedPipeline: makeMeshPipeline(device, describe(`see-through skinned mesh pipeline, cull ${cull}`, bending, skinnedLayout, [CORNERS, COLORS, BONES], false, cull)),
            };
            sides.set(cull, made);
        }
        return made;
    };

    // And the same four again for a model whose occlusion is laid out by its second picture
    // coordinate, which they read from the corner's detail run, after the bones when it bends. Made
    // the first time one is drawn: most games never have one.
    const secondUvSides = new Map<'back' | 'front' | 'none', TSidedMeshPipelines>();
    const secondUv = (cull: 'back' | 'front' | 'none'): TSidedMeshPipelines => {
        let made = secondUvSides.get(cull);
        if (made === undefined) {
            const still = device.createShaderModule({ label: `mesh shader, cull ${cull}, second uv`, code: meshShaderFor(cull, true) });
            const bending = device.createShaderModule({ label: `skinned mesh shader, cull ${cull}, second uv`, code: skinnedShaderFor(cull, true) });
            const plain = [CORNERS, COLORS, MESH_DETAIL];
            const bent = [CORNERS, COLORS, BONES, MESH_DETAIL];
            made = {
                pipeline: makeMeshPipeline(device, describe(`mesh pipeline, cull ${cull}, second uv`, still, meshLayout, plain, true, cull)),
                transparentPipeline: makeMeshPipeline(device, describe(`see-through mesh pipeline, cull ${cull}, second uv`, still, meshLayout, plain, false, cull)),
                skinnedPipeline: makeMeshPipeline(device, describe(`skinned mesh pipeline, cull ${cull}, second uv`, bending, skinnedLayout, bent, true, cull)),
                transparentSkinnedPipeline: makeMeshPipeline(device, describe(`see-through skinned mesh pipeline, cull ${cull}, second uv`, bending, skinnedLayout, bent, false, cull)),
            };
            secondUvSides.set(cull, made);
        }
        return made;
    };

    // And a pair for a model drawn as many instances of its shape, by the side thrown away and
    // whether its occlusion is laid out by the second picture coordinate: the run of instances is
    // the last they read. Made the first time one is drawn.
    const instancedSets = new Map<string, TInstancedMeshPipelines>();
    const instanced = (cull: 'back' | 'front' | 'none', bySecondUv: boolean): TInstancedMeshPipelines => {
        const key = `${cull}${bySecondUv ? ' second uv' : ''}`;
        let made = instancedSets.get(key);
        if (made === undefined) {
            const many = device.createShaderModule({ label: `instanced mesh shader, cull ${key}`, code: instancedShaderFor(cull, bySecondUv) });
            const runs = bySecondUv ? [CORNERS, COLORS, MESH_DETAIL, MESH_INSTANCES] : [CORNERS, COLORS, MESH_INSTANCES];
            made = {
                pipeline: makeMeshPipeline(device, describe(`instanced mesh pipeline, cull ${key}`, many, meshLayout, runs, true, cull)),
                transparentPipeline: makeMeshPipeline(device, describe(`see-through instanced mesh pipeline, cull ${key}`, many, meshLayout, runs, false, cull)),
            };
            instancedSets.set(key, made);
        }
        return made;
    };

    // And a pair for a run of models alike drawn in one go, each an instance reading its own slot,
    // by the side thrown away and the second picture coordinate. Made the first time a run is drawn.
    const batchedLayout = device.createPipelineLayout({ bindGroupLayouts: [lightsLayout, textureLayout, slotsLayout] });
    const batchedSets = new Map<string, TInstancedMeshPipelines>();
    const batched = (cull: 'back' | 'front' | 'none', bySecondUv: boolean): TInstancedMeshPipelines => {
        const key = `${cull}${bySecondUv ? ' second uv' : ''}`;
        let made = batchedSets.get(key);
        if (made === undefined) {
            const together = device.createShaderModule({ label: `batched mesh shader, cull ${key}`, code: meshShaderFor(cull, bySecondUv, true) });
            const runs = bySecondUv ? [CORNERS, COLORS, MESH_DETAIL] : [CORNERS, COLORS];
            made = {
                pipeline: makeMeshPipeline(device, describe(`batched mesh pipeline, cull ${key}`, together, batchedLayout, runs, true, cull)),
                transparentPipeline: makeMeshPipeline(device, describe(`see-through batched mesh pipeline, cull ${key}`, together, batchedLayout, runs, false, cull)),
            };
            batchedSets.set(key, made);
        }
        return made;
    };

    // One step of depth, bound wherever a scene casts no shadow. Four bytes, and what they buy is
    // that there is one layout and one pipeline instead of two of each: the shader is told there is
    // nothing to read by the `-1` in its numbers and never looks at this at all.
    const blankShadow = device.createTexture({
        label: 'no shadow',
        size: { width: 1, height: 1 },
        format: SHADOW_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    }).createView();
    const shadowSampler = device.createSampler({ label: 'mesh shadow sampler', compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });

    const lights = {
        buffer: device.createBuffer({ label: 'mesh lights', size: INITIAL_VIEWS * LIGHT_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        data: new Float32Array(INITIAL_VIEWS * LIGHT_STRIDE / 4),
        capacity: INITIAL_VIEWS,
        bindGroups: [] as GPUBindGroup[],
        blankShadow,
        shadowSampler,
        // The groups made against each map, kept between passes and frames.
        groupsByMap: new Map<GPUTextureView, GPUBindGroup[]>(),
    };

    const meshes = {
        buffer: device.createBuffer({ label: 'mesh uniforms', size: INITIAL_MESHES * MESH_STRIDE, usage: meshSlotsUsage() }),
        data: new Float32Array(INITIAL_MESHES * MESH_STRIDE / 4),
        capacity: INITIAL_MESHES,
        bindGroups: [] as GPUBindGroup[],
        slotsGroup: null,
        sent: newSentSlots(INITIAL_MESHES),
    };

    const textureGroups = (texture: GPUTexture) => ({
        nearest: device.createBindGroup({
            layout: textureLayout,
            entries: [
                { binding: 0, resource: samplers.nearest }, { binding: 1, resource: texture.createView() }, { binding: 2, resource: texture.createView() },
                { binding: 3, resource: texture.createView() }, { binding: 4, resource: samplers.nearest },
            ],
        }),
        linear: device.createBindGroup({
            layout: textureLayout,
            entries: [
                { binding: 0, resource: samplers.linear }, { binding: 1, resource: texture.createView() }, { binding: 2, resource: texture.createView() },
                { binding: 3, resource: texture.createView() }, { binding: 4, resource: samplers.linear },
            ],
        }),
    });

    // Every way a model's picture can be read, made now: two filters, and three things the picture
    // can do past its edge each way. The sprites' two samplers stretch the edge, which is right for
    // a sheet and wrong for a hillside of repeated grass. A picture with mipmaps is read from the
    // copy its size on the screen asks for, blended between two when smooth; one without has only
    // itself to read.
    const wrapSamplers = new Map<string, GPUSampler>();
    for (const filter of ['nearest', 'linear'] as const) {
        for (const u of TEXTURE_WRAPS) {
            for (const v of TEXTURE_WRAPS) {
                wrapSamplers.set(wrapKey(filter, u, v), device.createSampler({
                    label: `mesh ${wrapKey(filter, u, v)}`,
                    magFilter: filter,
                    minFilter: filter,
                    mipmapFilter: filter,
                    addressModeU: ADDRESS_MODE[u],
                    addressModeV: ADDRESS_MODE[v],
                }));
            }
        }
    }

    void LIGHT_UNIFORM_FLOATS;
    void MESH_UNIFORM_FLOATS;

    return {
        pipeline,
        skinnedPipeline,
        transparentPipeline,
        transparentSkinnedPipeline,
        sided,
        secondUv,
        instanced,
        batched,
        batch: newMeshBatch(),
        layouts,
        materials: createMeshMaterials(device, format, samples, layouts, whiteTexture, wrapSamplers),
        joints: createJointPalette(device),
        jointBindGroups: new Map(),
        drawState: newPassState(),
        samplers,
        defaultSmooth,
        whiteTexture,
        wrapSamplers,
        textureBindGroups: new WeakMap(),
        whiteBindGroups: textureGroups(whiteTexture),
        lights,
        meshes,
        sights: newKeptSights(),
    };
};
