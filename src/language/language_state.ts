import { fetchAsset } from '../loaders/fetch_asset';
import { findAsset, assetKey } from '../loaders/asset_key';
import { DEFAULT_FONT_ATLAS_SIZE, newFont } from '../loaders/font/new_font';
import { loadBitmapFont, loadFont, newBitmapFont, trackLoad } from '../loaders';
import { whenLoaded } from '../loaders/track_load';
import { firstTimeIn } from '../utils/first_time_in';
import { setLanguageFonts } from './language_fonts';
import type { TAwaitedFont, TLanguageFonts } from './language_fonts';
import { languageCodeOf, parseLanguageDoc } from './parse_language';
import { fillGaps, formFor, stretchWords } from './fill_text';
import type { TText } from '../gameobjects/text/types/t_text';
import type { TRuntimeStore } from '../store';
import type { TLanguageDoc, TLanguageFont, TLanguageOptions, TLanguageValues } from './types/t_language';

/** One language of a game: its file, and what it says once it has come. */
type TLanguage = { code: string; src: string; status: 'waiting' | 'loading' | 'ready' | 'error'; doc: TLanguageDoc | null; coming: Promise<void> | null; given: number; arrived: (() => void) | null };

type TLanguages = {
    all: TLanguage[];
    main: TLanguage;
    current: TLanguage;
    /** Goes up with everything that can change what a key says. */
    revision: number;
    /** Goes up each time a language is asked for, so only the last one asked for is put. */
    asked: number;
    /** The last one asked for: the one it is in, or the one that is coming. */
    next: TLanguage;
    /** Where the player's choice is kept, or `null`. */
    kept: string | null;
    listeners: Set<(code: string) => void>;
    /** Texts made longer, for a tool trying a menu's room. */
    longer: boolean;
    /** How many changes are waiting for a file or a font. */
    coming: number;
    game: TRuntimeStore;
};

const byGame = new WeakMap<TRuntimeStore, TLanguages>();

const KEPT = 'nacatamalon:language';

/** The browser's storage, which some pages refuse to give: then nothing is kept. */
const read = (key: string): string | null => {
    try {
        return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
        return null;
    }
};

const keep = (key: string, code: string): void => {
    try {
        globalThis.localStorage?.setItem(key, code);
    } catch {
        // Full, or refused: the choice lasts as long as the game.
    }
};

const same = (a: string, b: string): boolean => a.toLowerCase().replaceAll('_', '-') === b.toLowerCase().replaceAll('_', '-');
const base = (code: string): string => code.toLowerCase().split(/[-_]/)[0]!;

/**
 * The first language of a list that a system speaks: itself (`pt-BR`), or else one of the same
 * tongue (`es` for `es-MX`, `pt-BR` for `pt`).
 *
 * @internal
 */
export const spokenBy = (codes: readonly string[], system: readonly string[]): string | undefined => {
    for (const asked of system) {
        const found = codes.find((code) => same(code, asked))
            ?? codes.find((code) => same(code, base(asked)))
            ?? codes.find((code) => base(code) === base(asked));
        if (found !== undefined) return found;
    }
    return undefined;
};

/** What a game's options say about its languages, or `null` when they name none. */
export const cleanLanguageOptions = (raw: unknown): TLanguageOptions | null => {
    if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as TLanguageOptions).files)) return null;
    const said = raw as TLanguageOptions;
    const files = [...new Set(said.files.filter((file) => typeof file === 'string' && file.trim() !== '').map((file) => file.trim()))];
    if (files.length === 0) return null;
    return {
        files,
        ...(typeof said.main === 'string' && said.main.trim() !== '' ? { main: said.main.trim() } : {}),
        ...(said.remember === false || (typeof said.remember === 'string' && said.remember.trim() !== '') ? { remember: said.remember } : {}),
    };
};

/** Reads a language's file, once: never rejects, and one that fails says so and stays without words. */
const load = (languages: TLanguages, one: TLanguage): Promise<void> => {
    if (one.coming !== null) return one.coming;
    one.status = 'loading';
    const given = one.given;
    const read = async (): Promise<void> => {
        try {
            const response = await fetchAsset(one.src);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const raw: unknown = await response.json();
            // Given by a tool while it was on its way (newer than the file read), or the game gone.
            if (one.given !== given || languages.game.get('loop').destroyed) return;
            one.doc = parseLanguageDoc(raw);
            one.status = 'ready';
            languages.revision++;
        } catch (error: unknown) {
            if (one.given !== given) return;
            one.status = 'error';
            // Asked for again, it is read again: a page that was offline may not be now.
            one.coming = null;
            console.warn(`[NacatamalOn] languages: '${one.src}' could not be loaded, so nothing is said in '${one.code}'.`, error);
        }
    };
    // Read, or given by a tool before that: whoever waits for it waits no longer.
    one.coming = new Promise((resolve) => {
        one.arrived = resolve;
        void read().then(resolve);
    });
    return one.coming;
};

const isFontFile = (name: string): boolean => /\.(ttf|otf|woff2?|ttc)([?#].*)?$/i.test(name);

/** A font a language names: one the game has by that key, or its file, loaded now; or a key to look for later. */
const fontFor = (store: TRuntimeStore, named: TLanguageFont, code: string): TText['font'] | TAwaitedFont => {
    const { fonts, bitmapFonts } = store.get('assets');
    if (typeof named !== 'string') {
        const found = findAsset(bitmapFonts, named.json);
        if (found !== undefined) return found;
        const font = newBitmapFont(named.json, named.atlas, assetKey(named.json));
        bitmapFonts.set(font.key, font);
        trackLoad(font, loadBitmapFont(store, font));
        return font;
    }
    const found = findAsset(fonts, named) ?? findAsset(bitmapFonts, named);
    if (found !== undefined) return found;
    if (!isFontFile(named)) return { awaited: named, code };
    const font = newFont(named, assetKey(named), DEFAULT_FONT_ATLAS_SIZE);
    fonts.set(font.key, font);
    trackLoad(font, loadFont(store, font));
    return font;
};

/** The fonts a language puts in place of the game's, asked for now. */
const fontsOf = (store: TRuntimeStore, one: TLanguage): TLanguageFonts => {
    const byKey: TLanguageFonts['byKey'] = new Map();
    for (const [key, named] of Object.entries(one.doc?.fonts ?? {})) {
        byKey.set(key, fontFor(store, named, one.code));
    }
    return { all: one.doc?.font === undefined ? undefined : fontFor(store, one.doc.font, one.code), byKey };
};

/** Puts a game in a language that has come, its fonts too, and says so; unless `wanted` says no by then. */
const put = async (languages: TLanguages, one: TLanguage, wanted: () => boolean): Promise<boolean> => {
    const store = languages.game;
    let fonts: TLanguageFonts;
    let given: number;
    do {
        given = one.given;
        fonts = fontsOf(store, one);
        // With its font, so no letter is missing while it comes.
        languages.coming++;
        await Promise.all([fonts.all, ...fonts.byKey.values()].flatMap((font) => (font === undefined || 'awaited' in font ? [] : [whenLoaded(font)])));
        languages.coming--;
        // Its languages taken away meanwhile, or the game gone.
        if (!wanted() || byGame.get(store) !== languages || store.get('loop').destroyed) return false;
        // Its file changed by a tool meanwhile: its fonts may be others.
    } while (one.given !== given);
    setLanguageFonts(store, fonts);
    const changed = languages.current !== one;
    languages.current = one;
    languages.revision++;
    if (changed) {
        for (const listener of [...languages.listeners]) {
            try {
                listener(one.code);
            } catch (error) {
                console.error('[NacatamalOn] useLanguage: an onChange listener threw.', error);
            }
        }
    }
    return true;
};

/** The languages some options name and their main one, those of `had` that stay as they are. */
const languagesNamed = (options: TLanguageOptions, had: readonly TLanguage[] = []): { all: TLanguage[]; main: TLanguage } => {
    const all: TLanguage[] = [];
    for (const src of options.files) {
        const code = languageCodeOf(src);
        if (all.some((one) => same(one.code, code))) {
            console.warn(`[NacatamalOn] languages: two files are of '${code}', so '${src}' is left out.`);
            continue;
        }
        all.push(had.find((one) => one.src === src) ?? { code, src, status: 'waiting', doc: null, coming: null, given: 0, arrived: null });
    }
    const main = options.main === undefined ? all[0]! : all.find((one) => same(one.code, options.main!));
    if (main === undefined) {
        console.warn(`[NacatamalOn] languages: the main one is '${options.main}', and no file is of it, so it is '${all[0]!.code}'.`);
    }
    return { all, main: main ?? all[0]! };
};

/**
 * Gives a game its languages, and starts reading the one it opens in: the player's last choice, or
 * their system's, or the main one. What it gives back settles when its words are here, read or not.
 *
 * `system` is what the player's system speaks, first the most liked; `null` in a game no player
 * opened (a headless one), which starts in the main one and keeps nothing.
 *
 * @internal
 */
export const startLanguages = (store: TRuntimeStore, options: TLanguageOptions, system: readonly string[] | null): Promise<void> => {
    const { all, main } = languagesNamed(options);
    const kept = system === null || options.remember === false ? null : typeof options.remember === 'string' ? `${KEPT}:${options.remember}` : KEPT;
    const languages: TLanguages = {
        all, main, current: main, next: main, revision: 1, asked: 0, kept, listeners: new Set(), longer: false, coming: 0, game: store,
    };
    byGame.set(store, languages);
    const codes = all.map((one) => one.code);
    const chosen = kept === null ? null : read(kept);
    const code = codes.find((one) => chosen !== null && same(one, chosen)) ?? spokenBy(codes, system ?? []);
    const first = all.find((one) => one.code === code) ?? languages.main;
    // It is in it from the start: a script that asks meanwhile hears the one that is coming.
    languages.current = first;
    languages.next = first;
    const asked = ++languages.asked;
    return (async () => {
        await Promise.all([load(languages, first), load(languages, languages.main)]);
        if (languages.asked === asked) await put(languages, first.status === 'error' ? languages.main : first, () => languages.asked === asked);
        // The others after, for their names in an options menu and to change to them at once.
        for (const one of all) if (one.status === 'waiting') void load(languages, one);
    })();
};

/**
 * Puts a game in another language once it has come, and keeps the choice when `remember` says so.
 *
 * @internal
 */
export const changeLanguage = async (store: TRuntimeStore, code: string, remember: boolean): Promise<boolean> => {
    const languages = byGame.get(store);
    const one = languages?.all.find((other) => same(other.code, code));
    if (languages === undefined || one === undefined) {
        console.warn(languages === undefined
            ? `[NacatamalOn] useLanguage: this game has no languages to change to '${code}'. Give createGame its files: languages: { files: ['languages/${code}.lang'] }.`
            : `[NacatamalOn] useLanguage: there is no language '${code}'. There is ${languages.all.map((other) => other.code).join(', ')}.`);
        return false;
    }
    const asked = ++languages.asked;
    languages.next = one;
    if (one.status !== 'ready') await load(languages, one);
    if (languages.asked !== asked) return false;
    if ((one.status as TLanguage['status']) !== 'ready') {
        languages.next = languages.current;
        return false;
    }
    if (!await put(languages, one, () => languages.asked === asked)) return false;
    if (remember && languages.kept !== null) keep(languages.kept, one.code);
    return true;
};

/**
 * What a game's languages are still waiting for, each as a load is (`status`, `src`): for what waits
 * until a game has all it asked for.
 *
 * @internal
 */
export const languageLoads = (store: TRuntimeStore): Array<{ status: string; src: string }> => {
    const languages = byGame.get(store);
    if (languages === undefined) return [];
    return languages.coming > 0 ? [...languages.all, { status: 'loading', src: 'the font of its language' }] : languages.all;
};

/**
 * Whether a game was given languages.
 *
 * @internal
 */
export const hasLanguages = (store: TRuntimeStore): boolean => byGame.has(store);

/**
 * Goes up with everything that can change what a key says: another language, a file that comes. `0`
 * in a game with none.
 *
 * @internal
 */
export const languageRevision = (store: TRuntimeStore): number => byGame.get(store)?.revision ?? 0;

/**
 * The code of the language a game is in, empty with none.
 *
 * @internal
 */
export const currentLanguage = (store: TRuntimeStore): string => byGame.get(store)?.current.code ?? '';

/**
 * Every language of a game, with its name.
 *
 * @internal
 */
export const languagesOf = (store: TRuntimeStore): Array<{ code: string; name: string }> =>
    (byGame.get(store)?.all ?? []).map((one) => ({ code: one.code, name: one.doc?.name ?? one.code }));

/**
 * Calls `listener` each time a game changes language. Returns what stops it.
 *
 * @internal
 */
export const listenLanguage = (store: TRuntimeStore, listener: (code: string) => void): () => void => {
    const listeners = byGame.get(store)?.listeners;
    listeners?.add(listener);
    return () => { listeners?.delete(listener); };
};

/**
 * How the language a game is in writes numbers, or `undefined` for as they are.
 *
 * @internal
 */
export const numbersNow = (store: TRuntimeStore): TLanguageDoc['numbers'] => byGame.get(store)?.current.doc?.numbers;

/**
 * What a key says in the language a game is in, its gaps filled; in the main one when that one lacks
 * it, and `undefined` when neither has it. `shown` is how a gap is written when it is not its value.
 *
 * @internal
 */
export const textOfKey = (
    store: TRuntimeStore, key: string, values: TLanguageValues | undefined, rich: boolean, shown?: Readonly<Record<string, string>>,
): string | undefined => {
    const languages = byGame.get(store);
    if (languages === undefined) return undefined;
    const { current, main } = languages;
    for (const one of current === main ? [main] : [current, main]) {
        if (one.doc === null) continue;
        const text = Object.hasOwn(one.doc.texts, key) ? one.doc.texts[key]! : undefined;
        const words = text === undefined ? undefined : formFor(text, values, one.code);
        if (words === undefined) {
            if (firstTimeIn(store, `language: ${one.code}: ${key}`)) {
                console.warn(`[NacatamalOn] languages: '${key}' is not written in '${one.code}'${one === main ? '' : `, so it is said in '${main.code}'`}. Add it to ${one.src}.`);
            }
            continue;
        }
        return fillGaps(languages.longer ? stretchWords(words, rich) : words, values, one.doc.numbers, rich, shown);
    }
    return undefined;
};

/**
 * Puts a language file's new document into the game as it runs, for an editor: its texts say it on
 * the next frame. Whether the game has that file.
 *
 * @internal
 */
export const replaceLanguageDoc = (store: TRuntimeStore, src: string, doc: unknown): boolean => {
    const languages = byGame.get(store);
    const wanted = src.replace(/^\/+/, '');
    const one = languages?.all.find((other) => other.src.replace(/^(\.?\/)+/, '') === wanted);
    if (languages === undefined || one === undefined) return false;
    one.given++;
    one.doc = parseLanguageDoc(doc);
    one.status = 'ready';
    one.coming = Promise.resolve();
    one.arrived?.();
    languages.revision++;
    // Its fonts may be others. Another language asked for meanwhile still comes after.
    const now = one.given;
    if (one === languages.current) void put(languages, one, () => one === languages.current && one.given === now);
    return true;
};

/**
 * Shows a game in a language without keeping it as the player's choice, with its texts longer when
 * asked: for a tool. Whether it did.
 *
 * @internal
 */
export const previewLanguage = async (store: TRuntimeStore, code: string | null, longer: boolean): Promise<boolean> => {
    const languages = byGame.get(store);
    if (languages === undefined) return false;
    if (languages.longer !== longer) {
        languages.longer = longer;
        languages.revision++;
    }
    const wanted = code ?? languages.main.code;
    // Also when it is the one it is in: another asked for a moment ago is not to come after.
    return changeLanguage(store, wanted, false);
};

/**
 * Gives a game other languages as it runs, for an editor: one added, one taken out, another main one.
 * Those that stay keep their words, and the game the one it is in when it is still there. `null`
 * leaves it with none.
 *
 * @internal
 */
export const replaceLanguages = async (store: TRuntimeStore, raw: unknown): Promise<void> => {
    const options = cleanLanguageOptions(raw);
    const languages = byGame.get(store);
    if (options === null) {
        if (languages === undefined) return;
        // What was on its way is let go of.
        languages.asked++;
        byGame.delete(store);
        setLanguageFonts(store, { all: undefined, byKey: new Map() });
        return;
    }
    if (languages === undefined) return startLanguages(store, options, null);
    const { all, main } = languagesNamed(options, languages.all);
    languages.all = all;
    languages.main = main;
    languages.revision++;
    const next = [languages.next, languages.current].find((one) => all.includes(one)) ?? main;
    const asked = ++languages.asked;
    languages.next = next;
    await Promise.all([load(languages, next), load(languages, main)]);
    if (languages.asked === asked) await put(languages, next.status === 'error' ? main : next, () => languages.asked === asked);
    for (const one of all) if (one.status === 'waiting') void load(languages, one);
};
