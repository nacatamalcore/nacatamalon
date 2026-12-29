import type { TJointPalette } from '../joint_palette';

/**
 * The four ways a model is drawn, for one side of its triangles thrown away.
 *
 * @internal
 */
export type TSidedMeshPipelines = {
    pipeline: GPURenderPipeline;
    skinnedPipeline: GPURenderPipeline;
    transparentPipeline: GPURenderPipeline;
    transparentSkinnedPipeline: GPURenderPipeline;
};

/**
 * The two ways a model drawn as many instances is drawn: solid, and see-through.
 *
 * @internal
 */
export type TInstancedMeshPipelines = {
    pipeline: GPURenderPipeline;
    transparentPipeline: GPURenderPipeline;
};

/**
 * Everything the mesh pipeline keeps between frames.
 *
 * Two shared buffers and their bind groups, one for what a frame's lights are and one for what each
 * model is. Both grow by doubling, and both are written once a frame: the alternative, a buffer per
 * model, is the shape core had and the reason it had to send its work to the card once per pass.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMeshPipeline = {
    pipeline: GPURenderPipeline;
    /**
     * The same thing for a model that bends around its bones. Its own pipeline rather than a branch
     * inside the other, because the corners it reads and the shader that reads them both differ,
     * and the rest of the frame must not pay for a choice it never makes.
     */
    skinnedPipeline: GPURenderPipeline;
    /**
     * The same two for a see-through model: tested against depth but writing none. Drawn after the
     * solid ones, so it blends over what is behind it and hides nothing that comes later.
     */
    transparentPipeline: GPURenderPipeline;
    transparentSkinnedPipeline: GPURenderPipeline;
    /**
     * The same four for a model whose material throws away another side of its triangles, or none:
     * built the first time one is drawn, so a game that never asks never compiles them.
     */
    sided: (cull: 'front' | 'none') => TSidedMeshPipelines;
    /**
     * The same four for a model whose occlusion is laid out by its second picture coordinate, for
     * each side thrown away: they read the corner's detail run, which the others never bind. Built
     * the first time one is drawn.
     */
    secondUv: (cull: 'back' | 'front' | 'none') => TSidedMeshPipelines;
    /**
     * The pair for a model drawn as many instances of its shape (`createMeshInstances`), for each
     * side thrown away and for an occlusion laid out by the second picture coordinate or not: they
     * read the run of instances after the corners. Built the first time one is drawn.
     */
    instanced: (cull: 'back' | 'front' | 'none', secondUv: boolean) => TInstancedMeshPipelines;
    /**
     * The pair that draws a run of models alike in one go (`TMeshBatch`), each an instance reading
     * its own slot, for each side thrown away and for an occlusion laid out by the second picture
     * coordinate or not. Built the first time a run is drawn.
     */
    batched: (cull: 'back' | 'front' | 'none', secondUv: boolean) => TInstancedMeshPipelines;
    /**
     * The run being gathered: drawn when the next model is not like it, or before anything else is.
     */
    batch: TMeshBatch;
    /**
     * Spelled out and shared, so a bind group made once works with either pipeline. Worked out from
     * each shader instead, they would be two sets that look identical and are not interchangeable.
     */
    /**
     * The effects this game has compiled for models, and the numbers they are drawn with.
     */
    materials: TMeshMaterials;
    layouts: {
        lights: GPUBindGroupLayout;
        texture: GPUBindGroupLayout;
        uniforms: GPUBindGroupLayout;
        joints: GPUBindGroupLayout;
        slots: GPUBindGroupLayout;
    };
    /**
     * Each skeleton's bones on the card, written once a frame however many models wear them.
     */
    joints: TJointPalette;
    /**
     * Which group points at which skeleton's bones, by the name the skeleton is kept under.
     */
    jointBindGroups: Map<string, { group: GPUBindGroup; buffer: GPUBuffer }>;
    samplers: { nearest: GPUSampler; linear: GPUSampler };
    defaultSmooth: boolean;
    /**
     * A model with no picture is drawn with a single white pixel, as a plain sprite is.
     */
    whiteTexture: GPUTexture;
    /**
     * How a model's picture is read, one sampler per way of reading it: the filter, and what the
     * picture does past its edge each way. Made at boot, all eighteen, so a model asking for one
     * mid-game builds nothing in the middle of a frame. Keyed as `shared/texture_wrap.ts` spells it.
     */
    wrapSamplers: Map<string, GPUSampler>;
    /**
     * Each picture's groups, by the picture its glow comes through, then the one its occlusion is
     * (white for none), and then by the way it is read, made the first time that set is drawn.
     */
    textureBindGroups: WeakMap<GPUTexture, WeakMap<GPUTexture, WeakMap<GPUTexture, Map<string, GPUBindGroup>>>>;
    whiteBindGroups: { nearest: GPUBindGroup; linear: GPUBindGroup };
    /**
     * One slot per scene that has models: what shines on it and how dark its dark side is.
     */
    lights: {
        buffer: GPUBuffer;
        data: Float32Array;
        capacity: number;
        bindGroups: GPUBindGroup[];
        /**
         * One step of depth, bound when a scene casts nothing, so the layout can be one layout.
         */
        blankShadow: GPUTextureView;
        /**
         * How the map is read: comparing, not looking.
         */
        shadowSampler: GPUSampler;
        /**
         * The groups made against each map, by view slot: kept, so a split screen whose halves
         * read two maps from the same slot does not make its groups again pass after pass.
         * `bindGroups` holds the ones this pass draws with.
         */
        groupsByMap: Map<GPUTextureView, GPUBindGroup[]>;
    };
    /**
     * One slot per model drawn this frame, not per model in the game.
     */
    meshes: {
        buffer: GPUBuffer;
        data: Float32Array;
        capacity: number;
        bindGroups: GPUBindGroup[];
        /**
         * Every slot as one list, for a run drawn together. `null` until the first run, and again
         * once the buffer it points at grew and went.
         */
        slotsGroup: GPUBindGroup | null;
        /** Which of them the card does not have yet as `data` says, and what each was written for. */
        sent: TSentSlots;
    };
    /** Which models were on the screen the last time, and seen from where. */
    sights: TKeptSights;
    /**
     * What the pass models are being drawn in already has set, so a model like the one before it
     * does not set it all again. See `TPassState`.
     */
    drawState: TPassState;
};

import type { TPassState } from '../../frame/pass_state';
import type { TKeptSights } from '../../../shared/kept_sight';
import type { TSentSlots } from '../../../shared/sent_slots';
import type { TMeshMaterials } from '../../material/mesh_materials';
import type { TMeshBatch } from '../mesh_batch';
