import * as mat from '../../src/math/mat4';
import { fillMeshUniforms, MESH_UNIFORM_FLOATS } from '../../src/render/shared';
import { computeModelMatrix, fillCameraSpace, newCameraSpace } from '../../src/render/shared/compute_mvp_3d';
import { lightsIdOf, meshStillInView, newKeptSights, noteViews, startSights } from '../../src/render/shared/kept_sight';
import { meshInView, wayJustJudged } from '../../src/render/shared/mesh_in_view';
import { newSentSlots, noteWhole, writeMeshSlot } from '../../src/render/shared/sent_slots';
import type { TBox } from '../../src/box';
import type { TMesh } from '../../src/gameobjects/mesh';
import type { TTransform3d } from '../../src/gameobjects/types/t_transform_3d';
import type { TFrameContext } from '../../src/render';
import type { TDrawMesh } from '../../src/render/interface';

/**
 * Checks that what a frame hands the card is what it would hand it worked out from nothing.
 *
 * A model that has not moved can keep what was worked out for it before, and the danger of that is
 * always the same: something changed in a way nobody looked at, and it is drawn where it used to be.
 * Nothing throws and most pictures look right. So here every model is worked out a second time, from
 * copies made for the occasion: nothing kept by object, by place or by frame can have seen them.
 */

const copyOf = (transform: TTransform3d): TTransform3d => ({
    ...transform,
    ...(transform.quaternion ? { quaternion: [...transform.quaternion] as unknown as TTransform3d['quaternion'] } : {}),
    ...(transform.pivot ? { pivot: { ...transform.pivot } } : {}),
});

/**
 * The first number two runs do not share, or `-1`. To the last bit, but for the sign of a zero,
 * which places nothing anywhere else.
 */
const firstApart = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
    for (let i = 0; i < b.length; i++) {
        if (a[i] !== b[i] && !(Number.isNaN(a[i]) && Number.isNaN(b[i]))) return i;
    }
    return -1;
};

const runs = new WeakMap<TFrameContext, Float32Array>();

/** Every model drawn under `box`, with where it belongs. */
const placesUnder = (box: TBox, above: Float32Array | null, out: Map<object, Float32Array>): Map<object, Float32Array> => {
    if (!box.visible) return out;
    let here = above;
    if (box.transform !== null) {
        const own = computeModelMatrix(copyOf(box.transform), mat.create());
        here = above === null ? own : mat.multiply(above, own, mat.create());
    }
    for (const drawable of box.drawables) {
        if (drawable.visible === false || drawable.type !== 'mesh') continue;
        const own = computeModelMatrix(copyOf(drawable.transform), mat.create());
        out.set(drawable, here === null ? own : mat.multiply(here, own, mat.create()));
    }
    for (const child of box.children) placesUnder(child, here, out);
    return out;
};

/**
 * What is wrong with the frame in `ctx`, one line for each thing, or nothing.
 *
 * Looked at for each model under `roots` (scenes with no UI, masks or pictures of their own): that it
 * is in the frame, that it is where its transform and those above it say, that it is judged on or off
 * screen as it would be, and that the whole block the card reads for it is the same, for its view's
 * camera and its lights.
 */
export const staleModels = (roots: readonly TBox[], ctx: TFrameContext, width = 320, height = 224): string[] => {
    const wrong: string[] = [];
    const places = new Map<object, Float32Array>();
    for (const root of roots) placesUnder(root, null, places);

    const pass = ctx.passes[0]!;
    const drawables = pass.drawables ?? [];
    const seen = new Set<object>();
    // Written over frame after frame, as a backend's is: what is left in it from the last one counts.
    let run = runs.get(ctx);
    if (run === undefined || run.length < drawables.length * MESH_UNIFORM_FLOATS) {
        run = new Float32Array(drawables.length * 2 * MESH_UNIFORM_FLOATS);
        runs.set(ctx, run);
    }
    const blocks = run;
    drawables.forEach((drawable, i) => {
        if (drawable.type !== 'mesh') return;
        const mesh = drawable as TDrawMesh & Pick<TMesh, 'id' | 'transform'>;
        const place = places.get(drawable);
        if (place === undefined) {
            wrong.push(`${mesh.id} is drawn and is not in the scene, or is hidden`);
            return;
        }
        seen.add(drawable);
        const off = firstApart(mesh.worldMatrix ?? [], place);
        if (off >= 0) wrong.push(`${mesh.id} is placed by ${mesh.worldMatrix?.[off]} at ${off} of its matrix, and belongs at ${place[off]}`);

        const view = pass.views3d?.[pass.viewIndex?.[i] ?? -1];
        const camera = view?.camera ?? null;
        const space = fillCameraSpace(newCameraSpace(), camera, width, height);
        space.style = view?.style ?? null;
        // Another object with other objects in it: whatever is remembered of the model is not of this one.
        const twin: TDrawMesh = { ...mesh, transform: copyOf(mesh.transform), material: { ...mesh.material }, worldMatrix: place };
        // As both backends do: judged first, and drawn with what judging it worked out.
        const judged = meshInView(mesh, space.viewProjection, space);
        fillMeshUniforms(blocks, i * MESH_UNIFORM_FLOATS, mesh, space, view?.lights ?? [], wayJustJudged());
        const kept = blocks.subarray(i * MESH_UNIFORM_FLOATS, (i + 1) * MESH_UNIFORM_FLOATS);
        const anew = new Float32Array(MESH_UNIFORM_FLOATS);
        fillMeshUniforms(anew, 0, twin, space, view?.lights ?? []);
        const at = firstApart(kept, anew);
        if (at >= 0) wrong.push(`${mesh.id} hands the card ${kept[at]} at ${at} of its block, and should hand it ${anew[at]}`);
        if (judged !== meshInView(twin, space.viewProjection, space)) {
            wrong.push(`${mesh.id} is judged on or off the screen by where it was`);
        }
    });
    for (const mesh of places.keys()) {
        if (!seen.has(mesh)) wrong.push(`${(mesh as TMesh).id} is in the scene and is not drawn`);
    }
    return wrong;
};

/** What a backend keeps from frame to frame, and a card that only knows what it was sent. */
export type TCard = { sights: ReturnType<typeof newKeptSights>; sent: ReturnType<typeof newSentSlots>; data: Float32Array; card: Float32Array };

export const newCard = (slots = 256): TCard => ({
    sights: newKeptSights(), sent: newSentSlots(slots), data: new Float32Array(slots * MESH_UNIFORM_FLOATS), card: new Float32Array(slots * MESH_UNIFORM_FLOATS),
});

/**
 * Draws the frame in `ctx` the way both backends do, sending the card only what changed, and says what
 * is wrong with what the card is left with: every slot of the frame has to be, to the last bit, what it
 * would be written from nothing. Gives how many slots were sent too.
 */
export const drawOnCard = (kept: TCard, ctx: TFrameContext, width = 320, height = 224): { wrong: string[]; sent: number; answered: number } => {
    const wrong: string[] = [];
    let slots = 0;
    startSights(kept.sights);
    for (const pass of ctx.passes) {
        const views = pass.views3d ?? [];
        const spaces = views.map((view) => {
            const space = fillCameraSpace(newCameraSpace(), view.camera, width, height);
            space.style = view.style ?? null;
            return space;
        });
        noteViews(kept.sights, views, spaces, spaces.map((space) => space.viewProjection));
        const asleep = kept.sights.asleep > 0;
        const drawn: { mesh: TDrawMesh; view: number }[] = [];
        (pass.drawables ?? []).forEach((drawable, i) => {
            if (drawable.type !== 'mesh') return;
            const mesh = drawable as TDrawMesh;
            const view = pass.viewIndex?.[i] ?? -1;
            const space = spaces[view]!;
            const seen = asleep ? meshInView(mesh, space.viewProjection, space) : meshStillInView(kept.sights, mesh, view, space.viewProjection, space);
            const way = asleep ? wayJustJudged() : null;
            const { stamp, way: keptWay } = kept.sights;
            if (seen !== meshInView({ ...mesh }, space.viewProjection, space)) wrong.push(`slot ${drawn.length}: judged on or off the screen by what it was`);
            if (!seen) return;
            // Asking a second time worked its way out again: put back what the first left.
            kept.sights.stamp = stamp;
            kept.sights.way = keptWay;
            const at = drawn.length * MESH_UNIFORM_FLOATS;
            const lights = views[view]!.lights;
            if (asleep) fillMeshUniforms(kept.data, at, mesh, space, lights, way);
            else writeMeshSlot(kept.sent, kept.sights, kept.data, drawn.length, at, mesh, space, lights, lightsIdOf(kept.sights, view));
            drawn.push({ mesh, view });
        });
        if (asleep) noteWhole(kept.sent, drawn.length);
        const { from, to } = kept.sent;
        from.forEach((first, i) => {
            slots += to[i]! - first;
            kept.card.set(kept.data.subarray(first * MESH_UNIFORM_FLOATS, to[i]! * MESH_UNIFORM_FLOATS), first * MESH_UNIFORM_FLOATS);
        });
        from.length = 0;
        to.length = 0;
        drawn.forEach(({ mesh, view }, slot) => {
            const anew = new Float32Array(MESH_UNIFORM_FLOATS);
            fillMeshUniforms(anew, 0, mesh, spaces[view]!, views[view]!.lights);
            const off = firstApart(kept.card.subarray(slot * MESH_UNIFORM_FLOATS, (slot + 1) * MESH_UNIFORM_FLOATS), anew);
            if (off >= 0) wrong.push(`slot ${slot}: the card has ${kept.card[slot * MESH_UNIFORM_FLOATS + off]} at ${off}, and should have ${anew[off]}`);
        });
    }
    return { wrong, sent: slots, answered: kept.sights.answered };
};
