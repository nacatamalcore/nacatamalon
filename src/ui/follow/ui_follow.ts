import { findBoxRef } from '../../box/find_object';
import { rootOf } from '../../box/root_of';
import { anchorScreenOf } from '../../box/anchor_screen';
import { placementInside, worldPlacementOf } from '../../box/world_placement_of';
import { worldPlacement3dOf } from '../../box/world_placement_3d_of';
import { cameraAsDrawn } from '../../camera/camera_as_drawn';
import { castRay } from '../../camera/cast_ray';
import { screenToRay } from '../../camera/screen_to_ray';
import { screenSizeOf } from '../../DOM/screen_size';
import { parallaxShift } from '../../game/loop/helper/collect_drawables';
import { sceneOnly } from '../../game_systems/game_systems';
import { rotateVec3 } from '../../math/quat';
import { applyView2d, unapplyView2d } from '../../render/shared/apply_view_2d';
import { fillCameraSpace, newCameraSpace } from '../../render/shared/compute_mvp_3d';
import { getActiveBox, getActiveGame } from '../../store';
import { nanoId } from '../../utils/nano_id';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import { safeInsetsOf } from '../safe_area';
import { isUiClipMask, uiScreenRect } from '../layout_ui';
import { isSceneStopped } from '../../scene/stopped_scenes';
import { uiPresentOf } from '../ui_present';
import { countUiFollowers, notePlacedFor, uiAway } from './follow_frame';
import { flatReachOf, restBoundsOf } from './rest_bounds';
import { flatBoundsOf } from './shapes_bounds';
import { pictureRect } from '../../hitbox/hitbox_shape';
import { filtersNow } from '../../filter/create_filter';
import { paddingOf } from '../../filter/filter_region';
import type { TDrawable } from '../../gameobjects/types';
import type { TUiFollowComponent } from '../../scene/document/types/t_component_doc';
import type { TTransform2d } from '../../gameobjects/types/t_transform_2d';
import type { TBox } from '../../box/types/t_box';
import type { TCamera2d } from '../../camera/types/t_camera_2d';
import type { TCamera3d } from '../../camera/types/t_camera_3d';
import type { TPixelSnap } from '../../game/types/t_game_options';
import type { TRuntimeStore } from '../../store';
import type { TFollowFrame, TUiKept } from './follow_frame';
import type { TUiFollowAt, TUiFollowHandle, TUiFollowOptions, TUiFollowScale } from './types/t_ui_follow';

const ATS: readonly TUiFollowAt[] = ['top', 'center', 'origin'];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * What a UI follows as a file wrote it, only what it says and makes sense.
 *
 * @internal
 */
export const parseUiFollow = (raw: Record<string, unknown>): TUiFollowOptions => {
    const out: TUiFollowOptions = {};
    const ref = (key: 'target' | 'arrow' | 'distanceFrom' | 'wallTag'): void => {
        const value = raw[key];
        if (typeof value === 'string' && value.trim() !== '') out[key] = value.trim();
    };
    ref('target');
    const { point, anchor, scaleWithDistance } = raw;
    if (isObject(point) && isNumber(point.x) && isNumber(point.y)) {
        out.point = { x: point.x, y: point.y, ...(isNumber(point.z) ? { z: point.z } : {}) };
    }
    if (ATS.includes(raw.at as TUiFollowAt)) out.at = raw.at as TUiFollowAt;
    if (isNumber(raw.above)) out.above = raw.above;
    if (isObject(anchor) && isNumber(anchor.x) && isNumber(anchor.y)) out.anchor = { x: anchor.x, y: anchor.y };
    if (isObject(scaleWithDistance) && isNumber(scaleWithDistance.from) && scaleWithDistance.from > 0) {
        const scale: TUiFollowScale = { from: scaleWithDistance.from };
        if (isNumber(scaleWithDistance.min) && scaleWithDistance.min >= 0) scale.min = scaleWithDistance.min;
        if (isNumber(scaleWithDistance.max) && scaleWithDistance.max >= 0) scale.max = scaleWithDistance.max;
        out.scaleWithDistance = scale;
    }
    if (raw.edge === 'leave' || raw.edge === 'stay') out.edge = raw.edge;
    if (isNumber(raw.edgeMargin)) out.edgeMargin = raw.edgeMargin;
    ref('arrow');
    if (isNumber(raw.maxDistance) && raw.maxDistance >= 0) out.maxDistance = raw.maxDistance;
    if (isNumber(raw.fadeFrom) && raw.fadeFrom >= 0) out.fadeFrom = raw.fadeFrom;
    ref('distanceFrom');
    if (typeof raw.hideBehindWalls === 'boolean') out.hideBehindWalls = raw.hideBehindWalls;
    ref('wallTag');
    return out;
};

/** A box named by an id or a name, once found. */
type TFound = { ref: string | null; box: TBox | null; wait: number };

type TFollower = {
    id: string;
    box: TBox;
    options: TUiFollowOptions;
    /** Whether its box was pinned to the screen before it followed anything. */
    wasPinned: boolean;
    frame: TFollowFrame;
    target: TFound;
    arrow: TFound;
    from: TFound;
    /** The arrow it last turned or hid, to leave as it was. */
    arrowBox: TBox | null;
    shown: boolean;
    offScreen: boolean;
    distance: number;
    /** Whether a wall hid it the last time it was looked at; `null` before the first. */
    walled: boolean | null;
    /** Since when its wall was last looked at, in looks of its game. */
    lookedAt: number;
    /** How much of it walls let be seen, on its way from `0` to `1`. */
    seen: number;
    /** What it looks along for walls this frame, when it has to. */
    sight: TSight | null;
    warned: Set<string>;
    stopped: boolean;
    /** Whether it is inside another UI, where it follows nothing. */
    within: boolean;
    /** The box it was last placed over, or `null` for a point. */
    over: TBox | null;
    /** What its box runs when it goes: taken off when it stops before. */
    cleanup: () => void;
    /** The pass it was last placed in (`passNow`). */
    placedIn: number;
};

/** A look from the camera to what a UI follows. */
type TSight = { scene: TBox; camera: TCamera3d; width: number; height: number; x: number; y: number; px: number; py: number; pz: number; own: TBox | null };

const followersOf = new WeakMap<TRuntimeStore, Map<TBox, TFollower>>();
const followerOfBox = new WeakMap<TBox, TFollower>();

/** How many frames a box that is not there is looked for again after. */
const LOOK_AGAIN = 15;
/** How many looks through walls a game makes in a frame, whatever its followers. */
const LOOKS_A_FRAME = 2;
/** How long it takes to fade behind a wall and back, in seconds. */
const WALL_FADE = 0.15;
const looks = new WeakMap<TRuntimeStore, number>();

const keptOf = (box: TBox): TUiKept | null => box.ui as TUiKept | null;

const warnOnce = (follower: TFollower, about: string, message: string): void => {
    if (follower.warned.has(about)) return;
    follower.warned.add(about);
    console.warn(`[NacatamalOn] useUiFollow: '${follower.box.name}' ${message}`);
};

/** Whether a box is no more: destroyed, or its scene stopped, which takes it all down at once. */
const gone = (box: TBox): boolean => box.destroyed || isSceneStopped(rootOf(box));

/** The box an option names, given or looked for: `undefined` when the option is not said. */
const boxOf = (from: TBox, given: TBox | string | undefined, found: TFound): TBox | null | undefined => {
    if (given === undefined || given === '') return undefined;
    if (typeof given !== 'string') return gone(given) ? null : given;
    if (found.ref === given && found.box !== null && !gone(found.box)) return found.box;
    if (found.ref === given && found.wait > 0) {
        found.wait--;
        return null;
    }
    found.ref = given;
    found.box = findBoxRef(from, given);
    found.wait = LOOK_AGAIN;
    return found.box;
};

/** Whether a box and all it is in are shown and there. */
const inSight = (box: TBox): boolean => {
    for (let at: TBox | null = box; at !== null; at = at.parent) {
        if (!at.visible || at.destroyed || uiAway(at)) return false;
    }
    return true;
};

const inPicture = (box: TBox): boolean => {
    for (let at: TBox | null = box; at !== null; at = at.parent) if (at.spriteTexture !== null) return true;
    return false;
};

const pinned = (box: TBox): boolean => {
    for (let at: TBox | null = box; at !== null; at = at.parent) if (at.screenSpace) return true;
    return false;
};

/** Whether a 3D camera places its models in the 2D world, `y` down. */
const flat3d = (camera: TCamera3d): boolean => camera.follow2d === true && camera.projection === 'orthographic';

/** The point of the world a UI goes to, and the space it is in. */
const spot = { deep: false, pinned: false, px: 0, py: 0, pz: 0 };

const corner = { x: 0, y: 0, z: 0 };

/** The parallax what a box draws in the plane has: its drawing's own, or the nearest of the boxes up. */
const parallaxOf = (box: TBox): { x: number; y: number } | null => {
    for (const drawable of box.drawables) {
        const own = (drawable as { parallax?: { x: number; y: number } }).parallax;
        if (own !== undefined && own !== null) return own;
    }
    for (let at: TBox | null = box; at !== null; at = at.parent) if (at.parallax !== null) return at.parallax;
    return null;
};

/** Finds the point of `target` a UI goes to, into `spot`. */
const spotOf = (scene: TBox, target: TBox, at: TUiFollowAt, above: number, snap: TPixelSnap): void => {
    // The one it is seen through: an editor's, in a scene that has none of its own yet.
    const camera = seen.camera3d;
    const rest = restBoundsOf(target);
    spot.pinned = pinned(target);
    const solid = rest.kind === 'deep' || (rest.kind === 'none' && camera !== null && scene.camera2d === null);
    const deep = !spot.pinned && camera !== null && !flat3d(camera) && solid;
    spot.deep = deep;
    if (deep || rest.kind === 'deep') {
        const bounds = at === 'origin' ? null : rest.bounds;
        const pose = worldPlacement3dOf(target);
        let left = 0, right = 0, low = 0, high = 0, near = 0, far = 0;
        if (bounds !== null) {
            left = low = near = Infinity;
            right = high = far = -Infinity;
            for (let i = 0; i < 8; i++) {
                corner.x = (i & 1 ? bounds.maxX : bounds.minX) * pose.scale.x;
                corner.y = (i & 2 ? bounds.maxY : bounds.minY) * pose.scale.y;
                corner.z = (i & 4 ? bounds.maxZ : bounds.minZ) * pose.scale.z;
                const turned = rotateVec3(pose.quaternion, corner);
                left = Math.min(left, turned.x); right = Math.max(right, turned.x);
                low = Math.min(low, turned.y); high = Math.max(high, turned.y);
                near = Math.min(near, turned.z); far = Math.max(far, turned.z);
            }
        }
        // In a 2D world a model stands upright though `y` goes down: its up is the screen's.
        const up = deep ? 1 : -1;
        spot.px = pose.position.x + (left + right) / 2;
        spot.py = pose.position.y + up * ((at === 'top' ? high : (low + high) / 2) + above);
        spot.pz = pose.position.z + (near + far) / 2;
        return;
    }
    const place = worldPlacementOf(target);
    const own = target.transform ?? (target.drawables[0] as { transform?: TTransform2d } | undefined)?.transform ?? place;
    const around = at === 'origin' ? null : flatReachOf(rest.flat, place, own);
    spot.px = around === null ? place.x : (around.left + around.right) / 2;
    spot.py = (around === null ? place.y : at === 'top' ? around.top : (around.top + around.bottom) / 2) - above;
    spot.pz = 0;
    // A far layer is drawn moved with the camera: over where it is seen, not over where it is.
    const layer = spot.pinned || scene.camera2d === null ? null : parallaxOf(target);
    if (layer !== null) {
        const shift = parallaxShift(layer, scene.camera2d!, snap, undefined);
        spot.px += shift.x;
        spot.py += shift.y;
    }
};

/** How a scene is seen this frame: worked out once for all that follows something in it. */
type TSeen = {
    scene: TBox | null;
    /** The size the cameras are drawn in, in game pixels. */
    width: number;
    height: number;
    camera3d: TCamera3d | null;
    camera2d: TCamera2d | null;
    /** The camera a tool draws what is pinned through, or `null`. */
    screen2d: TCamera2d | null;
    space: ReturnType<typeof newCameraSpace>;
};
const seen: TSeen = { scene: null, width: 0, height: 0, camera3d: null, camera2d: null, screen2d: null, space: newCameraSpace() };

const seeThrough = (store: TRuntimeStore, scene: TBox): void => {
    const viewport = store.get('viewport');
    const canvas = store.get('screen').canvas as HTMLCanvasElement | null | undefined;
    const size = canvas === null || canvas === undefined ? anchorScreenOf(store) : screenSizeOf(canvas);
    seen.scene = scene;
    seen.width = size?.width ?? 0;
    seen.height = size?.height ?? 0;
    seen.camera3d = viewport.camera3d ?? scene.camera3d;
    seen.camera2d = viewport.camera2d === null
        ? cameraAsDrawn(scene.camera2d, store.get('config').pixelSnap)
        : cameraAsDrawn(viewport.camera2d, 'off');
    seen.screen2d = viewport.screen2d;
    if (seen.camera3d !== null && !flat3d(seen.camera3d)) fillCameraSpace(seen.space, seen.camera3d, seen.width, seen.height);
};

/** Puts an arrow as it was before anything turned or hid it. */
const letArrowGo = (follower: TFollower): void => {
    const ui = follower.arrowBox === null ? null : keptOf(follower.arrowBox);
    if (ui !== null) {
        ui.away = false;
        ui.turn = 0;
    }
    follower.arrowBox = null;
};

const hide = (follower: TFollower, ui: TUiKept): void => {
    ui.away = true;
    follower.shown = false;
    follower.sight = null;
};

/** A rectangle of the screen, in its pixels. */
type TOnScreen = { left: number; top: number; right: number; bottom: number };

/** Where something can be seen: a part of the screen, but for what masks the other way round cover. */
type TRoom = { within: TOnScreen; holes: readonly TOnScreen[] };

/** The rectangle square to the screen round one turned about its middle. */
const roundOf = (x: number, y: number, halfX: number, halfY: number, rotation: number): TOnScreen => {
    const cos = Math.abs(Math.cos(rotation));
    const sin = Math.abs(Math.sin(rotation));
    const reachX = halfX * cos + halfY * sin;
    const reachY = halfX * sin + halfY * cos;
    return { left: x - reachX, top: y - reachY, right: x + reachX, bottom: y + reachY };
};

/** The same round a rectangle in the space of a placement. */
const roundIn = (place: TTransform2d, left: number, top: number, right: number, bottom: number): TOnScreen => {
    const midX = (left + right) / 2 * place.scaleX;
    const midY = (top + bottom) / 2 * place.scaleY;
    const cos = Math.cos(place.rotation);
    const sin = Math.sin(place.rotation);
    return roundOf(
        place.x + midX * cos - midY * sin, place.y + midX * sin + midY * cos,
        Math.abs((right - left) / 2 * place.scaleX), Math.abs((bottom - top) / 2 * place.scaleY), place.rotation,
    );
};

const meets = (one: TOnScreen, other: TOnScreen): boolean =>
    one.left < one.right && one.top < one.bottom && one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;

const shared = (one: TOnScreen, other: TOnScreen): TOnScreen => ({
    left: Math.max(one.left, other.left), top: Math.max(one.top, other.top),
    right: Math.min(one.right, other.right), bottom: Math.min(one.bottom, other.bottom),
});

const grown = (one: TOnScreen, by: number): TOnScreen => ({ left: one.left - by, top: one.top - by, right: one.right + by, bottom: one.bottom + by });

/** Whether any of a rectangle can be seen: on the screen, and not all of it covered by one mask. */
const seenIn = (one: TOnScreen, room: TRoom): boolean => {
    if (!meets(one, room.within)) return false;
    if (room.holes.length === 0) return true;
    const part = shared(one, room.within);
    return !room.holes.some((hole) => hole.left <= part.left && hole.top <= part.top && hole.right >= part.right && hole.bottom >= part.bottom);
};

/** Whether a turn leaves a rectangle square to the screen. */
const square = (rotation: number): boolean => Math.abs(Math.sin(rotation * 2)) < 1e-6;

/** Whether something a box of a UI draws is in sight: what cannot be measured (particles) is. */
const drawsIn = (box: TBox, drawable: TDrawable, room: TRoom): boolean => {
    if (drawable.visible === false) return false;
    if (drawable.type === 'sprite' || drawable.type === 'text' || drawable.type === 'nine-slice') {
        const { cx, cy, hx, hy, rotation } = pictureRect(drawable, box);
        return seenIn(roundOf(cx, cy, hx, hy, rotation), room);
    }
    if (drawable.type === 'shapes' || drawable.type === 'polygon') {
        const bounds = flatBoundsOf(drawable);
        return bounds !== null && seenIn(roundIn(placementInside(box, drawable.transform, drawable), bounds.minX, bounds.minY, bounds.maxX, bounds.maxY), room);
    }
    return true;
};

/**
 * Whether a box of a UI and all it holds is out of `room`, as it is drawn: turned, moved and grown,
 * what it draws past its rectangle too, with what a filter adds round it, and cut by its `overflow` or
 * a mask that is a rectangle.
 */
const outOfSight = (box: TBox, room: TRoom): boolean => {
    const { ui, mask, filter } = box;
    let here = room;
    const cut = mask !== null && mask.enabled && mask.by === null ? mask.rect : null;
    if (cut !== null) {
        const place = worldPlacementOf(box);
        const round = roundIn(place, cut.x, cut.y, cut.x + cut.width, cut.y + cut.height);
        if (mask!.invert) {
            // Turned, what it covers is less than the rectangle round it: nothing is taken as covered.
            if (square(place.rotation)) here = { within: room.within, holes: [...room.holes, round] };
        } else {
            if (!meets(round, room.within)) return true;
            here = { within: shared(room.within, round), holes: room.holes };
        }
    }
    // A filter runs inside its box's mask, and draws round what it is given: that much nearer is in sight.
    if (filtersNow(filter)) {
        const { rect } = filter;
        if (rect !== null && seenIn(roundIn(worldPlacementOf(box), rect.x, rect.y, rect.x + rect.width, rect.y + rect.height), here)) return false;
        const by = paddingOf(filter, filter.effects.filter((effect) => effect.enabled));
        if (by > 0) here = { within: grown(here.within, by), holes: here.holes.map((hole) => grown(hole, -by)) };
    }
    if (ui !== null && ui.laid && seenIn(roundIn(worldPlacementOf(box), 0, 0, ui.width, ui.height), here)) return false;
    if (box.drawables.some((drawable) => drawsIn(box, drawable, here))) return false;
    // Its own `away` is what is being worked out, so only what it holds is asked.
    return box.children.every((child) => !child.visible || uiAway(child) || outOfSight(child, here));
};

/** How far a UI reaches from the point it is held by, each way. Written over by the next. */
const reach = { left: 0, right: 0, top: 0, bottom: 0 };

/**
 * Works out `reach` as the UI is drawn at `scale`: grown and turned by its style and its box too. What
 * its style moves it (`offsetX`, `offsetY`) is left out, so a mark that bobs goes on bobbing at the edge.
 */
const reachOf = (store: TRuntimeStore, box: TBox, ui: TUiKept, frame: TFollowFrame, scale: number, anchorX: number, anchorY: number): void => {
    const present = uiPresentOf(box);
    const heldX = anchorX * ui.width * scale;
    const heldY = anchorY * ui.height * scale;
    reach.left = heldX;
    reach.right = ui.width * scale - heldX;
    reach.top = heldY;
    reach.bottom = ui.height * scale - heldY;
    if (present === null && box.transform === null) return;
    // As if it were held at the screen's corner.
    frame.x = -ui.x * scale - heldX;
    frame.y = -ui.y * scale - heldY;
    frame.scale = scale;
    const rect = uiScreenRect(store, box);
    if (rect === null) return;
    const x = rect.x - (present?.offsetX ?? 0) * scale;
    const y = rect.y - (present?.offsetY ?? 0) * scale;
    if (!Number.isFinite(x + y + rect.width + rect.height)) return;
    reach.left = -x;
    reach.right = x + rect.width;
    reach.top = -y;
    reach.bottom = y + rect.height;
};

/** What every follower of a pass is placed by. */
type TPass = { store: TRuntimeStore; scenes: readonly TBox[]; screen: { width: number; height: number }; whole: boolean; editing: boolean };

/** Counts the passes, so each follower is placed once in each. */
let passNow = 0;

/**
 * Lets go of a box found by a name the options no longer look for (changed, taken out, or a point in
 * its place), and of one gone (destroyed, or its scene stopped): looked for again when it is asked for.
 */
const forget = (found: TFound, name: TBox | string | undefined): void => {
    if (found.ref !== null && found.ref !== name) {
        found.ref = null;
        found.box = null;
        found.wait = 0;
    } else if (found.box !== null && gone(found.box)) {
        found.box = null;
    }
};

const placeOnce = (pass: TPass, follower: TFollower): void => {
    if (follower.placedIn === passNow) return;
    const { options } = follower;
    forget(follower.target, options.point === undefined ? options.target : undefined);
    forget(follower.arrow, options.arrow);
    forget(follower.from, options.distanceFrom);
    // An arrow the options no longer name is given back now, hidden or not, placed or not.
    const arrow = options.arrow;
    if (follower.arrowBox !== null && (gone(follower.arrowBox) || (typeof arrow === 'string' && arrow !== '' ? follower.arrow.ref === null : arrow !== follower.arrowBox))) letArrowGo(follower);
    // First, so two that follow each other do not go round for ever.
    follower.placedIn = passNow;
    const scene = rootOf(follower.box);
    if (!follower.box.destroyed && pass.scenes.includes(scene)) stepOne(pass, follower, scene);
};

/** Places before another the one a box it asks about is in, which is where it is this frame only then. */
const placeHolderOf = (pass: TPass, box: TBox | null | undefined): void => {
    for (let at = box ?? null; at !== null; at = at.parent) {
        const holder = followerOfBox.get(at);
        if (holder === undefined) continue;
        if (followersOf.get(pass.store)?.get(at) === holder) placeOnce(pass, holder);
        return;
    }
};

/**
 * Works out where one is this frame, from the camera and from where what it follows is now.
 */
const stepOne = (pass: TPass, follower: TFollower, scene: TBox): void => {
    const { store, screen, whole, editing } = pass;
    const { box, options, frame } = follower;
    const ui = keptOf(box);
    follower.sight = null;
    follower.over = null;
    if (ui === null) {
        warnOnce(follower, 'ui', 'follows something and has no ui: give it useUi() (a ui component).');
        return;
    }
    if (follower.within) {
        warnOnce(follower, 'root', 'is inside another UI, which says where it goes: only the first box of a UI follows something.');
        // The UI it is in says where it goes, through which camera, and whether it is seen.
        letArrowGo(follower);
        ui.follow = null;
        ui.away = false;
        follower.shown = false;
        return;
    }
    ui.follow = frame;
    const anchorX = options.anchor?.x ?? 0.5;
    const anchorY = options.anchor?.y ?? 1;

    const { point } = options;
    let target: TBox | null = null;
    let where = scene;
    if (point === undefined) {
        const given = boxOf(box, options.target, follower.target);
        target = given === undefined ? box.parent : given;
        if (target === null) {
            if (typeof options.target === 'string' && options.target !== '') {
                warnOnce(follower, `target ${String(follower.target.ref)}`, `follows '${String(follower.target.ref)}' and there is no box with that id or name: it is not shown until there is.`);
            }
            hide(follower, ui);
            return;
        }
        placeHolderOf(pass, target);
        follower.over = target;
        // In another scene (a level's enemy, from the scene of the HUD) it is seen through that one's
        // cameras, and not while that one waits to be shown.
        where = rootOf(target);
        if (target === box || !inSight(target) || (where !== scene && (where.held || !pass.scenes.includes(where)))) {
            hide(follower, ui);
            return;
        }
    }
    if (inPicture(box) || (target !== null && inPicture(target))) {
        warnOnce(follower, 'picture', 'or what it follows is inside a picture (createSpriteTexture), where nothing is pinned to the screen: it is not shown.');
        hide(follower, ui);
        return;
    }

    // Before anything below is worked out: placing another writes over what they share.
    const measure = boxOf(box, options.distanceFrom, follower.from);
    placeHolderOf(pass, measure);
    notePlacedFor(scene, store.get('viewport').camera3d ?? scene.camera3d, store.get('viewport').camera2d ?? scene.camera2d);
    if (seen.scene !== where) seeThrough(store, where);
    if (point !== undefined) {
        spot.pinned = false;
        spot.deep = seen.camera3d !== null && !flat3d(seen.camera3d) && (point.z !== undefined || scene.camera2d === null);
        spot.px = point.x;
        spot.py = point.y + (spot.deep ? 1 : -1) * (options.above ?? 0);
        spot.pz = point.z ?? 0;
    } else {
        spotOf(where, target!, options.at ?? 'top', options.above ?? 0, store.get('config').pixelSnap);
    }

    // Where it is on the screen, and which way from its middle, also for what is behind the camera.
    let x = spot.px;
    let y = spot.py;
    let behind = false;
    let depth = 0;
    let eye = 0;
    let wayX = 0;
    let wayY = 0;
    const perspective = spot.deep && seen.camera3d!.projection === 'perspective';
    if (spot.deep) {
        const m = seen.space.viewProjection;
        const cx = m[0]! * spot.px + m[4]! * spot.py + m[8]! * spot.pz + m[12]!;
        const cy = m[1]! * spot.px + m[5]! * spot.py + m[9]! * spot.pz + m[13]!;
        const cz = m[2]! * spot.px + m[6]! * spot.py + m[10]! * spot.pz + m[14]!;
        const cw = m[3]! * spot.px + m[7]! * spot.py + m[11]! * spot.pz + m[15]!;
        behind = perspective ? cw <= 1e-6 : cz < 0;
        // What is behind is on the side it would be turned to: the same numbers, not divided.
        wayX = cx * seen.width;
        wayY = -cy * seen.height;
        const w = perspective && !behind ? cw : 1;
        x = (cx / w + 1) / 2 * seen.width;
        y = (1 - cy / w) / 2 * seen.height;
        eye = Math.hypot(spot.px - seen.space.x, spot.py - seen.space.y, spot.pz - seen.space.z);
        depth = perspective ? cw : cz;
    } else if (!spot.pinned) {
        const on = applyView2d(seen.camera2d, { x: spot.px, y: spot.py });
        x = on.x;
        y = on.y;
        const middle = unapplyView2d(seen.camera2d, { x: seen.width / 2, y: seen.height / 2 });
        eye = Math.hypot(spot.px - middle.x, spot.py - middle.y);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
        hide(follower, ui);
        return;
    }
    const seenX = x;
    const seenY = y;
    // A tool draws what is pinned through a camera of its own: back through it, so it is over the model
    // where the tool shows it.
    if (seen.screen2d !== null && !spot.pinned) {
        const on = unapplyView2d(seen.screen2d, { x, y });
        x = on.x;
        y = on.y;
    }

    // How far it is, from the camera or from who is asked about.
    let distance = eye;
    if (measure !== undefined) {
        if (measure === null) {
            distance = Infinity;
        } else if (spot.deep) {
            const at = worldPlacement3dOf(measure).position;
            const own = target === null ? null : worldPlacement3dOf(target).position;
            distance = Math.hypot((own?.x ?? spot.px) - at.x, (own?.y ?? spot.py) - at.y, (own?.z ?? spot.pz) - at.z);
        } else {
            const at = worldPlacementOf(measure);
            const own = target === null ? null : worldPlacementOf(target);
            distance = Math.hypot((own?.x ?? spot.px) - at.x, (own?.y ?? spot.py) - at.y);
        }
    }
    follower.distance = distance;

    const size = options.scaleWithDistance;
    let scale = 1;
    if (size !== undefined && perspective && size.from > 0) {
        scale = Math.max(size.min ?? 0.5, Math.min(size.max ?? 1, eye > 0 ? size.from / eye : Infinity));
        if (!Number.isFinite(scale)) scale = 1;
    }

    let opacity = 1;
    const { maxDistance } = options;
    if (maxDistance !== undefined && !editing) {
        if (!(distance < maxDistance)) {
            follower.offScreen = behind || x < 0 || y < 0 || x > screen.width || y > screen.height;
            hide(follower, ui);
            return;
        }
        const fadeFrom = Math.min(options.fadeFrom ?? maxDistance * 0.8, maxDistance);
        if (distance > fadeFrom) opacity = (maxDistance - distance) / (maxDistance - fadeFrom);
    }

    const off = behind || x < 0 || y < 0 || x > screen.width || y > screen.height;
    follower.offScreen = off;
    const stays = options.edge === 'stay' && !editing;
    if (behind && !stays) {
        hide(follower, ui);
        return;
    }
    let turn = 0;
    if (stays) {
        // Where its point can be for all of it to be inside the edges, clear of the notch.
        const safe = safeInsetsOf(store);
        const margin = options.edgeMargin ?? 8;
        reachOf(store, box, ui, frame, scale, anchorX, anchorY);
        let left = safe.left + margin + reach.left;
        let right = screen.width - safe.right - margin - reach.right;
        let top = safe.top + margin + reach.top;
        let bottom = screen.height - safe.bottom - margin - reach.bottom;
        if (left > right) left = right = (left + right) / 2;
        if (top > bottom) top = bottom = (top + bottom) / 2;
        if (!behind) {
            wayX = x - screen.width / 2;
            wayY = y - screen.height / 2;
        } else if (wayX === 0 && wayY === 0) {
            // Right behind: below, where turning round starts.
            wayY = 1;
        }
        turn = Math.atan2(wayY, wayX);
        if (behind || x < left || x > right || y < top || y > bottom) {
            // From the middle of where it can be, the way it is, to the first edge it meets.
            const midX = (left + right) / 2;
            const midY = (top + bottom) / 2;
            let goX = wayX;
            let goY = wayY;
            if (!behind) {
                goX = x - midX;
                goY = y - midY;
            }
            const along = Math.min(
                goX > 0 ? (right - midX) / goX : goX < 0 ? (left - midX) / goX : Infinity,
                goY > 0 ? (bottom - midY) / goY : goY < 0 ? (top - midY) / goY : Infinity,
            );
            if (Number.isFinite(along)) {
                x = midX + goX * along;
                y = midY + goY * along;
            }
        }
    }

    // Its arrow, only while there is something to point at.
    const arrow = boxOf(box, options.arrow, follower.arrow) ?? null;
    if (arrow !== follower.arrowBox) {
        letArrowGo(follower);
        follower.arrowBox = arrow;
    }
    if (arrow !== null) {
        const own = keptOf(arrow);
        if (own === null) {
            warnOnce(follower, 'arrow', `points with '${arrow.name}', which has no ui: give it useUi() (a ui component).`);
        } else {
            own.away = !editing && !(stays && off);
            own.turn = own.away || editing ? 0 : turn;
        }
    }

    // Behind a wall, for one that asks: what it was found to be the last time it was looked at.
    if (options.hideBehindWalls === true && spot.deep && !off && !editing) {
        follower.sight = {
            scene: where, camera: seen.camera3d!, width: seen.width, height: seen.height, x: seenX, y: seenY, px: spot.px, py: spot.py, pz: spot.pz, own: target,
        };
    } else {
        follower.walled = null;
        follower.seen = 1;
    }

    // Its corner, the point it is held by on the point it goes to, whatever its size came out.
    const cornerX = x - (ui.x + anchorX * ui.width) * scale;
    const cornerY = y - (ui.y + anchorY * ui.height) * scale;
    frame.x = whole ? Math.round(cornerX) : cornerX;
    frame.y = whole ? Math.round(cornerY) : cornerY;
    frame.scale = scale;
    frame.opacity = opacity;
    frame.depth = depth;
    // Wholly off the screen it is out of sight, and a button in it lets the focus go. Looked at with
    // care only when it can be: its plain rectangle is off, or something moves it from there or cuts it.
    const left = x - anchorX * ui.width * scale;
    const top = y - anchorY * ui.height * scale;
    const masked = box.mask !== null && !isUiClipMask(box, box.mask);
    const plain = !masked && box.transform === null && left < screen.width && top < screen.height && left + ui.width * scale > 0 && top + ui.height * scale > 0;
    if (!editing && (!plain || uiPresentOf(box) !== null) && outOfSight(box, { within: { left: 0, top: 0, right: screen.width, bottom: screen.height }, holes: [] })) {
        hide(follower, ui);
        return;
    }
    ui.away = false;
    follower.shown = true;
};

/** Whether a model is between the camera and what is followed, other than what is followed. */
const behindWall = (sight: TSight, tag: string | undefined): boolean => {
    const { scene } = sight;
    const ray = screenToRay(sight.camera, sight.width, sight.height, sight.x, sight.y);
    const { origin, direction } = ray;
    const length = Math.hypot(direction.x, direction.y, direction.z);
    const far = ((sight.px - origin.x) * direction.x + (sight.py - origin.y) * direction.y + (sight.pz - origin.z) * direction.z) / (length || 1);
    // Up to it and a little less, so the floor it stands on does not hide it.
    const reach = far - Math.max(1e-3, far * 0.005);
    if (!(reach > 0)) return false;
    return castRay(ray, scene, { maxDistance: reach }).some((hit) => {
        let wall = tag === undefined;
        for (let at: TBox | null = hit.box; at !== null; at = at.parent) {
            if (at === sight.own && at !== scene) return false;
            if (tag !== undefined && at.tags.includes(tag)) wall = true;
        }
        return wall;
    });
};

/** Looks through walls for those that asked: the ones looked at longest ago, a few a frame. */
const lookThrough = (store: TRuntimeStore, all: readonly TFollower[], delta: number): void => {
    const now = (looks.get(store) ?? 0) + 1;
    looks.set(store, now);
    for (let i = 0; i < LOOKS_A_FRAME; i++) {
        let next: TFollower | null = null;
        for (const follower of all) {
            if (follower.sight === null || follower.lookedAt === now) continue;
            if (next === null || (follower.walled === null && next.walled !== null) || (follower.walled === null) === (next.walled === null) && follower.lookedAt < next.lookedAt) next = follower;
        }
        if (next === null) break;
        const first = next.walled === null;
        next.lookedAt = now;
        next.walled = behindWall(next.sight!, next.options.wallTag);
        // The first look says how it starts: it does not fade from what nobody saw.
        if (first) next.seen = next.walled ? 0 : 1;
    }
    for (const follower of all) {
        if (follower.sight === null) continue;
        follower.sight = null;
        const ui = keptOf(follower.box)!;
        if (follower.walled !== null) {
            const step = delta / WALL_FADE;
            follower.seen = follower.walled ? Math.max(0, follower.seen - step) : Math.min(1, follower.seen + step);
        }
        // Not looked at yet: not shown until it is.
        if (follower.walled === null || follower.seen === 0) {
            ui.away = true;
            follower.shown = false;
        } else {
            follower.frame.opacity *= follower.seen;
        }
    }
    // One over another that a wall has just hidden goes with it, and so does one over that one.
    for (let again = true; again;) {
        again = false;
        for (const follower of all) {
            if (!follower.shown || follower.over === null || inSight(follower.over)) continue;
            hide(follower, keptOf(follower.box)!);
            again = true;
        }
    }
};

/**
 * Pins to the screen every UI that follows something, and lets go one that was moved into another UI,
 * which is wherever that one is. Before the layout, which measures each against what holds it.
 *
 * @internal
 */
export const pinUiFollowers = (store: TRuntimeStore): void => {
    const all = followersOf.get(store);
    if (all === undefined) return;
    for (const follower of all.values()) {
        const { box } = follower;
        const within = box.parent !== null && box.parent.ui !== null;
        if (within === follower.within) continue;
        follower.within = within;
        box.screenSpace = within ? follower.wasPinned : true;
    }
};

/**
 * Puts every UI that follows something where it is this frame: after the layout, which says how big
 * it is, and after everything moved, the camera too, so it is never a frame behind.
 *
 * @internal
 */
export const stepUiFollowers = (store: TRuntimeStore, scenes: readonly TBox[], delta: number): void => {
    const all = followersOf.get(store);
    if (all === undefined || all.size === 0) return;
    const screen = anchorScreenOf(store);
    if (screen === null) return;
    const pass: TPass = {
        store, scenes, screen,
        whole: store.get('config').pixelSnap !== 'off',
        editing: store.get('world').buildScripts === 'attach',
    };
    passNow++;
    let walls = false;
    seen.scene = null;
    for (const follower of all.values()) placeOnce(pass, follower);
    for (const follower of all.values()) walls ||= follower.placedIn === passNow && follower.sight !== null;
    seen.scene = null;
    if (walls) lookThrough(store, [...all.values()], delta);
};

const stopFollowing = (store: TRuntimeStore, follower: TFollower): void => {
    if (follower.stopped) return;
    follower.stopped = true;
    followersOf.get(store)?.delete(follower.box);
    if (followerOfBox.get(follower.box) === follower) followerOfBox.delete(follower.box);
    countUiFollowers(-1);
    letArrowGo(follower);
    const ui = keptOf(follower.box);
    if (ui !== null) {
        ui.follow = null;
        ui.away = false;
    }
    follower.box.screenSpace = follower.wasPinned;
    follower.shown = false;
    // Nothing of what it followed is held by its box (a HUD that lives on) or by its handle.
    const at = follower.box.cleanups.indexOf(follower.cleanup);
    if (at >= 0) follower.box.cleanups.splice(at, 1);
    for (const found of [follower.target, follower.arrow, follower.from]) {
        found.ref = null;
        found.box = null;
    }
    follower.options = {};
    follower.arrowBox = null;
    follower.sight = null;
    follower.over = null;
};

/**
 * Makes a box's UI follow something, as a `follow` component does. One per box: another in its place
 * stops the first.
 *
 * @internal
 */
export const attachUiFollow = (store: TRuntimeStore, box: TBox, options: TUiFollowOptions, id: string = nanoId()): TUiFollowHandle => {
    const before = followerOfBox.get(box);
    if (before !== undefined) stopFollowing(store, before);
    const follower: TFollower = {
        id, box, options,
        wasPinned: box.screenSpace,
        frame: { x: 0, y: 0, scale: 1, opacity: 1, depth: 0, order: 0 },
        target: { ref: null, box: null, wait: 0 },
        arrow: { ref: null, box: null, wait: 0 },
        from: { ref: null, box: null, wait: 0 },
        arrowBox: null,
        shown: false,
        offScreen: false,
        distance: 0,
        walled: null,
        lookedAt: 0,
        seen: 1,
        sight: null,
        warned: new Set(),
        stopped: false,
        within: false,
        over: null,
        placedIn: 0,
        cleanup: () => {},
    };
    // Its UI is the screen's, wherever its box is.
    box.screenSpace = true;
    let all = followersOf.get(store);
    if (all === undefined) {
        all = new Map();
        followersOf.set(store, all);
    }
    all.set(box, follower);
    followerOfBox.set(box, follower);
    countUiFollowers(1);
    follower.cleanup = () => stopFollowing(store, follower);
    box.cleanups.push(follower.cleanup);
    return {
        box,
        options,
        get shown() { return follower.shown && inSight(box) && !rootOf(box).held; },
        get offScreen() { return follower.offScreen; },
        get distance() { return follower.distance; },
        stop: () => stopFollowing(store, follower),
    };
};

/**
 * What a box's UI follows, for writing a scene down and for a tool: its component's id and options,
 * and whether the box was pinned to the screen by itself. `null` when it follows nothing.
 *
 * @internal
 */
export const uiFollowOf = (box: TBox): { id: string; options: TUiFollowOptions; wasPinned: boolean } | null => {
    const follower = followerOfBox.get(box);
    return follower === undefined ? null : { id: follower.id, options: follower.options, wasPinned: follower.wasPinned };
};

/**
 * What keeps a box's UI from following what it says, as sentences for an editor to show by the box.
 *
 * @internal
 */
export const uiFollowNoticesOf = (box: TBox): string[] => {
    const follower = followerOfBox.get(box);
    if (follower === undefined) return [];
    const { options } = follower;
    const notices: string[] = [];
    const missing = (given: TBox | string | undefined): string | null =>
        (typeof given === 'string' && given !== '' && findBoxRef(box, given) === null ? given : null);
    if (box.ui === null) notices.push('It follows something and has no UI to put there: give it a ui component.');
    if (box.parent !== null && box.parent.ui !== null) {
        notices.push('It follows something from inside another UI, which says where it goes: only the first box of a UI follows something. Take it out of that UI.');
    }
    const target = options.point === undefined ? missing(options.target) : null;
    if (target !== null) notices.push(`It follows '${target}' and there is no box with that id or name: it is not shown until there is.`);
    const from = missing(options.distanceFrom);
    if (from !== null) notices.push(`Its distance is measured from '${from}' and there is no box with that id or name.`);
    if (options.arrow !== undefined && options.arrow !== '') {
        const arrow = missing(options.arrow);
        if (arrow !== null) notices.push(`It points with '${arrow}' and there is no box with that id or name in it.`);
        if (options.edge !== 'stay') notices.push('Its arrow is shown only at the edge of the screen: set its edge to stay.');
    }
    return notices;
};

/**
 * What a UI follows as a scene document writes it: the boxes it names by their ids.
 *
 * @internal
 */
export const uiFollowToDoc = (options: TUiFollowOptions): Omit<TUiFollowComponent, 'type' | 'id'> => {
    const named = { ...options } as Record<string, unknown>;
    for (const key of ['target', 'arrow', 'distanceFrom'] as const) {
        const given = options[key];
        if (typeof given === 'object') named[key] = given.id;
    }
    return parseUiFollow(named) as Omit<TUiFollowComponent, 'type' | 'id'>;
};

/**
 * Stops a box of a tree that will never run (a scene whose body failed): its cleanups never run.
 *
 * @internal
 */
export const dropUiFollowOf = (store: TRuntimeStore, box: TBox): void => {
    const follower = followerOfBox.get(box);
    if (follower !== undefined) stopFollowing(store, follower);
};

/**
 * Makes this box's UI follow something in the world: a bar over an enemy, a name over a head, a
 * quest marker, the key that opens a door. The box is drawn on the screen, in pixels, over what it
 * follows: as big however far it is, never turned nor stretched by the model it is in.
 *
 * It follows the box it is in unless `target` or `point` say another thing, so an enemy that carries
 * its bar inside has it wherever it goes, every copy its own. Put just before the frame is drawn, once
 * the camera has moved: it is never a frame behind. It is drawn over the world and under the rest of
 * the UI of its scene, the nearest in front. Its buttons work as any other, and lose the focus when
 * it goes out of sight.
 *
 * In 2D too, through the scene's 2D camera. Where more than one camera draws the scene, it follows
 * through the scene's own.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options What it follows and how: change them at any time on the handle's `options`.
 * @returns Whether it is shown, how far it is, and what stops it.
 *
 * @example
 * ```ts
 * import { useProgress, useUi, useUiFollow } from 'nacatamalon/ui';
 *
 * // Made inside the enemy's own body: it follows the enemy.
 * function HealthBar() {
 *     useUi({ width: 40, height: 5 });
 *     useProgress({ value: 80, max: 100 });
 *     useUiFollow({ above: 0.3, maxDistance: 30 });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useUiFollow = (options: TUiFollowOptions = {}): TUiFollowHandle => {
    const box = getActiveBox();
    const store = getActiveGame();
    if (box === null || store === null) {
        throw outsideSceneBody('useUiFollow');
    }
    sceneOnly('useUiFollow');
    return attachUiFollow(store, box, options);
};
