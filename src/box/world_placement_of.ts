import { composeTransform2d } from '../render/shared/compose_transform_2d';
import { placementOf } from './placement_of';
import type { TBox } from './types/t_box';
import type { TTransform2d } from '../gameobjects/types/t_transform_2d';
import { anchorShiftOf } from './anchor_screen';
import { followFrameOf } from '../ui/follow/follow_frame';
import { uiDrawableShift, uiPlace2d, uiUnplace } from '../ui/ui_place';
import type { TDrawable } from '../gameobjects/types';

const identity = (): TTransform2d => ({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 });

/**
 * Everything above an object, composed: the frame its own placement is measured in.
 *
 * **Only each ancestor's own placement, never what any of them draws.** This is the asymmetry that
 * matters and the one that is easy to get wrong: what an object draws says where *it* is, and says
 * nothing about where the things under it are. A scene root with a label in the corner is still a
 * scene root at nothing in particular, and reading that label's corner as the room's placement
 * would move every object in the room by it.
 */
const parentFrame = (box: TBox): TTransform2d => {
    const chain: TBox[] = [];
    // Inside a picture (`createSpriteTexture`), only up to the picture's own object: that is where its
    // world starts, and what it draws is placed from there. A UI on that object itself starts there too.
    if (box.spriteTexture === null || box.ui === null) {
        for (let at = box.parent; at !== null; at = at.parent) {
            chain.push(at);
            if (at.spriteTexture !== null) break;
        }
    }

    // From the top down, because a placement only means anything once its own frame is known.
    // The top box pinned to the screen measures its placement from its point of the screen
    // (`anchorTo`), and so does the box itself when it is that one.
    const frame = identity();
    let pinned = false;
    for (let i = chain.length - 1; i >= 0; i--) {
        const at = chain[i];
        if (!followed(frame, at)) shiftBy(frame, anchorShiftOf(at, pinned));
        pinned ||= at.screenSpace;
        const place = at.ui === null ? at.transform : uiPlace2d(at, at.transform);
        if (place !== null) {
            composeTransform2d({ ...frame }, place, frame);
        }
    }
    if (!followed(frame, box)) shiftBy(frame, anchorShiftOf(box, pinned));
    return frame;
};

/**
 * Puts a frame where a UI that follows something is on the screen, which nothing above it moves,
 * turns nor grows. `false`, and the frame left as it is, for any other box.
 */
const followed = (frame: TTransform2d, box: TBox): boolean => {
    const follow = followFrameOf(box);
    if (follow === null) return false;
    frame.x = follow.x;
    frame.y = follow.y;
    frame.rotation = 0;
    frame.scaleX = follow.scale;
    frame.scaleY = follow.scale;
    return true;
};

/** Moves a frame across and down the screen, by an anchor's shift when there is one. */
const shiftBy = (frame: TTransform2d, shift: { x: number; y: number } | null): void => {
    if (shift !== null) {
        frame.x += shift.x;
        frame.y += shift.y;
    }
};

/**
 * Where an object ends up in the world once everything above it has moved, turned and grown it.
 *
 * A simulation works in one space, while an object's placement is relative to whatever it hangs
 * under. Without this, a body under a grouping object simulates perfectly **in the wrong place**,
 * and grouping is exactly how a level is organised: every platform under one `Level` object.
 *
 * The same composition the frame does for the renderer, in the form something outside the renderer
 * can ask for, and answering for the object's real placement, which in this engine is as often its
 * picture's as its own.
 * @param box - The object.
 * @returns Where it ends up in the world.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const worldPlacementOf = (box: TBox): TTransform2d => {
    const frame = parentFrame(box);
    // A box in a UI is where its rectangle's corner is, with its transform on top.
    const own = box.ui !== null && box.ui.laid ? uiPlace2d(box, box.transform) : placementOf(box);
    return own === null ? frame : composeTransform2d({ ...frame }, own, frame);
};

/**
 * The placement an object must hold for it to end up **at** a world point: the other half, and the
 * one that makes a world answer writable.
 *
 * A solver says where a body ended up in the world; that has to be stored on an object whose
 * placement is relative to whatever it hangs under, and this is that conversion.
 * @param box - The object.
 * @param world - Where it should end up in the world.
 * @returns The position to write in its own placement.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const localPositionFrom = (box: TBox, world: { x: number; y: number }): { x: number; y: number } => {
    const frame = parentFrame(box);
    const dx = world.x - frame.x;
    const dy = world.y - frame.y;
    const cos = Math.cos(-frame.rotation);
    const sin = Math.sin(-frame.rotation);
    // Turned back and then unscaled, which is the composition above read backwards, in that order;
    // then what a UI puts before its own placement taken away: its layout's corner, its presentation.
    const inParent = {
        x: (dx * cos - dy * sin) / (frame.scaleX === 0 ? 1 : frame.scaleX),
        y: (dx * sin + dy * cos) / (frame.scaleY === 0 ? 1 : frame.scaleY),
    };
    return box.ui === null ? inParent : uiUnplace(box, inParent);
};

/**
 * Where something an object draws ends up in the world: its own placement, inside the object's
 * frame and everything above it. What the renderer does to a sprite, asked outside the renderer.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const placementInside = (box: TBox | null, place: TTransform2d, drawable?: TDrawable): TTransform2d => {
    if (box === null) {
        return { ...place };
    }
    const frame = parentFrame(box);
    const own = box.ui === null ? box.transform : uiPlace2d(box, box.transform);
    if (own !== null) {
        composeTransform2d({ ...frame }, own, frame);
    }
    // Where the layout puts this drawable in its box's rectangle, when the box is in a UI.
    const shift = box.ui === null || drawable === undefined ? null : uiDrawableShift(box, drawable);
    if (shift !== null) {
        composeTransform2d({ ...frame }, { x: shift.x, y: shift.y, rotation: 0, scaleX: 1, scaleY: 1 }, frame);
    }
    return composeTransform2d({ ...frame }, place, frame);
};
