import { createFrameContext } from '../game/loop/create_frame_context';
import { screenSizeOf } from '../DOM/screen_size';
import { showsPicture } from '../game/loop/helper/view_walk';
import { meetDrawnMeshes, meshCarries, onMetPlane, pictureAt } from './meet_drawn_meshes';
import type { TDrawnMeshHit, TDrawnModels } from './meet_drawn_meshes';
import type { TBox } from '../box';
import type { TDrawable } from '../gameobjects/types';
import type { TRenderPass } from '../render';
import { standingInFor } from '../box/drawable_owner';
import { fillFrameContext, picturesFilled } from '../game/loop/fill_frame_context';
import { spriteSize, unapplyView2d } from '../render/shared';
import { textBlockSize, textOfGlyph } from '../gameobjects/text/expand_text';
import { nineSliceOfPiece } from '../gameobjects/nine_slice/expand_nine_slice';
import type { TFrameContext } from '../render';
import type { TSprite } from '../gameobjects/sprite/types/t_sprite';
import type { TText } from '../gameobjects/text/types/t_text';
import type { TNineSlice } from '../gameobjects/nine_slice/types/t_nine_slice';
import type { TRuntimeStore } from '../store';
import { worldOf } from '../render/shared/world_of';
import { pivotPlace } from '../render/shared/pivot_place';
import { isAway } from '../loaders/texture/is_away';
import { spriteUvWindow } from '../render/shared/sprite_uv';
import { maskedPassOf, shapePixelsOf } from '../mask/masked_pick';
import { isUnpickable } from './unpickable';
import type { TDrawCamera2d } from '../render/interface';
import type { TMask } from '../mask/types/t_mask';
import type { TMaskLevel, TShapeList } from '../mask/mask_walk';
import type { TPolygon } from '../gameobjects/polygon/types/t_polygon';
import type { TShapes } from '../gameobjects/shapes/types/t_shapes';
import { traceShapes } from '../gameobjects/shapes/shapes_state';
import type { TPointerPicture } from './types/t_pointer_picture';
import { shapesOfDrawn } from '../game/loop/helper/step_scene_polygons';

type TQuadTransform = { x: number; y: number; rotation: number; scaleX: number; scaleY: number };

/**
 * Whether a world point falls inside a quad placed the way the shader places one: the transform
 * undone (position, then rotation, then scale), and the anchor put back. The one definition of
 * "inside" for anything the pointer can touch, a sprite or the block of a text.
 */
const isInsideQuad = (transform: TQuadTransform, width: number, height: number, anchor: { x: number; y: number }, x: number, y: number): boolean =>
    quadFraction(transform, width, height, anchor, x, y) !== null;

/**
 * Where across and down a quad a world point falls, 0 to 1 each, or `null` when it is outside.
 */
const quadFraction = (transform: TQuadTransform, width: number, height: number, anchor: { x: number; y: number }, x: number, y: number): { u: number; v: number } | null => {
    const at = quadFractionAnywhere(transform, width, height, anchor, x, y);
    return at !== null && at.u >= 0 && at.u <= 1 && at.v >= 0 && at.v <= 1 ? at : null;
};

/**
 * Where across and down a quad a world point falls, 0 to 1 each inside it and past them outside, or
 * `null` for a quad with no area.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const quadFractionAnywhere = (transform: TQuadTransform, width: number, height: number, anchor: { x: number; y: number }, x: number, y: number): { u: number; v: number } | null => {
    const sizeX = width * transform.scaleX;
    const sizeY = height * transform.scaleY;
    // Something with no area covers nothing, and dividing by it below would say otherwise.
    if (sizeX === 0 || sizeY === 0) {
        return null;
    }

    const dx = x - transform.x;
    const dy = y - transform.y;
    const c = Math.cos(-transform.rotation);
    const s = Math.sin(-transform.rotation);
    const localX = dx * c - dy * s;
    const localY = dx * s + dy * c;

    // The shader places a corner at `(corner + 0.5 - anchor) * size * scale`, so a point is inside
    // when that fraction, anchor added back, lands between 0 and 1. A negative scale flips the sign
    // of the fraction, and the same test still holds.
    return { u: localX / sizeX + anchor.x, v: localY / sizeY + anchor.y };
};

const CENTRE = { x: 0.5, y: 0.5 };
const TOP_LEFT = { x: 0, y: 0 };

/** Where a picture with a pivot is tested from, written over picture by picture. */
const pivoted = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

/**
 * Whether a point is on a picture where it is drawn: turned about its pivot when it has one
 * (`pivotPlace`), as the renderer turns it, so it is touched where it is seen.
 */
const isOnPicture = (
    picture: TSprite | TText | TNineSlice,
    width: number,
    height: number,
    fallback: { x: number; y: number },
    x: number,
    y: number,
): boolean => {
    const anchor = picture.anchor ?? fallback;
    const place = pivotPlace(worldOf(picture), picture, anchor, width, height, pivoted);
    return isInsideQuad(place, width, height, picture.pivot ?? anchor, x, y);
};

/**
 * Every sprite, text, nine-slice and set of shapes under a screen point, the one on top first.
 *
 * Built from the same frame the renderer is handed (`fillFrameContext`), so the order of scenes,
 * the `zIndex` sort and which camera each one is seen through have one definition: the one used to
 * draw. What is picked is what is on screen.
 *
 * A text reaches the renderer as its letters, so a letter found on the way stands for its text: the
 * text's whole block is tested once, the first time one of its letters comes up, and the text is
 * listed in that place. Gaps between letters and spaces count as the text, which is what a menu
 * option needs. A nine-slice is the same: it reaches the renderer as its parts, and is tested once,
 * as the whole rectangle, where its first part comes up.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const pickTargets = (store: TRuntimeStore, screenX: number, screenY: number): Array<TPointerPicture> =>
    pickTargetsAt(store, [{ x: screenX, y: screenY }])[0];

/**
 * `pickTargets` for several screen points at once, from one frame: each finger on the screen asks
 * what is under it every frame, and laying the scene out once per finger would be that many times
 * the work for the same answer.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const pickTargetsAt = (store: TRuntimeStore, points: ReadonlyArray<{ x: number; y: number }>): Array<Array<TPointerPicture>> => {
    if (points.length === 0) {
        return [];
    }
    const ctx: TFrameContext = createFrameContext();
    fillFrameContext(store, ctx, 0, 0, true);

    const screen = shownIn(ctx.passes[ctx.passes.length - 1]!);
    return points.map((point) => hitsIn(screen, point));
};

/** One pass as the pointer reads it: what it draws, through which cameras, and the masks over it. */
type TShown = {
    drawables: NonNullable<TRenderPass['drawables']>;
    cameras: NonNullable<TRenderPass['cameras']>;
    cameraIndex: NonNullable<TRenderPass['cameraIndex']>;
    viewIndex: readonly number[];
    views3d: NonNullable<TRenderPass['views3d']>;
    levels: readonly (TMaskLevel | null)[] | null;
    shapes: ReadonlyMap<TMask, TShapeList> | null;
};

/**
 * A pass as the pointer reads it. The screen's is the last one: pictures drawn inside the game go
 * before it. With masks, what it held before they were worked in: a soft mask's drawables are drawn in
 * a pass of their own, and still have to be touched where they are seen.
 */
const shownIn = (pass: TRenderPass): TShown => {
    const masked = maskedPassOf(pass);
    return {
        drawables: (masked?.drawables ?? pass.drawables ?? []) as TShown['drawables'],
        cameras: pass.cameras ?? [],
        cameraIndex: masked?.cameraIndex ?? pass.cameraIndex ?? [],
        viewIndex: masked?.viewIndex ?? pass.viewIndex ?? [],
        views3d: pass.views3d ?? [],
        levels: masked?.levels ?? null,
        shapes: masked?.shapes ?? null,
    };
};

const hitsIn = (shown: TShown, point: { x: number; y: number }, places?: number[]): Array<TPointerPicture> =>
    hitsAt(shown.drawables, shown.cameras, shown.cameraIndex, point, shown.levels, shown.shapes, places);

/** The models of a pass drawn `width` by `height`, for a ray through `point`. */
const modelsIn = (shown: TShown, width: number, height: number, point: { x: number; y: number }): TDrawnModels => ({
    drawables: shown.drawables,
    viewIndex: shown.viewIndex,
    views3d: shown.views3d,
    width,
    height,
    seen: (index) => {
        const level = shown.levels?.[index] ?? null;
        return level === null || seenThrough(level, point, shown.cameras, shown.shapes!);
    },
});

/**
 * A picture the pointer is on, by the model that shows it (`TSpriteTextureOptions.pointer`).
 *
 * @internal
 */
export type TPictureAim = {
    /** The object the picture is drawn from. */
    box: TBox;
    /** Where on it, in its pixels. */
    x: number;
    y: number;
    /** What the pointer is on in it, the one on top first. */
    hits: Array<TPointerPicture>;
    /** What is drawn over that model where the pointer is, on the screen or the picture it is seen in. */
    over: Array<TPointerPicture>;
    /** The model it was met on, and the triangle: what a drag that leaves it goes on by. */
    met: Pick<TDrawnMeshHit, 'mesh' | 'instance' | 'triangle'>;
    tile: { x: number; y: number };
    /**
     * Of a press held on it: how far where it was last on the model is from where the flat of the triangle
     * it started on says, none on a flat model. Off the model it goes on from there, without a jump.
     */
    slip?: { x: number; y: number };
};

/**
 * What a point of the screen is on: what is drawn flat on the screen, and the pictures shown by the
 * models under it, the outer one first when one is seen inside another.
 *
 * @internal
 */
export type TLook = {
    hits: Array<TPointerPicture>;
    aims: TPictureAim[];
    /** Where a press that started on a picture and left it is now, by the picture's object. */
    held: Map<TBox, { x: number; y: number }>;
};

/** One in another, no deeper: a picture that shows itself through others goes on for ever. */
const MAX_PICTURES_DEEP = 4;

/**
 * What each point is on, pictures on models included, from one frame laid out once. `aim` is where the
 * models are looked for, when it is not the point itself (the middle of the screen, with the mouse
 * captured), and `held` the pictures the press of that point started on. `within` asks of a picture
 * instead of the screen, the points in its pixels: nothing when it is not drawn.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const lookAt = (store: TRuntimeStore, points: ReadonlyArray<{ x: number; y: number; aim?: { x: number; y: number }; held?: readonly TPictureAim[] }>, within: TBox | null = null): TLook[] => {
    if (points.length === 0) return [];
    const ctx: TFrameContext = createFrameContext();
    fillFrameContext(store, ctx, 0, 0, true);
    const pictures = picturesFilled().filter((entry) => entry.record.pointer);
    const from = within === null ? undefined : picturesFilled().find((entry) => entry.box === within);
    if (within !== null && from === undefined) return points.map(() => ({ hits: [], aims: [], held: new Map() }));
    const screen = shownIn(from?.pass ?? ctx.passes[ctx.passes.length - 1]!);
    const { width, height } = from?.record ?? screenSizeOf(store.get('screen').canvas);
    return points.map(({ x, y, aim, held }) => {
        let places: number[] = [];
        const hits = hitsIn(screen, { x, y }, places);
        const aims: TPictureAim[] = [];
        let around = hits;
        let shown = screen;
        let size = { width, height };
        let point = aim ?? { x, y };
        while (pictures.length > 0 && aims.length < MAX_PICTURES_DEEP) {
            const found = aimedIn(shown, size, point, pictures);
            if (found === null || aims.some((one) => one.box === found.box)) break;
            const pass = shownIn(found.pass);
            const over = around.filter((_, i) => places[i]! > found.index);
            places = [];
            around = hitsIn(pass, found, places);
            aims.push({ box: found.box, x: found.x, y: found.y, hits: around, over, met: found.met, tile: found.tile });
            shown = pass;
            size = found.size;
            point = { x: found.x, y: found.y };
        }
        return {
            hits,
            aims,
            held: held === undefined ? new Map() : heldIn(screen, { width, height }, aim ?? { x, y }, held, pictures, aims),
        };
    });
};

type TPressable = { readonly pass: TRenderPass; readonly record: { readonly width: number; readonly height: number; readonly texture: unknown; readonly pointerThrough: string | null; readonly pointerDistance: number | null }; readonly box: TBox };

/** The picture shown by the nearest model under a point, when nothing in front of it covers it. */
const aimedIn = (shown: TShown, size: { width: number; height: number }, point: { x: number; y: number }, pictures: readonly TPressable[]): (Omit<TPictureAim, 'hits' | 'over'> & { index: number; pass: TRenderPass; size: { width: number; height: number } }) | null => {
    // Asked of the models only where one that shows a picture is drawn.
    if (!shown.drawables.some((drawable) => drawable.type === 'mesh' && pictures.some((one) => showsPicture(drawable as unknown as TDrawable, one.record.texture as never)))) return null;
    const met = meetDrawnMeshes(modelsIn(shown, size.width, size.height, point), point.x, point.y);
    // What the pointer went through so far: a picture lets it through what carries its own tag.
    for (let i = 0; i < met.length; i++) {
        const hit = met[i]!;
        const { uv } = hit;
        const picture = uv === null ? undefined : pictures.find((one) => showsPicture(hit.mesh as unknown as TDrawable, one.record.texture as never));
        if (picture === undefined || uv === null) continue;
        const { record } = picture;
        const through = record.pointerThrough;
        if (i > 0 && (through === null || !met.slice(0, i).every((before) => meshCarries(before.mesh, through)))) continue;
        if (record.pointerDistance !== null && hit.distance > record.pointerDistance) continue;
        const { at, tile } = pictureAt(hit.mesh, uv);
        return {
            box: picture.box, x: at.x * record.width, y: at.y * record.height, tile, index: hit.index, pass: picture.pass,
            met: { mesh: hit.mesh, instance: hit.instance, triangle: hit.triangle }, size: { width: record.width, height: record.height },
        };
    }
    return null;
};

/** Where each picture a press started on has the pointer now, on it or as if it went on past it. */
const heldIn = (screen: TShown, size: { width: number; height: number }, point: { x: number; y: number }, held: readonly TPictureAim[], pictures: readonly TPressable[], aims: readonly TPictureAim[]): Map<TBox, { x: number; y: number }> => {
    const out = new Map<TBox, { x: number; y: number }>();
    let shown = screen;
    let from = size;
    let at = point;
    for (const aim of held) {
        const picture = pictures.find((one) => one.box === aim.box);
        const uv = picture === undefined ? null : onMetPlane(modelsIn(shown, from.width, from.height, at), aim.met, at.x, at.y);
        // Where it is in the one inside is asked from where it really is in this one: on the model, or as
        // it is told off it.
        const now = aims.find((one) => one.box === aim.box);
        if (picture === undefined || (uv === null && now === undefined)) break;
        const { record } = picture;
        if (uv !== null) {
            const on = pictureAt(aim.met.mesh, uv, aim.tile).at;
            at = { x: on.x * record.width, y: on.y * record.height };
            out.set(aim.box, at);
            if (aim.slip !== undefined) at = { x: at.x + aim.slip.x, y: at.y + aim.slip.y };
        }
        if (now !== undefined) at = { x: now.x, y: now.y };
        shown = shownIn(picture.pass);
        from = { width: record.width, height: record.height };
    }
    return out;
};

/**
 * Where a screen point falls inside a text's block, in pixels from its top-left corner, the numbers
 * its letters are laid out in: through the camera the text is drawn with, and undone the way it is
 * placed (its pivot, its turn, its size, everything it hangs under). `null` for a text with nothing
 * drawn this frame, nor a block to fall in.
 *
 * The point need not be inside the block: what is in it is for whoever asked to decide.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const textPointAt = (store: TRuntimeStore, text: TText, screen: { x: number; y: number }): { x: number; y: number } | null => {
    const ctx: TFrameContext = createFrameContext();
    fillFrameContext(store, ctx, 0, 0, true);
    const screenPass = ctx.passes[ctx.passes.length - 1];
    const masked = maskedPassOf(screenPass);
    const { cameras = [] } = screenPass;
    const drawables = (masked?.drawables ?? screenPass.drawables ?? []) as NonNullable<TFrameContext['passes'][number]['drawables']>;
    const cameraIndex = masked?.cameraIndex ?? screenPass.cameraIndex ?? [];

    // Its letters are seen through its scene's camera: the first one found says which.
    const first = drawables.findIndex((drawable) => {
        const of = textOfGlyph(drawable);
        // Drawn as a copy (with a UI's colour) or as itself.
        return of !== undefined && (of === text || standingInFor(of) === text);
    });
    if (first === -1) {
        return null;
    }
    const camera = cameraIndex[first] >= 0 ? cameras[cameraIndex[first]] : null;
    const world = unapplyView2d(camera ?? null, screen);

    const { width, height } = textBlockSize(text);
    const anchor = text.anchor ?? TOP_LEFT;
    const place = pivotPlace(worldOf(text), text, anchor, width, height, pivoted);
    const held = text.pivot ?? anchor;
    if (place.scaleX === 0 || place.scaleY === 0) {
        return null;
    }
    // As `quadFraction`, without keeping it inside: turned back, unscaled, the pivot put back.
    const dx = world.x - place.x;
    const dy = world.y - place.y;
    const c = Math.cos(-place.rotation);
    const s = Math.sin(-place.rotation);
    return {
        x: (dx * c - dy * s) / place.scaleX + held.x * width,
        y: (dx * s + dy * c) / place.scaleY + held.y * height,
    };
};

/** How light a colour is, the way the masks' shaders read `'luminance'`. */
const luminance = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Whether a shape's sprite is there at this fraction of it: at least half there in its mask's
 * channel, as the stencil cuts. Its whole rectangle until its picture's pixels have been read.
 */
const spriteCovers = (sprite: TSprite, fraction: { u: number; v: number }, channel: TMask['channel']): boolean => {
    const texture = sprite.texture;
    const read = texture === null ? null : shapePixelsOf(texture);
    const tint = sprite.tint;
    if (read === null) {
        return channel === 'alpha' ? tint.a >= 0.5 : luminance(tint.r, tint.g, tint.b) * tint.a >= 0.5;
    }
    const window = spriteUvWindow(sprite);
    const tu = window.offsetX + fraction.u * window.scaleX;
    const tv = window.offsetY + fraction.v * window.scaleY;
    const x = Math.min(read.width - 1, Math.max(0, Math.floor(tu * read.width)));
    const y = Math.min(read.height - 1, Math.max(0, Math.floor(tv * read.height)));
    const at = (y * read.width + x) * 4;
    const alpha = (read.data[at + 3]! / 255) * tint.a;
    if (channel === 'alpha') {
        return alpha >= 0.5;
    }
    return luminance(read.data[at]! / 255 * tint.r, read.data[at + 1]! / 255 * tint.g, read.data[at + 2]! / 255 * tint.b) * alpha >= 0.5;
};

/**
 * A world point in the space of what is placed at `place`, written into `out`; `false` when `place`
 * is squashed flat on either axis, which draws nothing and so covers nothing, as with a sprite.
 */
const toLocal = (place: TQuadTransform, x: number, y: number, out: { x: number; y: number }): boolean => {
    if (place.scaleX === 0 || place.scaleY === 0) {
        return false;
    }
    const dx = x - place.x;
    const dy = y - place.y;
    const c = Math.cos(-place.rotation);
    const s = Math.sin(-place.rotation);
    out.x = (dx * c - dy * s) / place.scaleX;
    out.y = (dx * s + dy * c) / place.scaleY;
    return true;
};

/** Scratch for `toLocal`, read straight after each call. */
const local = { x: 0, y: 0 };

/** Whether a world point is inside a shape's outline, its corners placed as the shape is. */
const polygonCovers = (polygon: TPolygon, x: number, y: number): boolean => {
    if (!toLocal(worldOf(polygon), x, y, local)) {
        return false;
    }
    const lx = local.x;
    const ly = local.y;
    let inside = false;
    const points = polygon.points;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i]!;
        const b = points[j]!;
        if ((a.y > ly) !== (b.y > ly) && lx < ((b.x - a.x) * (ly - a.y)) / (b.y - a.y) + a.x) {
            inside = !inside;
        }
    }
    return inside;
};

/**
 * Whether a world point is on one of a set of shapes, filled or outlined, as they are drawn. With
 * `bounds`, the rectangle round the triangles drawn this frame, in the set's own space, a point
 * outside it is answered without going through them again.
 */
const shapesCover = (shapes: TShapes, x: number, y: number, bounds?: { x: number; y: number; width: number; height: number }): boolean => {
    if (!toLocal(worldOf(shapes), x, y, local)) {
        return false;
    }
    const lx = local.x;
    const ly = local.y;
    if (bounds !== undefined && !(lx >= bounds.x && lx <= bounds.x + bounds.width && ly >= bounds.y && ly <= bounds.y + bounds.height)) {
        return false;
    }
    let on = false;
    traceShapes(shapes, () => {}, (ax, ay, bx, by, cx, cy) => {
        if (on) {
            return;
        }
        // One with no area covers nothing, and one with a corner nowhere is not drawn: neither is
        // touched. Written so a NaN fails every test.
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        // Against its own size, so a shape drawn small and scaled up is still touched.
        const size = (bx - ax) * (bx - ax) + (by - ay) * (by - ay) + (cx - ax) * (cx - ax) + (cy - ay) * (cy - ay);
        if (!(Math.abs(area) > size * 1e-10)) {
            return;
        }
        const d1 = (bx - ax) * (ly - ay) - (by - ay) * (lx - ax);
        const d2 = (cx - bx) * (ly - by) - (cy - by) * (lx - bx);
        const d3 = (ax - cx) * (ly - cy) - (ay - cy) * (lx - cx);
        on = (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
    });
    return on;
};

/**
 * Whether one of a shape's drawables is at a screen point. A map counts wherever it is, since it
 * covers the level it is the map of.
 */
const shapeCovers = (drawable: TShapeList['drawables'][number], camera: TDrawCamera2d | null, screen: { x: number; y: number }, channel: TMask['channel']): boolean => {
    const world = unapplyView2d(camera, screen);
    switch (drawable.type) {
        case 'sprite': {
            const { width, height } = spriteSize(drawable);
            const anchor = drawable.anchor ?? CENTRE;
            const place = pivotPlace(worldOf(drawable), drawable, anchor, width, height, pivoted);
            const fraction = quadFraction(place, width, height, drawable.pivot ?? anchor, world.x, world.y);
            return fraction !== null && spriteCovers(drawable, fraction, channel);
        }
        case 'text': {
            const { width, height } = textBlockSize(drawable);
            return isOnPicture(drawable, width, height, TOP_LEFT, world.x, world.y);
        }
        case 'nine-slice':
            return isOnPicture(drawable, drawable.width, drawable.height, CENTRE, world.x, world.y);
        case 'polygon':
            return polygonCovers(drawable, world.x, world.y);
        case 'shapes':
            return shapesCover(drawable, world.x, world.y);
        case 'tilemap':
            return true;
        default:
            return false;
    }
};

/**
 * Whether a screen point is seen through every mask a drawable is inside: in each rectangle and
 * shape, or out of each inverted one. A soft mask is seen where it is at least half there.
 */
const seenThrough = (
    level: TMaskLevel | null,
    screen: { x: number; y: number },
    cameras: readonly TDrawCamera2d[],
    shapes: ReadonlyMap<TMask, TShapeList>,
): boolean => {
    for (let at = level; at !== null; at = at.parent) {
        const { mask } = at;
        // A filter changes how things look, not where they are: it is touched as it is.
        if (mask === null) {
            continue;
        }
        let inside = false;
        if (mask.by === null) {
            const rect = mask.rect!;
            const world = unapplyView2d(at.camera >= 0 ? cameras[at.camera] ?? null : null, screen);
            inside = toLocal(at.place, world.x, world.y, local)
                && local.x >= rect.x && local.x <= rect.x + rect.width && local.y >= rect.y && local.y <= rect.y + rect.height;
        } else {
            const shape = shapes.get(mask);
            if (shape !== undefined) {
                for (let k = 0; k < shape.drawables.length && !inside; k++) {
                    const camera = shape.cameraIndex[k] ?? -1;
                    inside = shapeCovers(shape.drawables[k]!, camera >= 0 ? cameras[camera] ?? null : null, screen, mask.channel);
                }
            }
        }
        if (inside === mask.invert) {
            return false;
        }
    }
    return true;
};

/**
 * What one screen point falls on, from a frame already laid out.
 */
const hitsAt = (
    drawables: NonNullable<TFrameContext['passes'][number]['drawables']>,
    cameras: NonNullable<TFrameContext['passes'][number]['cameras']>,
    cameraIndex: NonNullable<TFrameContext['passes'][number]['cameraIndex']>,
    screen: { x: number; y: number },
    levels: readonly (TMaskLevel | null)[] | null = null,
    shapes: ReadonlyMap<TMask, TShapeList> | null = null,
    /** Where each hit was found among the drawables, in the order of the hits, when asked for. */
    places?: number[],
): Array<TPointerPicture> => {
    const hits: Array<TPointerPicture> = [];
    const tested = new Set<TText | TNineSlice>();
    // What is drawn as a copy (with a UI's colour, or by a view) is touched as the drawing itself: the
    // one its listeners are kept by. Measured as the copy, which is placed where it is.
    const original = <T extends object>(drawn: T): T => (standingInFor(drawn) as T | undefined) ?? drawn;

    // Back to front: what was painted last is on top.
    for (let i = drawables.length - 1; i >= 0; i--) {
        // The engine's own (a focus frame): the pointer goes through it, drawn as itself or as the
        // pieces of a set of shapes.
        const drawn = drawables[i]!;
        if (isUnpickable(original(drawn)) || isUnpickable(original(shapesOfDrawn(drawn) ?? drawn))) {
            continue;
        }
        // What a mask keeps out is not drawn there, so it is not touched there either.
        const level = levels?.[i] ?? null;
        if (level !== null && !seenThrough(level, screen, cameras, shapes!)) {
            continue;
        }
        const camera = cameraIndex[i] >= 0 ? cameras[cameraIndex[i]] : null;
        const world = unapplyView2d(camera ?? null, screen);

        const text = textOfGlyph(drawables[i]);
        if (text !== undefined) {
            if (tested.has(original(text))) {
                continue;
            }
            tested.add(original(text));
            if (text.destroyed) {
                continue;
            }
            const { width, height } = textBlockSize(text);
            if (isOnPicture(text, width, height, TOP_LEFT, world.x, world.y)) {
                hits.push(original(text));
                places?.push(i);
            }
            continue;
        }

        const panel = nineSliceOfPiece(drawables[i]);
        if (panel !== undefined) {
            if (tested.has(original(panel))) {
                continue;
            }
            tested.add(original(panel));
            if (panel.destroyed) {
                continue;
            }
            if (isOnPicture(panel, panel.width, panel.height, CENTRE, world.x, world.y)) {
                hits.push(original(panel));
                places?.push(i);
            }
            continue;
        }

        // A set of shapes is touched where its shapes are drawn, filled or outlined, and as one
        // thing: the whole set is the hit, whichever of its shapes is under the pointer.
        const set = shapesOfDrawn(drawables[i]);
        if (set !== undefined) {
            const { bounds } = drawables[i] as { bounds?: { x: number; y: number; width: number; height: number } };
            // Nothing drawn this frame is nowhere to be touched.
            if (!set.destroyed && bounds !== undefined && shapesCover(set, world.x, world.y, bounds)) {
                hits.push(original(set));
                places?.push(i);
            }
            continue;
        }

        // Only a sprite is touched besides. A map is not: it has no size of its own and covers the
        // level, so testing it would put something under the pointer everywhere. Anything else that
        // reaches the frame is not a sprite either, and was being measured as one.
        if (drawables[i].type !== 'sprite') {
            continue;
        }

        const sprite = drawables[i] as TSprite;
        // Not drawn, so not touchable: on its way out, or its image has not arrived or was released.
        if (sprite.destroyed || isAway(sprite.texture)) {
            continue;
        }
        const { width, height } = spriteSize(sprite);
        if (isOnPicture(sprite, width, height, CENTRE, world.x, world.y)) {
            hits.push(original(sprite));
            places?.push(i);
        }
    }

    return hits;
};
