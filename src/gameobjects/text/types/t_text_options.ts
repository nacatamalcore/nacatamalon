import type { T2dOptions } from '../../types/t_2d_options';
import type { TBitmapFont, TFont, TLoadedAtlas } from '../../../loaders';
import type { TTextStyle } from './t_text_style';

/**
 * What `createText` is asked for.
 *
 * @category Game objects
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTextOptions = T2dOptions & {
    /**
     * What it says. `\n` starts a new line.
     */
    text: string;
    /**
     * A font from `useLoadFont` (a `.ttf` or `.woff`, sharp at any size) or `useLoadBitmapFont` (a
     * picture of the letters, crisp at whole multiples of its height), or the key it was loaded under
     * in this scene or any earlier one: one scene loads the game's fonts and the others name them,
     * `font: 'title'`. A key nothing was loaded under throws, naming it. Left out, the engine's own: Nacatamal Arcade, an 8 px arcade font
     * with lowercase, accents and the Spanish ñ, ¿ and ¡, carried inside the engine so nothing has to
     * be loaded. `'nacatamalon:square'` and `'nacatamalon:thin'` name the other two it carries.
     */
    font?: TBitmapFont | TFont | string;
    /**
     * Size, alignment and spacing. Kept as given, not copied: pass the same object to several texts
     * and changing it changes all of them. For one text of its own, spread it: `{ ...heading, fontSize: 24 }`.
     */
    style?: TTextStyle;
    /**
     * Reads marks in what it says (experimental). Each works on what is between it and the one that
     * closes it, and they can go one inside another:
     *
     * - `[color=gold]…[/color]`: any colour, or one of its UI theme's by name.
     * - `[size=2]…[/size]`: that many times the text's own size. Whole numbers keep a pixel font crisp.
     * - `[shake]…[/shake]` and `[wave]…[/wave]`: the letters move, and nothing is
     *   laid out again. They stop while their scene is paused.
     *
     * And two stand for a drawing, as tall as a line of the letters around it and in its
     * own colours:
     *
     * - `[icon=coin]`: the drawing of that name in its `icons`, or in its UI theme's.
     * - `[action=jump]`: the control that action is on, for the keyboard or the pad, whichever the
     *   player used last. Its drawing in the icons (`key-space`, `pad-a`, `mouse-left`), or else its name.
     *
     * A mark that is not right is shown as it is written, and the console says why. `[[` writes a
     * bracket. Left out, brackets are words like any other.
     */
    rich?: boolean;
    /**
     * The sheet its `[icon=…]` and `[action=…]` marks draw from, from `useLoadAtlas`, or the key it was
     * loaded under. A drawing is found by its frame's name, or by the name of a run, its first frame.
     * Those not in it are looked for in its UI theme's. Only for a text with `rich` (experimental).
     */
    icons?: TLoadedAtlas | string;
    /**
     * What it says, by its key in the game's `.lang` files (`createGame({ languages })`), changing with
     * the language: `textKey: 'menu.play'`. `text` is then what shows while no language has it.
     * Experimental.
     */
    textKey?: string;
    /** What fills the gaps of what its `textKey` says: `{ name: 'ANA', n: 3 }`. Experimental. */
    textValues?: Record<string, string | number>;
};

