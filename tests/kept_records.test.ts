import { describe, expect, it } from 'bun:test';
import { newBox } from '../src/box/new_box';
import { markNamedByFunction, noteFoundByName } from '../src/box/named_by_function';
import { layoutText, layoutTextOf } from '../src/gameobjects/text/layout_text';
import { TEST_FONT_META } from './helpers/test_font';

describe('newBox name', () => {
    it('is an own, enumerable field that reads and writes like a plain one', () => {
        const box = newBox('Crate');
        expect(box.name).toBe('Crate');
        expect(Object.prototype.hasOwnProperty.call(box, 'name')).toBe(true);
        expect(Object.keys(box)).toContain('name');
        box.name = 'Barrel';
        expect(box.name).toBe('Barrel');
        expect(JSON.parse(JSON.stringify({ name: box.name })).name).toBe('Barrel');
    });

    it('a copy laid back onto the box keeps the new name', () => {
        const box = newBox('Old');
        Object.assign(box, { ...box, name: 'New' });
        expect(box.name).toBe('New');
        expect(Object.getOwnPropertySymbols({ ...box })).toHaveLength(0);
    });

    it('each box keeps its own name', () => {
        const a = newBox('A');
        const b = newBox('B');
        a.name = 'C';
        expect(a.name).toBe('C');
        expect(b.name).toBe('B');
    });

    it('naming a box marked as named by its function, even with the same word, clears the mark', () => {
        const box = newBox('Crate');
        markNamedByFunction(box);
        box.name = 'Crate';
        const warn = console.warn;
        let warned = false;
        console.warn = () => { warned = true; };
        try {
            noteFoundByName(box, 'Crate');
        } finally {
            console.warn = warn;
        }
        expect(warned).toBe(false);
    });

    it('a box still named by its function warns when found by that name', () => {
        const box = newBox('Crate');
        markNamedByFunction(box);
        const warn = console.warn;
        let warned = false;
        console.warn = () => { warned = true; };
        try {
            noteFoundByName(box, 'Crate');
        } finally {
            console.warn = warn;
        }
        expect(warned).toBe(true);
    });
});

describe('layoutTextOf', () => {
    const glyphs = new Map(TEST_FONT_META.chars.map((glyph) => [glyph.char, glyph]));

    it('hands back the same layout while nothing it is laid out from changes', () => {
        const owner = {};
        const style = { fontSize: TEST_FONT_META.glyphHeight };
        const first = layoutTextOf(owner, 'AB', style, TEST_FONT_META, glyphs);
        expect(layoutTextOf(owner, 'AB', style, TEST_FONT_META, glyphs)).toBe(first);
        expect(first).toEqual(layoutText('AB', style, TEST_FONT_META, glyphs));
    });

    it('lays out again when the text, the style in place or the font numbers change', () => {
        const owner = {};
        const style: { letterSpacing?: number; maxWidth?: number } = {};
        const meta = { ...TEST_FONT_META };
        const width = (text: string) => layoutTextOf(owner, text, style, meta, glyphs).width;
        const ab = width('AB');
        expect(width('ABI')).toBe(layoutText('ABI', style, meta, glyphs).width);
        style.letterSpacing = 3;
        expect(width('AB')).toBe(ab + 3);
        meta.tracking += 2;
        expect(width('AB')).toBe(layoutText('AB', style, meta, glyphs).width);
        expect(width('AB')).toBe(ab + 5);
    });

    it('lays out again for a new font', () => {
        const owner = {};
        const style = {};
        const first = layoutTextOf(owner, 'AB', style, TEST_FONT_META, glyphs);
        const other = { ...TEST_FONT_META, glyphHeight: TEST_FONT_META.glyphHeight * 2 };
        const second = layoutTextOf(owner, 'AB', style, other, glyphs);
        expect(second).not.toBe(first);
        expect(second).toEqual(layoutText('AB', style, other, glyphs));
    });
});
