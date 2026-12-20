import { bitmapFontGlyphs, uploadFontAtlas } from '../../loaders';
import { layoutTextOf } from './layout_text';
import { fontOf, styleOf } from './text_wrap';
import type { TTextLayout } from './layout_text';
import { layoutFontText } from './layout_font_text';
import type { TDrawSprite } from '../../render/interface';
import type { TText } from './types/t_text';
import { worldOf } from '../../render/shared/world_of';
import { pivotPlace } from '../../render/shared/pivot_place';
import { ownerOfDrawable } from '../../box/drawable_owner';
import { rootOf } from '../../box/root_of';
import { firstTimeIn } from '../../utils/first_time_in';
import { richContentOf, warnRichProblems } from './rich/rich_content';
import { layoutRichBitmapOf, layoutRichFont } from './rich/layout_rich_text';
import { dressRichGlyph } from './rich/dress_rich_glyph';
import type { TRichLayout, TRichPlacement } from './rich/layout_rich_text';
import type { TBitmapFont, TFont } from '../../loaders';
import type { TTextStyle } from './types/t_text_style';

/** Where a text with a pivot is laid out from, written over text by text. */
const pivoted = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

/**
 * A character of a text, shaped like a sprite so the renderer draws it like one. Never a record.
 *
 * @internal
 */
export type TGlyphSprite = {
    type: 'sprite';
    transform: { x: number; y: number; rotation: number; scaleX: number; scaleY: number };
    width: number;
    height: number;
    texture: TText['font']['texture'];
    tint: TText['tint'];
    anchor: { x: number; y: number };
    uvOffset: { x: number; y: number };
    uvScale: { x: number; y: number };
    smooth?: boolean;
    distanceField?: boolean;
    material?: TText['material'];
    uniforms?: TText['uniforms'];
    blend?: TText['blend'];
};

/**
 * Each text's character sprites, reused from one frame to the next so drawing a still text allocates nothing.
 */
const pools = new WeakMap<TText, TGlyphSprite[]>();

/**
 * Which text each character sprite belongs to, so pointer picking can turn a letter into its text.
 */
const glyphOwners = new WeakMap<object, TText>();

/**
 * Each text's block size from the last time it was laid out: the area the pointer touches.
 */
const blockSizes = new WeakMap<TText, { width: number; height: number }>();

const TOP_LEFT = { x: 0, y: 0 };

/**
 * A text laid out earlier in this same frame, by what puts its edge on a pixel, so drawing it does not
 * lay it out a second time. Each is kept with the frame it was laid out in, and only that frame uses
 * it: a text changed since, or not drawn that frame, is laid out again.
 */
const laidOut = new WeakMap<TText, TTextLayout>();
const laidOutIn = new WeakMap<TText, number>();
let frame = 0;

/**
 * A new frame begins: what was laid out before it is no longer this frame's.
 *
 * @internal
 */
export const startTextFrame = (): void => {
    frame++;
};

/**
 * Notes a text's block size from a layout of it, for `textBlockSize`. Done where it is laid out to be
 * drawn, and where a text off screen is measured to be left out: a hitbox and the pointer read this
 * size whether or not it was drawn, and one never drawn would have none.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteTextBlock = (text: TText, layout: { readonly width: number; readonly height: number }): void => {
    const size = blockSizes.get(text);
    if (size === undefined) {
        blockSizes.set(text, { width: layout.width, height: layout.height });
    } else {
        size.width = layout.width;
        size.height = layout.height;
    }
};

/**
 * Keeps a text's layout for drawing it this frame. Only one worked out exactly as drawing would: its
 * font has arrived, or it is a vector font.
 *
 * @internal
 */
export const keepTextLayout = (text: TText, layout: TTextLayout): void => {
    laidOut.set(text, layout);
    laidOutIn.set(text, frame);
};

/**
 * The text a character sprite belongs to, or `undefined` for anything else.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const textOfGlyph = (drawable: object): TText | undefined => glyphOwners.get(drawable);

/**
 * How big a text's block was the last time it was drawn, in the text's own pixels, before its
 * scale: what a tool outlines and lets you pick it by. Zero before it has been drawn once.
 *
 * @param text - The text.
 * @returns Its width and height.
 *
 * @category Game objects
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const textBlockSize = (text: TText): { width: number; height: number } => blockSizes.get(text) ?? { width: 0, height: 0 };

const newGlyphSprite = (text: TText): TGlyphSprite => {
    const sprite: TGlyphSprite = {
        type: 'sprite',
        transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
        width: 0,
        height: 0,
        texture: null as unknown as TGlyphSprite['texture'],
        tint: { r: 1, g: 1, b: 1, a: 1 },
        anchor: TOP_LEFT,
        uvOffset: { x: 0, y: 0 },
        uvScale: { x: 1, y: 1 },
    };
    glyphOwners.set(sprite, text);
    return sprite;
};

/**
 * Turns a text into one sprite per visible character, placed where the renderer should draw them.
 *
 * The text's own position, anchor, turn and scale apply to the whole block: each character's point
 * inside the block is moved off the anchor, scaled, turned, and added to the text's position. Every
 * character keeps the text's turn and scale itself, so it is drawn turned and scaled around its own
 * top-left corner, which is exactly where that point landed.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const expandText = (text: TText): readonly TDrawSprite[] => {
    // Its own, or its UI theme's in place of the engine's default.
    const font = fontOf(text);
    // With the width a UI wraps it at, when it is in one.
    const style = styleOf(text);
    // Where the block ends up, so a text inside a box that moved takes its characters with it.
    const transform = worldOf(text);
    const vector = font.type === 'font';
    const rich = text.rich === true;
    const layout = laidOutIn.get(text) === frame ? laidOut.get(text)!
        : rich ? layoutRichOf(text, style, font)
        : vector ? layoutFontText(text.text, style, font) : layoutTextOf(text, text.text, style, font.meta, bitmapFontGlyphs(font));

    if (vector) {
        // Letters drawn for the first time just now are only in memory until this sends them.
        uploadFontAtlas(font);
    } else if (font.meta !== null && !Number.isInteger(layout.scale)) {
        // Once per font and size, in the game the text is in: this runs every frame.
        if (firstTimeIn(ownerOfDrawable(text)?.store, `text: uneven size: ${font.key}:${style.fontSize}`)) {
            const height = font.meta.glyphHeight;
            // The multiples either side of what was asked, never below the font's own size.
            const below = height * Math.max(1, Math.floor(layout.scale));
            const above = height * Math.max(1, Math.ceil(layout.scale));
            const suggestion = below === above ? `${below}` : `${below} or ${above}`;
            console.warn(
                `[NacatamalOn] createText: '${font.meta.name}' is ${height} px tall, so fontSize ${style.fontSize} draws its pixels unevenly. ` +
                `Use a multiple, such as ${suggestion}, for it to look crisp.`,
            );
        }
    }

    let pool = pools.get(text);
    if (pool === undefined) {
        pool = [];
        pools.set(text, pool);
    }
    while (pool.length < layout.placements.length) {
        pool.push(newGlyphSprite(text));
    }
    pool.length = layout.placements.length;

    noteTextBlock(text, layout);

    // Turned about its pivot when it has one, held by it; about its anchor otherwise.
    const place = pivotPlace(transform, text, text.anchor ?? TOP_LEFT, layout.width, layout.height, pivoted);
    const held = text.pivot ?? text.anchor ?? TOP_LEFT;
    const anchorX = held.x * layout.width;
    const anchorY = held.y * layout.height;
    const cos = Math.cos(place.rotation);
    const sin = Math.sin(place.rotation);
    const { atlasWidth, atlasHeight } = font.meta ?? { atlasWidth: 1, atlasHeight: 1 };

    // How many of its letters are shown: the rest are laid out and never drawn. Counted by the
    // characters of its words, so a space takes its turn in a font that draws nothing for it too.
    const upTo = revealEndOf(text, layout);
    let shown = upTo === Infinity ? layout.placements.length : 0;
    while (shown < layout.placements.length && turnOf(layout.placements[shown], rich) < upTo) shown++;
    const richLayout = rich ? layout as TRichLayout : null;
    let time = 0;
    if (richLayout !== null) {
        warnRichProblems(text, richLayout.content);
        const owner = ownerOfDrawable(text);
        if (owner !== undefined) time = rootOf(owner.box).time;
    }
    for (let i = 0; i < shown; i++) {
        const placement = layout.placements[i];
        const sprite = pool[i];

        const localX = (placement.x - anchorX) * place.scaleX;
        const localY = (placement.y - anchorY) * place.scaleY;
        sprite.transform.x = place.x + localX * cos - localY * sin;
        sprite.transform.y = place.y + localX * sin + localY * cos;
        sprite.transform.rotation = place.rotation;
        sprite.transform.scaleX = place.scaleX;
        sprite.transform.scaleY = place.scaleY;

        sprite.width = placement.width;
        sprite.height = placement.height;
        sprite.texture = font.texture;
        sprite.tint = text.tint;
        // A distance field is read between its pixels by its nature: it is always smoothed, and it is
        // the shader that makes the edge crisp.
        sprite.smooth = vector ? true : text.smooth;
        sprite.distanceField = vector ? true : undefined;
        // Every letter of one text carries the same material object, so they all land in a single
        // batch rather than one draw per letter.
        sprite.material = text.material;
        sprite.blend = text.blend;
        sprite.uniforms = text.uniforms;
        sprite.uvOffset.x = placement.source.x / atlasWidth;
        sprite.uvOffset.y = placement.source.y / atlasHeight;
        sprite.uvScale.x = placement.source.width / atlasWidth;
        sprite.uvScale.y = placement.source.height / atlasHeight;
        if (richLayout !== null) dressRichGlyph(sprite, richLayout.placements[i], text, richLayout, cos, sin, vector, time);
    }

    if (shown === pool.length) return pool;
    let part = shownParts.get(text);
    if (part === undefined) {
        part = [];
        shownParts.set(text, part);
    }
    part.length = 0;
    for (let i = 0; i < shown; i++) part.push(pool[i]);
    return part;
};

/**
 * A formatted text laid out as it is drawn: what its marks say, in the font and style given. `owner` is
 * the text itself when `text` is a copy of it made to be measured.
 *
 * @internal
 */
export const layoutRichOf = (text: TText, style: TTextStyle, font: TBitmapFont | TFont, owner: TText = text): TRichLayout => {
    const content = richContentOf(owner);
    return font.type === 'font' ? layoutRichFont(content, style, font) : layoutRichBitmapOf(text, content, style, font.meta, bitmapFontGlyphs(font));
};

/** When a letter's turn to be revealed comes: by its place in the words, or its order among marks. */
const turnOf = (placement: { index: number }, rich: boolean): number =>
    rich ? (placement as TRichPlacement).letter.order : placement.index;

/**
 * How many characters a text's reveal goes through: up to its last one drawn, the spaces among them
 * counted whether its font draws them or not.
 *
 * @internal
 */
export const revealSpanOf = (text: TText, layout: { placements: ReadonlyArray<{ index: number }> }): number => {
    const last = layout.placements[layout.placements.length - 1];
    if (last === undefined) return 0;
    // Its marks are not letters, and a drawing is one.
    if (text.rich === true) return turnOf(last, true) + 1;
    // By characters, not by the code units an index counts: one emoji is one letter to go through.
    let letters = 1;
    for (let at = 0; at < last.index; at++) {
        if (!isLow(text.text.charCodeAt(at))) letters++;
    }
    return letters;
};

/** Whether a code unit is the second half of a character written in two (an emoji). */
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/**
 * Where in a text's words its reveal ends, as the index its placements count in: past the first
 * characters it shows, each emoji one character; for a formatted text, how many letters. `Infinity` for a text that shows all of itself, which
 * is almost every text of every frame: its letters are not counted to find that out.
 *
 * @internal
 */
export const revealEndOf = (text: TText, layout: { placements: ReadonlyArray<{ index: number }> }): number => {
    if (!isNumber(text.revealLetters) && !(isNumber(text.reveal) && text.reveal < 1)) return Infinity;
    const letters = revealedOf(text, revealSpanOf(text, layout));
    if (text.rich === true) return letters;
    const words = text.text;
    let at = 0;
    for (let counted = 0; counted < letters && at < words.length; counted++) {
        at++;
        if (at < words.length && isLow(words.charCodeAt(at))) at++;
    }
    return at;
};

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The letters of each text shown while it is revealed, a list kept per text. */
const shownParts = new WeakMap<TText, TGlyphSprite[]>();

/**
 * How many of a text's `letters` are shown, as its `revealLetters` or its `reveal` say: all of them
 * when neither does.
 *
 * @internal
 */
export const revealedOf = (text: TText, letters: number): number => {
    const count = text.revealLetters;
    if (isNumber(count)) return Math.max(0, Math.min(letters, Math.floor(count)));
    const ratio = text.reveal;
    if (isNumber(ratio)) return Math.max(0, Math.min(letters, Math.floor(ratio * letters + 1e-9)));
    return letters;
};
