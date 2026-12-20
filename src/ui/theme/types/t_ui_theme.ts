import type { TColorOption } from '../../../color';
import type { TSfxOptions } from '../../../audio/synth';
import type { TUiPadding } from '../../types/t_ui';
import type { TMotionEase } from '../../../motion/types/t_motion_doc';

/**
 * A value in a theme, or the name of one of its tokens with a `$` before it (`'$accent'`): a colour
 * from its `colors`, a number from its `sizes`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiToken<T> = T | `$${string}`;

/**
 * How a box in a UI looks, in a theme's style or in one of its states: its background, its border,
 * the colour of its texts, how it is drawn on top of where the layout put it (`offsetX`, `scale`,
 * `opacity`, `tint`) and its focus frame. None of it moves anything else.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiLook = {
    /** The colour its rectangle is filled with, behind what it holds. */
    background?: TUiToken<TColorOption>;
    /** A picture stretched over its rectangle instead (a nine-slice), by its file. */
    backgroundImage?: string;
    /** How wide its border is, drawn inside its edge. */
    border?: TUiToken<number>;
    /** The colour of its border. */
    borderColor?: TUiToken<TColorOption>;
    /** How round the corners of its background and border are. */
    radius?: TUiToken<number>;
    /**
     * The colour of the texts in it, and in the boxes inside it that do not say theirs. It multiplies
     * a text's own tint: a white text takes it as it is.
     */
    color?: TUiToken<TColorOption>;
    /** Drawn this far across from where the layout put it. */
    offsetX?: TUiToken<number>;
    /** Drawn this far down from where the layout put it. */
    offsetY?: TUiToken<number>;
    /** Drawn this much bigger, about its pivot. */
    scale?: TUiToken<number>;
    /** Drawn turned this far, in radians, about its pivot. */
    rotation?: TUiToken<number>;
    /** How solid it and everything in it are drawn, `0` to `1`. */
    opacity?: TUiToken<number>;
    /** Multiplies the colour of everything it and what is in it draw. */
    tint?: TUiToken<TColorOption>;
    /** The colour of the frame drawn around it while it has the focus and it is shown. */
    ringColor?: TUiToken<TColorOption>;
    /** How thick that frame is; `0` draws none. */
    ringSize?: TUiToken<number>;
    /** The colour of the filled part of a progress bar or a slider. */
    fill?: TUiToken<TColorOption>;
    /** The colour of a slider's knob. */
    knob?: TUiToken<TColorOption>;
    /** How wide a slider's knob is; its height is the slider's. Default as wide as it is tall. */
    knobSize?: TUiToken<number>;
};

/**
 * One sound of a UI: a file, or an effect made from a preset (`{ sfx: { preset: 'coin' } }`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiSound = string | { sfx: TSfxOptions; volume?: number } | { src: string; volume?: number };

/**
 * The sounds of a UI: when the focus moves to a button, a button is pressed, a disabled one is
 * pressed, and a window (`useFocusScope({ modal: true })`) opens and closes.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiSounds = {
    focus?: TUiSound;
    press?: TUiSound;
    disabled?: TUiSound;
    open?: TUiSound;
    close?: TUiSound;
};

/**
 * A style of a theme: how a box looks and some of its room (padding, gap, the least it takes), and
 * how it looks in each of its states, which change how it looks and never where anything is.
 *
 * Its states are put on top of it in a fixed order, the later winning: `selected`, `focused` (only
 * while the focus is shown), `hover`, `pressed`, `disabled`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiThemeStyle = TUiLook & {
    /** Another style of the theme this one starts from, and changes. */
    basedOn?: string;
    /** Its padding, unless its own `ui` says one. */
    padding?: TUiPadding | `$${string}`;
    /** The room between the boxes it lays out, unless its own `ui` says one. */
    gap?: TUiToken<number>;
    /** The least it is wide, unless its own `ui` says. */
    minWidth?: TUiToken<number>;
    /** The least it is tall, unless its own `ui` says. */
    minHeight?: TUiToken<number>;
    /** How long it takes to go to where a new layout puts it, unless its own `ui` says (`layoutTransition`). */
    layoutTransition?: TUiToken<number>;
    /** The curve it goes there along, unless its own `ui` says (`layoutEasing`). */
    layoutEasing?: TMotionEase;
    /** How tall a line of the texts in it is, and in the boxes inside it that do not say theirs. */
    fontSize?: TUiToken<number>;
    /**
     * The font of the texts in it and in the boxes inside it, those in the engine's default font: one
     * of the engine's (`'nacatamalon:thin'`), one the game loaded, by its key, or `'$name'` of its
     * `fonts`.
     */
    font?: string;
    /** How much of a picture's edge `backgroundImage` keeps unstretched: one number, or four. */
    backgroundSlice?: number | readonly [number, number, number, number];
    /** How it looks while the pointer is over it. */
    hover?: TUiLook;
    /** How it looks while it is held down. */
    pressed?: TUiLook;
    /** How it looks while it has the focus and the focus is shown. */
    focused?: TUiLook;
    /** How it looks while it cannot be used. */
    disabled?: TUiLook;
    /** How it looks while it is selected (a toggle that is on). */
    selected?: TUiLook;
    /** How many seconds it takes to go from how it looks to how a new state makes it look. Default `0`. */
    transition?: TUiToken<number>;
    /** Its sounds, on top of the theme's. */
    sounds?: TUiSounds;
};

/**
 * A theme as a file writes it (`themes/*.theme`) or a game makes it (`createUiTheme`): tokens, its
 * named values, and styles, how boxes look.
 *
 * A style called after a kind of box is what every box of that kind starts from: `button` (a box with
 * `useButton`), `label` (a box with a text), `image` (a box with a sprite), `panel` (a box with
 * `useFocusScope`), `progress`, `slider` and `selector`. Any other style is taken by a box that
 * names it (`useUi({ style: 'primary' })`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiThemeDoc = {
    format?: number;
    kind?: 'theme';
    /** What it is called, for people. */
    name?: string;
    /** Colours by name, used in its styles as `'$name'`. */
    colors?: Record<string, TColorOption>;
    /** Numbers by name (sizes, spacings), used in its styles as `'$name'`. */
    sizes?: Record<string, number>;
    /** Fonts by name, each a font's key (`'nacatamalon:square'`), used in its styles as `'$name'`. */
    fonts?: Record<string, string>;
    /**
     * The path of the `.atlas` its formatted texts (`rich`) take their drawings from: `[icon=coin]` by
     * the name of its frame, and the control of `[action=jump]` by `key-space`, `pad-a`, `mouse-left`.
     */
    icons?: string;
    /** Its styles, by name. */
    styles?: Record<string, TUiThemeStyle>;
    /** The sounds of every UI that uses it. */
    sounds?: TUiSounds;
};

/**
 * A theme a game uses: made with `createUiTheme`, or loaded from a file, which a `ui` names by its
 * path (`useUi({ theme: 'themes/dark.theme' })`) or a game sets for all its UIs (`useUiTheme().set`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiTheme = {
    readonly type: 'ui-theme';
    /** The file it came from, or `null` for one made in code. */
    readonly src: string | null;
    /** `'loading'` until its file has come; UIs that use it look as they would without one till then. */
    status: 'loading' | 'ready' | 'error';
    /** What it says. Change it with `setUiThemeDoc`, which every UI using it then follows. */
    readonly doc: TUiThemeDoc;
};

/**
 * The theme of every UI of a game (`useUiTheme`): the one it has now, and what gives it another.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiThemeHandle = {
    /** The theme the game gives its UIs now, or `null` for none. */
    readonly current: TUiTheme | null;
    /** Gives every UI of the game a theme (`createUiTheme`), the path of a `.theme` file, or `null` for none. */
    set: (theme: TUiTheme | string | null) => void;
};
