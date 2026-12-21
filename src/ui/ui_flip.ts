import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store';
import type { TEaseFn } from '../math/easing/types/t_ease_fn';
import { MOTION_EASES } from '../motion/motion_eases';
import { easeOutQuad } from '../math/easing/functions/ease_out_quad';
import { isShownOnlyBox } from '../game_systems/game_systems';
import { uiLaidStyleOf } from './theme/style_ui';

/**
 * A box with a `layoutTransition` going to where a new layout put it: drawn from where it was seen,
 * the distance left shrinking to none, through how it is drawn (`ui_present.ts`). The layout is never
 * run on the way: only where it is drawn moves.
 */
type TFlip = {
    /** Where the layout last put it, in its parent's room before any scroll: a scroll moves it at once, never over time. */
    x: number;
    y: number;
    /** How far from there it is drawn now, and was when it set off. */
    offX: number;
    offY: number;
    fromX: number;
    fromY: number;
    elapsed: number;
    duration: number;
    ease: TEaseFn;
};

const flips = new WeakMap<TBox, TFlip>();

/** The boxes of each game on their way, stepped each frame until they arrive. */
const moving = new WeakMap<TRuntimeStore, Set<TBox>>();

const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/** How long a box takes to its new place and along which curve, as it says now; a duration of `0` for none. */
const settingsOf = (box: TBox): { duration: number; ease: TEaseFn } => {
    const style = uiLaidStyleOf(box);
    const duration = Math.max(0, finite(style.layoutTransition, 0));
    const ease = (style.layoutEasing !== undefined ? MOTION_EASES[style.layoutEasing] : undefined) ?? easeOutQuad;
    return { duration, ease };
};

/** Lets a box go: no place kept, nothing on its way. */
const forget = (store: TRuntimeStore, box: TBox): void => {
    flips.delete(box);
    moving.get(store)?.delete(box);
};

/** The boxes whose letting go at their end is already asked for. */
const forgotten = new WeakSet<TBox>();

/** How far a box's parent scrolls what it holds: its place before that is what is compared. */
export type TUiScrollShift = (parent: TBox) => { x: number; y: number };

const note = (store: TRuntimeStore, box: TBox, instant: boolean, shiftOf: TUiScrollShift): void => {
    const ui = box.ui;
    if (ui === null) return;
    const { duration, ease } = settingsOf(box);
    if (duration <= 0 || !ui.laid) {
        if (flips.has(box)) forget(store, box);
        return;
    }
    // The scroll of what a picture sits in moves nothing on the picture.
    const shift = box.parent === null || box.spriteTexture !== null ? null : shiftOf(box.parent);
    const x = ui.x + (shift?.x ?? 0);
    const y = ui.y + (shift?.y ?? 0);
    let flip = flips.get(box);
    if (flip === undefined) {
        // Its first place: nowhere to come from.
        flips.set(box, { x, y, offX: 0, offY: 0, fromX: 0, fromY: 0, elapsed: 0, duration, ease });
        if (!forgotten.has(box)) {
            forgotten.add(box);
            box.cleanups.push(() => forget(store, box));
        }
        return;
    }
    flip.duration = duration;
    flip.ease = ease;
    if (flip.x === x && flip.y === y) return;
    // From where it is seen now (perhaps on its way already), to its new place.
    flip.fromX = flip.x + flip.offX - x;
    flip.fromY = flip.y + flip.offY - y;
    flip.x = x;
    flip.y = y;
    flip.elapsed = 0;
    if (instant) {
        flip.offX = 0;
        flip.offY = 0;
        return;
    }
    flip.offX = flip.fromX;
    flip.offY = flip.fromY;
    let set = moving.get(store);
    if (set === undefined) {
        set = new Set();
        moving.set(store, set);
    }
    set.add(box);
};

const walk = (store: TRuntimeStore, box: TBox, instant: boolean, shiftOf: TUiScrollShift): void => {
    note(store, box, instant, shiftOf);
    for (const child of box.children) {
        if (child.ui !== null && child.spriteTexture === null && !child.destroyed) walk(store, child, instant, shiftOf);
    }
};

/**
 * After a UI was laid out: each of its boxes with a `layoutTransition` that the layout moved sets off
 * from where it was seen. In a scene only shown (an editor's), it is at its new place at once.
 *
 * @internal
 */
export const noteUiMoves = (store: TRuntimeStore | null, root: TBox, shiftOf: TUiScrollShift): void => {
    if (store === null) return;
    walk(store, root, isShownOnlyBox(store, root), shiftOf);
};

/**
 * Moves the boxes of a game on their way to where their layout put them, `delta` seconds on.
 *
 * @internal
 */
export const stepUiMoves = (store: TRuntimeStore, delta: number): void => {
    const set = moving.get(store);
    if (set === undefined || set.size === 0) return;
    for (const box of set) {
        const flip = flips.get(box);
        if (flip === undefined || box.destroyed) {
            set.delete(box);
            continue;
        }
        // As it says now: a transition taken away (or a theme that gives none) puts it there at once.
        const { duration, ease } = settingsOf(box);
        flip.duration = duration;
        flip.ease = ease;
        flip.elapsed += Math.max(0, delta);
        const k = flip.duration <= 0 ? 1 : Math.min(1, flip.elapsed / flip.duration);
        if (k >= 1) {
            flip.offX = 0;
            flip.offY = 0;
            set.delete(box);
            continue;
        }
        const left = 1 - flip.ease(k);
        flip.offX = flip.fromX * left;
        flip.offY = flip.fromY * left;
    }
};

/**
 * How far from where its layout put it a box is drawn on its way there (`0` once there), or
 * `undefined` for one that never moved.
 *
 * @internal
 */
export const uiMoveOf = (box: TBox): { readonly offX: number; readonly offY: number } | undefined => flips.get(box);

/**
 * How many boxes of a game are on their way. For tests.
 *
 * @internal
 */
export const uiMovesOf = (store: TRuntimeStore): number => moving.get(store)?.size ?? 0;
