import type { TCameraSpace } from './compute_mvp_3d';
import type { TDrawLight } from '../interface/draw/t_draw_light';
import type { TDrawMesh } from '../interface/draw/t_draw_mesh';
import { fillMeshUniforms, MESH_UNIFORM_FLOATS, refillMeshLights, refillMeshSurface, SURFACE_PLACES } from './fill_mesh_uniforms';
import type { TKeptSights } from './kept_sight';

/**
 * What is known of the models' slots on the card, so that only those that changed are sent.
 *
 * The rule it all rests on: **what the card holds is what `data` holds, but for the runs still to be
 * sent.** So whatever is written into `data` is noted, whether or not its model ends up drawn, and a
 * run is only forgotten once it has been sent.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSentSlots = {
    /** The stamp each slot's placement was written for (`TKeptSights`), 0 for one to write whole. */
    stamps: Float64Array;
    /** What stood for the lights when the ones that reach it were picked. */
    lights: Float64Array;
    /** The runs to send: the first slot of each, and the one after its last. */
    from: number[];
    to: number[];
};

/**
 * How far apart two changes are still sent as one: a write costs about what copying these many
 * slots does.
 */
const NEAR = 32;
/** With this many runs, the rest go in the last one: many small writes cost more than a big one. */
const MOST_RUNS = 64;

/**
 * For a buffer just made, with nothing in it.
 *
 * @internal
 */
export const newSentSlots = (capacity: number): TSentSlots => ({ stamps: new Float64Array(capacity), lights: new Float64Array(capacity), from: [], to: [] });

/** What a model's material says in this frame. */
const surface = new Float32Array(MESH_UNIFORM_FLOATS);

/**
 * Notes that a slot no longer holds what the card does.
 *
 * @internal
 */
export const noteSlot = (sent: TSentSlots, slot: number): void => {
    const last = sent.from.length - 1;
    if (last >= 0 && slot >= sent.from[last]! && (slot <= sent.to[last]! + NEAR || last + 1 >= MOST_RUNS)) {
        if (slot >= sent.to[last]!) {
            sent.to[last] = slot + 1;
        }
        return;
    }
    sent.from.push(slot);
    sent.to.push(slot + 1);
};

/**
 * Notes that the first `count` slots were written without looking at what they held, as they are while
 * nothing is kept (`TKeptSights.asleep`). One more than those may have been, for a model that was then
 * not drawn: it is written whole when it is used again.
 *
 * @internal
 */
export const noteWhole = (sent: TSentSlots, count: number): void => {
    sent.stamps.fill(0, 0, count + 1);
    if (count > 0) {
        sent.from.push(0);
        sent.to.push(count);
    }
};

/**
 * Writes a model into its slot: whole, or only what may have changed when the slot was last written for
 * this same model seen from the same place. What its material says is looked at every time, since a
 * game changes a colour the way it changes anything, by writing to it.
 *
 * @param kept - Just asked about this model (`meshStillInView`).
 * @param at - Where the slot starts in `data`.
 * @param lightsId - What stands for `lights` (`lightsIdOf`).
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const writeMeshSlot = (
    sent: TSentSlots, kept: TKeptSights, data: Float32Array, slot: number, at: number,
    mesh: TDrawMesh, space: TCameraSpace, lights: readonly TDrawLight[], lightsId: number,
): void => {
    const { stamp } = kept;
    if (stamp === 0) {
        // Nothing is kept of it, so nothing is to be looked at: written whole, as one that moves is.
        sent.stamps[slot] = 0;
        noteSlot(sent, slot);
        fillMeshUniforms(data, at, mesh, space, lights, kept.way);
        return;
    }
    const still = sent.stamps[slot] === stamp;
    // Nothing is known of it until it is written to the end: a material that throws half way leaves a
    // slot that is written whole, and sent, the next time.
    sent.stamps[slot] = 0;
    if (still) {
        if (sent.lights[slot] !== lightsId) {
            refillMeshLights(data, at, mesh, space, lights);
            noteSlot(sent, slot);
        }
        // Written apart and compared there, as the card keeps them: with less detail than they came
        // with, so comparing them before would see a change in every one.
        refillMeshSurface(surface, 0, mesh, space);
        for (let i = 0; i < SURFACE_PLACES.length; i++) {
            const place = SURFACE_PLACES[i]!;
            if (data[at + place] !== surface[place]) {
                noteSlot(sent, slot);
                for (const each of SURFACE_PLACES) {
                    data[at + each] = surface[each]!;
                }
                break;
            }
        }
    } else {
        noteSlot(sent, slot);
        fillMeshUniforms(data, at, mesh, space, lights, kept.way);
    }
    sent.lights[slot] = lightsId;
    sent.stamps[slot] = stamp;
};
