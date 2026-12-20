import { ownerOfDrawable } from '../box/drawable_owner';
import { textPointAt } from '../input/pick_targets';
import { layoutOfText } from './measure_text';
import type { TText } from '../gameobjects/text/types/t_text';
import { revealEndOf } from '../gameobjects/text/expand_text';
import type { TRichLayout } from '../gameobjects/text/rich/layout_rich_text';

/**
 * A letter of a text, as `letterAt` finds it under a point.
 *
 * @category Layout
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTextLetter = {
    /**
     * Where it is in the text: `text.text[index]` is the letter, the first half of it for a
     * character that takes two (an emoji). In a text with marks (`rich`), its place among them all the
     * same; a drawing's, or a control's name's, is where its mark starts.
     */
    index: number;
    /**
     * The letter itself, whole. For a drawing or a control's name, its mark: `'[icon=coin]'`.
     */
    char: string;
    /**
     * The line it is on, from 0: one per `\n`, and more where `maxWidth` broke one.
     */
    line: number;
};

/**
 * The letter of a text under a point of the screen: which one was touched, of a word to spell, a
 * line of dialogue with words to pick, a field with a caret to place.
 *
 * Seen as it is drawn: through its scene's camera, a text on the screen's own layer included,
 * turned, grown and placed by its pivot and everything it hangs under. A letter is its whole step
 * along its line and the line's height, so an `o` is touched above and below its ink, and two
 * letters touch. `null` on a space, in the spacing between two letters or two lines, outside the
 * text, or for one destroyed or with nothing drawn yet.
 *
 * @param text The text.
 * @param at A point of the screen: what the pointer gives, `info` itself.
 * @returns The letter there, or `null`.
 *
 * @example
 * ```ts
 * const word = createText({ text: 'NACATAMAL', transform: { x: 40, y: 80 } });
 *
 * listen(word, {
 *     onClick: (info) => {
 *         const letter = letterAt(word, info);
 *         if (letter !== null) console.log(letter.char, letter.index);   // 'T', 4
 *     },
 * });
 * ```
 *
 * @category Layout
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const letterAt = (text: TText, at: { screenX: number; screenY: number }): TTextLetter | null => {
    const store = ownerOfDrawable(text)?.store;
    if (text.destroyed || store === undefined) {
        return null;
    }
    const point = textPointAt(store, text, { x: at.screenX, y: at.screenY });
    if (point === null || point.y < 0) {
        return null;
    }

    const layout = layoutOfText(text);
    if (text.rich === true) {
        return richLetterAt(text, layout as TRichLayout, point);
    }
    const row = layout.lineHeight + layout.lineSpacing;
    const line = row > 0 ? Math.floor(point.y / row) : 0;
    // Below the last line, or in the spacing between two.
    if (line >= layout.lines.length || point.y - line * row > layout.lineHeight) {
        return null;
    }

    // A text being revealed has only the letters shown: one still to come is not under the pointer.
    const upTo = revealEndOf(text, layout);
    for (const placement of layout.placements) {
        if (placement.index >= upTo) continue;
        if (placement.line === line && point.x >= placement.cellX && point.x < placement.cellX + placement.cellWidth) {
            const char = String.fromCodePoint(text.text.codePointAt(placement.index)!);
            // A font may draw a space as a blank letter of its own: it is still not one.
            return /\s/.test(char) ? null : { index: placement.index, char, line };
        }
    }
    return null;
};

/**
 * The same for a text with marks, whose lines are each as tall as their tallest letter: a letter is
 * touched along the whole height of its line, whatever its own size.
 */
const richLetterAt = (text: TText, layout: TRichLayout, point: { x: number; y: number }): TTextLetter | null => {
    // The last one that has the point: the edge two lines share is the top of the one below.
    let line = layout.tops.length - 1;
    while (line >= 0 && (point.y < layout.tops[line]! || point.y > layout.tops[line]! + layout.heights[line]!)) line--;
    const upTo = revealEndOf(text, layout);
    for (const { letter, cellX, cellWidth, line: on } of layout.placements) {
        if (on !== line || letter.order >= upTo || point.x < cellX || point.x >= cellX + cellWidth) continue;
        return letter.icon === null && /\s/.test(letter.char) ? null : { index: letter.index, char: letter.source, line };
    }
    return null;
};
