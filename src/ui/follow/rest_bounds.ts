import * as mat from '../../math/mat4';
import type { Mat4 } from '../../math/mat4';
import { computeModelMatrix } from '../../render/shared/compute_mvp_3d';
import { composeTransform2d } from '../../render/shared/compose_transform_2d';
import { spriteSize } from '../../render/shared/sprite_size';
import { layoutOfText } from '../../layout/measure_text';
import { flatBoundsOf } from './shapes_bounds';
import { debugMarks } from '../../debug/debug_marks';
import { newSkeleton } from '../../animation/new_skeleton';
import { computeJointMatrices } from '../../math/skinning';
import type { TBox } from '../../box/types/t_box';
import type { TDrawable } from '../../gameobjects/types';
import type { TMesh } from '../../gameobjects/mesh/types/t_mesh';
import type { TNineSlice } from '../../gameobjects/nine_slice/types/t_nine_slice';
import type { TText } from '../../gameobjects/text/types/t_text';
import type { TSprite } from '../../gameobjects/sprite/types/t_sprite';
import type { TTransform2d } from '../../gameobjects/types/t_transform_2d';

/** The corners the models of a box lie between at rest, in the box's own space, `y` up. */
type TRestBounds = {
    minX: number; minY: number; minZ: number;
    maxX: number; maxY: number; maxZ: number;
};

const MIDDLE = { x: 0.5, y: 0.5 };
const TOP_LEFT = { x: 0, y: 0 };

/**
 * One flat thing a box draws, at rest: where it is inside the box, step by step, and its rectangle
 * there. Placed step by step as it is drawn, because a box stretched one way and one turned inside it
 * do not come down to a single rectangle (`compose_transform_2d.ts`).
 */
type TFlatPart = {
    /** The boxes from the one measured down to the one that has it, only those with a place. */
    boxes: readonly TTransform2d[];
    /** Its own place in the last of them, or `null` when it is what places the box measured. */
    own: TTransform2d | null;
    /**
     * Whether it is beside the picture that places the box measured, in the same box: its `own` is
     * then counted from that one, so it goes where that one goes.
     */
    beside: boolean;
    /** Whether the box that has it has no place, so only its own turns it about its pivot. */
    loose: boolean;
    left: number; top: number; right: number; bottom: number;
    /** How far its pivot is from where it is placed, before any turn or size (`pivot_place.ts`). */
    swingX: number; swingY: number;
};

type TKept = {
    /** What it was measured from: the shape of each model, or each picture, in order. */
    from: unknown[];
    /** For models, `null` while nothing can be measured. */
    bounds: TRestBounds | null;
    /** For what is flat, empty while nothing can be measured. */
    flat: readonly TFlatPart[];
    /** Whether it draws models, pictures or neither, whatever came of its files. */
    kind: 'deep' | 'flat' | 'none';
};
const kept = new WeakMap<TBox, TKept>();

/** What a walk finds, read over by the next: compared with what was measured, and kept when it changed. */
const found: unknown[] = [];
let foundDeep = false;
let foundFlat = false;

/** Whether a box is drawn where its parent is: a UI in it, or a picture's world, is not part of it. */
const partOf = (box: TBox): boolean => !box.destroyed && !box.screenSpace && box.ui === null && box.spriteTexture === null;

const look = (box: TBox, top: TBox): void => {
    const before = found.length;
    for (const drawable of box.drawables) {
        if (drawable.type === 'mesh') {
            foundDeep = true;
            found.push(drawable, (drawable as TMesh).instances ?? null, (drawable as TMesh).geometry?.bounds ?? null);
        } else if ((drawable.type === 'sprite' || drawable.type === 'nine-slice' || drawable.type === 'text') && !debugMarks.has(drawable)) {
            foundFlat = true;
            // Whether it has a size yet, each way: a picture measured before it comes is measured again
            // then, and one whose frames are not all as big is not, so it does not shake. A text,
            // whenever its words change or its font comes.
            if (drawable.type === 'sprite') {
                const { width, height } = spriteSize(drawable as TSprite);
                found.push(drawable, width > 0 && height > 0);
            } else if (drawable.type === 'text') {
                const { width, height } = layoutOfText(drawable);
                found.push(drawable, width, height);
            } else {
                found.push(drawable);
            }
        } else if ((drawable.type === 'shapes' || drawable.type === 'polygon') && !debugMarks.has(drawable)) {
            foundFlat = true;
            // Their corners are changed in place, so they are measured each time: what they reach says
            // whether the rest has to be.
            const reach = flatBoundsOf(drawable);
            found.push(drawable, reach?.minX ?? null, reach?.minY ?? null, reach?.maxX ?? null, reach?.maxY ?? null);
        }
    }
    // And the boxes it hangs from: moved to another, the same picture is somewhere else. Only for a box
    // that draws, so one that draws nothing coming or going does not measure the rest again.
    if (found.length > before) for (let at: TBox | null = box; at !== null && at !== top; at = at.parent) found.push(at);
    // A box placed by what it draws does not place what hangs from it.
    if (box === top && box.transform === null && box.drawables.length > 0) return;
    for (const child of box.children) if (partOf(child)) look(child, top);
};

const grow = (into: TRestBounds, x: number, y: number, z: number): void => {
    into.minX = Math.min(into.minX, x); into.maxX = Math.max(into.maxX, x);
    into.minY = Math.min(into.minY, y); into.maxY = Math.max(into.maxY, y);
    into.minZ = Math.min(into.minZ, z); into.maxZ = Math.max(into.maxZ, z);
};

/** How a model with bones stands when nothing plays: where its first bone carries it. */
const restOf = (mesh: TMesh): Mat4 | null => {
    const skeleton = mesh.skeleton ?? null;
    if (skeleton === null || (mesh.instances ?? null) !== null) return null;
    const still = newSkeleton(skeleton.key, skeleton.parentIndex, skeleton.bindPose, skeleton.inverseBindMatrices, skeleton.rootMatrices);
    computeJointMatrices(still, 0);
    const root = Math.max(0, skeleton.parentIndex.indexOf(-1));
    return still.jointMatrices.length >= (root + 1) * 16 ? still.jointMatrices.slice(root * 16, (root + 1) * 16) : null;
};

const measureDeep = (box: TBox, above: Mat4 | null, into: TRestBounds, top: boolean): void => {
    // The box measured is where it is: what it holds is measured from there. One placed by its first
    // model is measured from that model's place.
    let here: Mat4 | null = above;
    if (!top && box.transform !== null) {
        const own = computeModelMatrix(box.transform);
        here = above === null ? own : mat.multiply(above, own);
    }
    const byDrawable = top && box.transform === null && box.drawables.length > 0;
    if (byDrawable) {
        const first = box.drawables[0] as { transform?: Parameters<typeof computeModelMatrix>[0] };
        if (first.transform !== undefined) here = mat.invert(computeModelMatrix(first.transform));
    }
    for (const drawable of box.drawables) {
        if (drawable.type !== 'mesh') continue;
        const mesh = drawable as TMesh;
        const bounds = (mesh.instances ?? null) !== null ? mesh.instances!.bounds : mesh.geometry?.bounds ?? null;
        if (bounds === null) continue;
        let place = computeModelMatrix(mesh.transform);
        if (here !== null) place = mat.multiply(here, place);
        const rest = restOf(mesh);
        if (rest !== null) place = mat.multiply(place, rest);
        for (let corner = 0; corner < 8; corner++) {
            const x = corner & 1 ? bounds.max.x : bounds.min.x;
            const y = corner & 2 ? bounds.max.y : bounds.min.y;
            const z = corner & 4 ? bounds.max.z : bounds.min.z;
            grow(
                into,
                place[0]! * x + place[4]! * y + place[8]! * z + place[12]!,
                place[1]! * x + place[5]! * y + place[9]! * z + place[13]!,
                place[2]! * x + place[6]! * y + place[10]! * z + place[14]!,
            );
        }
    }
    if (byDrawable) return;
    for (const child of box.children) if (partOf(child)) measureDeep(child, here, into, false);
};

/** A picture's size before it is grown. */
const plainSize = (picture: TSprite | TNineSlice | TText): { width: number; height: number } =>
    picture.type === 'sprite' ? spriteSize(picture) : picture.type === 'text' ? layoutOfText(picture) : picture;

const measureFlat = (box: TBox, above: readonly TTransform2d[], into: TFlatPart[], top: boolean): void => {
    const boxes = !top && box.transform !== null ? [...above, { ...box.transform }] : above;
    // Placed by the first thing it draws, so the rest of what it draws is measured from that.
    const byDrawable = top && box.transform === null && box.drawables.length > 0;
    const first = byDrawable ? (box.drawables[0] as { transform?: TTransform2d }).transform : undefined;
    const loose = box.transform === null;
    const ownOf = (drawable: TDrawable, { x, y, rotation, scaleX, scaleY }: TTransform2d): TTransform2d | null =>
        byDrawable && drawable === box.drawables[0] ? null : { x: x - (first?.x ?? 0), y: y - (first?.y ?? 0), rotation, scaleX, scaleY };
    for (const drawable of box.drawables) {
        if (debugMarks.has(drawable)) continue;
        if (drawable.type === 'shapes' || drawable.type === 'polygon') {
            const reach = flatBoundsOf(drawable);
            if (reach === null) continue;
            into.push({ boxes, own: ownOf(drawable, drawable.transform), beside: byDrawable, loose, left: reach.minX, top: reach.minY, right: reach.maxX, bottom: reach.maxY, swingX: 0, swingY: 0 });
        } else if (drawable.type === 'sprite' || drawable.type === 'nine-slice' || drawable.type === 'text') {
            const { width, height } = plainSize(drawable);
            if (!(width > 0) || !(height > 0)) continue;
            const anchor = drawable.anchor ?? (drawable.type === 'text' ? TOP_LEFT : MIDDLE);
            const pivot = drawable.pivot ?? anchor;
            into.push({
                boxes, loose,
                own: ownOf(drawable, drawable.transform),
                beside: byDrawable,
                left: -pivot.x * width, top: -pivot.y * height, right: (1 - pivot.x) * width, bottom: (1 - pivot.y) * height,
                swingX: (pivot.x - anchor.x) * width, swingY: (pivot.y - anchor.y) * height,
            });
        }
    }
    if (byDrawable) return;
    for (const child of box.children) if (partOf(child)) measureFlat(child, boxes, into, false);
};

const at: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const before: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const reach = { left: 0, right: 0, top: 0, bottom: 0 };

/**
 * The rectangle of the plane round what a box draws at rest, with the box at `place` and `own` its
 * placement's own share of it: the box's, or its first picture's when that places it. `null` when
 * nothing can be measured. Read at once: the next call writes over it.
 *
 * @internal
 */
export const flatReachOf = (parts: readonly TFlatPart[], place: TTransform2d, own: TTransform2d): typeof reach | null => {
    if (parts.length === 0) return null;
    reach.left = reach.top = Infinity;
    reach.right = reach.bottom = -Infinity;
    for (const part of parts) {
        Object.assign(at, place);
        // What carries a pivot round: the boxes above the one that has the picture.
        before.rotation = place.rotation - own.rotation;
        before.scaleX = own.scaleX === 0 ? 1 : place.scaleX / own.scaleX;
        before.scaleY = own.scaleY === 0 ? 1 : place.scaleY / own.scaleY;
        for (const box of part.boxes) {
            Object.assign(before, at);
            composeTransform2d(before, box, at);
        }
        if (part.own !== null) {
            let local = part.own;
            if (part.beside) {
                // From where the one that places the box is, back to what that one is in.
                const cos = Math.cos(before.rotation);
                const sin = Math.sin(before.rotation);
                const x = own.x * before.scaleX;
                const y = own.y * before.scaleY;
                at.x = place.x - x * cos + y * sin;
                at.y = place.y - x * sin - y * cos;
                at.rotation = before.rotation;
                at.scaleX = before.scaleX;
                at.scaleY = before.scaleY;
                local = { ...local, x: local.x + own.x, y: local.y + own.y };
            }
            if (part.loose) Object.assign(before, at);
            composeTransform2d({ ...at }, local, at);
        }
        if (part.swingX !== 0 || part.swingY !== 0) {
            const cos = Math.cos(before.rotation);
            const sin = Math.sin(before.rotation);
            const x = part.swingX * before.scaleX;
            const y = part.swingY * before.scaleY;
            at.x += x * cos - y * sin;
            at.y += x * sin + y * cos;
        }
        const cos = Math.cos(at.rotation);
        const sin = Math.sin(at.rotation);
        for (let corner = 0; corner < 4; corner++) {
            const x = (corner & 1 ? part.right : part.left) * at.scaleX;
            const y = (corner & 2 ? part.bottom : part.top) * at.scaleY;
            const px = at.x + x * cos - y * sin;
            const py = at.y + x * sin + y * cos;
            reach.left = Math.min(reach.left, px); reach.right = Math.max(reach.right, px);
            reach.top = Math.min(reach.top, py); reach.bottom = Math.max(reach.bottom, py);
        }
    }
    return reach;
};

/**
 * What a box draws, at rest, and whether it draws models or pictures. Measured once and kept until
 * what it draws changes (its file comes, a hat is put on it): an animation moves none of it.
 *
 * @internal
 */
export const restBoundsOf = (box: TBox): TKept => {
    found.length = 0;
    foundDeep = false;
    foundFlat = false;
    // A UI reaches as far as its rectangle, which is laid out again as its words and its screen change.
    const { ui } = box;
    if (ui === null) look(box, box);
    else found.push(ui, ui.width, ui.height);
    const was = kept.get(box);
    if (was !== undefined && was.from.length === found.length && was.from.every((one, i) => one === found[i])) {
        found.length = 0;
        return was;
    }
    const into: TRestBounds = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
    const flat: TFlatPart[] = [];
    if (ui !== null) {
        foundFlat = true;
        flat.push({ boxes: [], own: null, beside: false, loose: false, left: 0, top: 0, right: ui.width, bottom: ui.height, swingX: 0, swingY: 0 });
    } else if (foundDeep) measureDeep(box, null, into, true);
    else if (foundFlat) measureFlat(box, [], flat, true);
    const now: TKept = { from: [...found], bounds: into.minX <= into.maxX ? into : null, flat, kind: foundDeep ? 'deep' : foundFlat ? 'flat' : 'none' };
    kept.set(box, now);
    found.length = 0;
    return now;
};
