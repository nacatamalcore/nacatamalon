import type { TText } from './types/t_text';
import type { TTextStyle } from './types/t_text_style';
import { standingInFor } from '../../box/drawable_owner';

/**
 * The width a text wraps at when something other than its author decides it (a UI's layout), kept
 * apart from its style: the style stays its author's, shared as they shared it, saved as they wrote
 * it, frozen if they froze it.
 */
type TWrap = { width: number; style: Required<Pick<TTextStyle, 'maxWidth'>> & TTextStyle };

const wraps = new WeakMap<TText, TWrap>();
/** How many texts have one: none in a game with no UI, which then never looks. */
let count = 0;

/**
 * Gives a text the width it wraps at, over its style's `maxWidth`, or takes it away (`undefined`).
 *
 * @internal
 */
export const setTextWrap = (text: TText, width: number | undefined): void => {
    const kept = wraps.get(text);
    if (width === undefined) {
        if (kept !== undefined) {
            wraps.delete(text);
            count -= 1;
        }
        return;
    }
    if (kept === undefined) {
        wraps.set(text, { width, style: { fontSize: undefined, align: undefined, maxWidth: width, letterSpacing: undefined, lineSpacing: undefined } });
        count += 1;
    } else {
        kept.width = width;
    }
};

/**
 * The style a text is laid out with: its own, or, when it is given a width to wrap at, its own with
 * that width. The same object every time for a text, filled again from its style, so nothing is made
 * per frame and a style changed in place is followed.
 *
 * @internal
 */
export const styleOf = (text: TText): TTextStyle => {
    if (count === 0) {
        return text.style;
    }
    // A view draws a stand-in of the text: it wraps as the text it stands in for.
    const kept = wraps.get(text) ?? wraps.get(standingInFor(text) as TText);
    if (kept === undefined) {
        return text.style;
    }
    const own = text.style;
    const style = kept.style;
    style.fontSize = own.fontSize;
    style.align = own.align;
    style.letterSpacing = own.letterSpacing;
    style.lineSpacing = own.lineSpacing;
    style.maxWidth = kept.width;
    return style;
};

/**
 * The width a text is given to wrap at, or `undefined`.
 *
 * @internal
 */
export const textWrapOf = (text: TText): number | undefined => wraps.get(text)?.width;
