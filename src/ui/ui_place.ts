import type { TBox } from '../box/types/t_box';
import type { TDrawable } from '../gameobjects/types';
import type { TTransform2d } from '../gameobjects/types/t_transform_2d';
import type { TTransform3d } from '../gameobjects/types/t_transform_3d';
import { composeTransform2d } from '../render/shared/compose_transform_2d';
import { uiPresentOf, uiPresentPlace } from './ui_present';

/**
 * Where the layout put a box, before its own transform: the corner of its rectangle in its parent's
 * space, or `null` when it is not laid out (no `ui`, not yet) or the corner is the parent's own.
 *
 * @internal
 */
export const uiCornerOf = (box: TBox): { x: number; y: number } | null => {
    const ui = box.ui;
    if (ui === null || !ui.laid || (ui.x === 0 && ui.y === 0)) {
        return null;
    }
    return ui;
};

const flat: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const deep: TTransform3d = { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, quaternion: null, pivot: null };
const presented: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const ownFlat: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

/**
 * A box's corner and its presentation (`uiPresentPlace`) with its own placement on top, into `flat`;
 * `null` when it has no presentation.
 */
const presentedPlace = (box: TBox, place: TTransform2d | null): TTransform2d | null => {
    const present = uiPresentOf(box);
    if (present === null) {
        return null;
    }
    uiPresentPlace(box, present, presented);
    if (place === null) {
        flat.x = presented.x;
        flat.y = presented.y;
        flat.rotation = presented.rotation;
        flat.scaleX = presented.scaleX;
        flat.scaleY = presented.scaleY;
        return flat;
    }
    return composeTransform2d(presented, place, flat);
};

/**
 * Where a point in a box's parent's space is in its own placement's terms: the layout's corner and its
 * presentation (moved, turned, grown) taken away, as `uiPlace2d` puts them before its placement.
 *
 * @internal
 */
export const uiUnplace = (box: TBox, point: { x: number; y: number }): { x: number; y: number } => {
    const present = uiPresentOf(box);
    if (present === null) {
        const corner = uiCornerOf(box);
        return { x: point.x - (corner?.x ?? 0), y: point.y - (corner?.y ?? 0) };
    }
    uiPresentPlace(box, present, presented);
    const dx = point.x - presented.x;
    const dy = point.y - presented.y;
    const cos = Math.cos(-presented.rotation);
    const sin = Math.sin(-presented.rotation);
    return {
        x: (dx * cos - dy * sin) / (presented.scaleX === 0 ? 1 : presented.scaleX),
        y: (dx * sin + dy * cos) / (presented.scaleY === 0 ? 1 : presented.scaleY),
    };
};

/**
 * A box's placement with the layout's corner added before it: its transform moved across and down in
 * its parent's space, which is the same as the corner first and the transform on top of it. A box
 * with a presentation in its style (`offsetX`, `scale`, `rotation`) has it between the two, about its
 * pivot. The transform itself is never written; this is a copy, good until the next call.
 *
 * @param place Its placement, `null` for none.
 * @returns The placement to compose, `place` itself when the layout adds nothing.
 *
 * @internal
 */
export const uiPlace2d = (box: TBox, place: TTransform2d | null): TTransform2d | null => {
    const shown = presentedPlace(box, place);
    if (shown !== null) {
        return shown;
    }
    const corner = uiCornerOf(box);
    if (corner === null) {
        return place;
    }
    if (place === null) {
        flat.rotation = 0;
        flat.scaleX = 1;
        flat.scaleY = 1;
        flat.x = corner.x;
        flat.y = corner.y;
        return flat;
    }
    flat.rotation = place.rotation;
    flat.scaleX = place.scaleX;
    flat.scaleY = place.scaleY;
    flat.x = place.x + corner.x;
    flat.y = place.y + corner.y;
    return flat;
};

/**
 * `uiPlace2d` for the frame's matrices, which read a placement in depth.
 *
 * @internal
 */
export const uiPlace3d = (box: TBox, place: TTransform3d | null): TTransform3d | null => {
    if (place !== null) {
        ownFlat.x = place.x;
        ownFlat.y = place.y;
        ownFlat.rotation = place.rotation;
        ownFlat.scaleX = place.scaleX;
        ownFlat.scaleY = place.scaleY;
    }
    // Its presentation turns and grows it in the plane, as a UI is: what it says in depth is kept.
    const shown = presentedPlace(box, place === null ? null : ownFlat);
    if (shown !== null) {
        deep.z = place?.z ?? 0;
        deep.rotation = shown.rotation;
        deep.rotationX = place?.rotationX ?? 0;
        deep.rotationY = place?.rotationY ?? 0;
        deep.scaleX = shown.scaleX;
        deep.scaleY = shown.scaleY;
        deep.scaleZ = place?.scaleZ ?? 1;
        deep.quaternion = place?.quaternion ?? null;
        deep.pivot = place?.pivot ?? null;
        deep.x = shown.x;
        deep.y = shown.y;
        return deep;
    }
    const corner = uiCornerOf(box);
    if (corner === null) {
        return place;
    }
    if (place === null) {
        deep.z = 0;
        deep.rotation = 0;
        deep.rotationX = 0;
        deep.rotationY = 0;
        deep.scaleX = 1;
        deep.scaleY = 1;
        deep.scaleZ = 1;
        deep.quaternion = null;
        deep.pivot = null;
        deep.x = corner.x;
        deep.y = corner.y;
        return deep;
    }
    deep.z = place.z;
    deep.rotation = place.rotation;
    deep.rotationX = place.rotationX;
    deep.rotationY = place.rotationY;
    deep.scaleX = place.scaleX;
    deep.scaleY = place.scaleY;
    deep.scaleZ = place.scaleZ;
    deep.quaternion = place.quaternion ?? null;
    deep.pivot = place.pivot ?? null;
    deep.x = place.x + corner.x;
    deep.y = place.y + corner.y;
    return deep;
};

/** How far past an end a box that bounces is drawn, across and down. */
const overscrolls = new WeakMap<TBox, { x: number; y: number }>();

/**
 * Keeps how far past an end a box that scrolls is drawn (`scrollBounce`): its own texts and pictures
 * move that much farther, as what it holds does.
 *
 * @internal
 */
export const setUiOverscroll = (box: TBox, x: number, y: number): void => {
    if (x === 0 && y === 0) overscrolls.delete(box);
    else overscrolls.set(box, { x, y });
};

/** How big a box that scrolls measured its own texts and pictures, when they are bigger than its room. */
const ownAreas = new WeakMap<TBox, { width: number; height: number; x: number; y: number }>();

/**
 * Keeps how big a box that scrolls measured its own texts and pictures, and how far they are moved
 * to start inside its padding, or forgets it (`null`): what they scroll through, as children do.
 *
 * @internal
 */
export const setUiOwnArea = (box: TBox, area: { width: number; height: number; x: number; y: number } | null): void => {
    if (area === null) ownAreas.delete(box);
    else ownAreas.set(box, area);
};

/**
 * Where in its box's rectangle the layout puts one of its drawables, in the box's space: its anchor
 * on the same point of the rectangle. A nine-slice is measured against the whole rectangle, which it
 * fills; a text or a picture against the room inside the padding. `null` for a box not laid out and
 * for what the layout does not place (shapes, particles, models).
 *
 * In a box that scrolls, a text or a picture bigger than the room is placed in a room as big as it
 * (so it starts at the top, as a page's long text does) and moves with the scroll.
 *
 * @internal
 */
export const uiDrawableShift = (box: TBox, drawable: TDrawable): { x: number; y: number } | null => {
    const ui = box.ui;
    if (ui === null || !ui.laid) {
        return null;
    }
    if (drawable.type === 'nine-slice') {
        const ax = drawable.anchor?.x ?? 0.5;
        const ay = drawable.anchor?.y ?? 0.5;
        return { x: ax * ui.width, y: ay * ui.height };
    }
    if (drawable.type !== 'sprite' && drawable.type !== 'text') {
        return null;
    }
    const fallback = drawable.type === 'text' ? 0 : 0.5;
    const ax = drawable.anchor?.x ?? fallback;
    const ay = drawable.anchor?.y ?? fallback;
    const pad = ui.padding;
    let innerW = Math.max(0, ui.width - pad.left - pad.right);
    let innerH = Math.max(0, ui.height - pad.top - pad.bottom);
    if (ui.style.overflow !== 'scroll') {
        return { x: pad.left + ax * innerW, y: pad.top + ay * innerH };
    }
    const own = ownAreas.get(box);
    const over = overscrolls.get(box);
    let x = pad.left - ui.scrollX - (over?.x ?? 0);
    let y = pad.top - ui.scrollY - (over?.y ?? 0);
    if (own !== undefined) {
        if (own.width > innerW) innerW = own.width;
        if (own.height > innerH) innerH = own.height;
        // Moved to start inside the padding, when its offset or a mirror put it before.
        x += own.x;
        y += own.y;
    }
    return { x: x + ax * innerW, y: y + ay * innerH };
};

// No default anchors kept as `{ x, y }` objects here: one made with whole numbers when the module
// loads changes how V8 holds every `{ x, y }` of the engine's, and the frame's sprites paid for it
// (a text-heavy scene 13% slower without a single UI box, measured).
