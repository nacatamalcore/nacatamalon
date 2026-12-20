import type { TBox } from '../../../box/types/t_box';

/**
 * Which way a bar fills: from the left (`'ltr'`), the right (`'rtl'`), the bottom (`'up'`) or the top
 * (`'down'`); or round, as a dial or a cooldown, turning `'clockwise'` or `'counterclockwise'` from
 * its `startAngle`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFillDirection = 'ltr' | 'rtl' | 'up' | 'down' | 'clockwise' | 'counterclockwise';

/**
 * How a progress bar is: how full and which way it fills. Change them at any time on its handle.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TProgressOptions = {
    /** How much of `max` it is. Default `0`. */
    value?: number;
    /** What full is. Default `1`. */
    max?: number;
    /** Which way it fills. Default `'ltr'`. */
    direction?: TUiFillDirection;
    /**
     * Round (`'clockwise'`, `'counterclockwise'`): where it starts, in degrees turned clockwise from
     * the top. Default `0`: from the top; `-90` from the left, as a half gauge.
     */
    startAngle?: number;
    /** Round: how far round full is, in degrees. Default `360`: a whole circle; `180` for a half gauge. */
    sweep?: number;
    /**
     * Round: how thick its ring is, in pixels. Default `0`: a whole slice of the circle, to its
     * middle. The circle is as large as its whole `sweep` fits inside the box's padding, in its
     * middle: a half gauge takes a box twice as wide as it is tall.
     */
    thickness?: number;
};

/**
 * A progress bar (`useProgress`): its options, and how full it is.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TProgressHandle = {
    readonly box: TBox;
    readonly options: TProgressOptions;
    /** How full it is, `0` to `1`. */
    readonly ratio: number;
};

/**
 * How a slider is: between what, by what steps and which way. Change them at any time on its handle.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSliderOptions = {
    /** Where it starts. Default `min`. */
    value?: number;
    /** Its least. Default `0`. */
    min?: number;
    /** Its most. Default `1`. */
    max?: number;
    /**
     * The steps it goes by, dragged or moved with `ui-left` and `ui-right`. Default `0`: any value
     * dragged, and a tenth of the way with the keys.
     */
    step?: number;
    /** Which way it grows: from the left (`'ltr'`, the default) or from the right (`'rtl'`). */
    direction?: 'ltr' | 'rtl';
    /** Whether it cannot be moved. Default `false`. */
    disabled?: boolean;
};

/**
 * A slider (`useSlider`): its value, changed by the player or by the game, and who hears it change.
 * The box tells the report `change` too, with `{ value }`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSliderHandle = {
    readonly box: TBox;
    readonly options: TSliderOptions;
    /** Its value: set it to move it, kept between `min` and `max`, on a step. */
    value: number;
    /** Calls `listener` whenever the player changes it. Returns what stops it. */
    onChange: (listener: (value: number) => void) => () => void;
};

/**
 * How a selector is: what it chooses from and which it shows. Change them at any time on its handle.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSelectorOptions = {
    /** What it chooses from, as words. */
    choices: string[];
    /**
     * What each choice says, by its key in the game's `.lang` files, in the same order: shown in the
     * language the game is in, while `choices` go on being what the game is told. A choice without
     * one shows its own words.
     */
    choiceKeys?: string[];
    /** The one it shows. Default `0`. */
    index?: number;
    /** Whether going past the last comes back to the first. Default `true`. */
    wrap?: boolean;
    /** Whether it shows arrows around the choice (`◀ Normal ▶`). Default `true`. */
    arrows?: boolean;
    /** Whether it cannot be changed. Default `false`. */
    disabled?: boolean;
};

/**
 * A selector (`useSelector`): the choice it shows, changed by the player or by the game. The box tells
 * the report `change` too, with `{ index, value }`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSelectorHandle = {
    readonly box: TBox;
    readonly options: TSelectorOptions;
    /** Which of its choices it shows: set it to show another. */
    index: number;
    /** The choice it shows. */
    readonly value: string;
    /** Calls `listener` whenever the player changes it. Returns what stops it. */
    onChange: (listener: (index: number, value: string) => void) => () => void;
};
