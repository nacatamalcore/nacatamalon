/**
 * What a render pass already has set, so a draw that asks for the same pipeline, group or buffer as
 * the one before it does not ask the card again. Thousands of models sharing a shape and a look made
 * as many identical calls, and each one crosses into the browser.
 *
 * Kept per pass: a pass that is not the one it remembers starts it from nothing, so a pass ended and
 * started again (after a cut, or the next view) can never inherit what the last one had set. Whoever
 * draws with another pipeline in the same pass calls `forgetPassState`, since what it set is not
 * written here.
 *
 * Skipping an identical set leaves the pass exactly as setting it again would: a group and a buffer
 * stay bound across `setPipeline`, and are checked against the pipeline when it draws.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPassState = {
    pass: GPURenderPassEncoder | null;
    pipeline: GPURenderPipeline | null;
    groups: Array<GPUBindGroup | null>;
    vertex: Array<GPUBuffer | null>;
    index: GPUBuffer | null;
    indexFormat: GPUIndexFormat | null;
};

/** @internal */
export const newPassState = (): TPassState => ({ pass: null, pipeline: null, groups: new Array(8).fill(null), vertex: new Array(8).fill(null), index: null, indexFormat: null });

/**
 * Forgets everything it remembers, so the next draw sets all it needs. For when something else drew
 * in between with state of its own.
 *
 * @internal
 */
export const forgetPassState = (state: TPassState): void => {
    state.pass = null;
};

const reset = (state: TPassState, pass: GPURenderPassEncoder): void => {
    state.pass = pass;
    state.pipeline = null;
    state.groups.fill(null);
    state.vertex.fill(null);
    state.index = null;
    state.indexFormat = null;
};

/** @internal */
export const setPipelineOnce = (state: TPassState, pass: GPURenderPassEncoder, pipeline: GPURenderPipeline): void => {
    if (state.pass !== pass) reset(state, pass);
    if (state.pipeline !== pipeline) {
        pass.setPipeline(pipeline);
        state.pipeline = pipeline;
    }
};

/** A group with no dynamic offsets: one with offsets is set with `setBindGroup` and `groupSetElsewhere`. @internal */
export const setGroupOnce = (state: TPassState, pass: GPURenderPassEncoder, index: number, group: GPUBindGroup): void => {
    if (state.pass !== pass) reset(state, pass);
    if (state.groups[index] !== group) {
        pass.setBindGroup(index, group);
        state.groups[index] = group;
    }
};

/** Notes that group `index` was set by someone who does not tell this: the next set of it goes through. @internal */
export const groupSetElsewhere = (state: TPassState, index: number): void => {
    if (index < state.groups.length) state.groups[index] = null;
};

/** @internal */
export const setVertexOnce = (state: TPassState, pass: GPURenderPassEncoder, slot: number, buffer: GPUBuffer): void => {
    if (state.pass !== pass) reset(state, pass);
    if (state.vertex[slot] !== buffer) {
        pass.setVertexBuffer(slot, buffer);
        state.vertex[slot] = buffer;
    }
};

/** @internal */
export const setIndexOnce = (state: TPassState, pass: GPURenderPassEncoder, buffer: GPUBuffer, format: GPUIndexFormat): void => {
    if (state.pass !== pass) reset(state, pass);
    if (state.index !== buffer || state.indexFormat !== format) {
        pass.setIndexBuffer(buffer, format);
        state.index = buffer;
        state.indexFormat = format;
    }
};
