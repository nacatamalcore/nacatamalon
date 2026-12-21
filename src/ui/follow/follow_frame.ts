import type { TBox } from '../../box/types/t_box';
import type { TCamera2d } from '../../camera/types/t_camera_2d';
import type { TCamera3d } from '../../camera/types/t_camera_3d';
import type { TUi } from '../types/t_ui';

/**
 * Where a UI that follows something is on the screen this frame. Its box is placed from here and from
 * nothing above it: neither the turn nor the size of the model that holds it reaches it.
 *
 * @internal
 */
export type TFollowFrame = {
    /** The point of the screen its rectangle's corner is at, in game pixels. */
    x: number;
    y: number;
    /** How much bigger it is drawn, about that point. */
    scale: number;
    /** How solid it is drawn. */
    opacity: number;
    /** How far it is from the camera: the nearest is drawn last. */
    depth: number;
    /** Its place among those of its scene as last drawn, the farthest first. */
    order: number;
};

/**
 * What the engine keeps on a box's `ui` besides what a game reads: on it, and not in a map by box,
 * because every box of a UI is asked several times a frame.
 *
 * @internal
 */
export type TUiKept = TUi & {
    /** Where it is, for the root of a UI that follows something. */
    follow: TFollowFrame | null;
    /** Not drawn and not touched now, whatever its `visible` says: what it follows is out of sight. */
    away: boolean;
    /** How far it is drawn turned over its own turn, in radians: an arrow at the edge. */
    turn: number;
};

/**
 * Where a box that follows something is on the screen, or `null` for every other box.
 *
 * @internal
 */
export const followFrameOf = (box: TBox): TFollowFrame | null => (box.ui === null ? null : (box.ui as TUiKept).follow);

/**
 * Whether a box is out of sight because of what it follows.
 *
 * @internal
 */
export const uiAway = (box: TBox): boolean => box.ui !== null && (box.ui as TUiKept).away;

/** Where a scene's UIs that follow something were last drawn among the rest of it. */
type TFollowersPlace = {
    /** The box of each drawing of the scene, in the order they were drawn. */
    boxes: readonly TBox[];
    /** Which of them are theirs: from `from` to before `to`. */
    from: number;
    to: number;
};
/** Renewed when the last follower goes: what each scene drew then is not held after it. */
let places = new WeakMap<TBox, TFollowersPlace>();

/** How many UIs follow something now, in every game: none, and the frame asks nothing more. */
let following = 0;

/** @internal */
export const countUiFollowers = (by: number): void => {
    following += by;
    if (following === 0) places = new WeakMap();
};

/** @internal */
export const anyUiFollowers = (): boolean => following > 0;

/** @internal */
export const noteFollowersOver = (scene: TBox, boxes: readonly TBox[], from: number, to: number): void => {
    places.set(scene, { boxes, from, to });
};

/** @internal */
export const followersOver = (scene: TBox): TFollowersPlace | null => (following === 0 ? null : places.get(scene) ?? null);

/**
 * The box that follows something a box is in, itself included, or `null`.
 *
 * @internal
 */
export const followerOf = (box: TBox): TBox | null => {
    if (following === 0) return null;
    for (let at: TBox | null = box; at !== null; at = at.parent) {
        if (followFrameOf(at) !== null) return at;
    }
    return null;
};

/** The cameras each scene's UIs were last placed for. */
const placedFor = new WeakMap<TBox, { camera3d: TCamera3d | null; camera2d: TCamera2d | null }>();

/** @internal */
export const notePlacedFor = (scene: TBox, camera3d: TCamera3d | null, camera2d: TCamera2d | null): void => {
    const was = placedFor.get(scene);
    if (was === undefined) {
        placedFor.set(scene, { camera3d, camera2d });
        return;
    }
    was.camera3d = camera3d;
    was.camera2d = camera2d;
};

/**
 * Whether the UIs of a scene that follow something were placed for these cameras.
 *
 * @internal
 */
export const followsThrough = (scene: TBox, camera3d: TCamera3d | null, camera2d: TCamera2d | null): boolean => {
    const were = placedFor.get(scene);
    return were !== undefined && were.camera3d === camera3d && were.camera2d === camera2d;
};
