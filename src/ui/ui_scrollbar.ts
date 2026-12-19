import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store';
import type { TColorOption } from '../color';
import { getColor } from '../color';
import type { TShapeRect, TShapes } from '../gameobjects/shapes/types/t_shapes';
import { createShapes } from '../gameobjects/shapes';
import { useSpawn } from '../hooks/spawn/use_spawn';
import { getActiveBox } from '../store/active_box';
import { withActiveBox, withActiveGame } from '../store';
import type { TUi } from './types/t_ui';

/** A rectangle in a box's own space. */
type TRect = { x: number; y: number; width: number; height: number };

/** One scroll bar of a box: its track, the part that is dragged, and how far that part can go. */
export type TBarGeometry = { track: TRect; thumb: TRect; travel: number };

/** Which of a box's scroll bars are shown: the one across its bottom and the one down its right edge. */
export type TBarsShowing = { across: boolean; down: boolean };

/**
 * Where a box's scroll bars are, down its right edge (`y`) and across its bottom (`x`). Always written
 * `y` first: see tests/xy_shape.test.ts.
 */
export type TBarsGeometry = { x: TBarGeometry | null; y: TBarGeometry | null };

const DEFAULT_SIZE = 2;

/**
 * The room a box that scrolls keeps for its bars, at its right (for the one down it) and at its
 * bottom (for the one across): as thick as each bar where its `scrollbarSpace` keeps room for it
 * always (`'keep'`), or where it takes room while shown (`'auto'`) and `showing` says it is.
 *
 * @internal
 */
export const barRoomOf = (style: TUi['style'], showing: TBarsShowing): { right: number; bottom: number } => {
    const space = style.scrollbarSpace ?? 'over';
    const mode = style.scrollbar ?? 'auto';
    if (style.overflow !== 'scroll' || mode === 'none' || space === 'over') return { right: 0, bottom: 0 };
    const size = Math.max(0, style.scrollbarSize ?? DEFAULT_SIZE);
    const axis = style.scrollAxis ?? 'both';
    const keep = space === 'keep' || mode === 'always';
    return {
        right: axis !== 'x' && (keep || showing.down) ? size : 0,
        bottom: axis !== 'y' && (keep || showing.across) ? size : 0,
    };
};

const DEFAULT_THUMB: TColorOption = { r: 1, g: 1, b: 1, a: 0.5 };

/**
 * Where a box that scrolls draws its scroll bars now, in its own space: each one while its axis
 * scrolls and its `scrollbar` says to show it. The part that is dragged is as long, of the track,
 * as the box is of what it holds, and never shorter than twice the bar is thick.
 *
 * @internal
 */
export const barsOf = (ui: TUi): TBarsGeometry => {
    const style = ui.style;
    const mode = style.scrollbar ?? 'auto';
    if (style.overflow !== 'scroll' || mode === 'none') return { y: null, x: null };
    const axis = style.scrollAxis ?? 'both';
    const size = Math.max(0, style.scrollbarSize ?? DEFAULT_SIZE);
    if (size === 0) return { y: null, x: null };
    const maxX = Math.max(0, ui.contentWidth - ui.width);
    const maxY = Math.max(0, ui.contentHeight - ui.height);
    const showY = axis !== 'x' && (mode === 'always' || maxY > 0.5);
    const showX = axis !== 'y' && (mode === 'always' || maxX > 0.5);
    // Both: each stops short of the corner the other one takes.
    const lengthY = ui.height - (showX ? size : 0);
    const lengthX = ui.width - (showY ? size : 0);
    const bar = (length: number, shown: number, content: number, scroll: number, max: number): { at: number; long: number; travel: number } => {
        const long = Math.min(length, Math.max(size * 2, content > 0 ? (length * shown) / content : length));
        const travel = Math.max(0, length - long);
        return { at: max > 0 ? (travel * scroll) / max : 0, long, travel };
    };
    let y: TBarGeometry | null = null;
    if (showY && lengthY > 0) {
        const b = bar(lengthY, ui.height, ui.contentHeight, ui.scrollY, maxY);
        const x0 = ui.width - size;
        y = { track: { x: x0, y: 0, width: size, height: lengthY }, thumb: { x: x0, y: b.at, width: size, height: b.long }, travel: b.travel };
    }
    let x: TBarGeometry | null = null;
    if (showX && lengthX > 0) {
        const b = bar(lengthX, ui.width, ui.contentWidth, ui.scrollX, maxX);
        const y0 = ui.height - size;
        x = { track: { x: 0, y: y0, width: lengthX, height: size }, thumb: { x: b.at, y: y0, width: b.long, height: size }, travel: b.travel };
    }
    return { y, x };
};

/** What draws a box's scroll bars: a box of its own inside it, kept last so it is drawn over what it holds. */
type TBarPieces = { holder: TBox; shapes: TShapes; trackY: TShapeRect; thumbY: TShapeRect; trackX: TShapeRect; thumbX: TShapeRect };
const pieces = new WeakMap<TBox, TBarPieces>();

/** Colours already said to be none, so a wrong one is said once. */
const toldColor = new WeakSet<TBox>();

/** A colour of the style, or the default when it is none (said once). */
const colorFor = (box: TBox, given: TColorOption | undefined, fallback: TColorOption | null): TColorOption | null => {
    if (given === undefined) return fallback;
    try {
        getColor(given);
        return given;
    } catch {
        if (!toldColor.has(box)) {
            toldColor.add(box);
            console.warn(`[NacatamalOn] useUi: '${box.name}' has a scroll bar colour that is not one (${JSON.stringify(given)}); the default is drawn.`);
        }
        return fallback;
    }
};

const rect = (): TShapeRect => ({ type: 'rect', x: 0, y: 0, width: 0, height: 0, visible: false });

/** The box the bars are drawn by: made the first time it is needed, and left out of a saved scene. */
const ScrollBar = (out: { pieces: TBarPieces | null }): void => {
    const trackY = rect();
    const thumbY = rect();
    const trackX = rect();
    const thumbX = rect();
    const shapes = createShapes({ shapes: [trackY, trackX, thumbY, thumbX] });
    // The ones drawn are those in its list: kept to move and colour them.
    const [ty, tx, uy, ux] = shapes.shapes as TShapeRect[];
    out.pieces = { holder: getActiveBox()!, shapes, trackY: ty!, trackX: tx!, thumbY: uy!, thumbX: ux! };
};

/**
 * Draws a box's scroll bars as they are now: made the first time one shows, moved and coloured
 * every frame, hidden while none shows.
 *
 * @internal
 */
export const drawBars = (store: TRuntimeStore, box: TBox, ui: TUi): void => {
    const bars = barsOf(ui);
    let made = pieces.get(box);
    if (made === undefined || made.holder.destroyed || made.holder.parent !== box) {
        if (bars.x === null && bars.y === null) return;
        const out: { pieces: TBarPieces | null } = { pieces: null };
        withActiveGame(store, () => withActiveBox(store, box, () => useSpawn(ScrollBar, 'ScrollBar')(out)));
        if (out.pieces === null) return;
        made = out.pieces;
        // The engine's, not the author's: never written down with the scene, as a box spawned while
        // it plays is not (made inside the box, it would otherwise count as built with it).
        made.holder.spawned = true;
        pieces.set(box, made);
    }
    // Last of what the box holds, so drawn over it: a row added after it is moved under it.
    const children = box.children;
    if (children[children.length - 1] !== made.holder) {
        const at = children.indexOf(made.holder);
        if (at >= 0) {
            children.splice(at, 1);
            children.push(made.holder);
        }
    }
    const thumb = colorFor(box, ui.style.scrollbarColor, DEFAULT_THUMB);
    const track = colorFor(box, ui.style.scrollbarTrack, null);
    const place = (shape: TShapeRect, at: TRect | null, fill: TColorOption | null): void => {
        shape.visible = at !== null && fill !== null;
        if (at === null) return;
        shape.x = at.x;
        shape.y = at.y;
        shape.width = at.width;
        shape.height = at.height;
        shape.fill = fill;
    };
    place(made.trackY, bars.y?.track ?? null, track);
    place(made.thumbY, bars.y?.thumb ?? null, thumb);
    place(made.trackX, bars.x?.track ?? null, track);
    place(made.thumbX, bars.x?.thumb ?? null, thumb);
};

/**
 * Whether a box holds `child` as the box its scroll bars are drawn by.
 *
 * @internal
 */
export const isScrollBarOf = (box: TBox, child: TBox): boolean => pieces.get(box)?.holder === child;
