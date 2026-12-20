import { ownTexts } from '../box/set_text';
import { giveKey } from './keyed_texts';
import type { TBox } from '../box/types/t_box';
import type { TLanguageValues } from './types/t_language';

/** The boxes already told they have no text: a game may ask every frame. */
const told = new WeakSet<TBox>();

/**
 * Changes what a box says to what a key says, in the language the game is in and in any it changes
 * to: `setText` for words that are translated. Every text the box is laid out with says it. To change
 * only what fills its gaps, call it again with the same key, or change the text's `textValues`.
 *
 * `setText`, or writing the text's words, takes the key away again.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param box The box whose words change.
 * @param key What it says, by its key in the `.lang` files.
 * @param values What fills its gaps: `{ name: 'ANA', n: 3 }`.
 * @returns Whether it had a text to say it with. One without is warned about, once.
 *
 * @example
 * ```ts
 * import { onReport, registerScript, useReady } from 'nacatamalon';
 * import { setTextKey } from 'nacatamalon/language';
 *
 * registerScript('match-end', (self) => {
 *     useReady(() => {
 *         onReport(self, 'won', (player) => setTextKey(self, 'match.won', { name: String(player) }));
 *     });
 * });
 * ```
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const setTextKey = (box: TBox, key: string, values?: TLanguageValues): boolean => {
    const texts = ownTexts(box);
    if (texts.length === 0) {
        if (!told.has(box)) {
            told.add(box);
            console.warn(`[NacatamalOn] setTextKey: '${box.name}' has no text to say '${key}' with. Give it a text component, or call it on the box that has one.`);
        }
        return false;
    }
    for (const text of texts) giveKey(text, key, values);
    return true;
};
