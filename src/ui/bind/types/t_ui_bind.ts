/**
 * What a binding writes on its box: its first text's words (`'text'`), whether it is shown
 * (`'visible'`), whether its button can be used (`'disabled'`), or a control's `value` or `max` (a
 * progress bar, a slider), or the picture its first sprite shows (`'image'`: a file, `'items/potion.png'`,
 * or the key of a loaded one; a number is a frame of its sheet; nothing written hides it).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiBindTarget = 'text' | 'visible' | 'disabled' | 'selected' | 'value' | 'max' | 'image';

/**
 * How a number is written as words: with a fixed number of decimals, as many digits as said with
 * zeros before (`007`), as a percent of 1 (`0.5` is `50%`), or as minutes and seconds (`95` is
 * `01:35`), between a prefix and a suffix. What is not a number is written as it is.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiBindFormat = {
    /** Written before it (`'HP '`). */
    prefix?: string;
    /** Written after it (`' pts'`). */
    suffix?: string;
    /** How many digits at least, with zeros before. */
    digits?: number;
    /** How many decimals, rounded. Default none for a whole number, as it is otherwise. */
    decimals?: number;
    /** Written as a percent of 1, with a `%`. */
    percent?: boolean;
    /** Written as minutes and seconds (`'mm:ss'`), from seconds. */
    time?: 'mm:ss';
    /**
     * A key of the game's `.lang` files it is said with, in the language the game is in: the field
     * fills its gap `{n}` (or `{value}`), and chooses its form when it is a number
     * (`'hud.coins'`: `{ "one": "{n} coin", "other": "{n} coins" }`). `{value}` in the key itself is the
     * field, for names kept by key: `'items.{value}'`.
     */
    textKey?: string;
};

/**
 * A comparison of the field with a value, for what a binding says yes or no to (`visible`,
 * `disabled`): `{ op: '<', value: 20 }` is "the field is less than 20". Without one, a yes/no field is
 * taken as it is, and any other is yes when it is not `0`, empty or none.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiBindWhen = { op: '==' | '!=' | '<' | '<=' | '>' | '>='; value: number | string | boolean };

/**
 * A binding of a box to a field of a store, one way: whenever the field changes, the box shows it. The
 * store is found by its name, and the field by its path in it (`'player.hp'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiBindOptions = {
    /** The field, by its path in the store's state, or in the item (`'name'`). */
    field: string;
    /** What it writes on the box. */
    to: TUiBindTarget;
    /** How a `text` binding writes a number. */
    format?: TUiBindFormat;
    /**
     * What a `visible`, `disabled` or `selected` binding compares the field with. A `selected` binding
     * without one is both ways: a toggle the player presses writes whether it is on into the field.
     */
    when?: TUiBindWhen;
} & (
    | {
        /** The store's name. */
        store: string;
        from?: undefined;
    }
    | {
        /**
         * `'row'` to read a field of the item of the list this box is in a row of (`useUiList`),
         * rather than of a store.
         */
        from: 'row';
        store?: undefined;
    }
);
