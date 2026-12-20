import type { TText } from './types/t_text';
import type { TTextStyle } from './types/t_text_style';
import { standingInFor } from '../../box/drawable_owner';
import { languageFontOf } from '../../language/language_fonts';
import { ARCADE_FONT } from './fonts/arcade_font';
import type { TColorOption } from '../../color';
import type { TLoadedAtlas } from '../../loaders';

/**
 * What a UI's theme gives the marks of its formatted texts: its colours by name and its sheet of
 * icons. The same object while the theme says the same.
 *
 * @internal
 */
export type TRichTheme = {
    colors: Readonly<Record<string, TColorOption>>;
    icons: TLoadedAtlas | undefined;
    /** The theme is still on its way: a name it may have is not wrong yet. */
    pending: boolean;
};

/**
 * The width a text wraps at when something other than its author decides it (a UI's layout), and the
 * size its UI's theme gives it when its style says none, kept apart from its style: the style stays
 * its author's, shared as they shared it, saved as they wrote it, frozen if they froze it.
 */
type TWrap = { width: number | undefined; size: number | undefined; font: TText['font'] | undefined; rich: TRichTheme | undefined; style: TTextStyle };

const wraps = new WeakMap<TText, TWrap>();
/** How many texts have one: none in a game with no UI, which then never looks. */
let count = 0;

/**
 * Gives a text the width it wraps at, over its style's `maxWidth`, or takes it away (`undefined`).
 *
 * @internal
 */
export const setTextWrap = (text: TText, width: number | undefined): void => {
    keep(text, 'width', width);
};

/**
 * Gives a text the size its UI's theme says, used while its own style says none, or takes it away
 * (`undefined`).
 *
 * @internal
 */
export const setTextThemeSize = (text: TText, size: number | undefined): void => {
    keep(text, 'size', size);
};

/**
 * Gives a text the font its UI's theme says, used while its own is the engine's default font, or
 * takes it away (`undefined`).
 *
 * @internal
 */
export const setTextThemeFont = (text: TText, font: TText['font'] | undefined): void => {
    keep(text, 'font', font);
};

/**
 * Gives a formatted text what its UI's theme has for its marks, or takes it away (`undefined`).
 *
 * @internal
 */
export const setTextRichTheme = (text: TText, theme: TRichTheme | undefined): void => {
    keep(text, 'rich', theme);
};

/**
 * What a formatted text's UI theme has for its marks, or `undefined` outside a UI with one.
 *
 * @internal
 */
export const richThemeOf = (text: TText): TRichTheme | undefined => (count === 0 ? undefined : wraps.get(text)?.rich);

const keep = <K extends 'width' | 'size' | 'font' | 'rich'>(text: TText, key: K, value: TWrap[K]): void => {
    const kept = wraps.get(text);
    if (kept === undefined) {
        if (value === undefined) return;
        const made: TWrap = { width: undefined, size: undefined, font: undefined, rich: undefined, style: { fontSize: undefined, align: undefined, maxWidth: undefined, letterSpacing: undefined, lineSpacing: undefined } };
        made[key] = value;
        wraps.set(text, made);
        count += 1;
        return;
    }
    kept[key] = value;
    if (kept.width === undefined && kept.size === undefined && kept.font === undefined && kept.rich === undefined) {
        wraps.delete(text);
        count -= 1;
    }
};

/**
 * The style a text is laid out with: its own, or, when it is given a width to wrap at or a size by its
 * theme, its own with those. The same object every time for a text, filled again from its style, so nothing is made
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
    style.fontSize = own.fontSize ?? kept.size;
    style.align = own.align;
    style.letterSpacing = own.letterSpacing;
    style.lineSpacing = own.lineSpacing;
    style.maxWidth = kept.width ?? own.maxWidth;
    return style;
};

/**
 * The font a text is drawn and measured in: its own, or its UI theme's when its own is the engine's
 * default font; and in place of either, the one the language the game is in has for it.
 *
 * @internal
 */
export const fontOf = (text: TText): TText['font'] => languageFontOf(text, gameFontOf(text));

/**
 * The font a text is in whatever the language: its own, or its UI theme's.
 *
 * @internal
 */
export const gameFontOf = (text: TText): TText['font'] => {
    if (count === 0 || text.font.key !== ARCADE_FONT.key) return text.font;
    const themed = (wraps.get(text) ?? wraps.get(standingInFor(text) as TText))?.font;
    return themed ?? text.font;
};

/**
 * The width a text is given to wrap at, or `undefined`.
 *
 * @internal
 */
export const textWrapOf = (text: TText): number | undefined => wraps.get(text)?.width;
