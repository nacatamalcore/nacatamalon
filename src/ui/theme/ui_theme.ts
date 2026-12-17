import { getActiveGame } from '../../store';
import { fetchAsset } from '../../loaders/fetch_asset';
import { parseUiThemeDoc, UI_THEME_FORMAT } from './parse_ui_theme';
import { DEFAULT_UI_THEME, DEFAULT_UI_THEME_DOC } from './default_ui_theme';
import type { TRuntimeStore } from '../../store';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import type { TUiTheme, TUiThemeDoc, TUiThemeHandle } from './types/t_ui_theme';

export { parseUiThemeDoc, UI_THEME_FORMAT } from './parse_ui_theme';

/** How many times each theme has been told it says something else: what a UI using it compares. */
const versions = new WeakMap<TUiTheme, number>();

/**
 * How many times a theme has changed what it says: what a UI using it compares to know it must look
 * again.
 *
 * @internal
 */
export const uiThemeVersion = (theme: TUiTheme): number => versions.get(theme) ?? 0;

type TWritableTheme = { -readonly [K in keyof TUiTheme]: TUiTheme[K] };

/**
 * Makes a theme in code: colours and sizes by name, and styles, how the boxes of a UI look. Give it
 * to every UI of the game with `useUiTheme().set`, or to one with `useUi({ theme })`.
 *
 * A style called after a kind of box is what every box of that kind starts from: `button`, `label`
 * (a box with a text), `image` (a box with a sprite), `panel` (a box with `useFocusScope`),
 * `progress`, `slider` and `selector`. Any
 * other is taken by a box that names it (`useUi({ style: 'primary' })`), and can start from another
 * (`basedOn`).
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param doc What it says, as a `.theme` file would.
 * @returns The theme.
 *
 * @example
 * ```ts
 * import { createUiTheme, useUiTheme } from 'nacatamalon/ui';
 *
 * const dark = createUiTheme({
 *     colors: { accent: '#ffcc00', panel: '#1d1b2a' },
 *     styles: {
 *         panel: { background: '$panel', radius: 4, padding: 8 },
 *         button: {
 *             background: '#2e2b40', color: 'white', padding: [2, 8], transition: 0.1,
 *             hover: { background: '#3d3955' },
 *             pressed: { scale: 0.95 },
 *             focused: { ringColor: '$accent' },
 *             disabled: { opacity: 0.4 },
 *         },
 *         danger: { basedOn: 'button', background: '#a8323a' },
 *     },
 * });
 *
 * // In a scene: every UI of the game looks as it says.
 * useUiTheme().set(dark);
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createUiTheme = (doc: TUiThemeDoc): TUiTheme => ({ type: 'ui-theme', src: null, status: 'ready', doc: parseUiThemeDoc(doc) });

/**
 * Changes what a theme says. Every UI using it looks again on the next frame, through its states'
 * `transition`. A theme from a file loaded again by an editor comes here too.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param theme The theme.
 * @param doc What it says now.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const setUiThemeDoc = (theme: TUiTheme, doc: TUiThemeDoc): void => {
    (theme as TWritableTheme).doc = parseUiThemeDoc(doc);
    (theme as TWritableTheme).status = 'ready';
    versions.set(theme, uiThemeVersion(theme) + 1);
};

/** The themes each game loaded from files, by path. */
const loaded = new WeakMap<TRuntimeStore, Map<string, TUiTheme>>();

/**
 * The theme a file holds, loaded the first time a game asks for it and kept: every UI that names it
 * shares it. `'loading'` until it has come.
 *
 * @internal
 */
export const uiThemeFrom = (store: TRuntimeStore, src: string): TUiTheme => {
    let themes = loaded.get(store);
    if (themes === undefined) {
        themes = new Map();
        loaded.set(store, themes);
    }
    let theme = themes.get(src);
    if (theme !== undefined) return theme;
    // The engine's own, which comes with it: ready at once.
    if (src === DEFAULT_UI_THEME) {
        const own: TUiTheme = { type: 'ui-theme', src, status: 'ready', doc: parseUiThemeDoc(DEFAULT_UI_THEME_DOC) };
        themes.set(src, own);
        return own;
    }
    const made: TUiTheme = { type: 'ui-theme', src, status: 'loading', doc: { format: UI_THEME_FORMAT, kind: 'theme' } };
    theme = made;
    themes.set(src, made);
    // A document given while it was on its way (an editor's, newer than the file read) wins: what
    // comes back late, or fails late, is let go.
    const asked = uiThemeVersion(made);
    void (async () => {
        try {
            const response = await fetchAsset(src);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const raw: unknown = await response.json();
            if (store.get('loop').destroyed || uiThemeVersion(made) !== asked) return;
            setUiThemeDoc(made, raw as TUiThemeDoc);
        } catch (error: unknown) {
            if (uiThemeVersion(made) !== asked) return;
            (made as TWritableTheme).status = 'error';
            console.warn(`[NacatamalOn] ui theme: '${src}' could not be loaded, so the UIs that use it look as they would without one.`, error);
        }
    })();
    return made;
};

/**
 * Every theme a game loaded from a file, by path: for an editor that loads one again.
 *
 * @internal
 */
export const loadedUiThemes = (store: TRuntimeStore): ReadonlyMap<string, TUiTheme> => loaded.get(store) ?? new Map();

/** The theme each game gives the UIs that do not name one. */
const defaults = new WeakMap<TRuntimeStore, TUiTheme | null>();

/**
 * The theme a game gives the UIs that do not name one, or `null`.
 *
 * @internal
 */
export const defaultUiTheme = (store: TRuntimeStore): TUiTheme | null => defaults.get(store) ?? null;

/**
 * Gives a game's UIs a theme: what `useUiTheme().set` and `createGame`'s `uiTheme` do.
 *
 * @internal
 */
export const giveUiTheme = (store: TRuntimeStore, theme: TUiTheme | string | null): void => {
    defaults.set(store, typeof theme === 'string' ? uiThemeFrom(store, theme) : theme);
};

/**
 * The theme of every UI of this game, read and changed at any time: from an options menu's button,
 * an update, an event. What `set` gives reaches the ones that name their own (`useUi({ theme })`)
 * and the boxes under those apart. On the next frame they look as it says, through their
 * `transition`, laid out where they were. A path loads the file (`'themes/dark.theme'`), once for the
 * whole game; `null` takes it away. A project's default one is `createGame`'s `uiTheme`.
 * `'nacatamalon:default'` is the engine's own: flat panels and buttons with a thin border, a frame
 * for the focus, a bar and a slider to match.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @returns The game's UI theme.
 *
 * @example
 * ```ts
 * import { createText } from 'nacatamalon';
 * import { useButton, useUi, useUiTheme } from 'nacatamalon/ui';
 *
 * // High contrast, from an options menu.
 * export function ContrastButton() {
 *     useUi();
 *     createText({ text: 'HIGH CONTRAST' });
 *     const theme = useUiTheme();
 *     useButton({ toggle: true }).onPress((press) => {
 *         theme.set(press.selected ? 'themes/contrast.theme' : 'themes/main.theme');
 *     });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useUiTheme = (): TUiThemeHandle => {
    const store = getActiveGame();
    if (store === null) {
        throw outsideSceneBody('useUiTheme');
    }
    return {
        get current() {
            return defaultUiTheme(store);
        },
        set: (theme) => {
            giveUiTheme(store, theme);
        },
    };
};

/**
 * Puts a theme file's new document into the game as it runs: every theme loaded from this `src`
 * takes it, and every UI using it looks again on the next frame. Says how many it changed: none when
 * the game has not loaded it.
 *
 * @internal
 */
export const replaceUiThemeDoc = (store: TRuntimeStore, src: string, doc: TUiThemeDoc): number => {
    const relative = src.replace(/^\/+/, '');
    let changed = 0;
    for (const [path, theme] of loadedUiThemes(store)) {
        if (path !== src && path.replace(/^\/+/, '') !== relative) continue;
        setUiThemeDoc(theme, doc);
        changed += 1;
    }
    return changed;
};
