import { fontGlyph, fontKerning } from '../../../loaders';
import { DEFAULT_FONT_SIZE } from '../layout_font_text';
import { EMPTY_LAYOUT, glyphFor } from '../layout_text';
import type { TBitmapFontGlyph, TBitmapFontMeta, TFont } from '../../../loaders';
import type { TGlyphPlacement, TTextLayout } from '../layout_text';
import type { TTextStyle } from '../types/t_text_style';
import type { TRichContent, TRichLetter } from './rich_content';

/**
 * A letter of a formatted text placed in its block, or a drawing, whose `source` says nothing.
 *
 * @internal
 */
export type TRichPlacement = TGlyphPlacement & { letter: TRichLetter };

/**
 * A formatted text set: as a text's layout, with each line's own top and height, since a line is as
 * tall as its tallest letter.
 *
 * @internal
 */
export type TRichLayout = Omit<TTextLayout, 'placements'> & {
    placements: TRichPlacement[];
    tops: number[];
    heights: number[];
    content: TRichContent;
};

/** How one kind of font measures and places the letters of a formatted text. */
type TRichFont = {
    scale: number;
    /** Of a line at the text's own size: how tall, and how far down its baseline is. */
    lineHeight: number;
    baseline: number;
    /** How far the pen moves for a letter after another, the spacing after it left out. */
    advance(letter: TRichLetter, previous: TRichLetter | undefined): number;
    /** The spacing after a letter. */
    gap(letter: TRichLetter): number;
    /** Its picture with the pen at `pen` on the baseline `base`, or `null` for one that draws nothing. */
    place(letter: TRichLetter, pen: number, base: number, line: number): TRichPlacement | null;
};

const NO_SOURCE = { x: 0, y: 0, width: 0, height: 0 };

/** A drawing is as tall as a line of its size, and stands where the letters of that size do. */
const placeIcon = (letter: TRichLetter, pen: number, base: number, line: number, lineHeight: number, baseline: number): TRichPlacement => {
    const height = lineHeight * letter.size;
    const width = height * letter.icon!.aspect;
    return { x: pen, y: base - baseline * letter.size, width, height, index: letter.index, line, cellX: pen, cellWidth: width, source: NO_SOURCE, letter };
};

const bitmapRules = (style: TTextStyle, meta: TBitmapFontMeta, glyphs: ReadonlyMap<string, TBitmapFontGlyph>): TRichFont => {
    const lineHeight = style.fontSize ?? meta.glyphHeight;
    const scale = lineHeight / meta.glyphHeight;
    const letterSpacing = style.letterSpacing ?? 0;
    const baseline = (meta.baseline ?? meta.glyphHeight) * scale;
    const spaceWidth = glyphs.get(' ')?.w ?? Math.ceil(meta.glyphHeight / 2);
    return {
        scale,
        lineHeight,
        baseline,
        advance: (letter) => letter.icon !== null ? lineHeight * letter.size * letter.icon.aspect
            : (glyphFor(letter.char, glyphs)?.w ?? spaceWidth) * scale * letter.size,
        gap: (letter) => meta.tracking * scale * letter.size + letterSpacing,
        place: (letter, pen, base, line) => {
            if (letter.icon !== null) return placeIcon(letter, pen, base, line, lineHeight, baseline);
            const glyph = glyphFor(letter.char, glyphs);
            if (glyph === undefined) return null;
            const width = glyph.w * scale * letter.size;
            return {
                x: pen, y: base - baseline * letter.size, width, height: lineHeight * letter.size, index: letter.index, line,
                cellX: pen, cellWidth: width, source: { x: glyph.x, y: glyph.y, width: glyph.w, height: meta.glyphHeight }, letter,
            };
        },
    };
};

const vectorRules = (style: TTextStyle, font: TFont): TRichFont => {
    const meta = font.meta!;
    const fontSize = style.fontSize ?? DEFAULT_FONT_SIZE;
    const units = fontSize / meta.unitsPerEm;
    const pixels = fontSize / font.size;
    const letterSpacing = style.letterSpacing ?? 0;
    const lineHeight = (meta.ascender - meta.descender + meta.lineGap) * units;
    const baseline = (meta.ascender + meta.lineGap / 2) * units;
    // Kerned against the one before it only when the two are letters of one size, as one run of type.
    const kern = (letter: TRichLetter, previous: TRichLetter | undefined): number =>
        previous === undefined || previous.icon !== null || letter.icon !== null || previous.size !== letter.size ? 0
            : fontKerning(font, fontGlyph(font, previous.char)!, fontGlyph(font, letter.char)!) * units * letter.size;
    return {
        scale: pixels,
        lineHeight,
        baseline,
        advance: (letter, previous) => letter.icon !== null ? lineHeight * letter.size * letter.icon.aspect
            : kern(letter, previous) + fontGlyph(font, letter.char)!.advance * units * letter.size,
        gap: () => letterSpacing,
        place: (letter, pen, base, line) => {
            if (letter.icon !== null) return placeIcon(letter, pen, base, line, lineHeight, baseline);
            const glyph = fontGlyph(font, letter.char)!;
            if (glyph.width <= 0) return null;
            const step = glyph.advance * units * letter.size;
            // The pen it is placed with has the kerning to come: taken back off the step it ends with.
            return {
                x: pen + glyph.left * pixels * letter.size, y: base - glyph.top * pixels * letter.size,
                width: glyph.width * pixels * letter.size, height: glyph.height * pixels * letter.size, index: letter.index, line,
                cellX: pen, cellWidth: step, source: { x: glyph.x, y: glyph.y, width: glyph.width, height: glyph.height }, letter,
            };
        },
    };
};

const isSpace = (letter: TRichLetter): boolean => letter.char === ' ' && !letter.joined;

/** The lines the letters are set in, broken by `maxWidth` at the same places `wrapLine` breaks at. */
const linesOf = (letters: readonly TRichLetter[], maxWidth: number, rules: TRichFont): TRichLetter[][] => {
    const lines: TRichLetter[][] = [];
    let line: TRichLetter[] = [];
    const wrap = (): void => {
        if (maxWidth <= 0) {
            lines.push(line);
            return;
        }
        let start = 0;
        for (;;) {
            let pen = 0;
            // The last space that follows a word on this line: where it breaks if a word runs over.
            let space = -1;
            let end = line.length;
            for (let i = start; i < line.length; i++) {
                const letter = line[i]!;
                const gap = rules.gap(letter);
                pen += rules.advance(letter, i > start ? line[i - 1] : undefined) + gap;
                if (isSpace(letter)) {
                    if (i > start && !isSpace(line[i - 1]!)) space = i;
                } else if (i > start && pen - gap > maxWidth) {
                    // A control's name is never cut: it goes whole to the next line, or runs over alone.
                    let whole = i;
                    while (whole > start && line[whole - 1]!.order === line[whole]!.order) whole--;
                    if (space === -1 && whole === start) continue;
                    end = space !== -1 ? space : whole;
                    break;
                }
            }
            lines.push(line.slice(start, end));
            if (end === line.length) return;
            start = end;
            while (start < line.length && isSpace(line[start]!)) start++;
        }
    };
    for (const letter of letters) {
        if (letter.char === '\n') {
            wrap();
            line = [];
        } else {
            line.push(letter);
        }
    }
    wrap();
    return lines;
};

/**
 * Sets a formatted text: the rules of `layoutText` and `layoutFontText`, with letters of several
 * sizes on one baseline. A line is as tall as a line of the text's own size, and taller when a
 * letter of it is bigger; the others stay where they are. Drawings take the room of a letter.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
const layoutRich = (content: TRichContent, style: TTextStyle, rules: TRichFont): TRichLayout => {
    const lineSpacing = style.lineSpacing ?? 0;
    const broken = linesOf(content.letters, style.maxWidth ?? 0, rules);
    const tops: number[] = [];
    const heights: number[] = [];
    const widths: number[] = [];
    const placed: TRichPlacement[][] = [];
    let top = 0;
    for (let row = 0; row < broken.length; row++) {
        const line = broken[row]!;
        let biggest = 1;
        for (const letter of line) if (letter.size > biggest) biggest = letter.size;
        const height = rules.lineHeight * biggest;
        const base = top + rules.baseline * biggest;
        const placements: TRichPlacement[] = [];
        let pen = 0;
        for (let i = 0; i < line.length; i++) {
            const letter = line[i]!;
            const step = rules.advance(letter, i > 0 ? line[i - 1] : undefined);
            // Its picture starts after its kerning, which its step has and its own step alone has not.
            const own = i > 0 ? rules.advance(letter, undefined) : step;
            const placement = rules.place(letter, pen + step - own, base, row);
            if (placement !== null) placements.push(placement);
            pen += step + rules.gap(letter);
        }
        widths.push(line.length > 0 ? pen - rules.gap(line[line.length - 1]!) : 0);
        tops.push(top);
        heights.push(height);
        placed.push(placements);
        top += height + lineSpacing;
    }
    const width = Math.max(style.maxWidth ?? 0, ...widths);
    const align = style.align ?? 'left';
    const placements: TRichPlacement[] = [];
    placed.forEach((line, row) => {
        const offset = align === 'center' ? (width - widths[row]!) / 2 : align === 'right' ? width - widths[row]! : 0;
        for (const placement of line) {
            placement.x += offset;
            placement.cellX += offset;
            placements.push(placement);
        }
    });
    return {
        width, height: top - lineSpacing, scale: rules.scale, placements,
        lines: broken.map((line) => line.map((letter) => letter.char).join('')),
        lineHeight: rules.lineHeight, lineSpacing, tops, heights, content,
    };
};

const EMPTY_RICH: TRichLayout = { ...EMPTY_LAYOUT, placements: [], tops: [], heights: [], content: { letters: [], problems: [], asked: [] } };

/**
 * Sets a formatted text in a bitmap font. Nothing before the font has arrived (`meta` is `null`).
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const layoutRichBitmap = (content: TRichContent, style: TTextStyle, meta: TBitmapFontMeta | null, glyphs: ReadonlyMap<string, TBitmapFontGlyph>): TRichLayout =>
    meta === null ? EMPTY_RICH : layoutRich(content, style, bitmapRules(style, meta, glyphs));

/**
 * Sets a formatted text in a vector font. Nothing before the font is ready.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const layoutRichFont = (content: TRichContent, style: TTextStyle, font: TFont): TRichLayout =>
    font.meta === null || font.status !== 'ready' ? EMPTY_RICH : layoutRich(content, style, vectorRules(style, font));

/** Each text's layout the last time it was laid out in a bitmap font, and what it was laid out from. */
type TKept = {
    content: TRichContent;
    meta: TBitmapFontMeta;
    tracking: number;
    glyphHeight: number;
    baseline: number;
    glyphs: ReadonlyMap<string, TBitmapFontGlyph>;
    style: TTextStyle;
    layout: TRichLayout;
};
const keptLayouts = new WeakMap<object, TKept>();

/**
 * `layoutRichBitmap` for a text on screen, `owner`, laid out again only when something it is laid out
 * from has changed, as `layoutTextOf` does. The layout handed back is shared: nothing writes to it.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const layoutRichBitmapOf = (owner: object, content: TRichContent, style: TTextStyle, meta: TBitmapFontMeta | null, glyphs: ReadonlyMap<string, TBitmapFontGlyph>): TRichLayout => {
    if (meta === null) return EMPTY_RICH;
    const kept = keptLayouts.get(owner);
    if (kept !== undefined && kept.content === content && kept.meta === meta && kept.glyphs === glyphs
        && kept.tracking === meta.tracking && kept.glyphHeight === meta.glyphHeight && kept.baseline === meta.baseline
        && kept.style.fontSize === style.fontSize && kept.style.align === style.align && kept.style.maxWidth === style.maxWidth
        && kept.style.letterSpacing === style.letterSpacing && kept.style.lineSpacing === style.lineSpacing) {
        return kept.layout;
    }
    const layout = layoutRichBitmap(content, style, meta, glyphs);
    const { tracking, glyphHeight, baseline } = meta;
    keptLayouts.set(owner, { content, meta, tracking, glyphHeight, baseline, glyphs, style: { ...style }, layout });
    return layout;
};
