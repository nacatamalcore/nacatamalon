import { ownerOfDrawable } from '../box/drawable_owner';
import { rootOf } from '../box/root_of';
import { assetKey } from '../loaders/asset_key';
import { firstTimeIn } from '../utils/first_time_in';
import type { TText } from '../gameobjects/text/types/t_text';
import type { TRuntimeStore } from '../store';

/**
 * A font a language names by a key nothing was loaded under yet: the scene that loads it may be the
 * one about to start.
 *
 * @internal
 */
export type TAwaitedFont = { awaited: string; code: string };

type TGiven = TText['font'] | TAwaitedFont;

/**
 * The fonts of the language a game is in: by the key of the one each takes the place of, and the one
 * for all the rest.
 *
 * @internal
 */
export type TLanguageFonts = { all: TGiven | undefined; byKey: Map<string, TGiven> };

/** A map of its own so a game that is gone takes its fonts with it. */
const inUse = new WeakMap<TRuntimeStore, TLanguageFonts>();
/** Texts drawn in their own font in every language: the engine's own, not the game's. */
const own = new WeakSet<TText>();
/** Whether any game's language ever named a font: until then no text looks for one. */
let any = false;

/**
 * Gives a game the fonts of the language it is in now, or takes them away (`null`).
 *
 * @internal
 */
export const setLanguageFonts = (store: TRuntimeStore, fonts: TLanguageFonts | null): void => {
    if (fonts === null || (fonts.all === undefined && fonts.byKey.size === 0)) {
        inUse.delete(store);
        return;
    }
    inUse.set(store, fonts);
    any = true;
};

/**
 * Keeps a text in its own font in every language.
 *
 * @internal
 */
export const keepOwnFont = (text: TText): void => {
    own.add(text);
};

/** A font given, or the one awaited once it is there: `undefined` until then, said once if a scene runs without it. */
const come = (store: TRuntimeStore, text: TText, given: TGiven | undefined): TText['font'] | undefined => {
    if (given === undefined || !('awaited' in given)) return given;
    const { awaited, code } = given;
    const { fonts, bitmapFonts } = store.get('assets');
    const found = fonts.get(awaited) ?? bitmapFonts.get(awaited);
    if (found !== undefined) return found;
    const owner = ownerOfDrawable(text);
    if (owner !== undefined && store.get('world').scenes.includes(rootOf(owner.box)) && firstTimeIn(store, `language font: ${code}: ${awaited}`)) {
        console.warn(`[NacatamalOn] languages: '${code}' names the font '${awaited}', and none is loaded under that key yet. Name its file ('fonts/kana.ttf'), or load it in the first scene.`);
    }
    const path = assetKey(awaited);
    return path === awaited ? undefined : fonts.get(path) ?? bitmapFonts.get(path);
};

/**
 * The font a text is drawn in, in its game's language: the language's in place of `font` when it
 * names one.
 *
 * @internal
 */
export const languageFontOf = (text: TText, font: TText['font']): TText['font'] => {
    if (!any || own.has(text)) return font;
    const store = ownerOfDrawable(text)?.store;
    const fonts = store === undefined ? undefined : inUse.get(store);
    return fonts === undefined ? font : come(store!, text, fonts.byKey.get(font.key)) ?? come(store!, text, fonts.all) ?? font;
};
