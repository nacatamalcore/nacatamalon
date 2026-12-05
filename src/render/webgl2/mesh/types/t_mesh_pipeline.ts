import type { TJointTextures } from '../joint_texture';
import type { IBuffer } from '../../../interface';

/**
 * Everything the mesh program keeps between frames.
 *
 * One vertex array per shape rather than one for everything: a vertex array remembers which buffer
 * each attribute comes from, so keeping one per shape turns setting up a draw into a single call.
 * They are held weakly, so a shape nobody uses any more takes its own with it.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMeshPipeline = {
    /**
     * The effects this game has compiled for models on this card.
     */
    materials: TMeshMaterials;
    program: WebGLProgram;
    /**
     * The same thing for a model that bends around its bones.
     */
    skinnedProgram: WebGLProgram;
    /**
     * The same two for a model whose material throws away another side of its triangles, or none:
     * built the first time one is drawn, so a game that never asks never compiles them.
     */
    sided: (cull: 'front' | 'none') => { program: WebGLProgram; skinnedProgram: WebGLProgram };
    /**
     * The same two for a model whose occlusion is laid out by its second picture coordinate, for
     * each side thrown away. Built the first time one is drawn.
     */
    secondUv: (cull: 'back' | 'front' | 'none') => { program: WebGLProgram; skinnedProgram: WebGLProgram };
    /**
     * The one for a model drawn as many instances of its shape (`createMeshInstances`), for each side
     * thrown away and for an occlusion laid out by the second picture coordinate or not. Built the
     * first time one is drawn.
     */
    instanced: (cull: 'back' | 'front' | 'none', secondUv: boolean) => WebGLProgram;
    /**
     * Each skeleton's bones as a picture, filled once a frame however many models wear them.
     */
    joints: TJointTextures;
    /**
     * A second set, because a bending model reads two runs of corners and the other reads one.
     */
    skinnedVertexArrays: WeakMap<IBuffer, WebGLVertexArrayObject>;
    vertexArrays: WeakMap<IBuffer, WebGLVertexArrayObject>;
    /**
     * And a third, for a model drawn as many, kept by the run of its instances: the shape's corners
     * and that run, with the corners' buffer it was made for, so a shape that was made again is
     * bound again.
     */
    instancedVertexArrays: WeakMap<IBuffer, { vao: WebGLVertexArrayObject; corners: IBuffer }>;
    /**
     * The numbers of every model drawn in a pass, each in its slot (`slotBytes` apart), sent in one
     * write before the pass draws (`prepareMeshSlots`). Rewriting one small block before each model
     * was most of what a scene of thousands of models cost here.
     */
    uniforms: WebGLBuffer;
    /**
     * The block of a scene's lights, rewritten when the scene being drawn changes.
     */
    lights: WebGLBuffer;
    /** The same numbers as they are filled, `slotsHeld` slots of them. */
    uniformData: Float32Array;
    /** How far apart two models' slots are, in bytes: as far as the card lets a range start. */
    slotBytes: number;
    /** How many slots `uniformData` has room for. */
    slotsHeld: number;
    /** How many slots the block on the card has room for. */
    slotsOnCard: number;
    /** For each item of the pass being drawn, its model's slot, or -1: not a model, or not in view. */
    slots: Int32Array;
    lightData: Float32Array;
    samplers: { nearest: WebGLSampler; linear: WebGLSampler };
    /**
     * How a model's picture is read, one sampler per way of reading it: the filter, and what the
     * picture does past its edge each way. All eighteen made with the pipeline, keyed as
     * `shared/texture_wrap.ts` spells it. The sprites' two stretch the edge, which is wrong for a model.
     */
    wrapSamplers: Map<string, WebGLSampler>;
    defaultSmooth: boolean;
    whiteTexture: WebGLTexture;
    /**
     * One step of depth, bound when a scene casts nothing, so a model is drawn by one program.
     */
    blankShadow: WebGLTexture | null;
    /**
     * What a run of models drawn one after another has set (`drawMesh`, `endMeshRun`).
     */
    run: TMeshRun;
    /**
     * How many vertex arrays have been made: making one leaves none bound, which the run notes.
     */
    arraysMade: number;
};

/**
 * What the models drawn one after another have left set on the card, so the next one sets only what
 * it needs differently. Each model used to set all of it and switch it all off again, some forty
 * calls, and a scene of thousands of models spent its frame on them, most of all on its samplers.
 *
 * `undefined` is not known: set before it is used. Open from a run's first model until
 * `endMeshRun`, which leaves the card as each model used to leave it: depth, blending and culling
 * off, nothing written to depth, no vertex array and the first unit active. Anything drawn between
 * two models ends the run first.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMeshRun = {
    open: boolean;
    /** The active unit, or -1. */
    active: number;
    textures: Array<WebGLTexture | null | undefined>;
    samplers: Array<WebGLSampler | null | undefined>;
    vao: WebGLVertexArrayObject | null | undefined;
    cull: 'back' | 'front' | 'none' | undefined;
    depthWrite: boolean | undefined;
    additive: boolean | undefined;
    /** Whether the models' two blocks are on their binding points. */
    blocks: boolean;
};

import type { TMeshMaterials } from '../../material/mesh_materials';
