import type { TBox } from '../../box/types/t_box';
import type { TColorOption } from '../../color';

/**
 * A way the focus moves between buttons: what `ui-up`, `ui-down`, `ui-left` and `ui-right` ask for.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiDirection = 'up' | 'down' | 'left' | 'right';

/**
 * How a button (`useButton`) behaves: whether it can be pressed, whether it stays pressed, where the
 * focus goes from it, and how its focus is shown. Every field can be changed at any time on its
 * handle's `options`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TButtonOptions = {
    /** Pressed by nothing, and passed over by the focus. Default `false`. */
    disabled?: boolean;
    /**
     * A button that stays pressed: each press turns its `selected` on or off (a sound on or off, a
     * box ticked). Default `false`.
     */
    toggle?: boolean;
    /** Whether a button that stays pressed (`toggle`) is pressed now. Default `false`. */
    selected?: boolean;
    /**
     * Whether the focus can come to it from the keyboard or a pad. A button that cannot still takes
     * a click. Default `true`.
     */
    focusable?: boolean;
    /**
     * The box the focus goes to from it, up, by its name or its id: over the one the engine would find
     * by where the buttons are. Left out, the nearest that way.
     */
    up?: string;
    /** The box the focus goes to from it, down, by its name or its id. */
    down?: string;
    /** The box the focus goes to from it, left, by its name or its id. */
    left?: string;
    /** The box the focus goes to from it, right, by its name or its id. */
    right?: string;
    /**
     * How its focus is shown: a frame the engine draws around it while it has the focus and the
     * player moves it with the keyboard or a pad (`'auto'`, the default), or nothing, for a game that
     * shows it its own way from `focused` (`'none'`).
     */
    focusRing?: 'auto' | 'none';
    /** The colour of its focus frame. Default white. */
    focusRingColor?: TColorOption;
    /**
     * How thick its focus frame is, in game pixels, drawn around it (inside its edge when it clips what
     * it holds, `overflow` `'clip'` or `'scroll'`). Default `1`.
     */
    focusRingSize?: number;
};

/**
 * What a button was pressed by: the pointer (a click or a tap) or an action (`ui-accept`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TButtonPress = {
    /** What pressed it. */
    by: 'pointer' | 'action';
    /** For a button that stays pressed, whether it is pressed now, after this press. */
    selected: boolean;
};

/**
 * A button: a box with `ui` that takes the focus, a click and `ui-accept`. See `useButton`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TButtonHandle = {
    /** The box that is the button. */
    readonly box: TBox;
    /** How it behaves: change any field at any time (`options.disabled = true`). */
    readonly options: TButtonOptions;
    /** Whether it has the focus now, shown or not (a click focuses it without showing it). */
    readonly focused: boolean;
    /**
     * Whether it has the focus now and the focus is shown: the player moves it with the keys or a pad.
     * Not after a click, which focuses it without showing it. What a game that draws its own focus
     * frame (`focusRing: 'none'`) reads to draw it when the engine would draw its own.
     */
    readonly focusShown: boolean;
    /** Whether it is held down now, by the pointer or by `ui-accept`. */
    readonly pressed: boolean;
    /** Whether the mouse is over it now. */
    readonly hovered: boolean;
    /** Pressed by nothing and passed over by the focus: the same as `options.disabled`. */
    disabled: boolean;
    /** For a button that stays pressed, whether it is pressed now: the same as `options.selected`. */
    selected: boolean;
    /** Gives it the focus, shown as the keyboard and a pad show it: once it is laid out, if it is not yet. */
    focus(): void;
    /** Calls `listener` each time it is pressed. Returns the function that stops it. */
    onPress(listener: (press: TButtonPress) => void): () => void;
    /** Calls `listener` each time it gets the focus. Returns the function that stops it. */
    onFocus(listener: () => void): () => void;
    /** Calls `listener` each time it loses the focus. Returns the function that stops it. */
    onBlur(listener: () => void): () => void;
};

/**
 * A group of buttons the focus keeps to (`useFocusScope`): a menu, a window.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TFocusScopeOptions = {
    /**
     * A window over the rest: while it is shown, nothing outside it takes the pointer nor the focus,
     * and when it goes the focus goes back where it was before it came. In a picture shown by a model
     * (`createSpriteTexture`) it is over that picture's own UI only, and takes the focus only from
     * there. Default `false`.
     */
    modal?: boolean;
    /** Whether the focus goes round, from the last button one way to the first. Default `false`. */
    wrap?: boolean;
    /**
     * The button the focus starts on in it, by its name or its id: when the player first moves it, or
     * when it is a window that comes. Left out, the first one, at the top and on the left.
     */
    defaultFocus?: string;
};

/**
 * A group of buttons the focus keeps to. See `useFocusScope`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TFocusScopeHandle = {
    /** The box that is the group. */
    readonly box: TBox;
    /** How it behaves: change any field at any time. */
    readonly options: TFocusScopeOptions;
    /**
     * Gives the focus to its first button (its `defaultFocus`), as the keyboard and a pad show it:
     * once it is laid out, if it is not yet.
     */
    focusFirst(): void;
    /**
     * Calls `listener` each time `ui-back` is pressed while the focus is in it, or while it is the
     * window on top: where a window closes or a menu goes back. Returns the function that stops it.
     */
    onBack(listener: () => void): () => void;
};

/**
 * The focus of a game's UI, as `useUiFocus` gives it: read at any time, in an update too.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFocusHandle = {
    /**
     * Whether the UI is taking the player's input now: a window over the rest (a `modal` group) is
     * shown, the focus is on a button and shown, or the UI took one of its actions this frame (the
     * Escape that closed a window is not also the Escape that opens it again). A game whose own
     * actions share keys with the UI's leaves them alone while it is.
     */
    readonly takingInput: boolean;
    /** The button with the focus now, or `null`. */
    readonly focused: TBox | null;
    /**
     * Takes the focus away from the button with it, if any: a player who walks off a machine whose
     * screen the keys were in. The next arrow or accept starts on the screen's UI again.
     */
    blur(): void;
};
