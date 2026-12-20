import type { TColor } from '../../../color';
import type { TBitmapFont, TFont, TLoadedAtlas } from '../../../loaders';
import type { TTextStyle } from './t_text_style';

/**
 * A text in the scene, as `createText` gives it back: a string drawn with a bitmap or a vector font. Plain
 * data; change any field (`text` above all) and the next frame shows it.
 *
 * @category Game objects
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TText = {
    id: string;
    type: 'text';
    /**
     * What it says. `\n` starts a new line.
     */
    text: string;
    /**
     * A bitmap font (`useLoadBitmapFont`) or a vector one (`useLoadFont`). Can be swapped for another
     * of either kind at any time.
     */
    font: TBitmapFont | TFont;
    /**
     * Size, alignment and spacing. Held by reference, so a shared style changes every text using it.
     */
    style: TTextStyle;
    tint: TColor;
    /**
     * Where the block is. Scale and rotation apply to the whole block, around its anchor.
     */
    transform: { x: number; y: number; rotation: number; scaleX: number; scaleY: number };
    /**
     * Where it ends up once everything above it has moved it, worked out once a frame while the tree
     * is walked. Left off when nothing above it has a placement of its own, which is the ordinary
     * case: then its own `transform` is already where it is.
     *
     * Set by the engine every frame and never authored or saved. Ask `worldOf` rather than reading
     * either field by hand.
     */
    worldTransform?: { x: number; y: number; rotation: number; scaleX: number; scaleY: number };
    /**
     * Which point of the block sits on its transform, in 0-1. Omitted is its top-left corner.
     */
    anchor?: { x: number; y: number };
    /**
     * The point of the block it turns and grows about, in 0-1 like `anchor`, when that is not its
     * anchor: a score placed by its left edge that pops bigger from its middle. Unturned and ungrown
     * it sits as its anchor says; turned, it turns about this point, anchor and all. Omitted is its
     * anchor. Can be changed at any moment, and taken away (`undefined`).
     */
    pivot?: { x: number; y: number };
    /**
     * Draw order within its scene, as for a sprite. The whole text moves as one.
     */
    zIndex?: number;
    /**
     * Crisp or blended when scaled. Omitted, the game's `smooth` decides.
     */
    smooth?: boolean;
    /**
     * How much it moves with the camera, as for a sprite: `1` (the default) as everything else, `0`
     * not at all. Ignored on what is pinned to the screen. Can be changed any frame.
     */
    parallax?: { x: number; y: number };
    /**
     * `'additive'` adds its colour to what is behind it, so it can only brighten; `'alpha'` (the
     * default) covers it. Can be changed any frame.
     */
    blend?: 'alpha' | 'additive';
    /**
     * What it is, for something drawn on its own rather than a piece: `['wall']`. What `useTag` adds and
     * finds, and what collisions are asked by. Absent is none.
     */
    tags?: string[];
    /**
     * Whether it is drawn at all. Omitted is drawn. Hidden, it keeps what it says and costs nothing
     * to show again, which is what a label that comes and goes wants.
     */
    visible?: boolean;
    /**
     * How much of it is shown, `0` to `1`, in the order it is read: a dialogue that appears letter by
     * letter. It is laid out with all its words all the same, so nothing moves as it comes. Omitted
     * is all of it. Experimental.
     */
    reveal?: number;
    /**
     * How many of its characters are shown, the first ones, over `reveal`: spaces count as the
     * letters do, and a drawing as one. Omitted is all of them. Experimental.
     */
    revealLetters?: number;
    /**
     * Whether the marks in what it says are read (`[color=gold]`, `[icon=coin]`…). See
     * `TTextOptions.rich`. Experimental.
     */
    rich?: boolean;
    /**
     * The sheet the drawings among its words come from. See `TTextOptions.icons`. Experimental.
     */
    icons?: TLoadedAtlas;
    /**
     * What it says, by its key in the game's `.lang` files: `text` is written from it, in the language
     * the game is in. Can be changed at any time on a text that has one (`setTextKey` gives one);
     * writing `text` takes it away. Experimental.
     */
    textKey?: string;
    /**
     * What fills the gaps of what its `textKey` says: `{ name: 'ANA', n: 3 }`. Can be changed, or any
     * value in it, at any time. Experimental.
     */
    textValues?: Record<string, string | number>;
    /**
     * An effect of its own, from `createMaterial`. Omitted is the built-in shader.
     *
     * It is carried by every letter, and every letter carries the **same** one, so a title with an
     * effect on it is still one draw rather than one draw per character.
     */
    material?: TSpriteMaterial;
    /**
     * This text's own values for that material's uniforms, laid over the material's own.
     */
    uniforms?: TUniformValues;
    /**
     * Set by `destroy`, on it or on the object it belongs to, and never cleared.
     */
    destroyed: boolean;
};

import type { TSpriteMaterial, TUniformValues } from '../../../materials';
