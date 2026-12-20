/**
 * What is put into the gaps of a text: `{ name: 'ANA', n: 3 }` for `'{name} has {n} coins'`. A number
 * is written with the language's own separators.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLanguageValues = Record<string, string | number>;

/**
 * A text that says one thing or another by a number: its forms, as the language counts (`one` and
 * `other` in English; `one`, `few`, `many` and `other` in Polish), and an exact number where it has
 * words of its own: `{ "0": "No coins", "one": "{n} coin", "other": "{n} coins" }`. The number is the
 * gap `n`, or the first number given when there is no `n`. A form that is not there is `other`.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLanguageForms = { [form: string]: string };

/**
 * A font a language names: a file (`'fonts/kana.ttf'`), the two files of a bitmap font, or the key
 * of one the game loads itself.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLanguageFont = string | { json: string; atlas: string };

/**
 * What a `.lang` file holds: the words of a game in one language, each by its key. The file is named
 * after its language (`languages/es.lang`, `languages/pt-BR.lang`).
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLanguageDoc = {
    format: 1;
    kind: 'language';
    /** What it calls itself, for an options menu: `'Español'`. */
    name?: string;
    /** The words, by key: `'menu.play': 'JUGAR'`. A key has any letters; the dots are only for order. */
    texts: Record<string, string | TLanguageForms>;
    /**
     * How it writes numbers: what goes before the decimals (default `'.'`) and between the
     * thousands (default nothing).
     */
    numbers?: { decimal?: string; thousands?: string };
    /** The font of every text of the game in this language, for letters its own fonts do not have. */
    font?: TLanguageFont;
    /**
     * The font in place of each of the game's, by key (`{ "title": "fonts/title-kana.ttf" }`), over
     * `font`. The engine's own is `'nacatamalon:arcade'`.
     */
    fonts?: Record<string, TLanguageFont>;
};

/**
 * The languages of a game, for `createGame({ languages })`.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLanguageOptions = {
    /** Its `.lang` files, each named after its language: `['languages/en.lang', 'languages/es.lang']`. */
    files: string[];
    /**
     * The language the game is written in: what it starts in when the player has not chosen and their
     * system speaks none of the others, and where a text another lacks is taken from. Default, the
     * first of `files`.
     */
    main?: string;
    /**
     * Whether the language chosen with `useLanguage().set` is there next time. Default `true`. A
     * name keeps it apart from another game's on the same page address.
     */
    remember?: boolean | string;
};

/**
 * The language of the game (`useLanguage`).
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLanguageHandle = {
    /** The one it is in, by its code: `'es'`. Empty in a game with no languages. */
    readonly current: string;
    /**
     * Every one there is, in the order the game lists them, each with the name its file gives it (its
     * code until that file has come).
     */
    readonly all: ReadonlyArray<{ code: string; name: string }>;
    /**
     * Puts the game in another language, as it runs: every text with a key says it in that one on the
     * next frame, once its words and its font have loaded. Whether it did: not when there is no such
     * language, its file did not load, or another was asked for meanwhile.
     */
    set: (code: string) => Promise<boolean>;
    /**
     * What a key says now, with its gaps filled, for words a script writes itself. They do not follow
     * the language: ask again in `onChange`, or give the text its key (`setTextKey`). Going into a
     * text with marks, `rich: true` keeps what fills the gaps from being read as marks.
     */
    t: (key: string, values?: TLanguageValues, options?: { rich?: boolean }) => string;
    /** Calls `listener` each time the language changes, until this box goes. Returns what stops it. */
    onChange: (listener: (code: string) => void) => () => void;
};
