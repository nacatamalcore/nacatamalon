import { uiMoveOf } from './ui_flip';
import type { TUiKept } from './follow/follow_frame';
import type { TBox } from '../box/types/t_box';
import type { TColor } from '../color';
import { uiLookColor, uiShownLookOf } from './theme/style_ui';
import type { TTransform2d } from '../gameobjects/types/t_transform_2d';

/**
 * How a box in a UI is drawn on top of where the layout put it: moved, grown and turned about a point
 * of its rectangle, and what multiplies the colour of everything in it. Read, never written: what
 * makes it is the box's style (`offsetX`, `scale`, `opacity`, `tint`...).
 *
 * @internal
 */
export type TUiPresent = {
    offsetX: number;
    offsetY: number;
    scale: number;
    rotation: number;
    pivotX: number;
    pivotY: number;
    /** What multiplies its colour and what is in it, `a` its opacity; `null` for nothing. */
    shade: TColor | null;
    /** Where `shade` is written, kept per box. */
    color: TColor;
};

const presents = new WeakMap<TBox, TUiPresent>();

const finite = (value: number | undefined, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** A number of its own style, over the one its theme draws it as, over `fallback`. */
const said = (own: number | undefined, shown: number | undefined, fallback: number): number =>
    own === undefined && shown === undefined ? fallback : finite(own, finite(shown, fallback));

/**
 * How a box in a UI is drawn on top of where the layout put it, or `null` when it is drawn as it is
 * laid out, which is most boxes. Its own style's values first, then what its theme draws it as (its
 * states, on their way through a `transition`). A box not laid out yet has no rectangle to grow
 * about, and is drawn as it is.
 *
 * Good until the next call for the same box.
 *
 * @internal
 */
export const uiPresentOf = (box: TBox): TUiPresent | null => {
    const ui = box.ui;
    if (ui === null || !ui.laid) {
        return null;
    }
    // What it is drawn moved by, and how far it still is from where a new layout put it.
    // Looked up once: this is asked of every box of a UI, more than once a frame.
    const { style } = ui;
    const look = uiShownLookOf(box);
    const move = uiMoveOf(box);
    const offsetX = said(style.offsetX, look?.offsetX, 0) + (move?.offX ?? 0);
    const offsetY = said(style.offsetY, look?.offsetY, 0) + (move?.offY ?? 0);
    const scale = said(style.scale, look?.scale, 1);
    // And what it follows makes it: an arrow turned to what it points at, a UI that fades far away.
    const { follow, turn } = ui as TUiKept;
    const rotation = said(style.rotation, look?.rotation, 0) + turn;
    const own = Math.min(1, Math.max(0, said(style.opacity, look?.opacity, 1)));
    const opacity = follow === null ? own : own * follow.opacity;
    const tint = style.tint === undefined ? look?.tint : uiLookColor(box, 'tint');
    const tinted = tint !== undefined && (tint.r !== 1 || tint.g !== 1 || tint.b !== 1 || tint.a !== 1);
    if (offsetX === 0 && offsetY === 0 && scale === 1 && rotation === 0 && opacity === 1 && !tinted) {
        return null;
    }
    let present = presents.get(box);
    if (present === undefined) {
        present = { offsetX: 0, offsetY: 0, scale: 1, rotation: 0, pivotX: 0.5, pivotY: 0.5, shade: null, color: { r: 1, g: 1, b: 1, a: 1 } };
        presents.set(box, present);
    }
    present.offsetX = offsetX;
    present.offsetY = offsetY;
    present.scale = scale;
    present.rotation = rotation;
    present.pivotX = finite(ui.style.pivot?.x, 0.5);
    present.pivotY = finite(ui.style.pivot?.y, 0.5);
    if (opacity === 1 && !tinted) {
        present.shade = null;
    } else {
        const color = present.color;
        color.r = tint?.r ?? 1;
        color.g = tint?.g ?? 1;
        color.b = tint?.b ?? 1;
        color.a = (tint?.a ?? 1) * opacity;
        present.shade = color;
    }
    return present;
};

/**
 * Where a box in a UI is drawn in its parent's space, before its own transform: its corner from the
 * layout (`x`, `y`), then its presentation about its pivot. Into `out`.
 *
 * @internal
 */
export const uiPresentPlace = (box: TBox, present: TUiPresent, out: TTransform2d): TTransform2d => {
    const ui = box.ui!;
    const px = present.pivotX * ui.width;
    const py = present.pivotY * ui.height;
    const s = present.scale;
    const cos = present.rotation === 0 ? 1 : Math.cos(present.rotation);
    const sin = present.rotation === 0 ? 0 : Math.sin(present.rotation);
    // The pivot stays where it is laid out: the corner is put where growing and turning about it
    // leaves it.
    out.x = ui.x + present.offsetX + px - (cos * s * px - sin * s * py);
    out.y = ui.y + present.offsetY + py - (sin * s * px + cos * s * py);
    out.rotation = present.rotation;
    out.scaleX = s;
    out.scaleY = s;
    return out;
};
