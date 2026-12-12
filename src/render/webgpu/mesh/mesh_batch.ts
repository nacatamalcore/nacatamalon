import { MESH_UNIFORM_FLOATS } from '../../shared';
import { setGroupOnce, setIndexOnce, setPipelineOnce, setVertexOnce } from '../frame/pass_state';
import { addingTwinOf } from './pipeline_state';
import type { TMeshPipeline } from './types/t_mesh_pipeline';

/**
 * Bytes between one model's numbers and the next (see `MESH_STRIDE` in create_mesh_pipeline.ts,
 * which imports this file and so cannot be imported back).
 */
const STRIDE = 256;

/**
 * The fewest models a run is drawn together for. Below it each is drawn alone, one after another
 * with what they share set once: measured, a run of two or three cost the card more read from the
 * list than drawn apart, and a pass of them alternating with models alone cost both sides more.
 *
 * @internal
 */
export const FEWEST_TOGETHER = 4;

/**
 * A run of models alike being gathered to be drawn in one go: the same shape, the same pictures and
 * the same way of being drawn, in slots side by side. Each one is an instance of the draw, and reads
 * where it is, its colour and the lights that reach it from its own slot (see `meshShaderFor`'s
 * `batched`), so nothing that tells them apart is lost.
 *
 * Nothing is set on the pass while it gathers: what it is drawn with is kept here, and set when it
 * is drawn, which is when a model that cannot join comes, or before anything else is drawn in the
 * pass, or the pass ends. Only then is it known how many it holds, and **a run of fewer than
 * `FEWEST_TOGETHER` is drawn the way a model alone always was**: reading its numbers as a uniform block is cheaper for the card
 * than reading them from the list, and there is nothing to share.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMeshBatch = {
    device: GPUDevice | null;
    /** The pass it is drawn in, or `null` when there is no run. */
    pass: GPURenderPassEncoder | null;
    /** Its first slot, which is its first instance. */
    first: number;
    /** How many models it has gathered. */
    count: number;
    /** How many triangle points its shape has. */
    indexCount: number;
    /**
     * The pipeline one of them is drawn with alone, which says everything about how it is drawn
     * that a run must share. The one that draws them together is only made when a run long enough
     * is drawn, from what follows.
     */
    alone: GPURenderPipeline | null;
    cull: 'back' | 'front' | 'none';
    secondUv: boolean;
    glass: boolean;
    adds: boolean;
    lights: GPUBindGroup | null;
    pictures: GPUBindGroup | null;
    corners: GPUBuffer | null;
    colors: GPUBuffer | null;
    /** The detail run, for an occlusion laid out by the second picture coordinate, or `null`. */
    detail: GPUBuffer | null;
    points: GPUBuffer | null;
    indexFormat: GPUIndexFormat;
};

/**
 * A batch with no run.
 *
 * @internal
 */
export const newMeshBatch = (): TMeshBatch => ({
    device: null, pass: null, first: 0, count: 0, indexCount: 0, alone: null, cull: 'back', secondUv: false, glass: false, adds: false,
    lights: null, pictures: null, corners: null, colors: null, detail: null, points: null, indexFormat: 'uint16',
});

/**
 * The group pointing at one model's slot, read as a uniform block, made the first time that slot
 * is drawn and kept until the buffer grows.
 *
 * @internal
 */
export const slotGroupOf = (device: GPUDevice, meshes: TMeshPipeline, slot: number): GPUBindGroup => {
    meshes.meshes.bindGroups[slot] ??= device.createBindGroup({
        label: `mesh uniforms ${slot}`,
        layout: meshes.layouts.uniforms,
        entries: [{ binding: 0, resource: { buffer: meshes.meshes.buffer, offset: slot * STRIDE, size: MESH_UNIFORM_FLOATS * 4 } }],
    });
    return meshes.meshes.bindGroups[slot]!;
};

/**
 * The group that reads every slot as one list, made the first time a run is drawn and again after
 * the buffer grew.
 */
const slotsGroupOf = (device: GPUDevice, meshes: TMeshPipeline): GPUBindGroup => {
    meshes.meshes.slotsGroup ??= device.createBindGroup({
        label: 'mesh slots',
        layout: meshes.layouts.slots,
        entries: [{ binding: 0, resource: { buffer: meshes.meshes.buffer } }],
    });
    return meshes.meshes.slotsGroup;
};

/**
 * Draws the run gathered, if there is one, and leaves none: fewer than `FEWEST_TOGETHER` alone, one
 * after another, and more together, with the pipeline for that made the first time it is needed.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const flushMeshBatch = (meshes: TMeshPipeline): void => {
    const batch = meshes.batch;
    const pass = batch.pass;
    if (pass === null || batch.count === 0) {
        batch.pass = null;
        batch.count = 0;
        return;
    }
    const device = batch.device!;
    const state = meshes.drawState;
    const alone = batch.count < FEWEST_TOGETHER;
    let pipeline = batch.alone!;
    if (!alone) {
        const pair = meshes.batched(batch.cull, batch.secondUv);
        pipeline = batch.glass ? pair.transparentPipeline : pair.pipeline;
        if (batch.adds) {
            pipeline = addingTwinOf(device, pipeline);
        }
    }
    setPipelineOnce(state, pass, pipeline);
    setGroupOnce(state, pass, 0, batch.lights!);
    setGroupOnce(state, pass, 1, batch.pictures!);
    setVertexOnce(state, pass, 0, batch.corners!);
    setVertexOnce(state, pass, 1, batch.colors!);
    if (batch.detail !== null) {
        setVertexOnce(state, pass, 2, batch.detail);
    }
    setIndexOnce(state, pass, batch.points!, batch.indexFormat);
    if (alone) {
        for (let k = 0; k < batch.count; k++) {
            setGroupOnce(state, pass, 2, slotGroupOf(device, meshes, batch.first + k));
            pass.drawIndexed(batch.indexCount);
        }
    } else {
        setGroupOnce(state, pass, 2, slotsGroupOf(device, meshes));
        pass.drawIndexed(batch.indexCount, batch.count, 0, 0, batch.first);
    }
    batch.pass = null;
    batch.count = 0;
};
