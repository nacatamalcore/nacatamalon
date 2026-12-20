import { getActiveBox, getActiveGame } from '../store';
import { outsideSceneBody } from '../utils/outside_scene_body';
import { changeLanguage, currentLanguage, languagesOf, listenLanguage, textOfKey } from './language_state';
import type { TLanguageHandle } from './types/t_language';

/**
 * The language of this game: which it is in, which there are, and a way to change it as it runs, for
 * an options menu. The game's languages are `createGame({ languages })`'s `.lang` files.
 *
 * A text says a key in whatever language the game is in, changing with it, when it has one:
 * `createText({ text: 'PLAY', textKey: 'menu.play' })`, a `textKey` in a scene document, or
 * `setTextKey`. `t` is for words a script writes itself.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @returns The game's language.
 *
 * @example
 * ```ts
 * import { createText } from 'nacatamalon';
 * import { useLanguage } from 'nacatamalon/language';
 * import { useSelector, useUi } from 'nacatamalon/ui';
 *
 * // Goes through the languages of the game, each by its own name.
 * export function LanguageSelector() {
 *     const language = useLanguage();
 *     useUi();
 *     createText({ text: '' });
 *     useSelector({
 *         choices: language.all.map((one) => one.name),
 *         index: language.all.findIndex((one) => one.code === language.current),
 *     }).onChange((index) => {
 *         void language.set(language.all[index].code);
 *     });
 * }
 * ```
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useLanguage = (): TLanguageHandle => {
    const store = getActiveGame();
    const box = getActiveBox();
    if (store === null) {
        throw outsideSceneBody('useLanguage');
    }
    return {
        get current() {
            return currentLanguage(store);
        },
        get all() {
            return languagesOf(store);
        },
        set: (code) => changeLanguage(store, code, true),
        t: (key, values, options) => textOfKey(store, key, values, options?.rich === true) ?? key,
        onChange: (listener) => {
            const stop = listenLanguage(store, listener);
            box?.cleanups.push(stop);
            return stop;
        },
    };
};
