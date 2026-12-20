import type { TColor } from '../../../color';
import type { TText } from '../types/t_text';
import type { TGlyphSprite } from '../expand_text';
import type { TRichLayout, TRichPlacement } from './layout_rich_text';

/** The shade of the UI each formatted text is drawn under: its boxes' opacity and tint. */
const shades = new WeakMap<object, TColor>();
const NO_SHADE: Readonly<TColor> = { r: 1, g: 1, b: 1, a: 1 };

/**
 * Notes the shade a formatted text's copy is drawn under this frame, `null` for none. Its tint has that
 * and its UI's text colour in one, and what a mark colours takes the first and not the second.
 *
 * @internal
 */
export const noteRichShade = (drawn: object, shade: TColor | null): void => {
    let kept = shades.get(drawn);
    if (kept === undefined) {
        kept = { r: 1, g: 1, b: 1, a: 1 };
        shades.set(drawn, kept);
    }
    Object.assign(kept, shade ?? NO_SHADE);
};

const WAVE_SPEED = 7;
/** How far apart along the wave two letters are. */
const WAVE_STEP = 0.7;
/** How far the letters go, as a part of their height. */
const REACH = 0.14;
const SHAKES_A_SECOND = 20;

/** A number from -1 to 1 that looks like chance, always the same for the same two. */
const chance = (a: number, b: number): number => {
    let mixed = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
    mixed ^= mixed >>> 12;
    return ((mixed >>> 0) / 0xffffffff) * 2 - 1;
};

/**
 * Gives a character already placed what its marks say: its colour, how far it is moved this frame, and
 * the drawing in its place. `time` is its scene's clock, which stops while the scene is paused.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const dressRichGlyph = (sprite: TGlyphSprite, placement: TRichPlacement, text: TText, layout: TRichLayout, cos: number, sin: number, vector: boolean, time: number): void => {
    const { letter } = placement;
    const { icon } = letter;

    if (letter.color !== null || icon !== null) {
        // In place of the text's own colour, and as faint as the text is.
        const color = icon !== null ? NO_SHADE : letter.color!;
        const shade = shades.get(text) ?? NO_SHADE;
        const tint = richTintOf(sprite);
        tint.r = color.r * shade.r;
        tint.g = color.g * shade.g;
        tint.b = color.b * shade.b;
        tint.a = color.a * text.tint.a;
        sprite.tint = tint;
    }

    if (icon !== null) {
        sprite.smooth = text.smooth;
        sprite.distanceField = undefined;
        sprite.uvOffset.x = icon.uvOffset.x;
        sprite.uvOffset.y = icon.uvOffset.y;
        sprite.uvScale.x = icon.uvScale.x;
        sprite.uvScale.y = icon.uvScale.y;
        if (icon.sheet === null) {
            // Its room is kept while its sheet arrives.
            sprite.width = 0;
            sprite.height = 0;
        } else {
            sprite.texture = icon.sheet.texture;
        }
    }

    if (letter.shake || letter.wave) {
        // By the size of the letters and not of this one's picture: a comma goes as far as a capital.
        const reach = layout.lineHeight * letter.size * REACH;
        let across = 0;
        let down = 0;
        if (letter.wave) down += Math.sin(time * WAVE_SPEED - letter.order * WAVE_STEP) * reach;
        if (letter.shake) {
            const turn = Math.floor(time * SHAKES_A_SECOND);
            across += chance(letter.order * 2, turn) * reach;
            down += chance(letter.order * 2 + 1, turn) * reach;
        }
        if (!vector) {
            // A pixel font moves by whole pixels of its own.
            const pixel = layout.scale * letter.size;
            across = Math.round(across / pixel) * pixel;
            down = Math.round(down / pixel) * pixel;
        }
        across *= sprite.transform.scaleX;
        down *= sprite.transform.scaleY;
        sprite.transform.x += across * cos - down * sin;
        sprite.transform.y += across * sin + down * cos;
    }
};

/** The colour of its own each character with one is drawn in, kept with it between frames. */
const tints = new WeakMap<TGlyphSprite, TColor>();

const richTintOf = (sprite: TGlyphSprite): TColor => {
    let tint = tints.get(sprite);
    if (tint === undefined) {
        tint = { r: 1, g: 1, b: 1, a: 1 };
        tints.set(sprite, tint);
    }
    return tint;
};
