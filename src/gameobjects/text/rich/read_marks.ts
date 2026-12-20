/**
 * The marks a formatted text may hold.
 */
type TMarkName = 'color' | 'size' | 'shake' | 'wave' | 'icon' | 'action';

/**
 * A piece of a formatted text: words to draw, or a mark, opening (`[color=gold]`), closing
 * (`[/color]`) or standing on its own (`[icon=coin]`).
 *
 * @internal
 */
export type TMarkPiece = {
    kind: 'words' | 'open' | 'close' | 'alone';
    /** Which mark, `''` for words. */
    name: TMarkName | '';
    /** What follows its `=`, `''` without one. */
    value: string;
    /** It as it is written. */
    source: string;
    /** Where it is written in the text: `text[index]` is its first character. */
    index: number;
    /** It looks like a mark and is not one that works: shown as it is written. */
    bad: boolean;
};

/** `[[`, or anything between brackets that starts like a mark does. */
const BRACKETS = /\[\[|\[(\/?)([a-z]+)\s*(?:=([^[\]\n]*))?\]/g;

const WITH_VALUE: ReadonlySet<string> = new Set(['color', 'size', 'icon', 'action']);
const ALONE: ReadonlySet<string> = new Set(['icon', 'action']);
const WRAPPING: ReadonlySet<string> = new Set(['color', 'size', 'shake', 'wave']);

/** How big a `[size=…]` makes its letters, as a multiple of the text's own size; `NaN` when it says none. */
export const sizeIn = (value: string): number => {
    const size = /^\d*\.?\d+$/.test(value) ? Number(value) : Number.NaN;
    return size > 0 ? size : Number.NaN;
};

/**
 * Reads a formatted text into words and marks, in order. A mark that cannot work comes back as words,
 * `bad`, written as it is in the text: one that is not any (`[colour=red]`), one that is missing its
 * value or has one it does not take, one that is never closed, or a closing one nothing opened.
 *
 * Marks may cross (`[color=red][shake]a[/color]b[/shake]`): each closing one closes the last of its
 * name still open. What a colour, an icon or an action is called is not looked at here.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const readMarks = (text: string): TMarkPiece[] => {
    const pieces: TMarkPiece[] = [];
    const words = (source: string, index: number, bad = false): void => {
        if (source !== '') pieces.push({ kind: 'words', name: '', value: '', source, index, bad });
    };
    /** The opening marks not closed yet. */
    const open: TMarkPiece[] = [];
    let from = 0;
    for (const found of text.matchAll(BRACKETS)) {
        const at = found.index;
        const source = found[0];
        words(text.slice(from, at), from);
        from = at + source.length;
        if (source === '[[') {
            words('[', at);
            continue;
        }
        const closing = found[1] === '/';
        const name = found[2]!;
        const value = found[3]?.trim();
        if (closing) {
            let last = open.length - 1;
            while (last >= 0 && open[last]!.name !== name) last--;
            if (last < 0 || value !== undefined) {
                words(source, at, true);
                continue;
            }
            open.splice(last, 1);
            pieces.push({ kind: 'close', name: name as TMarkName, value: '', source, index: at, bad: false });
            continue;
        }
        const known = ALONE.has(name) || WRAPPING.has(name);
        const right = known && (WITH_VALUE.has(name) ? value !== undefined && value !== '' : value === undefined)
            && (name !== 'size' || !Number.isNaN(sizeIn(value!)));
        if (!right) {
            words(source, at, true);
            continue;
        }
        const piece: TMarkPiece = { kind: ALONE.has(name) ? 'alone' : 'open', name: name as TMarkName, value: value ?? '', source, index: at, bad: false };
        pieces.push(piece);
        if (piece.kind === 'open') open.push(piece);
    }
    words(text.slice(from), from);
    // Never closed: shown as it is written, and what follows it is as if it was not there.
    for (const piece of open) {
        piece.kind = 'words';
        piece.name = '';
        piece.value = '';
        piece.bad = true;
    }
    return pieces;
};
