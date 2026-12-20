/**
 * The languages of a game: its words in a `.lang` file per language, by key, and the game changing
 * from one to another as it runs.
 *
 * - `createGame({ languages: { files: ['languages/en.lang', 'languages/es.lang'] } })` gives them.
 *   The game opens in the one the player chose last, or in their system's, or in the main one.
 * - A text with a `textKey` (in `createText`, in a scene document) says what that key says, and
 *   changes with the language. `setTextKey(box, key, values)` gives one to a box as it runs.
 * - A text has gaps by name (`'{name} has won'`) and says one thing or another by a number
 *   (`{ "one": "{n} coin", "other": "{n} coins" }`), as each language counts.
 * - `useLanguage()` is the one the game is in, the ones there are, `set` and `t`.
 * - A language can name its own font, for letters the game's do not have.
 *
 * Experimental: this is new, and what is here can change from one version to the next before it is
 * kept as it is.
 *
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export { useLanguage } from './use_language';
export { setTextKey } from './set_text_key';
export { parseLanguageDoc } from './parse_language';
export type { TLanguageDoc, TLanguageFont, TLanguageForms, TLanguageHandle, TLanguageOptions, TLanguageValues } from './types/t_language';
