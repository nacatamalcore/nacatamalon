import { dropKeyedTextsOf, stepKeyedTexts } from '../language/keyed_texts';
import { noteUiMoves, stepUiMoves } from './ui_flip';
import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store';
import type { TText } from '../gameobjects/text/types/t_text';
import type { TSprite } from '../gameobjects/sprite/types/t_sprite';
import { anchorScreenOf } from '../box/anchor_screen';
import { nanoId } from '../utils';
import { layoutOfText } from '../layout/measure_text';
import { spriteHeight, spriteWidth } from '../render/shared/sprite_size';
import { solveUi, uiLayoutNode, uiMarginOf, uiPaddingOf } from './solve_ui';
import { safeInsetsOf } from './safe_area';
import type { TSafeInsets } from '../DOM/safe_insets';
import type { TUiLayoutNode } from './solve_ui';
import type { TUi, TUiStyle } from './types/t_ui';
import type { TNineSlice } from '../gameobjects/nine_slice/types/t_nine_slice';
import type { TShapeRect } from '../gameobjects/shapes/types/t_shapes';
import { getActiveGame } from '../store/active_game';
import { setTextWrap, styleOf, fontOf } from '../gameobjects/text/text_wrap';
import { richContentOf } from '../gameobjects/text/rich/rich_content';
import type { TTextLayout } from '../gameobjects/text/layout_text';
import { forgetUiLook, styleUiRoot, uiLaidStyleOf, uiStyleStampOf } from './theme/style_ui';
import { dropUiBindsOf, stepUiBinds } from './bind/ui_bind';
import { followerOf, followersOver, followFrameOf, uiAway } from './follow/follow_frame';
import type { TUiKept } from './follow/follow_frame';
import { dropUiFollowOf, pinUiFollowers, stepUiFollowers } from './follow/ui_follow';
import { dropUiListOf, stepUiLists } from './list/ui_list';
import { isUiListEmptyBox } from './list/ui_rows';
import { dropUiControlOf, stepUiControls } from './controls/controls';
import { createMask, markGivenMask } from '../mask/create_mask';
import type { TMask } from '../mask/types/t_mask';
import type { TPointerInfo, TPointerSource, TPointerWheelInfo } from '../input/types/t_pointer';
import { setUiOverscroll, setUiOwnArea, uiDrawableShift } from './ui_place';
import { barRoomOf, barsOf, drawBars } from './ui_scrollbar';
import type { TBarsShowing } from './ui_scrollbar';
import { rootOf } from '../box/root_of';
import { placementInside, worldPlacementOf } from '../box/world_placement_of';
import { pivotPlace } from '../render/shared/pivot_place';
import { applyView2d, unapplyView2d } from '../render/shared';
import { flatCameraOf } from '../camera/flat_camera_of';
import { pictureBoxOf, viewOf } from '../box/view_of';
import { isOffPicture } from '../input/create_pointer';
import type { TTransform2d } from '../gameobjects/types/t_transform_2d';
import { isBehindSplash } from '../splash/behind_splash';

/**
 * Every box with a `ui` that is alive, by the game it was made in. None for a game with no UI, which
 * is what makes the layout cost such a game nothing, whatever other games of the page have:
 * `layoutUi` looks for its own and leaves.
 */
const uiBoxesOf = new WeakMap<TRuntimeStore, Set<TBox>>();
/** Those made with no game running (a tool, a test). */
const looseBoxes = new Set<TBox>();

type TWritableUi = { -readonly [K in keyof TUiKept]: TUiKept[K] };

/**
 * Gives a box its part in a UI, or changes the style it has. Owned by the box: it goes when the box
 * goes.
 *
 * @internal
 */
export const attachUi = (box: TBox, style: TUiStyle, id: string = nanoId()): TUi => {
    if (box.ui !== null) {
        box.ui.style = style;
        return box.ui;
    }
    const ui: TWritableUi = {
        id, style, laid: false, x: 0, y: 0, width: 0, height: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 },
        scrollX: 0, scrollY: 0, contentWidth: 0, contentHeight: 0, follow: null, away: false, turn: 0,
    };
    box.ui = ui;
    const store = getActiveGame();
    let boxes = looseBoxes;
    if (store !== null) {
        boxes = uiBoxesOf.get(store) ?? new Set();
        uiBoxesOf.set(store, boxes);
    }
    boxes.add(box);
    box.cleanups.push(() => {
        boxes.delete(box);
        for (const drawable of box.drawables) {
            if (drawable.type === 'text') setTextWrap(drawable, undefined);
        }
    });
    return ui;
};

/**
 * Lets go of the UI boxes of a tree that will never run: a scene whose body failed, whose boxes are
 * not destroyed and whose cleanups never run.
 *
 * @internal
 */
export const dropUiUnder = (store: TRuntimeStore, root: TBox): void => {
    const boxes = uiBoxesOf.get(store);
    const walk = (box: TBox): void => {
        if (box.ui !== null) {
            boxes?.delete(box);
            looseBoxes.delete(box);
        }
        // Its control and its bindings too (a binding needs no UI): they would go on being stepped
        // and written.
        dropUiControlOf(store, box);
        dropUiBindsOf(box);
        dropUiFollowOf(store, box);
        dropUiListOf(box);
        dropKeyedTextsOf(store, box);
        forgetUiLook(box);
        for (const child of box.children) walk(child);
    };
    walk(root);
};

/**
 * Whether a box is laid out by the UI it is in: one a picture is drawn from (`createSpriteTexture`) is
 * a screen of its own, laid out by the picture's size.
 */
const inLayout = (box: TBox): box is TBox & { ui: TUi } => box.ui !== null && box.spriteTexture === null;

/** What each root's layout was worked out from, last time: compared value by value, never copied. */
const inputs = new WeakMap<TBox, unknown[]>();
/** The layout's own view of each box, made once and kept. */
const nodes = new WeakMap<TBox, TUiLayoutNode>();
/** A rectangle of a box's shapes as its author drew it, and where the layout last stretched it. */
const writtenRect = new WeakMap<TShapeRect, { x: number; y: number; width: number; height: number; wrote: { x: number; y: number; width: number; height: number } }>();
/** A nine-slice's size as its author gave it, and the one the layout last stretched it to. */
const writtenSize = new WeakMap<TNineSlice, { width: number; height: number; wroteWidth: number; wroteHeight: number }>();

/**
 * Back from a width on the screen to one in a text's own space, the same way where it is measured and
 * where it is wrapped: rounded up at the millionth, as dividing by its scale can land a hair under
 * the width it was measured at and break a line that fits. Room of none still wraps, a letter a line
 * (a `maxWidth` of 0 would mean no limit at all).
 */
const textRoom = (room: number, scale: number): number => Math.max(1e-6, Math.ceil((room / scale) * 1e6) / 1e6);

/** The narrowest of its author's `maxWidth` (`0` or none: no limit) and the room it is given. */
const wrapWidthOf = (text: TText, room: number | undefined): number | undefined => {
    const own = text.style.maxWidth;
    const limit = own === undefined || own <= 0 ? undefined : own;
    return room === undefined ? limit : limit === undefined ? room : Math.min(limit, room);
};

/** A picture's size as its author gave it, under the one a box that fits it last wrote. */
const fittedSize = new WeakMap<TSprite, { width: number | undefined; height: number | undefined; wroteWidth: number; wroteHeight: number }>();

/**
 * How wide a picture is as its author made it: what it is drawn at, or under a size a box that fits
 * it wrote, the one it had (or the one its author gave it since).
 */
const naturalWidth = (sprite: TSprite): number => {
    const kept = fittedSize.get(sprite);
    if (kept === undefined) return spriteWidth(sprite);
    const own = sprite.width !== kept.wroteWidth ? sprite.width : kept.width;
    return own ?? (sprite.texture?.width ?? 0) * (sprite.uvScale?.x ?? 1);
};

/** How tall a picture is as its author made it: see `naturalWidth`. */
const naturalHeight = (sprite: TSprite): number => {
    const kept = fittedSize.get(sprite);
    if (kept === undefined) return spriteHeight(sprite);
    const own = sprite.height !== kept.wroteHeight ? sprite.height : kept.height;
    return own ?? (sprite.texture?.height ?? 0) * (sprite.uvScale?.y ?? 1);
};

/** A picture back at its author's size, showing all of itself, if a box had fitted it. */
const unfit = (sprite: TSprite): void => {
    const kept = fittedSize.get(sprite);
    if (kept === undefined) return;
    // A size its author gave it since stays.
    if (sprite.width === kept.wroteWidth) sprite.width = kept.width;
    if (sprite.height === kept.wroteHeight) sprite.height = kept.height;
    sprite.fitCrop = undefined;
    fittedSize.delete(sprite);
};

/** Down to a whole step (2, 3… or a half, a third…), with what a division misses by a hair. */
const wholeDown = (scale: number): number => (scale >= 1 ? Math.floor(scale + 1e-9) : 1 / Math.ceil(1 / scale - 1e-9));

/** Up to a whole step: see `wholeDown`. */
const wholeUp = (scale: number): number => (scale >= 1 ? Math.ceil(scale - 1e-9) : 1 / Math.floor(1 / scale + 1e-9));

/**
 * Sizes a box's own pictures to its inner room as its `fit` says, and cuts those that cover it;
 * puts them back as they were under `'none'`.
 */
const fitPictures = (box: TBox, node: TUiLayoutNode): void => {
    const style = box.ui!.style;
    const fit = style.fit ?? 'none';
    const whole = style.fitScale === 'whole';
    for (const drawable of box.drawables) {
        if (drawable.type !== 'sprite' || drawable.visible === false) continue;
        if (fit === 'none') {
            unfit(drawable);
            continue;
        }
        const naturalW = naturalWidth(drawable);
        const naturalH = naturalHeight(drawable);
        const sx = Math.abs(drawable.transform.scaleX);
        const sy = Math.abs(drawable.transform.scaleY);
        // Drawn at nothing, it has no shape to keep.
        if (naturalW <= 0 || naturalH <= 0 || sx === 0 || sy === 0) {
            unfit(drawable);
            continue;
        }
        let kept = fittedSize.get(drawable);
        if (kept === undefined) {
            kept = { width: drawable.width, height: drawable.height, wroteWidth: NaN, wroteHeight: NaN };
            fittedSize.set(drawable, kept);
        } else {
            if (drawable.width !== kept.wroteWidth) kept.width = drawable.width;
            if (drawable.height !== kept.wroteHeight) kept.height = drawable.height;
        }
        // Its size on the screen, its own scale in it: what is fitted.
        const drawnW = naturalW * sx;
        const drawnH = naturalH * sy;
        // The room it is placed in (see `uiDrawableShift`).
        const roomW = Math.max(0, node.width - node.padding.left - node.padding.right);
        const roomH = Math.max(0, node.height - node.padding.top - node.padding.bottom);
        let width = roomW;
        let height = roomH;
        let crop: TSprite['fitCrop'] = undefined;
        if (fit === 'contain') {
            let scale = Math.min(roomW / drawnW, roomH / drawnH);
            if (whole && scale > 0) scale = wholeDown(scale);
            width = drawnW * scale;
            height = drawnH * scale;
        } else if (fit === 'cover') {
            let scale = Math.max(roomW / drawnW, roomH / drawnH);
            if (whole && scale > 0) scale = wholeUp(scale);
            const fullW = drawnW * scale;
            const fullH = drawnH * scale;
            width = Math.min(roomW, fullW);
            height = Math.min(roomH, fullH);
            const cropW = fullW > 0 ? width / fullW : 1;
            const cropH = fullH > 0 ? height / fullH : 1;
            if (cropW < 1 || cropH < 1) {
                // The part its anchor holds: a mirrored picture keeps the same side on the screen.
                const ax = drawable.anchor?.x ?? 0.5;
                const ay = drawable.anchor?.y ?? 0.5;
                crop = {
                    x: (1 - cropW) * (drawable.flipX === true ? 1 - ax : ax),
                    y: (1 - cropH) * (drawable.flipY === true ? 1 - ay : ay),
                    width: cropW,
                    height: cropH,
                };
            }
        }
        drawable.width = width / sx;
        drawable.height = height / sy;
        drawable.fitCrop = crop;
        kept.wroteWidth = drawable.width;
        kept.wroteHeight = drawable.height;
    }
};

const isContent = (drawable: { type: string; visible?: boolean }): drawable is TText | TSprite =>
    (drawable.type === 'text' || drawable.type === 'sprite') && drawable.visible !== false;

/**
 * Walks a root's UI writing down everything its layout depends on, or comparing it with what was
 * written last time. One pass, nothing allocated when nothing changed.
 */
class Inputs {
    values: unknown[] = [];
    at = 0;
    same = true;
    writing = false;

    feed(value: unknown): void {
        if (this.writing) {
            this.values.push(value);
        } else if (this.same) {
            if (this.at >= this.values.length || this.values[this.at] !== value) {
                this.same = false;
            }
            this.at += 1;
        }
    }
}

/** A text's size as it is laid out: its own, or the one its UI's theme gives it. */
const themedSize = (text: TText): number | undefined => text.style.fontSize ?? styleOf(text).fontSize;

const feedBox = (box: TBox, into: Inputs): void => {
    into.feed(box);
    const style = uiLaidStyleOf(box);
    // Its sizes, its direction, its gaps...: one number for all of them.
    into.feed(uiStyleStampOf(box));
    // Whether it goes to a new place over time: one that starts to is laid out, so where it is now is
    // kept to go from.
    into.feed((style.layoutTransition ?? 0) > 0);
    // Its mask, while it clips: one of the author's put on or taken off decides whether it can.
    if (style.overflow === 'clip' || style.overflow === 'scroll') into.feed(box.mask);
    const padding = style.padding;
    if (typeof padding === 'object' && padding !== null) {
        into.feed(padding.length);
        for (const side of padding) into.feed(side);
    } else {
        into.feed(padding);
    }
    const margin = style.margin;
    if (typeof margin === 'object' && margin !== null) {
        into.feed(margin.length);
        for (const side of margin) into.feed(side);
    } else {
        into.feed(margin);
    }
    // While it scrolls, its growth and turn and those of the boxes above: they move where a
    // picture's pivot puts it.
    if (style.overflow === 'scroll') {
        for (let at: TBox | null = box; at !== null; at = at.parent) {
            // Which box, and whether it has a placement: one given to a box that had none counts.
            into.feed(at);
            into.feed(at.transform);
            if (at.transform === null) continue;
            into.feed(at.transform.scaleX);
            into.feed(at.transform.scaleY);
            into.feed(at.transform.rotation);
        }
    }
    for (const drawable of box.drawables) {
        if (drawable.type === 'shapes') {
            // Its rectangles are stretched by the layout too: a background, a border.
            into.feed(drawable);
            into.feed(drawable.shapes.length);
            for (const shape of drawable.shapes) {
                if (shape.type !== 'rect') continue;
                into.feed(shape);
                into.feed(shape.x);
                into.feed(shape.y);
                into.feed(shape.width);
                into.feed(shape.height);
            }
            continue;
        }
        if (drawable.type === 'nine-slice') {
            // Stretched by the layout: one added, or sized by someone else, is stretched again.
            into.feed(drawable);
            into.feed(drawable.width);
            into.feed(drawable.height);
            continue;
        }
        if (!isContent(drawable)) continue;
        into.feed(drawable);
        into.feed(drawable.transform.scaleX);
        into.feed(drawable.transform.scaleY);
        // In a box that scrolls, where it reaches is scrolled through: moved or anchored elsewhere,
        // it reaches elsewhere.
        if (style.overflow === 'scroll') {
            into.feed(drawable.transform.x);
            into.feed(drawable.transform.y);
            into.feed(drawable.anchor?.x);
            into.feed(drawable.anchor?.y);
            into.feed(drawable.pivot?.x);
            into.feed(drawable.pivot?.y);
            into.feed(drawable.transform.rotation);
        }
        if (drawable.type === 'text') {
            const shown = fontOf(drawable);
            into.feed(drawable.text);
            into.feed(drawable.font);
            into.feed(shown);
            into.feed(themedSize(drawable));
            into.feed(drawable.style.letterSpacing);
            into.feed(drawable.style.lineSpacing);
            into.feed(drawable.style.maxWidth);
            into.feed(drawable.style.align);
            // What its marks say: icons that arrive, another control in use, another theme.
            into.feed(drawable.rich === true ? richContentOf(drawable) : undefined);
            // A font that arrives measures for the first time: its `meta` is replaced when it loads,
            // and a font file is ready only once its status says so.
            into.feed(shown.meta);
            if (shown.type === 'font') {
                into.feed(shown.status);
                // And what a font file's text is measured by, for one changed in place.
                into.feed(shown.meta?.unitsPerEm);
                into.feed(shown.meta?.ascender);
                into.feed(shown.meta?.descender);
                into.feed(shown.meta?.lineGap);
            } else {
                // What a bitmap font's text is measured by, changed in place as its renderer allows.
                into.feed(shown.meta?.tracking);
                into.feed(shown.meta?.glyphHeight);
            }
        } else {
            // As its author made it: the size a box that fits it wrote is not its own.
            into.feed(naturalWidth(drawable));
            into.feed(naturalHeight(drawable));
            // And the size it is drawn at, written down after the layout: its author setting it back
            // to the size it had (so its own size reads the same) is fitted again.
            into.feed(drawable.width);
            into.feed(drawable.height);
            if (style.fit === 'cover') {
                // Which part of it is kept when it is cut.
                into.feed(drawable.anchor?.x);
                into.feed(drawable.anchor?.y);
                into.feed(drawable.flipX);
                into.feed(drawable.flipY);
            }
        }
    }
    // Only the children that take part, in order: a decoration added or taken away changes nothing.
    for (const child of box.children) {
        if (inLayout(child) && child.visible) {
            feedBox(child, into);
        }
    }
    into.feed(null);
};

/**
 * A text laid out at most `max` wide, whatever width it wraps at now: on a copy, with what its marks
 * say read from the text itself.
 */
const laidWithin = (text: TText, max: number | undefined): TTextLayout =>
    layoutOfText({ ...text, font: fontOf(text), style: { ...text.style, fontSize: themedSize(text), maxWidth: max } }, text);

/** What a box's own text and pictures need, given at most a width. */
const measureOf = (box: TBox): TUiLayoutNode['measure'] => {
    let any = false;
    for (const drawable of box.drawables) {
        if (isContent(drawable)) {
            any = true;
            break;
        }
    }
    if (!any) return null;
    return (maxWidth) => contentSize(box, maxWidth, false);
};

/**
 * How big a box's own texts and pictures are, given at most a width: pictures as their author made
 * them for the layout, or as drawn (`drawn`), fitted to it, for where they reach.
 */
const contentSize = (box: TBox, maxWidth: number | undefined, drawn: boolean): { width: number; height: number } => {
    {
        let width = 0;
        let height = 0;
        for (const drawable of box.drawables) {
            if (!isContent(drawable)) continue;
            const sx = Math.abs(drawable.transform.scaleX);
            const sy = Math.abs(drawable.transform.scaleY);
            let w: number;
            let h: number;
            if (drawable.type === 'text') {
                const room = maxWidth === undefined || sx === 0 ? undefined : textRoom(maxWidth, sx);
                const max = wrapWidthOf(drawable, room);
                // As wide as its words when they fit: a limit is where they wrap, not how wide they are.
                let laid = laidWithin(drawable, undefined);
                if (max !== undefined && laid.width > max) {
                    laid = laidWithin(drawable, max);
                }
                w = laid.width * sx;
                h = laid.height * sy;
            } else {
                w = (drawn ? spriteWidth(drawable) : naturalWidth(drawable)) * sx;
                h = (drawn ? spriteHeight(drawable) : naturalHeight(drawable)) * sy;
            }
            if (w > width) width = w;
            if (h > height) height = h;
        }
        return { width, height };
    }
};

/** Which bars each box that scrolls showed when last laid out, for those that take room only then. */
const barsShowing = new WeakMap<TBox, TBarsShowing>();
const NO_BARS: TBarsShowing = { across: false, down: false };

/**
 * Whether a box laid out just now, or one under it, whose bars take room only while shown
 * (`scrollbarSpace: 'auto'`), finds them shown or hidden otherwise than it was laid out for, and
 * notes how they are now.
 */
const barsCameOrWent = (box: TBox): boolean => {
    let changed = false;
    const ui = box.ui;
    if (ui !== null && ui.style.overflow === 'scroll' && ui.style.scrollbarSpace === 'auto') {
        const bars = barsOf(ui);
        const now: TBarsShowing = { across: bars.x !== null, down: bars.y !== null };
        const was = barsShowing.get(box) ?? NO_BARS;
        if (now.across !== was.across || now.down !== was.down) {
            barsShowing.set(box, now);
            changed = true;
        }
    }
    for (const child of box.children) {
        if (inLayout(child) && child.visible && barsCameOrWent(child)) changed = true;
    }
    return changed;
};

type TKeptScroll = {
    box: TBox;
    x: number;
    y: number;
    stateX: number;
    stateY: number;
    following: boolean;
    sliding: boolean;
    ownX: number;
    ownY: number;
};

/** Where each box that scrolls from `box` down is scrolled, and what it keeps of it. */
const scrollsUnder = (box: TBox, into: TKeptScroll[] = []): TKeptScroll[] => {
    const ui = box.ui;
    if (ui !== null && ui.style.overflow === 'scroll') {
        const state = scrollStates.get(box);
        into.push({
            box, x: ui.scrollX, y: ui.scrollY, stateX: state?.x ?? 0, stateY: state?.y ?? 0, following: state?.following ?? true,
            sliding: state?.sliding ?? false, ownX: state?.ownX ?? NaN, ownY: state?.ownY ?? NaN,
        });
    }
    for (const child of box.children) {
        if (inLayout(child)) scrollsUnder(child, into);
    }
    return into;
};

/** Puts back the scrolls `scrollsUnder` read. */
const putScrollsBack = (scrolls: readonly TKeptScroll[]): void => {
    for (const kept of scrolls) {
        const ui = kept.box.ui as TWritableUi | null;
        if (ui === null) continue;
        ui.scrollX = kept.x;
        ui.scrollY = kept.y;
        // One made by the pass before (a box that just started scrolling) starts again too.
        const state = scrollStates.get(kept.box);
        if (state !== undefined) {
            state.x = kept.stateX;
            state.y = kept.stateY;
            state.following = kept.following;
            state.sliding = kept.sliding;
            state.ownX = kept.ownX;
            state.ownY = kept.ownY;
        }
    }
};

/** Roots whose bars had not settled when last laid out: laid out again next frame, from there. */
const unsettled = new WeakSet<TBox>();

/** How many boxes from `box` down have bars that take room only while shown. */
const autoBarsUnder = (box: TBox): number => {
    let count = box.ui !== null && box.ui.style.overflow === 'scroll' && box.ui.style.scrollbarSpace === 'auto' ? 1 : 0;
    for (const child of box.children) {
        if (inLayout(child)) count += autoBarsUnder(child);
    }
    return count;
};

/** Forgets which bars the boxes from `box` down showed: laid out again, they are found from none. */
const forgetBars = (box: TBox): void => {
    barsShowing.delete(box);
    for (const child of box.children) {
        if (inLayout(child)) forgetBars(child);
    }
};

/** The layout's view of a box and the boxes with `ui` under it, made again from the tree as it is. */
const nodeOf = (box: TBox, safe: TSafeInsets | null = null): TUiLayoutNode => {
    let node = nodes.get(box);
    if (node === undefined) {
        node = uiLayoutNode(uiLaidStyleOf(box));
        nodes.set(box, node);
    }
    // Its own style, with the room its theme gives it under what that says.
    node.style = uiLaidStyleOf(box);
    if (safe !== null) {
        // Clear of where the device covers the screen: that much more room inside its edges.
        const own = uiPaddingOf(node.style);
        node.style = { ...node.style, padding: [own.top + safe.top, own.right + safe.right, own.bottom + safe.bottom, own.left + safe.left] };
    }
    node.barRoom = barRoomOf(node.style, barsShowing.get(box) ?? NO_BARS);
    node.measure = measureOf(box);
    node.wholeLine = isUiListEmptyBox(box);
    node.children = [];
    for (const child of box.children) {
        if (inLayout(child) && child.visible) {
            node.children.push(nodeOf(child));
        }
    }
    return node;
};

/**
 * Writes what the layout made into the boxes, and sizes what they draw to it. `shiftX` and `shiftY` are
 * how far its parent is scrolled: its corner moves back by that much.
 */
const write = (box: TBox, node: TUiLayoutNode, shiftX: number, shiftY: number): void => {
    const ui = box.ui as TWritableUi;
    ui.x = node.x - shiftX;
    ui.y = node.y - shiftY;
    ui.width = node.width;
    ui.height = node.height;
    ui.padding = node.padding;
    ui.laid = true;
    // How far what is in it reaches, its padding past the farthest child: what it scrolls through.
    let right = 0;
    let bottom = 0;
    // One placed absolutely by its parent's edges, not its padding: where it reaches, as it is.
    let absoluteRight = 0;
    let absoluteBottom = 0;
    for (const child of node.children) {
        // And the room it keeps after it: a list's last row with a margin is scrolled to in full.
        const margin = uiMarginOf(child.style);
        const reachX = child.x + child.width + Math.max(0, margin.right);
        const reachY = child.y + child.height + Math.max(0, margin.bottom);
        if (child.style.position === 'absolute') {
            if (reachX > absoluteRight) absoluteRight = reachX;
            if (reachY > absoluteBottom) absoluteBottom = reachY;
            continue;
        }
        if (reachX > right) right = reachX;
        if (reachY > bottom) bottom = reachY;
    }
    // Its pictures sized to its room first: where they reach is where they are drawn.
    fitPictures(box, node);
    // Its own texts and pictures too, while it scrolls: a long text in it is scrolled through.
    setUiOwnArea(box, null);
    if (ui.style.overflow === 'scroll' && node.measure !== null) {
        const reach = ownReach(box, node);
        if (reach !== null) {
            if (reach.right > right) right = reach.right;
            if (reach.bottom > bottom) bottom = reach.bottom;
        }
    }
    ui.contentWidth = Math.max(node.width, right + node.padding.right, absoluteRight);
    ui.contentHeight = Math.max(node.height, bottom + node.padding.bottom, absoluteBottom);
    clipTo(box, ui);
    settleScroll(box, ui);
    const scrolls = ui.style.overflow === 'scroll';
    const kept = scrolls ? scrollStates.get(box) : undefined;
    // Past an end, while it bounces: what it holds is drawn that much farther.
    const childShiftX = scrolls ? ui.scrollX + (kept?.overX ?? 0) : 0;
    const childShiftY = scrolls ? ui.scrollY + (kept?.overY ?? 0) : 0;
    for (const drawable of box.drawables) {
        if (drawable.type === 'shapes') {
            // Each rectangle a background of the whole box, from its corner: a flat panel, its border.
            for (const shape of drawable.shapes) {
                if (shape.type !== 'rect') continue;
                const kept = writtenRect.get(shape);
                if (kept === undefined) {
                    writtenRect.set(shape, { x: shape.x, y: shape.y, width: shape.width, height: shape.height, wrote: { x: 0, y: 0, width: node.width, height: node.height } });
                } else {
                    if (shape.x !== kept.wrote.x) kept.x = shape.x;
                    if (shape.y !== kept.wrote.y) kept.y = shape.y;
                    if (shape.width !== kept.wrote.width) kept.width = shape.width;
                    if (shape.height !== kept.wrote.height) kept.height = shape.height;
                    kept.wrote = { x: 0, y: 0, width: node.width, height: node.height };
                }
                shape.x = 0;
                shape.y = 0;
                shape.width = node.width;
                shape.height = node.height;
            }
            continue;
        }
        if (drawable.type === 'nine-slice') {
            const kept = writtenSize.get(drawable);
            if (kept === undefined) {
                writtenSize.set(drawable, { width: drawable.width, height: drawable.height, wroteWidth: node.width, wroteHeight: node.height });
            } else {
                if (drawable.width !== kept.wroteWidth) kept.width = drawable.width;
                if (drawable.height !== kept.wroteHeight) kept.height = drawable.height;
                kept.wroteWidth = node.width;
                kept.wroteHeight = node.height;
            }
            drawable.width = node.width;
            drawable.height = node.height;
        } else if (drawable.type === 'text' && drawable.visible !== false) {
            // Wraps at the width it was measured at (before edges went on whole pixels), so it
            // breaks its lines where the layout counted them. Kept apart from its style, which
            // stays its author's.
            const sx = Math.abs(drawable.transform.scaleX);
            setTextWrap(drawable, wrapWidthOf(drawable, sx === 0 ? undefined : textRoom(node.innerWidth, sx)));
        }
    }
    let at = 0;
    for (const child of box.children) {
        if (inLayout(child) && child.visible) {
            // Laid out by this one now: what it was laid out from as a root says nothing of it, so it is
            // laid out again if it comes out.
            inputs.delete(child);
            write(child, node.children[at], childShiftX, childShiftY);
            at += 1;
        }
    }
};

/**
 * Where a box that scrolls has its own texts and pictures, as drawn with no scroll: each one's
 * rectangle with its own offset, anchor, pivot, scale (a mirrored one reaches the other way) and
 * turn, as `boundsOf` and the renderer place it. What
 * starts above or left of the padding is moved down or right to start there, as a page's text
 * starts at its top. Kept for `uiDrawableShift`; `null` when nothing of its own is shown.
 */
const ownReach = (box: TBox, node: TUiLayoutNode): { right: number; bottom: number } | null => {
    const area = contentSize(box, node.innerWidth, true);
    const kept = { width: area.width, height: area.height, x: 0, y: 0 };
    setUiOwnArea(box, kept);
    const ui = box.ui!;
    // Past an end while it bounces, its pictures are drawn that much farther too.
    const drawn = scrollStates.get(box);
    const bounds = drawnBoundsOf(box, node.innerWidth, ui.scrollX + (drawn?.drawnOverX ?? 0), ui.scrollY + (drawn?.drawnOverY ?? 0));
    if (bounds === null) {
        setUiOwnArea(box, null);
        return null;
    }
    const pad = ui.padding;
    kept.x = bounds.minX < pad.left ? pad.left - bounds.minX : 0;
    kept.y = bounds.minY < pad.top ? pad.top - bounds.minY : 0;
    return { right: bounds.maxX + kept.x, bottom: bounds.maxY + kept.y };
};

/**
 * Where a box's own texts and pictures are drawn, in its own space from its corner: each one's
 * rectangle with its own offset, anchor, pivot, scale and turn, as the renderer places it, with
 * `scrolledX`/`scrolledY` added back (a box that scrolls drew them scrolled). `null` when nothing of
 * its own is shown.
 */
const drawnBoundsOf = (
    box: TBox,
    innerWidth: number,
    scrolledX: number,
    scrolledY: number,
): { minX: number; minY: number; maxX: number; maxY: number } | null => {
    // This box's rectangle in the world, to bring what it draws back into it.
    const frame = worldPlacementOf(box);
    const back = Math.cos(-frame.rotation);
    const side = Math.sin(-frame.rotation);
    const frameScaleX = frame.scaleX !== 0 ? frame.scaleX : 1;
    const frameScaleY = frame.scaleY !== 0 ? frame.scaleY : 1;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const drawable of box.drawables) {
        if (!isContent(drawable)) continue;
        const sx = drawable.transform.scaleX;
        let w: number;
        let h: number;
        if (drawable.type === 'text') {
            const ax = Math.abs(sx);
            const max = wrapWidthOf(drawable, ax === 0 ? undefined : textRoom(innerWidth, ax));
            const laid = laidWithin(drawable, max);
            w = laid.width;
            h = laid.height;
        } else {
            w = spriteWidth(drawable);
            h = spriteHeight(drawable);
        }
        if (uiDrawableShift(box, drawable) === null) continue;
        const fallback = drawable.type === 'text' ? 0 : 0.5;
        const anchor = { x: drawable.anchor?.x ?? fallback, y: drawable.anchor?.y ?? fallback };
        const hold = drawable.pivot ?? anchor;
        // Where the renderer draws it (its placement inside this box and those above, held by its
        // pivot), its four corners brought back into this box's space: the same sums, so what is
        // turned or grown unevenly up the tree reaches where it is drawn.
        const placed = pivotPlace(placementInside(box, drawable.transform, drawable), drawable, anchor, w, h, pivotScratch);
        const cos = Math.cos(placed.rotation);
        const sin = Math.sin(placed.rotation);
        for (let corner = 0; corner < 4; corner++) {
            const cx = ((corner === 1 || corner === 2 ? 1 : 0) - hold.x) * w * placed.scaleX;
            const cy = ((corner >= 2 ? 1 : 0) - hold.y) * h * placed.scaleY;
            const dx = placed.x + cx * cos - cy * sin - frame.x;
            const dy = placed.y + cx * sin + cy * cos - frame.y;
            const x = (dx * back - dy * side) / frameScaleX + scrolledX;
            const y = (dx * side + dy * back) / frameScaleY + scrolledY;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }
    return minX === Infinity ? null : { minX, minY, maxX, maxY };
};

/**
 * Where a laid-out box that does not scroll draws its own texts and pictures, in its own space from
 * its corner: what it shows past its edges, when it neither clips nor scrolls. `null` when it shows
 * nothing of its own.
 *
 * @internal
 */
export const uiOwnBoundsOf = (box: TBox): { minX: number; minY: number; maxX: number; maxY: number } | null => {
    const ui = box.ui!;
    return drawnBoundsOf(box, Math.max(0, ui.width - ui.padding.left - ui.padding.right), 0, 0);
};

/** No placement of its own: a box's frame, read through `placementInside`. */
const IDENTITY: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

/** Written over by `ownReach`, one picture at a time. */
const pivotScratch: TTransform2d = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

/** The mask each box that clips was given, to cut what it holds at its edges. */
const clipMasks = new WeakMap<TBox, TMask>();
/**
 * Whether `mask` is the one a box was given by its `overflow`, not one of its author's: a scene
 * written down leaves it out, and its `ui` makes it again.
 *
 * @internal
 */
export const isUiClipMask = (box: TBox, mask: TMask): boolean => clipMasks.get(box) === mask;

/** Boxes whose own mask was already there, said once. */
const toldMasked = new WeakSet<TBox>();

/** Cuts what a box holds at its rectangle while its `overflow` says so, with a mask of its own. */
const clipTo = (box: TBox, ui: TUi): void => {
    const clips = ui.style.overflow === 'clip' || ui.style.overflow === 'scroll';
    let mask = clipMasks.get(box);
    // Put aside for one of the author's since: theirs keeps the box, and the clip waits.
    if (mask !== undefined && box.mask !== mask) {
        mask.remove(box);
        clipMasks.delete(box);
        mask = undefined;
    }
    if (!clips) {
        if (mask !== undefined) {
            mask.remove(box);
            clipMasks.delete(box);
        }
        return;
    }
    if (mask === undefined) {
        if (box.mask !== null) {
            if (!toldMasked.has(box)) {
                toldMasked.add(box);
                console.warn(`[NacatamalOn] useUi: '${box.name}' has a mask of its own, so its overflow '${ui.style.overflow}' does not cut what it holds. Put the mask on a box inside it.`);
            }
            return;
        }
        const made = createMask({ rect: { x: 0, y: 0, width: ui.width, height: ui.height } });
        markGivenMask(made);
        made.add(box);
        clipMasks.set(box, made);
        return;
    }
    const rect = mask.rect!;
    rect.x = 0;
    rect.y = 0;
    rect.width = ui.width;
    rect.height = ui.height;
};

/** Where a box's scrolling was last put, and whether it is following its end. */
type TScrollState = {
    x: number;
    y: number;
    following: boolean;
    drag: TDrag | null;
    glide: TGlide | null;
    /** How fast it is scrolling, in its own units a second: measured while dragged, slowing after. */
    vx: number;
    vy: number;
    /** How far past an end it is drawn (`scrollBounce`), beyond the `scrollX`/`scrollY` kept in range. */
    overX: number;
    overY: number;
    /** The `overX`/`overY` what it holds was last moved by. */
    drawnOverX: number;
    drawnOverY: number;
    /** Where it was drawn at the last frame, scroll and past the end together: what speed is measured from. */
    lastX: number;
    lastY: number;
    /**
     * A drag was let go since the last frame: its last stretch is measured before it slides, each way
     * apart (the game may put it somewhere one way only).
     */
    measureX: boolean;
    measureY: boolean;
    /** The scroll it is at was put by its own slide, not by the game. */
    sliding: boolean;
    /**
     * Where a drag let go of it, or the wheel put it, since it was last settled (`NaN` none): its own
     * doing, not the game's, so no slide nor spring stops for it.
     */
    ownX: number;
    ownY: number;
};
/**
 * A press on a box that scrolls: of what it holds (`bar` null), dragged the other way, or of one of
 * its scroll bars, dragged along it.
 */
type TDrag = {
    pointerId: number;
    startX: number;
    startY: number;
    screenX: number;
    screenY: number;
    fromX: number;
    fromY: number;
    started: boolean;
    bar: 'x' | 'y' | null;
    /** How far the finger has moved it so far, in the box's own space. */
    movedX: number;
    movedY: number;
};
/** A scroll on its way somewhere, over a time (`scrollUiTo`). */
type TGlide = { fromX: number; fromY: number; toX: number; toY: number; time: number; duration: number };
const scrollStates = new WeakMap<TBox, TScrollState>();
/** The boxes that scroll, by game: what the frame looks at to move what they hold. */
const scrollersOf = new WeakMap<TRuntimeStore, Set<TBox>>();
/** The game being laid out, for a box that starts scrolling to be heard by its pointer. */
let layingOut: TRuntimeStore | null = null;

/**
 * Keeps a box's scrolling within what it holds, and at its end while it follows it; one that just
 * started scrolling is made to listen to the wheel and to drags.
 */
const settleScroll = (box: TBox, ui: TWritableUi): void => {
    const scrolls = ui.style.overflow === 'scroll';
    let state = scrollStates.get(box);
    if (!scrolls) {
        if (state !== undefined) {
            // Back to where a box that never scrolled is: scrolling it again starts at the top,
            // following its end, and a drag that was going on is over.
            ui.scrollX = 0;
            ui.scrollY = 0;
            state.x = 0;
            state.y = 0;
            state.following = true;
            state.drag = null;
            state.glide = null;
            stopSliding(state);
            state.overX = 0;
            state.overY = 0;
            state.drawnOverX = 0;
            state.drawnOverY = 0;
            state.lastX = 0;
            state.lastY = 0;
            setUiOverscroll(box, 0, 0);
        }
        return;
    }
    if (state === undefined) {
        state = { x: 0, y: 0, following: true, drag: null, glide: null, vx: 0, vy: 0, overX: 0, overY: 0, drawnOverX: 0, drawnOverY: 0, lastX: 0, lastY: 0, measureX: false, measureY: false, sliding: false, ownX: NaN, ownY: NaN };
        scrollStates.set(box, state);
        hear(box, state);
    }
    const { maxX, maxY } = scrollRange(ui);
    // Moved by someone since it was last put (the game, a drag, the wheel): following again only if
    // that left it at its end.
    if (ui.scrollX !== state.x || ui.scrollY !== state.y) {
        state.following = ui.scrollY >= maxY - 0.5 && ui.scrollX >= maxX - 0.5;
        // Put there by the game (no hand on it, not its own slide): its slide that way is over.
        if (state.drag === null && !state.sliding) takenOver(ui, state);
    }
    state.sliding = false;
    state.ownX = NaN;
    state.ownY = NaN;
    if (ui.style.followEnd === true && state.following) {
        ui.scrollX = maxX;
        ui.scrollY = maxY;
    }
    ui.scrollX = Math.min(maxX, Math.max(0, Number.isFinite(ui.scrollX) ? ui.scrollX : 0));
    ui.scrollY = Math.min(maxY, Math.max(0, Number.isFinite(ui.scrollY) ? ui.scrollY : 0));
    // Left at its end, by a hand or by what it holds shrinking under it: it follows the end again.
    if (ui.scrollY >= maxY - 0.5 && ui.scrollX >= maxX - 0.5) state.following = true;
    state.x = ui.scrollX;
    state.y = ui.scrollY;
};

/**
 * Whether a point is inside a box's rectangle, read in the space its UI is in (the screen when
 * pinned) and brought into the box's own: a turned box is hit where it is drawn.
 */
const holds = (store: TRuntimeStore, box: TBox, info: TPointerInfo): boolean => {
    const ui = box.ui;
    if (ui === null || !ui.laid) return false;
    const point = localPoint(store, box, info);
    return point !== null && point.x >= 0 && point.x < ui.width && point.y >= 0 && point.y < ui.height;
};

/** A pointer's point in a box's own space, or `null` for a box grown to nothing. */
const localPoint = (store: TRuntimeStore, box: TBox, info: TPointerInfo): { x: number; y: number } | null => {
    const pinned = pinnedAt(box).pinned;
    // Where the box itself is (its frame, which a mask is drawn in), not where its first picture is.
    const frame = placementInside(box, IDENTITY);
    // In the world, through its own scene's camera: the pointer's world is that of the scene
    // whose listener was told, which may be another one, with a camera of its own.
    const at = pinned ? { x: info.screenX, y: info.screenY } : unapplyView2d(flatCameraOf(box, store.get('config').pixelSnap), { x: info.screenX, y: info.screenY });
    const dx = at.x - frame.x;
    const dy = at.y - frame.y;
    const cos = Math.cos(-frame.rotation);
    const sin = Math.sin(-frame.rotation);
    if (frame.scaleX === 0 || frame.scaleY === 0) return null;
    return { x: (dx * cos - dy * sin) / frame.scaleX, y: (dx * sin + dy * cos) / frame.scaleY };
};

/**
 * Whether a box's own mask, one its author put on it, lets the point be seen: a rectangle's, read in
 * the box's space. A mask by a shape is not looked at (the point is taken as seen).
 */
const unmasked = (store: TRuntimeStore, box: TBox, info: TPointerInfo): boolean => {
    const mask = box.mask;
    if (mask === null || !mask.enabled || mask.rect === null || mask.by !== null || isUiClipMask(box, mask)) return true;
    const point = localPoint(store, box, info);
    if (point === null) return false;
    const rect = mask.rect;
    const inside = point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
    return inside !== mask.invert;
};

/** Whether a box's scene hears the pointer now: not paused, not held, not behind the splash. */
const listens = (store: TRuntimeStore, box: TBox): boolean => {
    const scene = rootOf(box);
    return !scene.paused && !scene.held && !isBehindSplash(store, scene);
};

/** Whether a box and everything it is in are shown: one destroyed this frame, not cleaned yet, is not. */
const shown = (box: TBox): boolean => {
    for (let at: TBox | null = box; at !== null; at = at.parent) {
        if (!at.visible || at.destroyed || uiAway(at)) return false;
    }
    return true;
};

/** The box above one on the same screen: none above a picture, which is a screen of its own. */
const aboveOnScreen = (box: TBox): TBox | null => (box.spriteTexture !== null ? null : box.parent);

/**
 * Whether a point is on what can be seen of a box: inside it, inside every box it is in that cuts
 * what it holds, and kept by the rectangle masks on it and above it.
 */
const reaches = (store: TRuntimeStore, box: TBox, info: TPointerInfo): boolean => {
    if (isOffPicture(info)) return false;
    if (!holds(store, box, info) || !unmasked(store, box, info)) return false;
    // What follows something is on the screen on its own: nothing above it cuts it.
    for (let at = followFrameOf(box) !== null ? null : aboveOnScreen(box); at !== null; at = followFrameOf(at) !== null ? null : aboveOnScreen(at)) {
        const overflow = at.ui?.style.overflow;
        // Only while its clip is on (and not turned off): a mask of its author's in its place decides instead.
        if ((overflow === 'clip' || overflow === 'scroll') && at.mask !== null && at.mask.enabled && isUiClipMask(at, at.mask) && !holds(store, at, info)) return false;
        if (!unmasked(store, at, info)) return false;
    }
    return true;
};

/** Whether one box is inside another. */
const isInside = (box: TBox, outer: TBox): boolean => {
    for (let at = box.parent; at !== null; at = at.parent) {
        if (at === outer) return true;
    }
    return false;
};

/** Whether a point is on one of a box's scroll bars, track or the part dragged. */
const onBar = (store: TRuntimeStore, box: TBox, info: TPointerInfo): boolean => {
    const ui = box.ui;
    if (ui === null || !ui.laid) return false;
    const bars = barsOf(ui);
    if (bars.x === null && bars.y === null) return false;
    const point = localPoint(store, box, info);
    if (point === null) return false;
    const inside = (rect: { x: number; y: number; width: number; height: number }): boolean =>
        point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
    return (bars.y !== null && inside(bars.y.track)) || (bars.x !== null && inside(bars.x.track));
};

/** How far a box can scroll, across and down: none along an axis its `scrollAxis` leaves out. */
const scrollRange = (ui: TUi): { maxX: number; maxY: number } => {
    const axis = ui.style.scrollAxis ?? 'both';
    return {
        maxX: axis === 'y' ? 0 : Math.max(0, ui.contentWidth - ui.width),
        maxY: axis === 'x' ? 0 : Math.max(0, ui.contentHeight - ui.height),
    };
};

/** Whether a box scrolls now and has something to scroll, across or down. */
const canScroll = (box: TBox): boolean => {
    const ui = box.ui;
    if (ui === null || ui.style.overflow !== 'scroll' || box.destroyed) return false;
    const { maxX, maxY } = scrollRange(ui);
    return maxX > 0.5 || maxY > 0.5;
};

/** Where a box is in the order things are drawn: its scene's place, then its place in each box up. */
const drawOrder = (store: TRuntimeStore, box: TBox): number[] => {
    const order: number[] = [];
    let at = box;
    while (at.parent !== null) {
        order.push(at.parent.children.indexOf(at));
        at = at.parent;
    }
    order.push(store.get('world').scenes.indexOf(at));
    return order.reverse();
};

/** Whether a box pinned to the screen is drawn over the UIs that follow something in its scene. */
const overFollowers = (store: TRuntimeStore, box: TBox): boolean => {
    const drawn = followersOver(rootOf(box));
    if (drawn === null) return true;
    const { boxes, from, to } = drawn;
    const its = (at: number): boolean => boxes[at] === box || isInside(boxes[at]!, box);
    // As it was drawn, by what it draws itself or holds, whatever its place in the tree.
    for (let at = to; at < boxes.length; at++) if (its(at)) return true;
    for (let at = from - 1; at >= 0; at--) if (its(at)) return false;
    // One that draws nothing, by its place.
    return from === 0 || drawnAfter(store, box, boxes[from - 1]!);
};

/**
 * Whether `box` is drawn after `other`, over it: in a later scene, inside it, or after it among
 * the boxes they share.
 */
const drawnAfter = (store: TRuntimeStore, box: TBox, other: TBox): boolean => {
    const mine = followerOf(box);
    const its = followerOf(other);
    if (mine !== its && rootOf(box) === rootOf(other)) {
        // Two that follow something: the nearest over the other, whatever the tree says.
        if (mine !== null && its !== null) return followFrameOf(mine)!.order > followFrameOf(its)!.order;
        // One that does and another that does not: the rest of the screen's UI is over it, unless the
        // flat world is drawn after that UI, and these over the world.
        const still = mine === null ? box : other;
        const stillIsOver = pinnedAt(still).pinned && overFollowers(store, still);
        return mine === null ? stillIsOver : !stillIsOver;
    }
    const a = drawOrder(store, box);
    const b = drawOrder(store, other);
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i]) return a[i]! > b[i]!;
    }
    return a.length > b.length;
};

/**
 * How many of the units a point is read in (the screen's when pinned, the world's otherwise) one of
 * a box's UI is, across and down: a box drawn twice as big scrolls by half as much for the same drag.
 */
const unitsOf = (box: TBox): { x: number; y: number } => {
    // Signed, as `getUiRect` grows it: a box turned upside down by a negative scale scrolls the way
    // the finger goes on the screen.
    const place = worldPlacementOf(box);
    return { x: place.scaleX !== 0 ? place.scaleX : 1, y: place.scaleY !== 0 ? place.scaleY : 1 };
};

/**
 * Makes a box that scrolls answer the wheel over it and a drag that starts on it. The innermost box
 * under the pointer that can scroll is the one that does.
 */
const hear = (box: TBox, state: TScrollState): void => {
    const store = layingOut;
    if (store === null) return;
    let scrollers = scrollersOf.get(store);
    if (scrollers === undefined) {
        scrollers = new Set();
        scrollersOf.set(store, scrollers);
    }
    scrollers.add(box);
    const own = scrollers;
    box.cleanups.push(() => own.delete(box));
    const pointer = store.get('input').pointer;
    // Whether another box that scrolls, drawn over this one where the pointer is (one inside it, or
    // after it: a window over a list), takes it: one gesture scrolls one box.
    // Its scroll bar is drawn over all it holds: a box that scrolls inside it does not take a press
    // on the bar, and a bar of a box it is in takes one over it.
    const aboveTakes = (info: TPointerInfo): boolean => {
        const onOwnBar = onBar(store, box, info);
        for (const other of own) {
            // One the pointer is kept from (under a window over the rest) takes nothing.
            // Nor one on another screen, a picture's or the game's.
            if (other === box || pictureBoxOf(other) !== pictureBoxOf(box) || !shown(other) || !listens(store, other) || pointer.isBlocked(other)) continue;
            // A bar shown with nothing to scroll ('always') is still its box's: a press on it is no drag of another.
            const onOtherBar = onBar(store, other, info);
            if (isInside(box, other)) {
                if (onOtherBar && reaches(store, other, info)) return true;
                continue;
            }
            if (!canScroll(other) && !onOtherBar) continue;
            if (onOwnBar && isInside(other, box)) continue;
            if (reaches(store, other, info) && drawnAfter(store, other, box)) return true;
        }
        return false;
    };
    const answers = (info: TPointerInfo): boolean => canScroll(box) && shown(box) && reaches(store, box, info) && !aboveTakes(info);
    pointer.cover(box, (info) => answers(info) || (shown(box) && listens(store, box) && reaches(store, box, info) && onBar(store, box, info)));
    pointer.on('wheel', box, (info: TPointerWheelInfo) => {
        const ui = box.ui;
        if (ui === null || !answers(info)) return;
        // Its bar held: the hand on it says where it is.
        if (state.drag !== null && state.drag.bar !== null) return;
        // The wheel turns in the page's pixels: as many of the game's, so a notch moves the same
        // part of the screen however big the game is shown.
        // In the world, the camera's zoom too: a notch moves the same part of the screen.
        const zoom = pinnedAt(box).pinned ? 1 : flatCameraOf(box, 'off')?.zoom ?? 1;
        const page = pageScale(store, box);
        const lens = zoom > 0 ? zoom : 1;
        const units = unitsOf(box);
        const speed = Math.max(0, ui.style.scrollWheelSpeed ?? 1);
        state.glide = null;
        // A wheel takes over from a slide (one springing back from past an end goes on), and from
        // one a drag let go of since the last frame.
        state.measureX = false;
        state.measureY = false;
        if (state.overX === 0) state.vx = 0;
        if (state.overY === 0) state.vy = 0;
        // Scrolling only across, the wheel turned down scrolls it across too.
        const across = (ui.style.scrollAxis ?? 'both') === 'x' && info.deltaX === 0 ? info.deltaY : info.deltaX;
        // Where it was drawn before the turn, scroll and past an end together.
        const beforeX = ui.scrollX + state.overX;
        const beforeY = ui.scrollY + state.overY;
        ui.scrollX += (speed * across) / (page.x * lens) / units.x;
        if ((ui.style.scrollAxis ?? 'both') !== 'x') ui.scrollY += (speed * info.deltaY) / (page.y * lens) / units.y;
        // Kept in range now: what it moved is what a finger holding it goes on from.
        const range = scrollRange(ui);
        ui.scrollX = Math.min(range.maxX, Math.max(0, ui.scrollX));
        ui.scrollY = Math.min(range.maxY, Math.max(0, ui.scrollY));
        state.ownX = ui.scrollX;
        state.ownY = ui.scrollY;
        // Turned while a finger holds it: the finger goes on from where it is now (past an end too,
        // while it bounces), and the turn is no speed of its.
        const drag = state.drag;
        if (drag !== null && drag.bar === null) {
            // Where it is drawn now, scroll and past an end together: back in range, it is all scroll.
            const drawnX = ui.scrollX + state.overX;
            const drawnY = ui.scrollY + state.overY;
            ui.scrollX = Math.min(range.maxX, Math.max(0, drawnX));
            ui.scrollY = Math.min(range.maxY, Math.max(0, drawnY));
            state.overX = drawnX - ui.scrollX;
            state.overY = drawnY - ui.scrollY;
            state.ownX = ui.scrollX;
            state.ownY = ui.scrollY;
            drag.fromX = ui.scrollX + unstretch(state.overX, ui.width) + drag.movedX;
            drag.fromY = ui.scrollY + unstretch(state.overY, ui.height) + drag.movedY;
            state.lastX += ui.scrollX + state.overX - beforeX;
            state.lastY += ui.scrollY + state.overY - beforeY;
        }
    }, (info: TPointerInfo) => {
        // The page keeps its wheel while this box would not answer it, here. Asked between frames:
        // what changed since the last one (rows added when something loaded, a panel over it shrunk)
        // is laid out first, as the frame that hears the turn will.
        if (!listens(store, box)) return false;
        // Every scene: one over it that shrank since uncovers it.
        layoutUi(store, store.get('world').scenes);
        return answers(info);
    });
    pointer.on('down', box, (info: TPointerInfo) => {
        const ui = box.ui;
        // Only the main button drags, as it does a picture: the right one opens a menu.
        if (ui === null || info.button !== 'main') return;
        if (!answers(info)) {
            // A bar shown with nothing to scroll ('always') still takes a press on it as its own.
            if (!canScroll(box) && shown(box) && listens(store, box) && reaches(store, box, info) && onBar(store, box, info) && !aboveTakes(info)) {
                pointer.claimPress(info.pointerId);
            }
            return;
        }
        // One finger drags it at a time: a second one on it leaves the first's drag going (and a
        // second one on its bar is still the bar's, not a press of what is under it).
        const going = state.drag;
        if (going !== null && going.pointerId !== info.pointerId && pointer.touches().some((each) => each.pointerId === going.pointerId)) {
            if (onBar(store, box, info)) pointer.claimPress(info.pointerId);
            return;
        }
        const pinned = pinnedAt(box).pinned;
        state.glide = null;
        // On a scroll bar: its part that is dragged is taken at once (no click under it); its track
        // elsewhere moves a page that way, as a page's bar does.
        const point = localPoint(store, box, info);
        const bars = barsOf(ui);
        const on = (rect: { x: number; y: number; width: number; height: number }): boolean =>
            point !== null && point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;
        let bar: 'x' | 'y' | null = null;
        for (const axis of ['y', 'x'] as const) {
            const geometry = bars[axis];
            if (geometry === null || bar !== null) continue;
            if (on(geometry.thumb)) {
                bar = axis;
            } else if (on(geometry.track) && point !== null) {
                pointer.claimPress(info.pointerId);
                stopSliding(state);
                if (axis === 'y') ui.scrollY += point.y < geometry.thumb.y ? -ui.height : ui.height;
                else ui.scrollX += point.x < geometry.thumb.x ? -ui.width : ui.width;
                return;
            }
        }
        // Caught by the finger: a slide stops, and one past an end is held where it is drawn. How
        // fast it goes is measured from here.
        stopSliding(state);
        state.lastX = ui.scrollX + state.overX;
        state.lastY = ui.scrollY + state.overY;
        const fromX = bar === null ? ui.scrollX + unstretch(state.overX, ui.width) : ui.scrollX;
        const fromY = bar === null ? ui.scrollY + unstretch(state.overY, ui.height) : ui.scrollY;
        if (bar !== null) {
            state.overX = 0;
            state.overY = 0;
        }
        state.drag = {
            pointerId: info.pointerId,
            startX: pinned ? info.screenX : info.worldX,
            startY: pinned ? info.screenY : info.worldY,
            screenX: info.screenX,
            screenY: info.screenY,
            fromX,
            fromY,
            started: bar !== null,
            bar,
            movedX: 0,
            movedY: 0,
        };
        if (bar !== null) pointer.claimPress(info.pointerId);
    });
    pointer.on('move', box, (info: TPointerInfo) => {
        const drag = state.drag;
        const ui = box.ui;
        if (drag === null || ui === null || info.pointerId !== drag.pointerId) return;
        // Its release was missed (the scene was paused, the box hidden): the drag is over.
        if (!stillPressing(pointer, drag.pointerId) || !canScroll(box) || !shown(box)) {
            state.drag = null;
            return;
        }
        const pinned = pinnedAt(box).pinned;
        // How far it went, in the box's own space: a turned list scrolls along its own length.
        const frame = worldPlacementOf(box);
        const movedX = (pinned ? info.screenX : info.worldX) - drag.startX;
        const movedY = (pinned ? info.screenY : info.worldY) - drag.startY;
        const cos = Math.cos(-frame.rotation);
        const sin = Math.sin(-frame.rotation);
        const dx = (movedX * cos - movedY * sin) / (frame.scaleX !== 0 ? frame.scaleX : 1);
        const dy = (movedX * sin + movedY * cos) / (frame.scaleY !== 0 ? frame.scaleY : 1);
        if (!drag.started) {
            // A press on a picture that can be dragged drags the picture, not the list it is in
            // (a slot of an inventory, a card to put in order); with `pictureDrag: 'across'`, only
            // when it goes across the list: along it, the list scrolls (cards to drag out of a row).
            const axis = ui.style.scrollAxis ?? 'both';
            const decides = ui.style.pictureDrag === 'across' && axis !== 'both';
            if (pointer.isDragging(drag.pointerId) && !decides) {
                state.drag = null;
                return;
            }
            // As far on the screen as a picture's drag waits for.
            if (Math.hypot(info.screenX - drag.screenX, info.screenY - drag.screenY) < pointer.dragSlop(info.pointerType)) return;
            if (pointer.isDragging(drag.pointerId)) {
                // Which way it went as seen: turned to the box's axes, not grown to its scale.
                const seenX = Math.abs(movedX * cos - movedY * sin);
                const seenY = Math.abs(movedX * sin + movedY * cos);
                const along = axis === 'y' ? seenY : seenX;
                const across = axis === 'y' ? seenX : seenY;
                if (along < across) {
                    state.drag = null;
                    return;
                }
                pointer.cancelDrag(drag.pointerId);
            }
            drag.started = true;
            // A drag is not a click: what it started on does not take the release as one.
            pointer.forgetPress(drag.pointerId);
        }
        // A hand on it: a glide on its way gives way.
        state.glide = null;
        if (drag.bar !== null) {
            // Along its bar: the whole of the track is the whole of what it holds.
            const geometry = barsOf(ui)[drag.bar];
            const { maxX, maxY } = scrollRange(ui);
            if (geometry === null || geometry.travel <= 0) return;
            if (drag.bar === 'y') ui.scrollY = drag.fromY + (dy * maxY) / geometry.travel;
            else ui.scrollX = drag.fromX + (dx * maxX) / geometry.travel;
            return;
        }
        drag.movedX = dx;
        drag.movedY = dy;
        // Past an end, it holds back more the farther it goes, while it bounces; it stops there otherwise.
        const { maxX, maxY } = scrollRange(ui);
        const bounce = ui.style.scrollBounce === true;
        const toX = drag.fromX - dx;
        const toY = drag.fromY - dy;
        ui.scrollX = Math.min(maxX, Math.max(0, toX));
        ui.scrollY = Math.min(maxY, Math.max(0, toY));
        state.overX = bounce && maxX > 0.5 ? stretch(toX - ui.scrollX, ui.width) : 0;
        state.overY = bounce && maxY > 0.5 ? stretch(toY - ui.scrollY, ui.height) : 0;
    });
    pointer.on('up', box, (info: TPointerInfo) => {
        const drag = state.drag;
        if (drag === null || info.pointerId !== drag.pointerId) return;
        letGo(box.ui, state);
    });
};

/**
 * Whether the pointer a drag is by still presses: on the screen, and for a mouse with the main
 * button (another one held after letting it go does not keep dragging).
 */
const stillPressing = (pointer: TPointerSource, pointerId: number): boolean => {
    const touch = pointer.touches().find((each) => each.pointerId === pointerId);
    if (touch === undefined) return false;
    return touch.pointerType !== 'mouse' || pointer.isMouseDown('main');
};

/** How many of the page's pixels one of the game's is, across and down, as the game is shown now. */
const pageScale = (store: TRuntimeStore, box: TBox): { x: number; y: number } => {
    const canvas = store.get('screen').canvas as { clientWidth?: number; clientHeight?: number } | null;
    const screen = anchorScreenOf(store);
    const shownWidth = canvas?.clientWidth ?? 0;
    const shownHeight = canvas?.clientHeight ?? 0;
    // On a picture, a notch moves the same part of it as it would of the screen.
    const picture = viewOf(box).spriteTexture;
    const part = picture === null || screen === null || screen.height <= 0 ? 1 : screen.height / picture.height;
    // Each way apart: pixels that are not square are shown taller than wide, or the other way.
    return {
        x: shownWidth > 0 && screen !== null && screen.width > 0 ? (shownWidth / screen.width) * part : part,
        y: shownHeight > 0 && screen !== null && screen.height > 0 ? (shownHeight / screen.height) * part : part,
    };
};

/** How fast a slide slower than this, in a box's units a second, stops. */
const SLIDE_STOP = 1;
/** How stiff the spring that brings a box back from past an end is: about a quarter of a second. */
const SPRING = 16;

/**
 * Stops the slide of a box the game put somewhere since it was last settled, the way it was put, and
 * the measure of a drag let go: it was not the drag that moved it there.
 */
const takenOver = (ui: TUi, state: TScrollState): void => {
    if (ui.scrollX !== state.x && ui.scrollX !== state.ownX) {
        state.vx = 0;
        state.overX = 0;
        state.measureX = false;
    }
    if (ui.scrollY !== state.y && ui.scrollY !== state.ownY) {
        state.vy = 0;
        state.overY = 0;
        state.measureY = false;
    }
};

/**
 * Ends a box's drag: where the drag left it is its own doing (not the game's), and how fast it went
 * since the last frame still counts, for a flick let go before a frame passed.
 */
const letGo = (ui: TUi | null, state: TScrollState): void => {
    const drag = state.drag;
    if (drag === null) return;
    state.drag = null;
    if (ui === null) return;
    if (drag.started && drag.bar === null) {
        state.measureX = true;
        state.measureY = true;
    }
    // Where it is drawn (`state.x`, `state.y`) is left for the frame to move what it holds to.
    state.ownX = ui.scrollX;
    state.ownY = ui.scrollY;
};

/** Stops a box sliding: a drag, the wheel or the game took it. */
const stopSliding = (state: TScrollState): void => {
    state.vx = 0;
    state.vy = 0;
    state.measureX = false;
    state.measureY = false;
};

/**
 * How far past an end a box is drawn for a drag that far past it: less, the farther it goes, never
 * as far as the box is long.
 */
const stretch = (past: number, length: number): number => {
    if (past === 0 || !(length > 0)) return 0;
    return Math.sign(past) * length * (1 - 1 / ((Math.abs(past) * 0.55) / length + 1));
};

/** Back from how far past an end a box is drawn to the drag that took it there. */
const unstretch = (drawn: number, length: number): number => {
    if (drawn === 0 || !(length > 0)) return 0;
    const share = Math.min(Math.abs(drawn) / length, 0.999);
    return (Math.sign(drawn) * length * (1 / (1 - share) - 1)) / 0.55;
};

/**
 * A frame of a box that scrolls with nobody's hand on it: a slide goes on, slowing down; one past an
 * end springs back. While a drag holds it, how fast it goes is measured instead, for the slide that
 * follows. `delta` `0` (a frame asked for between frames, or a paused scene) moves nothing.
 */
const slide = (ui: TWritableUi, state: TScrollState, delta: number): void => {
    // A frame that took long (the tab was away) slides no farther than a tenth of a second.
    const step = Math.min(0.1, Math.max(0, delta));
    if (step === 0) return;
    const drag = state.drag;
    // Put somewhere by the game since it was last settled: that way's slide is over, and so is the
    // measure of a drag let go (it was not the drag that moved it).
    if (drag === null) takenOver(ui, state);
    const measuring = drag !== null && drag.started && drag.bar === null;
    if (measuring || state.measureX || state.measureY) {
        // As fast as it went these last frames, the latest counting most; let go since the last
        // frame, its last stretch is measured once more, and it slides from the next. A way the
        // game put it since is not measured: it stays still that way.
        const share = Math.min(1, step * 10);
        if (measuring || state.measureX) state.vx += ((ui.scrollX + state.overX - state.lastX) / step - state.vx) * share;
        else state.vx = 0;
        if (measuring || state.measureY) state.vy += ((ui.scrollY + state.overY - state.lastY) / step - state.vy) * share;
        else state.vy = 0;
        state.measureX = false;
        state.measureY = false;
    } else if (drag !== null || state.glide !== null) {
        stopSliding(state);
    } else {
        const { maxX, maxY } = scrollRange(ui);
        const inertia = ui.style.scrollInertia !== false;
        const keep = Math.min(1, Math.max(0, ui.style.scrollDeceleration ?? 0.135));
        const bounce = ui.style.scrollBounce === true;
        const x = slideAxis(ui.scrollX, state.overX, state.vx, maxX, step, inertia, keep, bounce);
        const y = slideAxis(ui.scrollY, state.overY, state.vy, maxY, step, inertia, keep, bounce);
        if (x.scroll !== ui.scrollX || y.scroll !== ui.scrollY) state.sliding = true;
        ui.scrollX = x.scroll;
        ui.scrollY = y.scroll;
        state.overX = x.over;
        state.overY = y.over;
        state.vx = x.speed;
        state.vy = y.speed;
    }
    state.lastX = ui.scrollX + state.overX;
    state.lastY = ui.scrollY + state.overY;
};

/** One way of `slide`: where it is scrolled, how far past an end, and how fast, a step later. */
const slideAxis = (scroll: number, over: number, speed: number, max: number, step: number, inertia: boolean, keep: number, bounce: boolean): { scroll: number; over: number; speed: number } => {
    if (over !== 0) {
        // Past an end: a spring that settles without going past where it settles.
        let at = over;
        let going = speed;
        for (let left = step; left > 0; left -= 1 / 120) {
            const h = Math.min(left, 1 / 120);
            going += (-SPRING * SPRING * at - 2 * SPRING * going) * h;
            at += going * h;
            if (Math.sign(at) !== Math.sign(over)) {
                at = 0;
                going = 0;
                break;
            }
        }
        if (Math.abs(at) < 0.05 && Math.abs(going) < SLIDE_STOP) {
            at = 0;
            going = 0;
        }
        return { scroll, over: at, speed: going };
    }
    if (speed === 0) return { scroll, over, speed };
    if (!inertia || keep <= 0) return { scroll, over, speed: 0 };
    let to = scroll + speed * step;
    let next = speed * keep ** step;
    if (Math.abs(next) < SLIDE_STOP) next = 0;
    let past = 0;
    if (to < 0 || to > max) {
        const kept = Math.min(max, Math.max(0, to));
        // Into an end: on past it to spring back, while it bounces; stopped there otherwise.
        if (bounce && max > 0.5) past = to - kept;
        else next = 0;
        to = kept;
    }
    return { scroll: to, over: past, speed: next };
};

/**
 * Moves what each box that scrolls holds to where it is scrolled now, with no layout: only their
 * corners move. Run every frame after the layout.
 */
const stepScrollers = (store: TRuntimeStore, delta: number): void => {
    const scrollers = scrollersOf.get(store);
    if (scrollers === undefined || scrollers.size === 0) return;
    for (const box of scrollers) {
        const ui = box.ui as TWritableUi | null;
        const state = scrollStates.get(box);
        if (ui === null || state === undefined || box.destroyed || !ui.laid) continue;
        // A drag whose pointer is no longer pressing ended where nobody heard it.
        if (state.drag !== null) {
            const pointer = store.get('input').pointer;
            if (!stillPressing(pointer, state.drag.pointerId)) letGo(ui, state);
            else if (pointer.isBlocked(box)) {
                // Held when a window came over it: the pointer is kept from it, so the drag is over
                // where it is, with no slide (it would jump by all the finger went while kept when the
                // window goes).
                letGo(ui, state);
                stopSliding(state);
            }
        }
        // On its way somewhere: a step further, eased out, held while its scene is paused.
        const glide = state.glide;
        if (glide !== null && !rootOf(box).paused) {
            glide.time = Math.min(glide.duration, glide.time + Math.max(0, delta));
            const t = glide.duration > 0 ? glide.time / glide.duration : 1;
            const eased = 1 - (1 - t) ** 3;
            ui.scrollX = glide.fromX + (glide.toX - glide.fromX) * eased;
            ui.scrollY = glide.fromY + (glide.toY - glide.fromY) * eased;
            if (t >= 1) state.glide = null;
        }
        slide(ui, state, rootOf(box).paused ? 0 : delta);
        const beforeX = state.x;
        const beforeY = state.y;
        settleScroll(box, ui);
        drawBars(store, box, ui);
        if (ui.scrollX === beforeX && ui.scrollY === beforeY && state.overX === state.drawnOverX && state.overY === state.drawnOverY) continue;
        state.drawnOverX = state.overX;
        state.drawnOverY = state.overY;
        setUiOverscroll(box, state.overX, state.overY);
        const shiftX = ui.style.overflow === 'scroll' ? ui.scrollX + state.overX : 0;
        const shiftY = ui.style.overflow === 'scroll' ? ui.scrollY + state.overY : 0;
        for (const child of box.children) {
            const node = inLayout(child) ? nodes.get(child) : undefined;
            if (node === undefined || child.ui === null) continue;
            (child.ui as TWritableUi).x = node.x - shiftX;
            (child.ui as TWritableUi).y = node.y - shiftY;
        }
    }
};

/** How far a box that scrolls moves what it holds, past an end too while it bounces; none for another. */
const scrollShiftOf = (box: TBox): { readonly x: number; readonly y: number } => {
    const ui = box.ui;
    if (ui === null || ui.style.overflow !== 'scroll') return NO_SHIFT;
    const state = scrollStates.get(box);
    shiftNow.x = ui.scrollX + (state?.overX ?? 0);
    shiftNow.y = ui.scrollY + (state?.overY ?? 0);
    return shiftNow;
};

// Not frozen: one frozen `{ x, y }` slows every text (`tests/xy_shape.test.ts`). Nothing writes into it.
const NO_SHIFT: { readonly x: number; readonly y: number } = { x: 0, y: 0 };
const shiftNow = { x: 0, y: 0 };

/**
 * Scrolls a box that scrolls to `x`, `y` (either left out stays), at once or over `duration`
 * seconds, eased out. A wheel, a drag or another call on the way takes over.
 *
 * @internal
 */
export const scrollBoxTo = (box: TBox, to: { x?: number; y?: number }, duration: number): void => {
    const ui = box.ui as TWritableUi | null;
    if (ui === null || ui.style.overflow !== 'scroll') return;
    const { maxX, maxY } = scrollRange(ui);
    const toX = Math.min(maxX, Math.max(0, to.x ?? ui.scrollX));
    const toY = Math.min(maxY, Math.max(0, to.y ?? ui.scrollY));
    const state = scrollStates.get(box);
    if (state !== undefined) {
        stopSliding(state);
        state.overX = 0;
        state.overY = 0;
    }
    if (!(duration > 0) || state === undefined) {
        if (state !== undefined) state.glide = null;
        ui.scrollX = toX;
        ui.scrollY = toY;
        return;
    }
    state.glide = { fromX: ui.scrollX, fromY: ui.scrollY, toX, toY, time: 0, duration };
};

/**
 * Scrolls the nearest box above `child` that scrolls as little as it takes for `child` to be seen
 * whole inside it (its padding kept clear), at once or over `duration` seconds. Returns that box, or
 * `null` when there is none or `child` is not laid out.
 *
 * @internal
 */
export const scrollBoxToShow = (child: TBox, duration: number): TBox | null => {
    let scroller: TBox | null = null;
    for (let at = aboveOnScreen(child); at !== null; at = aboveOnScreen(at)) {
        if (at.ui?.style.overflow === 'scroll') {
            scroller = at;
            break;
        }
    }
    const ui = scroller?.ui;
    const own = child.ui;
    if (scroller === null || ui === null || ui === undefined || !ui.laid || own === null || !own.laid) return null;
    // Its rectangle where it is drawn (its own placement and those between them counted), brought
    // into the scroller's space, then where it is in what the scroller holds: its scroll added back.
    const frame = placementInside(child, IDENTITY);
    const room = placementInside(scroller, IDENTITY);
    if (room.scaleX === 0 || room.scaleY === 0) return null;
    const back = Math.cos(-room.rotation);
    const side = Math.sin(-room.rotation);
    const put = scrollStates.get(scroller);
    // Drawn past an end while it bounces: that much farther.
    const drawnX = (put?.x ?? ui.scrollX) + (put?.drawnOverX ?? 0);
    const drawnY = (put?.y ?? ui.scrollY) + (put?.drawnOverY ?? 0);
    const cos = Math.cos(frame.rotation);
    const sin = Math.sin(frame.rotation);
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let corner = 0; corner < 4; corner++) {
        const cx = (corner === 1 || corner === 2 ? own.width : 0) * frame.scaleX;
        const cy = (corner >= 2 ? own.height : 0) * frame.scaleY;
        const dx = frame.x + cx * cos - cy * sin - room.x;
        const dy = frame.y + cx * sin + cy * cos - room.y;
        // Back by the scroll it is drawn at now (the last one put), not one asked for since.
        const x = (dx * back - dy * side) / room.scaleX + drawnX;
        const y = (dx * side + dy * back) / room.scaleY + drawnY;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
    }
    const pad = ui.padding;
    const fit = (from: number, to: number, scroll: number, size: number, before: number, after: number): number => {
        if (from - before < scroll) return from - before;
        if (to + after > scroll + size) return Math.min(from - before, to + after - size);
        return scroll;
    };
    scrollBoxTo(scroller, {
        x: fit(left, right, ui.scrollX, ui.width, pad.left, pad.right),
        y: fit(top, bottom, ui.scrollY, ui.height, pad.top, pad.bottom),
    }, duration);
    return scroller;
};

/** Whether anything above a box, or the box, is pinned to the screen. */
const pinnedAt = (box: TBox): { pinned: boolean; above: boolean } => {
    let above = false;
    // Only up to the picture it is drawn in, if any: that is its screen.
    for (let at = aboveOnScreen(box); at !== null; at = aboveOnScreen(at)) {
        if (at.screenSpace) {
            above = true;
            break;
        }
    }
    return { pinned: above || box.screenSpace, above };
};

/** Where the device covers the screen, for a root that keeps clear of it. */
const feedSafe = (into: Inputs, safe: TSafeInsets | null): void => {
    into.feed(safe?.top);
    into.feed(safe?.right);
    into.feed(safe?.bottom);
    into.feed(safe?.left);
};

const layoutRoot = (root: TBox, game: { width: number; height: number } | null, whole: boolean): void => {
    const { pinned, above } = pinnedAt(root);
    // Inside a picture, the picture is the screen, and what is in it with no camera is on it as it is.
    const view = viewOf(root);
    const screen = view.spriteTexture ?? game;
    const room = pinned || (view.spriteTexture !== null && view.camera2d === null && view.spriteTexture.sees !== 'world') ? screen : null;
    const anchor = !above && root.screenSpace ? root.anchorTo : null;
    // Pinned to the screen, a root that keeps clear of the notch.
    let safe: TSafeInsets | null = null;
    if (room !== null && view.spriteTexture === null && root.ui!.style.safeArea === true && layingOut !== null) {
        const insets = safeInsetsOf(layingOut);
        if (insets.top > 0 || insets.right > 0 || insets.bottom > 0 || insets.left > 0) safe = insets;
    }

    let kept = inputs.get(root);
    const check = new Inputs();
    if (kept !== undefined) {
        check.values = kept;
        feedSafe(check, safe);
        check.feed(room?.width);
        check.feed(room?.height);
        check.feed(whole);
        check.feed(anchor?.x);
        check.feed(anchor?.y);
        feedBox(root, check);
        if (check.same && check.at === kept.length) {
            return;
        }
    }

    // Laid out again while a box whose bars take room only while shown found they came or went:
    // what it holds is laid clear of them, as a page does when its bar comes. Each time from no room
    // kept, so a bar no longer needed goes; a few times at most (one per box inside another), and
    // laid out again next frame if it still has not settled.
    // Left unsettled last time (boxes inside boxes, each waiting on the one around it): it goes on
    // from where it got to, rather than from none again.
    if (!unsettled.has(root)) forgetBars(root);
    // Each pass settles the scrolls against what it laid: put back before the next, so only the last
    // one, for the final size, keeps a scroll in range.
    const scrolls = scrollsUnder(root);
    let settled = false;
    const passes = 2 + 2 * Math.min(32, autoBarsUnder(root));
    for (let pass = 0; pass < passes; pass++) {
        if (pass > 0) putScrollsBack(scrolls);
        const node = nodeOf(root, safe);
        solveUi(node, room, whole);
        // The same point of the screen and of the root: a root pinned by its middle has its middle on the
        // screen's.
        if (anchor !== null) {
            // On whole pixels where it ends up on the screen (the screen's point plus this), so a root
            // as big as an odd screen, pinned by its middle, still starts at its corner.
            const atX = anchor.x * (screen?.width ?? 0);
            const atY = anchor.y * (screen?.height ?? 0);
            node.x = whole ? Math.round(atX - anchor.x * node.width) - atX : -anchor.x * node.width;
            node.y = whole ? Math.round(atY - anchor.y * node.height) - atY : -anchor.y * node.height;
        }
        write(root, node, 0, 0);
        if (!barsCameOrWent(root)) {
            settled = true;
            break;
        }
    }

    // Written down after, so the sizes it wrote (a text's `maxWidth`) are what is compared next time.
    const record = new Inputs();
    record.writing = true;
    feedSafe(record, safe);
    record.feed(room?.width);
    record.feed(room?.height);
    record.feed(whole);
    record.feed(anchor?.x);
    record.feed(anchor?.y);
    feedBox(root, record);
    kept = record.values;
    // Those that move to their new places over a `layoutTransition` set off from where they were seen.
    noteUiMoves(layingOut, root, scrollShiftOf);
    if (settled) {
        inputs.set(root, kept);
        unsettled.delete(root);
    } else {
        inputs.delete(root);
        unsettled.add(root);
    }
};

/**
 * Lays out every UI of these scenes where something it depends on changed since last time: the
 * room it is given, a field of a `ui`, a text's words, a picture's size, a child added, removed or
 * hidden. A UI where nothing changed is looked over and left; a game with no UI is not looked at.
 *
 * @param store The game.
 * @param scenes Its running scenes.
 *
 * @internal
 */
export const layoutUi = (store: TRuntimeStore, scenes: readonly TBox[], delta = 0): void => {
    // The rows of the lists whose store changed, made and taken out before anything is shown on them.
    stepUiLists(store);
    // Bindings whose store was made since the last frame start showing it now: any box, UI or not.
    stepUiBinds(store);
    // What each text with a key says, in the language the game is in: any box, UI or not.
    stepKeyedTexts(store);
    // And the numbers they brought a control (a bar's value), before it is drawn.
    stepUiControls(store);
    const own = uiBoxesOf.get(store);
    if ((own === undefined || own.size === 0) && looseBoxes.size === 0) {
        // A game whose last UI just went lets go of those that were on their way.
        stepUiMoves(store, delta);
        return;
    }
    const screen = anchorScreenOf(store);
    const whole = store.get('config').pixelSnap !== 'off';
    layingOut = store;
    try {
        pinUiFollowers(store);
        // How they look this frame first, every one; then those on their way to where the last layout
        // put them go on, as they say now (a theme that just took their transition away puts them
        // there), before this one may move them again: one moved now is drawn this frame where it was.
        rootsOf(store, own, scenes, delta, ownRootsNow);
        rootsOf(null, looseBoxes, scenes, delta, looseRootsNow);
        stepUiMoves(store, delta);
        for (const root of ownRootsNow) layoutRoot(root, screen, whole);
        for (const root of looseRootsNow) layoutRoot(root, screen, whole);
        // At the size they were just laid out to, over what they follow as the camera sees it now.
        stepUiFollowers(store, scenes, delta);
    } finally {
        ownRootsNow.length = 0;
        looseRootsNow.length = 0;
        layingOut = null;
    }
    stepScrollers(store, delta);
};

/** The roots laid out this frame, kept between frames to make no list each one. */
const ownRootsNow: TBox[] = [];
const looseRootsNow: TBox[] = [];

/**
 * The roots of these boxes in the running scenes, styled for this frame (their theme, their states)
 * before any is laid out: a theme gives room, and a root under a box with a UI (past a group without
 * one) is styled by that box's walk, with what its texts take from above, before it is laid out.
 */
const rootsOf = (store: TRuntimeStore | null, boxes: Set<TBox> | undefined, scenes: readonly TBox[], delta: number, roots: TBox[]): void => {
    roots.length = 0;
    if (boxes === undefined) return;
    for (const box of boxes) {
        if (box.destroyed || (box.parent !== null && box.parent.ui !== null && box.spriteTexture === null)) {
            continue;
        }
        let scene = box;
        while (scene.parent !== null) scene = scene.parent;
        if (!scenes.includes(scene)) {
            continue;
        }
        roots.push(box);
    }
    for (const box of roots) styleUiRoot(store, box, delta);
};

/**
 * Forgets what a root was last laid out from, so the next `layoutUi` lays it out again. For a tool
 * that changed something the layout cannot see (a font that arrived), and for tests.
 *
 * @internal
 */
export const forgetUiLayout = (root: TBox): void => {
    inputs.delete(root);
};

/**
 * A picture's size as its author gave it, for what saves a scene: not the one a box that fits it
 * wrote, which is the screen's. `undefined` where it had none (its texture's).
 *
 * @internal
 */
export const authoredSpriteSize = (sprite: TSprite): { width: number | undefined; height: number | undefined } => {
    const kept = fittedSize.get(sprite);
    if (kept === undefined) {
        return { width: sprite.width, height: sprite.height };
    }
    return {
        width: sprite.width === kept.wroteWidth ? kept.width : sprite.width,
        height: sprite.height === kept.wroteHeight ? kept.height : sprite.height,
    };
};

/**
 * A nine-slice's size as its author gave it, for what saves a scene: not the one a layout stretched it
 * to, which is the screen's.
 *
 * @internal
 */
export const authoredNineSize = (nine: TNineSlice): { width: number; height: number } => {
    const kept = writtenSize.get(nine);
    if (kept === undefined) {
        return { width: nine.width, height: nine.height };
    }
    return {
        width: nine.width === kept.wroteWidth ? kept.width : nine.width,
        height: nine.height === kept.wroteHeight ? kept.height : nine.height,
    };
};

/**
 * A rectangle of a box's shapes as its author drew it, for what saves a scene: not where a layout
 * stretched it, which is the screen's.
 *
 * @internal
 */
export const authoredRect = (rect: TShapeRect): { x: number; y: number; width: number; height: number } => {
    const kept = writtenRect.get(rect);
    if (kept === undefined) {
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }
    return {
        x: rect.x === kept.wrote.x ? kept.x : rect.x,
        y: rect.y === kept.wrote.y ? kept.y : rect.y,
        width: rect.width === kept.wrote.width ? kept.width : rect.width,
        height: rect.height === kept.wrote.height ? kept.height : rect.height,
    };
};

/**
 * The box of a UI that follows something seen at a point of the screen what is pinned is laid out on,
 * or `null`: the last drawn there, with what cuts or masks it taken into account. Whether its scene is
 * paused does not matter: it is for a tool.
 *
 * @internal
 */
export const uiFollowerAt = (store: TRuntimeStore, x: number, y: number): TBox | null => {
    const info = { screenX: x, screenY: y } as TPointerInfo;
    // What was drawn may have stopped following since.
    const on = (box: TBox): boolean => !box.destroyed && followerOf(box) !== null && shown(box) && reaches(store, box, info);
    // What lays out others and draws nothing itself, under any that does.
    const within = (box: TBox): TBox | null => {
        for (let i = box.children.length - 1; i >= 0; i--) {
            const found = within(box.children[i]!);
            if (found !== null) return found;
        }
        return box.ui !== null && on(box) ? box : null;
    };
    const scenes = store.get('world').scenes;
    for (let i = scenes.length - 1; i >= 0; i--) {
        // One waiting to be shown is not drawn, and keeps what it last drew.
        const drawn = scenes[i]!.held ? null : followersOver(scenes[i]!);
        if (drawn === null) continue;
        for (let at = drawn.to - 1; at >= drawn.from; at--) {
            if (on(drawn.boxes[at]!)) return drawn.boxes[at]!;
        }
        for (let at = drawn.to - 1; at >= drawn.from; at--) {
            const root = followerOf(drawn.boxes[at]!);
            if (root === null || (at < drawn.to - 1 && followerOf(drawn.boxes[at + 1]!) === root)) continue;
            const found = within(root);
            if (found !== null) return found;
        }
    }
    return null;
};

/**
 * Whether the pointer is on a box of a UI where it can be touched: shown, its scene listening, inside
 * it and every box it is in that cuts, and not on the scroll bar of a box it is in (drawn over it).
 *
 * @internal
 */
export const uiPointOn = (store: TRuntimeStore, box: TBox, info: TPointerInfo): boolean => {
    if (box.ui === null || !box.ui.laid || !shown(box) || !listens(store, box) || !reaches(store, box, info)) return false;
    // Its own bar too: a button that scrolls is not pressed by a click on its bar.
    for (let at: TBox | null = box; at !== null; at = aboveOnScreen(at)) {
        // The bar of a list a window over the rest keeps from the pointer covers nothing.
        if (at.ui !== null && at.ui.style.overflow === 'scroll' && !store.get('input').pointer.isBlocked(at) && onBar(store, at, info)) return false;
    }
    return true;
};

/**
 * Where a box with `ui` is on the screen, as its scene's camera shows it (where it is, for one pinned
 * to the screen): the rectangle around its corners there, turned with it and everything it is in.
 * `null` while it is not laid out.
 *
 * @internal
 */
export const uiScreenRect = (store: TRuntimeStore, box: TBox): { x: number; y: number; width: number; height: number } | null => {
    const ui = box.ui;
    if (ui === null || !ui.laid) return null;
    const place = worldPlacementOf(box);
    const cos = Math.cos(place.rotation);
    const sin = Math.sin(place.rotation);
    const camera = pinnedAt(box).pinned ? null : flatCameraOf(box, store.get('config').pixelSnap);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [lx, ly] of [[0, 0], [ui.width, 0], [0, ui.height], [ui.width, ui.height]] as const) {
        const sx = lx * place.scaleX;
        const sy = ly * place.scaleY;
        const world = { x: place.x + sx * cos - sy * sin, y: place.y + sx * sin + sy * cos };
        const seen = camera === null ? world : applyView2d(camera, world);
        xs.push(seen.x);
        ys.push(seen.y);
    }
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

/**
 * Where a screen point is in a box with `ui`, in its own pixels from its top-left corner: undone the
 * way it is turned and stretched with everything it is in, and through its scene's camera. `null`
 * while it is not laid out, or squashed flat.
 *
 * @internal
 */
export const uiLocalPoint = (store: TRuntimeStore, box: TBox, screenX: number, screenY: number): { x: number; y: number } | null => {
    const ui = box.ui;
    if (ui === null || !ui.laid) return null;
    const place = worldPlacementOf(box);
    if (place.scaleX === 0 || place.scaleY === 0) return null;
    const pinned = pinnedAt(box).pinned;
    const world = pinned ? { x: screenX, y: screenY } : unapplyView2d(flatCameraOf(box, store.get('config').pixelSnap), { x: screenX, y: screenY });
    const dx = world.x - place.x;
    const dy = world.y - place.y;
    const cos = Math.cos(place.rotation);
    const sin = Math.sin(place.rotation);
    return { x: (dx * cos + dy * sin) / place.scaleX, y: (-dx * sin + dy * cos) / place.scaleY };
};

/**
 * Whether a box and every box it is in are shown, and are not destroyed.
 *
 * @internal
 */
export const uiShown = (box: TBox): boolean => shown(box);

/**
 * Whether a box's scene hears the player now: not paused, not held, not behind the splash.
 *
 * @internal
 */
export const uiListens = (store: TRuntimeStore, box: TBox): boolean => listens(store, box);

/**
 * Whether `box` is drawn after `other`, over it.
 *
 * @internal
 */
export const uiDrawnAfter = (store: TRuntimeStore, box: TBox, other: TBox): boolean => drawnAfter(store, box, other);

/**
 * Whether `box` is `outer` or inside it.
 *
 * @internal
 */
export const uiWithin = (box: TBox, outer: TBox): boolean => box === outer || isInside(box, outer);

/**
 * Whether the press `pointerId` is doing became a drag of a box that scrolls: no click of what it
 * started on.
 *
 * @internal
 */
export const scrollDragOf = (store: TRuntimeStore, pointerId: number): boolean => {
    const scrollers = scrollersOf.get(store);
    if (scrollers === undefined) return false;
    for (const box of scrollers) {
        const drag = scrollStates.get(box)?.drag;
        if (drag !== null && drag !== undefined && drag.pointerId === pointerId && drag.started) return true;
    }
    return false;
};
