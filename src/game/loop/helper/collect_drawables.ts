import * as mat from '../../../math/mat4';
import { composeTransform2d } from '../../../render/shared/compose_transform_2d';
import { computeModelMatrix } from '../../../render/shared/compute_mvp_3d';
import { placeCollider2d, placeCollider3d } from '../../../gameobjects/particles/collide';
import type { TBox } from '../../../box';
import { anchorShiftOf } from '../../../box/anchor_screen';
import { uiDrawableShift, uiPlace3d } from '../../../ui/ui_place';
import { followFrameOf, uiAway } from '../../../ui/follow/follow_frame';
import type { TFollowFrame } from '../../../ui/follow/follow_frame';
import { uiPresentOf } from '../../../ui/ui_present';
import { uiInkOf } from '../../../ui/theme/style_ui';
import { uiUnderlaysOf } from '../../../ui/ui_underlays';

const NO_EXTRAS: readonly TDrawable[] = [];
import type { TColor } from '../../../color';
import { noteStandIn } from '../../../box/drawable_owner';
import { noteRichShade } from '../../../gameobjects/text/rich/dress_rich_glyph';
import type { TPlacedCollider2d, TPlacedCollider3d, TSceneColliders } from '../../../gameobjects/particles/collide';
import type { TDrawable } from '../../../gameobjects/types';
import type { TTransform2d } from '../../../gameobjects/types/t_transform_2d';
import type { TCamera2d } from '../../../camera';
import { backFromTie, cameraAsDrawn, onPixels, pixelsPerUnit, unturned } from '../../../camera/camera_as_drawn';
import { spareOf } from '../../../camera/spare';
import type { TSight } from '../../../render/shared/sight_2d';
import { pivotPlace } from '../../../render/shared/pivot_place';
import { layoutOfText } from '../../../layout/measure_text';
import { spriteHeight, spriteWidth } from '../../../render/shared/sprite_size';
import { keepTextLayout, noteTextBlock } from '../../../gameobjects/text/expand_text';
import { shapesReach } from '../../../gameobjects/shapes/shapes_reach';
import { drawableKindOf } from '../../../gameobjects/custom/drawable_kinds';
import type { TSprite } from '../../../gameobjects/sprite/types/t_sprite';
import type { TText } from '../../../gameobjects/text/types/t_text';
import type { TNineSlice } from '../../../gameobjects/nine_slice/types/t_nine_slice';
import type { TPixelSnap } from '../../types/t_game_options';
import { shapeRolesOf } from '../../../mask/create_mask';
import { filterLevelFor, maskLevelFor, masksNow, noteShape } from '../../../mask/mask_walk';
import { filtersNow } from '../../../filter/create_filter';
import type { TMask } from '../../../mask/types/t_mask';
import type { TMaskLevel, TMaskWalk } from '../../../mask/mask_walk';
import { pictureBeingDrawn, recordOf, showsPicture, standInFor, viewKeeps, viewWalk } from './view_walk';
import { fontOf } from '../../../gameobjects/text/text_wrap';

/**
 * A placement to put children inside, or `null` for "nothing above has moved anything".
 *
 * Two shapes of the same answer, because the two halves of the engine ask different questions of
 * it: a sprite wants where and how turned, in the plane, and a model wants a matrix, because a turn
 * in three dimensions cannot be said with one angle. Both are worked out for a box that has a
 * placement, which is few boxes, rather than per drawable, which is many.
 */
type TWorld = { flat: TTransform2d; matrix: Float32Array } | null;

/**
 * One placement per level of the tree, kept between frames.
 *
 * The walk is depth first, so only one box per level is ever being looked at, and none of these
 * escapes the walk: what a drawable keeps is its own matrix, written into, never one of these.
 */
const levels: Array<{ flat: TTransform2d; matrix: Float32Array }> = [];

/**
 * Where a box's or a drawable's own placement is built before it is put inside its parent's.
 */
const localScratch = mat.create();

/**
 * The placement a box passes down: its own, put inside whatever its parent passed down.
 *
 * A fresh object per box that has one, which is as often as a box is a place rather than a list.
 * Boxes that only group things pass their parent's straight through and allocate nothing.
 */
const worldOfBox = (parent: TWorld, box: TBox, depth: number): TWorld => {
    // Its transform, with the corner a UI's layout gave it added before it (see `uiPlace3d`).
    const place = box.ui === null ? box.transform : uiPlace3d(box, box.transform);
    if (place === null) {
        return parent;
    }

    // The one kept for this level of the tree. Safe because the walk is depth first and never hands
    // one of these outward: by the time a sibling asks for this level again, everything under the
    // last one has already been placed.
    while (levels.length <= depth) {
        levels.push({ flat: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, matrix: mat.create() });
    }
    const here = levels[depth];

    if (parent === null) {
        computeModelMatrix(place, here.matrix);
        // Copied rather than pointed at. Pointing at the box's own placement would put an object
        // the game owns where this walk writes, and the next box at this level would compose into
        // it: an author's transform silently overwritten by the frame that was reading it.
        here.flat.x = place.x;
        here.flat.y = place.y;
        here.flat.rotation = place.rotation;
        here.flat.scaleX = place.scaleX;
        here.flat.scaleY = place.scaleY;
        return here;
    }

    computeModelMatrix(place, localScratch);
    mat.multiply(parent.matrix, localScratch, here.matrix);
    here.flat = composeTransform2d(parent.flat, place, here.flat);
    return here;
};

/**
 * The frame one drawable of a box in a UI is placed in: the box's, moved to where its rectangle puts
 * that drawable (`uiDrawableShift`), in the box's own space. Good until the next one.
 */
const uiDrawWorld: { flat: TTransform2d; matrix: Float32Array } = { flat: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, matrix: mat.create() };
const uiShiftPlace: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

const uiShiftedWorld = (world: TWorld, dx: number, dy: number): TWorld => {
    uiShiftPlace.x = dx;
    uiShiftPlace.y = dy;
    if (world === null) {
        uiDrawWorld.flat.x = dx;
        uiDrawWorld.flat.y = dy;
        uiDrawWorld.flat.rotation = 0;
        uiDrawWorld.flat.scaleX = 1;
        uiDrawWorld.flat.scaleY = 1;
        mat.identity(uiDrawWorld.matrix);
        uiDrawWorld.matrix[12] = dx;
        uiDrawWorld.matrix[13] = dy;
        return uiDrawWorld;
    }
    composeTransform2d(world.flat, uiShiftPlace, uiDrawWorld.flat);
    const m = world.matrix;
    uiDrawWorld.matrix.set(m);
    // The column a matrix keeps its place in, moved by the shift as the box's own axes carry it.
    uiDrawWorld.matrix[12] = m[0] * dx + m[4] * dy + m[12];
    uiDrawWorld.matrix[13] = m[1] * dx + m[5] * dy + m[13];
    uiDrawWorld.matrix[14] = m[2] * dx + m[6] * dy + m[14];
    return uiDrawWorld;
};

/** The frame a drawable of a box in a UI is placed in: its box's, moved where its rectangle puts it. */
const uiWorldOf = (box: TBox, drawable: TDrawable, world: TWorld): TWorld => {
    const shift = uiDrawableShift(box, drawable);
    return shift === null ? world : uiShiftedWorld(world, shift.x, shift.y);
};

/**
 * The placement a box pinned to the screen passes down once its `anchorTo` has moved it to its point
 * of the screen: the same as before, carried that many screen pixels across and down.
 *
 * Into this level's own placement, which the box's is when it has one. A box with none passes its
 * parent's down, and that one is copied here first: it belongs to a level above, and its siblings
 * still read it.
 */
const anchoredWorld = (world: TWorld, depth: number, dx: number, dy: number): TWorld => {
    while (levels.length <= depth) {
        levels.push({ flat: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, matrix: mat.create() });
    }
    const here = levels[depth];
    if (world !== here) {
        if (world === null) {
            here.flat.x = 0;
            here.flat.y = 0;
            here.flat.rotation = 0;
            here.flat.scaleX = 1;
            here.flat.scaleY = 1;
            mat.identity(here.matrix);
        } else {
            here.flat.x = world.flat.x;
            here.flat.y = world.flat.y;
            here.flat.rotation = world.flat.rotation;
            here.flat.scaleX = world.flat.scaleX;
            here.flat.scaleY = world.flat.scaleY;
            here.matrix.set(world.matrix);
        }
    }
    // Across and down the screen, before anything else: the column a matrix keeps its place in.
    here.flat.x += dx;
    here.flat.y += dy;
    here.matrix[12] += dx;
    here.matrix[13] += dy;
    return here;
};

/** Where a UI that follows something is, which is all its box is placed in. Read at once. */
const followWorld: NonNullable<TWorld> = { flat: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, matrix: mat.create() };

const followWorldOf = (follow: TFollowFrame): TWorld => {
    const { x, y, scale } = follow;
    followWorld.flat.x = x;
    followWorld.flat.y = y;
    followWorld.flat.scaleX = scale;
    followWorld.flat.scaleY = scale;
    mat.identity(followWorld.matrix);
    followWorld.matrix[0] = scale;
    followWorld.matrix[5] = scale;
    followWorld.matrix[10] = scale;
    followWorld.matrix[12] = x;
    followWorld.matrix[13] = y;
    return followWorld;
};

/** Where the UIs that follow something are kept while the tree is walked, or `null` to draw them where they are. */
let followersOut: TBox[] | null = null;
/** The one being drawn, which is not kept for later itself. */
let followerWalked: TBox | null = null;

/**
 * Makes the walks from here on keep the UIs that follow something in `into` rather than draw them
 * where the tree has them, or stops. `walked` is the one whose own walk comes next: it is drawn, and
 * another inside it is kept.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteFollowersInto = (into: TBox[] | null, walked: TBox | null = null): void => {
    followersOut = into;
    followerWalked = walked;
};

/**
 * Writes where a drawable ends up. A flat one has the answer taken away again when nothing moves it
 * any more; a model, an emitter in depth or a set of lines always has one, its own placement when
 * nothing above moves it.
 *
 * The answer is kept on the drawable and rewritten in place, so a scene that never moves a box pays
 * one comparison per drawable and a scene that does pays no memory after its first frame.
 */
const placeDrawable = (drawable: TDrawable, world: TWorld): void => {
    // An emitter in depth, a set of lines and a drawing of a plugin's kind are placed like a model:
    // a turn in three dimensions is only a matrix.
    if (drawable.type === 'mesh' || drawable.type === 'particles-3d' || drawable.type === 'lines' || (drawable.type === 'custom' && drawable.space !== '2d')) {
        // Written into the one it already has, which is what the line above this function has
        // always claimed and what it now does: a scene that moves a box used to leave two matrices
        // behind per model per frame, and a collection pause reads as a stutter rather than as
        // slowness.
        const into = drawable.worldMatrix ?? mat.create();
        if (world === null) {
            // Its own placement, and written all the same: a game reads this to know where a model
            // is, and the renderer would work it out from the placement anyway. Nothing above it
            // moves it, so it is never left behind where it used to be.
            computeModelMatrix(drawable.transform, into);
        } else {
            computeModelMatrix(drawable.transform, localScratch);
            mat.multiply(world.matrix, localScratch, into);
        }
        drawable.worldMatrix = into;
        return;
    }

    if (world === null) {
        // Cleared rather than left behind: a box whose placement goes away, or a drawable handed to
        // another box, would otherwise keep being drawn where it used to be.
        if (drawable.worldTransform !== undefined) {
            drawable.worldTransform = undefined;
        }
        return;
    }
    const out = drawable.worldTransform ?? { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
    drawable.worldTransform = composeTransform2d(world.flat, drawable.transform, out);
};

/**
 * Where each collider was placed last frame, written over rather than made again.
 */
/**
 * Where a flat drawable that has no frame of its own above it is drawn, moved by its parallax or put
 * on whole pixels: kept per drawable, so neither allocates anything frame after frame.
 */
const keptPlaces = new WeakMap<object, TTransform2d>();

const keptPlace = (drawable: TDrawable): TTransform2d => {
    let place = keptPlaces.get(drawable);
    if (place === undefined) {
        place = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
        keptPlaces.set(drawable, place);
    }
    return place;
};

const layerShift = { x: 0, y: 0 };

/**
 * How far a layer's parallax moves what is in it, in world units. Read at once: the next call writes
 * over it.
 *
 * @internal
 */
export const parallaxShift = (factor: { x: number; y: number }, camera: TCamera2d, snap: TPixelSnap, screen: { width: number; height: number } | null | undefined): { x: number; y: number } => {
    // On screen the layer is left behind by its share of the camera's travel, and that share is what
    // is put on pixels: once, so it only ever steps one way. Placed against the camera as it is
    // drawn: rounding the layer's offset and the camera each on its own left their difference
    // stepping back and forth, a cloud going a pixel on and one back as the two roundings took turns.
    // On the screen's pixels a far layer at a tenth of the camera moves a screen pixel at a time
    // rather than a whole pixel of the art, which at zoom 3 was a jump of three every forty frames.
    const seen = cameraAsDrawn(camera, snap, screen)!;
    const perUnit = pixelsPerUnit(snap, camera);
    // A camera's `spare` moves the layer as it moves everything laid out on the game's own screen, by
    // all of it; the travel is the camera's `transform`, which is the same on every screen. A layer at
    // 1 is then where anything else is, and one at 0 keeps its place on the game's own screen.
    const shift = spareOf(camera, screen);
    const shareX = shift.x - camera.transform.x * factor.x;
    const shareY = shift.y - camera.transform.y * factor.y;
    layerShift.x = seen.transform.x + (perUnit === 0 ? shareX : onPixels(shareX, perUnit));
    layerShift.y = seen.transform.y + (perUnit === 0 ? shareY : onPixels(shareY, perUnit));
    return layerShift;
};

/**
 * Moves a flat drawable by its parallax: by the part of the camera's travel it does not follow, so on
 * screen it goes by more slowly. Written into where it is drawn and touched, never into its placement.
 *
 * @param snap The game's `pixelSnap`, which decides where the camera is drawn from and the pixels
 * the layer's own travel is put on.
 */
const applyParallax = (drawable: TDrawable, factor: { x: number; y: number }, camera: TCamera2d, snap: TPixelSnap, screen: { width: number; height: number } | null | undefined, prior?: TTransform2d): void => {
    if (drawable.type === 'mesh' || drawable.type === 'particles-3d' || drawable.type === 'lines' || (drawable.type === 'custom' && drawable.space !== '2d') || drawable.type === 'particles') {
        return;
    }
    const base = drawable.worldTransform ?? drawable.transform;
    // A layer loose in the scene has no place of its own drawn each frame: it is given the one kept for
    // it, rather than a new one every frame for the collector to pick up.
    const out = drawable.worldTransform ?? prior ?? keptPlace(drawable);
    const shift = parallaxShift(factor, camera, snap, screen);
    out.x = base.x + shift.x;
    out.y = base.y + shift.y;
    out.rotation = base.rotation;
    out.scaleX = base.scaleX;
    out.scaleY = base.scaleY;
    drawable.worldTransform = out;
};


const MIDDLE = { x: 0.5, y: 0.5 };
const TOP_LEFT = { x: 0, y: 0 };

/** Where the pivot puts a picture, written over picture by picture. */
const pivotScratch: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

/** How far the corner is from the place, written over picture by picture: a frame allocates nothing. */
const offset = { x: 0, y: 0 };

/**
 * How far its top-left corner is drawn from where it is placed, into `offset`, for a picture held by
 * something other than that corner: a sprite or a panel by its middle, a text by the anchor it was
 * given. `false` when it is held by the corner, which is already on pixels with the place.
 */
const cornerOffset = (drawable: TSprite | TText | TNineSlice, base: TTransform2d): boolean => {
    const anchor = drawable.anchor ?? (drawable.type === 'text' ? TOP_LEFT : MIDDLE);
    const held = drawable.pivot ?? anchor;
    if (anchor.x === 0 && anchor.y === 0 && held.x === 0 && held.y === 0) {
        return false;
    }
    let width: number;
    let height: number;
    if (drawable.type === 'sprite') {
        width = spriteWidth(drawable);
        height = spriteHeight(drawable);
    } else if (drawable.type === 'nine-slice') {
        width = drawable.width;
        height = drawable.height;
    } else {
        const layout = layoutOfText(drawable);
        // Drawing it this frame takes this layout rather than working it out again. Not one of a
        // font still on its way: that is measured with the letters the engine carries, and drawn
        // with none.
        if (fontOf(drawable).type === 'font' || fontOf(drawable).meta !== null) {
            keepTextLayout(drawable, layout);
        }
        width = layout.width;
        height = layout.height;
    }
    if (held === anchor) {
        offset.x = anchor.x * width * base.scaleX;
        offset.y = anchor.y * height * base.scaleY;
        return true;
    }
    // Drawn from where its pivot puts it, by the point it is held by.
    const place = pivotPlace(base, drawable, anchor, width, height, pivotScratch);
    offset.x = base.x - (place.x - held.x * width * place.scaleX);
    offset.y = base.y - (place.y - held.y * height * place.scaleY);
    return true;
};

/**
 * Whether a flat drawing of a plugin's kind reaches into `sight`: its kind's box, moved, turned and
 * grown with it, as `stepSceneCustom` places it for the backend.
 */
const customInSight = (drawable: Extract<TDrawable, { type: 'custom' }>, sight: TSight): boolean => {
    const bounds = drawableKindOf(drawable.kind)?.bounds?.(recordOf(drawable)) ?? null;
    if (bounds === null) {
        return true;
    }
    const place = drawable.worldTransform ?? drawable.transform;
    const sx = place.scaleX;
    const sy = place.scaleY;
    const c = place.rotation === 0 ? 1 : Math.cos(place.rotation);
    const s = place.rotation === 0 ? 0 : Math.sin(place.rotation);
    const mx = ((bounds.min.x + bounds.max.x) / 2) * sx;
    const my = ((bounds.min.y + bounds.max.y) / 2) * sy;
    const ex = ((bounds.max.x - bounds.min.x) / 2) * sx;
    const ey = ((bounds.max.y - bounds.min.y) / 2) * sy;
    const cx = place.x + mx * c - my * s;
    const cy = place.y + mx * s + my * c;
    const hx = Math.abs(ex * c) + Math.abs(ey * s);
    const hy = Math.abs(ex * s) + Math.abs(ey * c);
    return cx + hx >= sight.minX && cx - hx <= sight.maxX && cy + hy >= sight.minY && cy - hy <= sight.maxY;
};

/**
 * Whether a rectangle in the space of `place` reaches into `sight`, or within `margin` of it: for one
 * not yet put on pixels, which moves it a little. One with a number that is none is said to: what
 * cannot be judged is kept.
 */
const rectInSight = (place: TTransform2d, x: number, y: number, width: number, height: number, sight: TSight, margin = 0): boolean => {
    const c = place.rotation === 0 ? 1 : Math.cos(place.rotation);
    const s = place.rotation === 0 ? 0 : Math.sin(place.rotation);
    const mx = (x + width / 2) * place.scaleX;
    const my = (y + height / 2) * place.scaleY;
    const ex = (width / 2) * place.scaleX;
    const ey = (height / 2) * place.scaleY;
    const cx = place.x + mx * c - my * s;
    const cy = place.y + mx * s + my * c;
    const hx = Math.abs(ex * c) + Math.abs(ey * s) + margin;
    const hy = Math.abs(ex * s) + Math.abs(ey * c) + margin;
    return !(cx + hx < sight.minX || cx - hx > sight.maxX || cy + hy < sight.minY || cy - hy > sight.maxY);
};

/** Whether a set of shapes reaches into `sight`, as far as its rectangle tells. */
const shapesInSight = (drawable: Extract<TDrawable, { type: 'shapes' }>, sight: TSight, at?: TTransform2d): boolean => {
    const reach = shapesReach(drawable);
    return reach === null || rectInSight(at ?? drawable.worldTransform ?? drawable.transform, reach.x, reach.y, reach.width, reach.height, sight);
};

/**
 * What the walk judges drawables by: what the scene's camera shows and what the screen does. Under a
 * mask, only the part of it the mask lets through, with `whole` what it was before any mask.
 *
 * Under a filter (`filtered`) no mask cuts it and no set of shapes is left out: a filter paints its own
 * region whatever is in it, as long as there is something, and can bring in what is past an edge.
 */
type TSights = {
    readonly scene: TSight;
    readonly pinned: TSight;
    /** How much of the world a pixel of the picture is, through the camera each is drawn by. */
    readonly sceneStep: number;
    readonly pinnedStep: number;
    readonly whole?: TSights;
    readonly filtered?: boolean;
};

/**
 * `sights` with the one of `pinned` or the scene kept to a mask's rectangle, placed as the box is: what
 * a list clips is left out like what is off the screen. Two pixels wider, the game's and the picture's,
 * so what is put on pixels afterwards is never left out by a hair, nor what the mask lets through once
 * its own edges are rounded to the picture's pixels, which from far away are many of the world's. The same `sights` for a mask that is not a
 * plain rectangle (a shape, an inverted one).
 */
const sightsThrough = (sights: TSights, mask: TMask, place: TTransform2d, pinned: boolean, perUnit: number): TSights => {
    const rect = mask.rect;
    if (sights.filtered === true || mask.by !== null || mask.invert || rect === null) {
        return sights;
    }
    const c = Math.cos(place.rotation);
    const s = Math.sin(place.rotation);
    const mx = (rect.x + rect.width / 2) * place.scaleX;
    const my = (rect.y + rect.height / 2) * place.scaleY;
    const ex = (rect.width / 2) * place.scaleX;
    const ey = (rect.height / 2) * place.scaleY;
    const cx = place.x + mx * c - my * s;
    const cy = place.y + mx * s + my * c;
    const margin = Math.max(2, 2 * Math.abs(pinned ? sights.pinnedStep : sights.sceneStep), perUnit > 0 ? 2 / perUnit : 0);
    const hx = Math.abs(ex * c) + Math.abs(ey * s) + margin;
    const hy = Math.abs(ex * s) + Math.abs(ey * c) + margin;
    if (!Number.isFinite(cx + cy + hx + hy)) {
        return sights;
    }
    const from = pinned ? sights.pinned : sights.scene;
    const kept: TSight = {
        minX: Math.max(from.minX, cx - hx),
        minY: Math.max(from.minY, cy - hy),
        maxX: Math.min(from.maxX, cx + hx),
        maxY: Math.min(from.maxY, cy + hy),
    };
    const whole = sights.whole ?? sights;
    const { sceneStep, pinnedStep } = sights;
    return pinned ? { scene: sights.scene, pinned: kept, sceneStep, pinnedStep, whole } : { scene: kept, pinned: sights.pinned, sceneStep, pinnedStep, whole };
};

/**
 * Whether a flat drawable puts anything inside what a camera shows (`sightOf`): its picture where it
 * is drawn, held by its anchor, turned about its pivot and grown, as the renderer and the pointer
 * place it. A flat drawing of a plugin's kind is judged by the box its kind gives (`bounds`), placed
 * as it is drawn; one whose kind gives none is kept. A set of shapes is judged by the rectangle round
 * them (`shapesReach`), and kept when that is not known at a glance. What is none of those is always
 * kept: a map, a polygon, particles and everything in depth are judged elsewhere, or not at all.
 *
 * A text is measured as it is laid out this frame, the layout its drawing takes, and kept within its
 * own height of the camera: a letter can reach a little past the block it is laid out in, the soft
 * edge of a distance-field one most of all.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const inSight = (drawable: TDrawable, sight: TSight, at?: TTransform2d): boolean => {
    if (drawable.type === 'custom') {
        return drawable.space !== '2d' || customInSight(drawable, sight);
    }
    if (drawable.type !== 'sprite' && drawable.type !== 'text' && drawable.type !== 'nine-slice') {
        return drawable.type !== 'shapes' || shapesInSight(drawable, sight, at);
    }
    let width: number;
    let height: number;
    let pad = 0;
    if (drawable.type === 'sprite') {
        width = spriteWidth(drawable);
        height = spriteHeight(drawable);
    } else if (drawable.type === 'nine-slice') {
        width = drawable.width;
        height = drawable.height;
    } else {
        const layout = layoutOfText(drawable);
        if (fontOf(drawable).type === 'font' || fontOf(drawable).meta !== null) {
            keepTextLayout(drawable, layout);
        }
        // Noted here as well as when it is drawn: one left out is never drawn, and its hitbox and
        // the pointer still read how big it is.
        noteTextBlock(drawable, layout);
        width = layout.width;
        height = layout.height;
        pad = height;
    }
    const base = at ?? drawable.worldTransform ?? drawable.transform;
    const anchor = drawable.anchor ?? (drawable.type === 'text' ? TOP_LEFT : MIDDLE);
    const held = drawable.pivot ?? anchor;
    const place = pivotPlace(base, drawable, anchor, width, height, pivotScratch);
    // The picture spans `(0 to 1 - held) * size * scale` from its place, turned with it: its middle,
    // and how far it reaches from there along the world's two axes.
    const sx = width * place.scaleX;
    const sy = height * place.scaleY;
    const c = place.rotation === 0 ? 1 : Math.cos(place.rotation);
    const s = place.rotation === 0 ? 0 : Math.sin(place.rotation);
    const mx = (0.5 - held.x) * sx;
    const my = (0.5 - held.y) * sy;
    const cx = place.x + mx * c - my * s;
    const cy = place.y + mx * s + my * c;
    const hx = (Math.abs(sx * c) + Math.abs(sy * s)) / 2 + pad;
    const hy = (Math.abs(sx * s) + Math.abs(sy * c)) / 2 + pad;
    return cx + hx >= sight.minX && cx - hx <= sight.maxX && cy + hy >= sight.minY && cy - hy <= sight.maxY;
};

/**
 * Puts a flat drawable on pixels where it is drawn: the game's `pixelSnap`, through `pixelsPerUnit`.
 * Where it is stays as it was, fractions and all, so it moves as fast as it says; only the picture
 * lands on the grid. With the camera on the same pixels, something it follows stays on the same
 * pixel of the screen.
 *
 * An edge that the place leaves exactly between two pixels goes back to the one before: a sprite 5
 * wide held by its middle on a whole pixel has its edges on halves, and is drawn half a pixel back.
 * Turned, its edges are on no grid, and only its place is rounded.
 */
const snapToPixels = (drawable: TDrawable, perUnit: number, prior?: TTransform2d): void => {
    if (drawable.type !== 'sprite' && drawable.type !== 'text' && drawable.type !== 'nine-slice' && drawable.type !== 'tilemap' && drawable.type !== 'polygon' && drawable.type !== 'shapes') {
        return;
    }
    const base = drawable.worldTransform ?? drawable.transform;
    const out = drawable.worldTransform ?? prior ?? keptPlace(drawable);
    const byCorner = (drawable.type === 'sprite' || drawable.type === 'text' || drawable.type === 'nine-slice')
        && unturned(base.rotation) && cornerOffset(drawable, base);
    const x = onPixels(base.x, perUnit);
    const y = onPixels(base.y, perUnit);
    out.x = byCorner ? x - backFromTie(x - offset.x, perUnit) : x;
    out.y = byCorner ? y - backFromTie(y - offset.y, perUnit) : y;
    out.rotation = base.rotation;
    out.scaleX = base.scaleX;
    out.scaleY = base.scaleY;
    drawable.worldTransform = out;
};

/**
 * Where a drawing is looked at before a view copies it, and the view's sight a little wider.
 */
const lookPlace: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const lookSight: TSight = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

/**
 * Whether a sprite or a panel a view walks past is wholly outside its sight, asked before the view
 * copies it (`standInFor`). A view keeps a copy of each drawing it places and refreshes it every
 * frame; one of a big world would refresh a copy of everything in it to draw the few it sees.
 *
 * The drawing is placed as the walk will place it, into a place of its own: the drawing itself is
 * only read. Asked only of what has no parallax, and with the sight two pixels wider, so the pixels
 * the walk puts it on afterwards can never bring into sight one judged out here. Whatever it keeps
 * is judged again, as always, once it is placed.
 */
const outOfView = (record: TDrawable, world: TWorld, sight: TSight, perUnit: number): boolean => {
    if (record.type !== 'sprite' && record.type !== 'nine-slice') {
        return false;
    }
    // Two pixels: putting it on pixels moves it by less than one, and the rest is room for rounding.
    const margin = perUnit > 0 ? 2 / perUnit : 0;
    lookSight.minX = sight.minX - margin;
    lookSight.minY = sight.minY - margin;
    lookSight.maxX = sight.maxX + margin;
    lookSight.maxY = sight.maxY + margin;
    if (world === null) {
        return !inSight(record, lookSight, record.transform);
    }
    return !inSight(record, lookSight, composeTransform2d(world.flat, record.transform, lookPlace));
};

/**
 * What multiplies the colour of everything under a box in a UI with an `opacity` or a `tint`, one per
 * level of the tree as the placements are: the walk is depth first.
 */
const tones: TColor[] = [];

/** The colour a box and what is under it are multiplied by: its parent's and its own together. */
const toneOf = (above: TColor | null, box: TBox, depth: number): TColor | null => {
    const own = box.ui === null ? null : uiPresentOf(box)?.shade ?? null;
    if (own === null) {
        return above;
    }
    if (above === null) {
        return own;
    }
    while (tones.length <= depth) {
        tones.push({ r: 1, g: 1, b: 1, a: 1 });
    }
    const here = tones[depth];
    here.r = above.r * own.r;
    here.g = above.g * own.g;
    here.b = above.b * own.b;
    here.a = above.a * own.a;
    return here;
};

/** The tone of the texts of a box: its tone with its texts' colour, one per level of the tree. */
const inks: TColor[] = [];

const inkedTone = (tone: TColor | null, ink: TColor, depth: number): TColor => {
    if (tone === null) return ink;
    while (inks.length <= depth) {
        inks.push({ r: 1, g: 1, b: 1, a: 1 });
    }
    const here = inks[depth];
    here.r = tone.r * ink.r;
    here.g = tone.g * ink.g;
    here.b = tone.b * ink.b;
    here.a = tone.a * ink.a;
    return here;
};

/** What can be drawn as a copy with another colour: what has a `tint` and keeps nothing it runs. */
const TONED: ReadonlySet<string> = new Set(['sprite', 'text', 'nine-slice', 'tilemap', 'polygon', 'shapes']);

/** The copy each drawing is drawn as under a tone, with a tint of its own, kept between frames. */
const toned = new WeakMap<object, { copy: TDrawable; tint: TColor }>();

/**
 * `drawable` with its tint multiplied by `tone`: a copy, refreshed each frame, so the drawing itself
 * keeps the tint its game gave it. A copy as a view's is (`standInFor`): it belongs where the drawing
 * does.
 */
const tonedCopy = (drawable: TDrawable, tone: TColor): TDrawable => {
    let kept = toned.get(drawable);
    if (kept === undefined) {
        kept = { copy: {} as TDrawable, tint: { r: 1, g: 1, b: 1, a: 1 } };
        toned.set(drawable, kept);
        noteStandIn(kept.copy, recordOf(drawable));
    }
    const copy = kept.copy as Record<string, unknown>;
    for (const key in copy) {
        if (!(key in drawable)) {
            delete copy[key];
        }
    }
    Object.assign(copy, drawable);
    const tint = (drawable as { tint: TColor }).tint;
    kept.tint.r = tint.r * tone.r;
    kept.tint.g = tint.g * tone.g;
    kept.tint.b = tint.b * tone.b;
    kept.tint.a = tint.a * tone.a;
    copy.tint = kept.tint;
    return kept.copy;
};

/** `drawable` as it is drawn under a tone: a copy, or itself when its kind has no tint. */
const tonedIn = (drawable: TDrawable, tone: TColor): TDrawable => (TONED.has(drawable.type) ? tonedCopy(drawable, tone) : drawable);

/**
 * What the engine draws behind what a box with a UI holds. Its background fills its rectangle and no
 * more: out of `sight` it is not made ready. `null` is a box judged by nothing.
 */
const underlaysInSight = (box: TBox, world: TWorld, sight: TSight | null, perUnit: number): readonly TDrawable[] =>
    uiUnderlaysOf(box, sight === null || rectInSight(world?.flat ?? NOWHERE_FLAT, 0, 0, box.ui!.width, box.ui!.height, sight, perUnit > 0 ? 2 / perUnit : 0));

const placedFlat = new WeakMap<object, TPlacedCollider2d>();
const placedDeep = new WeakMap<object, TPlacedCollider3d>();

/**
 * What a box with no placement anywhere above it is placed by: nothing moved, turned or stretched.
 */
const NOWHERE_FLAT = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
const NOWHERE_DEEP = mat.create();

/**
 * Notes where this box's particle collider is this frame, from the placement the walk has just
 * worked out for the box. Here and not in a second walk, because this is the one place that already
 * knows it.
 */
const placeCollider = (box: TBox, world: TWorld, colliders: TSceneColliders): void => {
    const collider = box.particleCollider;
    if (collider === null) {
        return;
    }
    if (collider.type === 'particle-collider-2d') {
        const placed = placeCollider2d(collider, world?.flat ?? NOWHERE_FLAT, placedFlat.get(collider));
        placedFlat.set(collider, placed);
        colliders.flat.push(placed);
    } else {
        const placed = placeCollider3d(collider, world?.matrix ?? NOWHERE_DEEP, placedDeep.get(collider));
        placedDeep.set(collider, placed);
        colliders.deep.push(placed);
    }
};

/**
 * Where the walk notes, alongside what it collects, whether each one is pinned to the screen, or
 * `null` when nobody asked: a scene whose world is seen only through views (`useWorldOffScreen`)
 * keeps on the screen only what is pinned.
 */
let pinnedOut: boolean[] | null = null;

/**
 * Asks the next walks to note what is pinned into `into`, or stops asking with `null`.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const notePinnedInto = (into: boolean[] | null): void => {
    pinnedOut = into;
};

/**
 * Where the walk notes, alongside what it collects, the box each one is found on, or `null` when
 * nobody asked. The box it is drawn from here, which is not always the one it was made on: a map
 * from a file is laid wherever it is asked for, and one cached map can be laid in two places at once.
 */
let boxesOut: TBox[] | null = null;

/**
 * Asks the next walks to note the box each drawing is found on into `into`, or stops asking with
 * `null`.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteBoxesInto = (into: TBox[] | null): void => {
    boxesOut = into;
};

/**
 * @param cameraIndex Filled alongside `out`, one entry per drawable: which camera draws it, `-1`
 * for screen pixels.
 * @param sceneCamera The index of the scene's camera, or `-1` if the scene has none.
 * @param onScreen Whether a box above this one asked for screen space. Inherited: once a HUD is
 * marked, nothing under it can end up back in the world.
 * @param parent Where everything above this box has put it, or `null` if nothing above it has a
 * placement of its own.
 * @param colliders Where to note each particle collider found on the way, or `null` to skip them.
 * @param pictures Where to note each box below this one that is drawn into a picture, or `null` to
 * skip them. The walk stops at such a box: what is under it belongs to the picture, not to this view.
 * @param screenCamera The index of the camera what is pinned to the screen is drawn through, or `-1`
 * for screen pixels, which is what a game always has (see `TRuntimeState.viewport.screen2d`).
 * @param masks Where to note each drawable's innermost mask and each mask's shape, or `null` when no
 * object anywhere is masked, which is most games: they pay nothing for masks.
 * @param level The innermost mask of the boxes above this one, or `null`.
 * @param shapeOf The masks a box above this one is the shape of, or `null`. What a shape draws is
 * noted as the shape, and drawn only when one of them says `showShape`.
 * @param unlitCamera The camera a box left out of the 2D lights (`useUnlit2d`) is drawn through: the
 * scene's own, without its lights. `null` when the scene is not lit, and the box is drawn as any other.
 *
 * Hidden boxes and hidden drawables are left out here, so nothing further down the frame has to ask
 * again: what comes out is what is drawn. Each drawable is also placed as it is collected, since
 * this walk is the only place that still knows the tree.
 */
export const collectDrawables = (
    box: TBox,
    out: TDrawable[],
    cameraIndex: number[],
    sceneCamera: number,
    onScreen = false,
    parent: TWorld = null,
    depth = 0,
    colliders: TSceneColliders | null = null,
    pictures: TBox[] | null = null,
    screenCamera = -1,
    camera: TCamera2d | null = null,
    inherited: { x: number; y: number } | null = null,
    snap: TPixelSnap = 'off',
    masks: TMaskWalk | null = null,
    level: TMaskLevel | null = null,
    shapeOf: readonly TMask[] | null = null,
    sights: TSights | null = null,
    unlitCamera: number | null = null,
    // The size the pass draws into, for a camera's `spare`: the game's screen when left out, none
    // (`null`) in a view's own walk.
    screen: { width: number; height: number } | null | undefined = undefined,
    // What multiplies the colour of everything under the boxes above, from a UI's `opacity` and
    // `tint`, or `null` for nothing.
    shade: TColor | null = null,
    // What multiplies the colour of the texts under the boxes above, from a UI's `color`.
    ink: TColor | null = null,
): void => {
    // Before the check for hidden, because a hidden screen is a screen switched off: its picture is
    // still drawn, with nothing in it. The top of the walk is the picture's own, and is not stopped.
    if (depth > 0 && box.spriteTexture !== null) {
        pictures?.push(box);
        return;
    }

    // A hidden box takes everything beneath it, which is the whole reason visibility is a thing a
    // box has: the walk simply stops here. Resolved on the way down rather than stamped on each
    // drawable because this is the only place that still knows the tree.
    if (!box.visible || (box.ui !== null && uiAway(box))) {
        return;
    }

    const pinned = onScreen || box.screenSpace;
    // A view of the world: what is pinned to the screen is the screen's, and is never in one. Its
    // walk stops here, which takes everything under this box with it.
    const walk = viewWalk();
    if (walk !== null && pinned) {
        return;
    }
    // Left out of the lights: this box and all under it go through the camera that carries none,
    // which is the same camera, so nothing moves.
    if (box.unlit2d && unlitCamera !== null) {
        sceneCamera = unlitCamera;
    }
    const view = pinned ? screenCamera : sceneCamera;
    let world: TWorld;
    const follow = box.ui === null ? null : followFrameOf(box);
    if (follow === null) {
        world = worldOfBox(parent, box, depth);
    } else {
        // Over the world and not where the tree has it: kept for after the walk, the nearest last.
        if (followersOut !== null && box !== followerWalked) {
            followersOut.push(box);
            return;
        }
        world = worldOfBox(followWorldOf(follow), box, depth);
        // Never the one shared by all that follow: another inside it would write over it.
        if (world === followWorld) world = anchoredWorld(world, depth, 0, 0);
    }
    // The top box pinned to the screen counts its placement from its point of the screen, and
    // everything under it follows. Below it the screen is not what holds a box.
    const shift = follow === null ? anchorShiftOf(box, onScreen) : null;
    if (shift !== null) {
        world = anchoredWorld(world, depth, shift.x, shift.y);
    }
    if (colliders !== null) {
        placeCollider(box, world, colliders);
    }
    // A mask on this box keeps everything below it, inside the masks above. Where the box is now is
    // what its rectangle is measured from.
    let here = level;
    let shapes = shapeOf;
    // What is pinned to the screen is drawn at zoom 1, where a pixel of the screen is one of the game.
    const perUnit = pixelsPerUnit(snap, pinned ? null : camera);
    // What this box and those under it are judged by, and whether a filter is above: only a game with
    // masks or filters has either changed, and only it looks.
    let judged = sights;
    let filteredBox = false;
    if (masks !== null) {
        if (masksNow(box.mask)) {
            here = maskLevelFor(masks, box, box.mask, level, view, world?.flat ?? NOWHERE_FLAT);
            if (judged !== null) {
                judged = sightsThrough(judged, box.mask, world?.flat ?? NOWHERE_FLAT, pinned, perUnit);
            }
        }
        // A filter runs inside its own box's mask, so what it draws around the box is kept to it.
        if (filtersNow(box.filter)) {
            here = filterLevelFor(masks, box, box.filter, here, view, world?.flat ?? NOWHERE_FLAT);
            if (judged !== null && judged.filtered !== true) {
                const whole = judged.whole ?? judged;
                judged = { ...whole, filtered: true };
            }
        }
        filteredBox = judged !== null && judged.filtered === true;
        const roles = shapeRolesOf(box);
        if (roles !== undefined) {
            shapes = shapes === null ? roles : [...shapes, ...roles];
        }
    }
    const shown = shapes === null || shapes.some((mask) => mask.showShape);
    const sight = judged === null ? null : pinned ? judged.pinned : judged.scene;
    // What is pinned to the screen does not see the camera, so it has no parallax either.
    const parallax = pinned ? null : box.parallax ?? inherited;
    const into = pictureBeingDrawn();
    const tone = toneOf(shade, box, depth);
    const boxInk = box.ui === null ? ink : uiInkOf(box);
    const textTone = boxInk === null ? tone : inkedTone(tone, boxInk, depth);
    // What the engine draws behind what it holds (its look's background, a control's fill): kept off
    // its drawables.
    const extras = box.ui === null ? NO_EXTRAS
        : underlaysInSight(box, world, filteredBox || shapes !== null || parallax !== null ? null : sight, perUnit);
    const count = box.drawables.length;
    for (let at = -extras.length; at < count; at += 1) {
        const record = at < 0 ? extras[extras.length + at]! : box.drawables[at];
        // A view leaves out what shows its own picture, and does not draw what its filter does not
        // take in; what it keeps whose place hangs on the camera, it draws as a copy of its own (see
        // `standInFor`). What the filter leaves out may still be a mask's shape, which cuts what the
        // view does draw. What a picture's own component makes that shows that picture is left out
        // the same way.
        if ((walk !== null && showsPicture(record, walk.own)) || (into !== null && showsPicture(record, into))) {
            continue;
        }
        const filtered = walk !== null && !viewKeeps(walk, record, box);
        if (filtered && shapes === null) {
            continue;
        }
        // Out of a view's sight before it is copied for the view: see `outOfView`.
        if (walk !== null && sight !== null && shapes === null && ((record as { parallax?: { x: number; y: number } }).parallax ?? parallax) === null && outOfView(record, box.ui === null ? world : uiWorldOf(box, record, world), sight, perUnit)) {
            continue;
        }
        const drawable = walk === null ? record : standInFor(walk, record);
        // Where it was drawn last frame: its own, and what parallax and pixels write into again
        // rather than looking up the place kept for it, which a frame of thousands did one by one.
        const prior = (drawable as { worldTransform?: TTransform2d }).worldTransform;
        if (box.ui === null) {
            placeDrawable(drawable, world);
        } else {
            placeDrawable(drawable, uiWorldOf(box, drawable, world));
        }
        const factor = pinned ? null : (drawable as { parallax?: { x: number; y: number } }).parallax ?? parallax;
        if (factor !== null && camera !== null) {
            // In a view of the world, its own size: a camera's `spare` is the screen's, not the view's.
            applyParallax(drawable, factor, camera, snap, walk !== null ? null : screen, prior);
        }
        if (perUnit > 0) {
            snapToPixels(drawable, perUnit, prior);
        }
        // `undefined` is drawn: a drawable that never mentions it is the ordinary case, and the
        // ordinary case should not have to say anything.
        if (drawable.visible === false) {
            continue;
        }
        // A UI's opacity and tint, on a copy: what is drawn and what a mask's shape lets through alike.
        const by = drawable.type === 'text' ? textTone : tone;
        if (shapes !== null) {
            noteShape(masks!, shapes, by === null ? drawable : tonedIn(drawable, by), view);
            if (!shown || filtered) {
                continue;
            }
        }
        // Wholly outside what its camera shows: nothing after this sorts it, lays it out, counts it or
        // writes it for the card. After the shape is noted, since a mask's shape off the screen still
        // cuts what is on it.
        if (sight !== null && !(filteredBox && drawable.type === 'shapes') && !inSight(drawable, sight)) {
            continue;
        }
        // Under an opacity of none, there is nothing to draw.
        if (by !== null && by.a <= 0) {
            continue;
        }
        // Copied once it is known to be seen: a long list's rows out of sight make none. The same copy
        // the shape was noted with, when it is one too.
        if (by === null) {
            out.push(drawable);
        } else {
            const drawn = tonedIn(drawable, by);
            // The words its marks colour take its box's shade and not the colour its UI gives its texts.
            if ((drawable as { rich?: boolean }).rich === true) noteRichShade(drawn, tone);
            out.push(drawn);
        }
        cameraIndex.push(view);
        masks?.levels.push(here);
        pinnedOut?.push(pinned);
        boxesOut?.push(box);
    }
    for (const child of box.children) {
        collectDrawables(child, out, cameraIndex, sceneCamera, pinned, world, depth + 1, colliders, pictures, screenCamera, camera, parallax, snap, masks, here, shapes, judged, unlitCamera, screen, tone, boxInk);
    }
};
