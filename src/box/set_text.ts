import { dropKey } from '../language/keyed_texts';
import { documentComponentIds } from '../scene/document/built_from';
import type { TBox } from './types/t_box';
import type { TText } from '../gameobjects/text/types/t_text';

/**
 * The texts a box is laid out with, in the order its document lists them: not those a behaviour
 * made on it (a waving title's letters, one per text). A box no document built gives them all.
 *
 * @internal
 */
export const ownTexts = (box: TBox): TText[] => {
    const own = documentComponentIds(box, 'text');
    return box.drawables.filter((drawable): drawable is TText => drawable.type === 'text' && (own === null || own.has(drawable.id)));
};

/** The boxes already told they have no text: a game may ask every frame. */
const told = new WeakSet<TBox>();

/**
 * Changes what a box says: the "GAME OVER" of a box laid out in the scene, the name on a sign, a
 * score's words. Every text the box is laid out with says it, so a word with its shadow (two texts,
 * one behind) changes as one; the letters a behaviour made on it are left to that behaviour.
 *
 * The words stay until they are changed again: call it when they change, not every frame. A number
 * the game keeps (the score, the lives) is shown as it changes by the box's own behaviour reading it.
 *
 * @param box The box whose words change, usually found by name: `findObject(sceneOf(self), 'Message')`.
 * @param text What it says now.
 * @returns Whether it had a text to say it with. One without is warned about, once.
 *
 * @example
 * ```ts
 * registerScript('match', (self) => {
 *     useReady(() => {
 *         const message = findObject(sceneOf(self), 'Message');
 *         const ball = findObject(sceneOf(self), 'Ball');
 *         if (message === null || ball === null) return;
 *         onReport(ball, 'fell', () => setText(message, 'GAME OVER'));
 *     });
 * });
 * ```
 *
 * @category Game objects
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const setText = (box: TBox, text: string): boolean => {
    const texts = ownTexts(box);
    if (texts.length === 0) {
        if (!told.has(box)) {
            told.add(box);
            console.warn(`[NacatamalOn] setText: '${box.name}' has no text to say "${text}" with. Give it a text component, or call it on the box that has one.`);
        }
        return false;
    }
    for (const label of texts) {
        label.text = text;
        // Words of its own from now on, whatever the language, also when they are the same ones.
        dropKey(label);
    }
    return true;
};
