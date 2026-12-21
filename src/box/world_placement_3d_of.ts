import { conjugate, fromEuler, identity as identityQuat, multiply, rotateVec3 } from '../math/quat';
import type { TQuat } from '../math/quat';
import { placement3dOf } from './placement_3d_of';
import type { TBox } from './types/t_box';
import type { TTransform3d } from '../gameobjects/types/t_transform_3d';
import { anchorShiftOf } from './anchor_screen';
import { followFrameOf } from '../ui/follow/follow_frame';
import { uiCornerOf, uiPlace3d } from '../ui/ui_place';

/**
 * Where something is, which way it is turned and how big it is, in space and all at once.
 *
 * Three separate answers rather than the matrix the renderer builds from the same numbers, because
 * this is the form a solver is told about: it wants a place, a turn and a size, and pulling those
 * back out of a matrix means taking it apart again, which with a size that differs per axis under a
 * turn does not come back exactly.
 *
 * @category Game objects
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPose3d = {
    position: { x: number; y: number; z: number };
    quaternion: TQuat;
    scale: { x: number; y: number; z: number };
};

/**
 * The one definition of which way a placement faces.
 *
 * A turn can be written two ways: as a whole, or as three angles. When both are there the whole one
 * wins, which is what the renderer does (`rotationMatrix`), and the three angles are read in the
 * same order it reads them: left and right, then up and down, then in the plane. Two definitions of
 * "facing" that drift apart would show one thing and collide with another.
 */
const turnOf = (place: TTransform3d): TQuat =>
    place.quaternion === undefined || place.quaternion === null
        ? fromEuler(place.rotationX, place.rotationY, place.rotation)
        : place.quaternion;

/**
 * A placement on its own, before anything above it has been applied.
 */
const poseOf = (place: TTransform3d): TPose3d => {
    const quaternion = turnOf(place);
    const shift = pivotShiftOf(place, quaternion);
    return {
        position: { x: place.x + shift.x, y: place.y + shift.y, z: place.z + shift.z },
        quaternion,
        scale: { x: place.scaleX, y: place.scaleY, z: place.scaleZ },
    };
};

/**
 * How far a `pivot` moves where a placement's origin ends up, turned by `turn`: turning and growing
 * about the pivot is turning and growing about the origin from a place moved by the pivot, less the
 * pivot turned and grown. Nothing, with no pivot.
 *
 * @internal
 */
export const pivotShiftOf = (place: TTransform3d, turn: TQuat): { x: number; y: number; z: number } => {
    const pivot = place.pivot ?? null;
    if (pivot === null) {
        return { x: 0, y: 0, z: 0 };
    }
    const moved = rotateVec3(turn, { x: pivot.x * place.scaleX, y: pivot.y * place.scaleY, z: pivot.z * place.scaleZ });
    return { x: pivot.x - moved.x, y: pivot.y - moved.y, z: pivot.z - moved.z };
};

const nowhere = (): TPose3d => ({
    position: { x: 0, y: 0, z: 0 },
    quaternion: identityQuat(),
    scale: { x: 1, y: 1, z: 1 },
});

/**
 * Puts one placement inside another: move, then turn, then grow, the same recipe the renderer
 * follows, said in the three parts instead of in a matrix.
 */
const compose = (frame: TPose3d, local: TPose3d): TPose3d => {
    const scaled = {
        x: local.position.x * frame.scale.x,
        y: local.position.y * frame.scale.y,
        z: local.position.z * frame.scale.z,
    };
    const turned = rotateVec3(frame.quaternion, scaled);
    return {
        position: {
            x: frame.position.x + turned.x,
            y: frame.position.y + turned.y,
            z: frame.position.z + turned.z,
        },
        quaternion: multiply(frame.quaternion, local.quaternion),
        scale: {
            x: frame.scale.x * local.scale.x,
            y: frame.scale.y * local.scale.y,
            z: frame.scale.z * local.scale.z,
        },
    };
};

/**
 * Everything above an object, composed: the frame its own placement is measured in.
 *
 * **Only each ancestor's own placement, never what any of them draws**, for the reason the flat
 * version of this gives at length: what an object draws says where *it* is and says nothing about
 * where the things under it are.
 */
const parentFrame = (box: TBox, withinPicture = false): TPose3d => {
    const chain: TBox[] = [];
    for (let at = box.parent; at !== null; at = at.parent) {
        chain.push(at);
        // A picture's world starts at its box: what it draws is placed from there, and nothing
        // above it moves it.
        if (withinPicture && at.spriteTexture !== null) {
            break;
        }
    }

    // From the top down, because a placement only means anything once its own frame is known.
    // The top box pinned to the screen measures its placement from its point of the screen
    // (`anchorTo`), and so does the box itself when it is that one. In a picture's world nothing
    // is pinned to the screen.
    let frame = nowhere();
    let pinned = false;
    for (let i = chain.length - 1; i >= 0; i--) {
        const at = chain[i];
        if (!withinPicture && !followed(frame, at)) shiftBy(frame, anchorShiftOf(at, pinned));
        pinned ||= at.screenSpace;
        // With the corner a UI's layout puts it at, as it is drawn.
        const place = at.ui === null ? at.transform : uiPlace3d(at, at.transform);
        if (place !== null) {
            frame = compose(frame, poseOf(place));
        }
    }
    if (!withinPicture && !followed(frame, box)) shiftBy(frame, anchorShiftOf(box, pinned));
    return frame;
};

/** As in the plane: where a UI that follows something is on the screen, from nothing above it. */
const followed = (frame: TPose3d, box: TBox): boolean => {
    const follow = followFrameOf(box);
    if (follow === null) return false;
    const { scale } = follow;
    frame.position = { x: follow.x, y: follow.y, z: 0 };
    frame.quaternion = identityQuat();
    frame.scale = { x: scale, y: scale, z: scale };
    return true;
};

/** Moves a frame across and down the screen, by an anchor's shift when there is one. */
const shiftBy = (frame: TPose3d, shift: { x: number; y: number } | null): void => {
    if (shift !== null) {
        frame.position.x += shift.x;
        frame.position.y += shift.y;
    }
};

/**
 * Where an object ends up in space once everything above it has moved, turned and grown it.
 *
 * A simulation works in one space, while an object's placement is relative to whatever it hangs
 * under. Without this, a body under a grouping object simulates perfectly **in the wrong place**,
 * and grouping is exactly how a level is organised: every crate under one `Room` object.
 *
 * The flat twin of this answers the same question for a world that only has a plane in it. This one
 * is what a body in space needs, and the two are kept apart rather than merged because almost every
 * scene in this engine is flat and pays nothing for the one it does not use.
 * @param box - The object.
 * @returns Where it ends up in space: position, turn and size.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const worldPlacement3dOf = (box: TBox): TPose3d => {
    const frame = parentFrame(box);
    const own = box.ui !== null && box.ui.laid ? uiPlace3d(box, box.transform) : placement3dOf(box);
    return own === null ? frame : compose(frame, poseOf(own));
};

/**
 * Where an object is in the world it is drawn in: as `worldPlacement3dOf`, but inside a picture
 * (`createSpriteTexture`) only as far up as the picture's own object, where that picture's world
 * starts. Outside every picture, the two are the same.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const placement3dInView = (box: TBox): TPose3d => {
    const frame = parentFrame(box, true);
    const own = box.ui !== null && box.ui.laid ? uiPlace3d(box, box.transform) : placement3dOf(box);
    return own === null ? frame : compose(frame, poseOf(own));
};

/**
 * The place an object must be written down at for it to end up **at** a point in space: the other
 * half, and the one that makes a world answer writable.
 *
 * A solver says where a body ended up in the world; that has to be stored on an object whose
 * placement is relative to whatever it hangs under, and this is that conversion, which is the
 * composition above read backwards: undo the move, undo the turn, undo the size, in that order.
 * @param box - The object.
 * @param world - Where it should end up in space.
 * @returns The position to write in its own placement.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const localPosition3dFrom = (box: TBox, world: { x: number; y: number; z: number }): { x: number; y: number; z: number } => {
    const frame = parentFrame(box);
    const moved = {
        x: world.x - frame.position.x,
        y: world.y - frame.position.y,
        z: world.z - frame.position.z,
    };
    const turned = rotateVec3(conjugate(frame.quaternion), moved);
    // A size of zero has no way back, so it is treated as no resizing rather than as infinity. The
    // corner a UI's layout puts it at is taken away last, as it is added before its own placement.
    const corner = uiCornerOf(box);
    return {
        x: turned.x / (frame.scale.x === 0 ? 1 : frame.scale.x) - (corner?.x ?? 0),
        y: turned.y / (frame.scale.y === 0 ? 1 : frame.scale.y) - (corner?.y ?? 0),
        z: turned.z / (frame.scale.z === 0 ? 1 : frame.scale.z),
    };
};

/**
 * The turn an object must be written down with for it to end up facing a given way in space.
 *
 * The companion of {@link localPosition3dFrom}, and needed for the same reason: a solver's answer is
 * a free turn in the world, and what gets stored is relative to whatever the object hangs under. For
 * an object at the root of a scene, which is the shape of most scenes, this gives back what it was
 * handed.
 * @param box - The object.
 * @param world - The way it should face in space.
 * @returns The turn to write in its own placement.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const localQuaternionFrom = (box: TBox, world: TQuat): TQuat =>
    multiply(conjugate(parentFrame(box).quaternion), world);

/**
 * Where a model an object draws ends up in space: its own placement, inside the object's frame and
 * everything above it. The flat twin of `placementInside`.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const pose3dInside = (box: TBox | null, place: TTransform3d): TPose3d => {
    if (box === null) {
        return poseOf(place);
    }
    let frame = parentFrame(box);
    const own = box.ui === null ? box.transform : uiPlace3d(box, box.transform);
    if (own !== null) {
        frame = compose(frame, poseOf(own));
    }
    return compose(frame, poseOf(place));
};
