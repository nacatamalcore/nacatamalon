import type { TLanguageDoc, TLanguageFont, TLanguageForms } from './types/t_language';

/**
 * The version of the language file this engine writes.
 *
 * @internal
 */
export const LANGUAGE_FORMAT = 1;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isWord = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

const fontOf = (raw: unknown): TLanguageFont | undefined => {
    if (isWord(raw)) return raw.trim();
    return isObject(raw) && isWord(raw.json) && isWord(raw.atlas) ? { json: raw.json.trim(), atlas: raw.atlas.trim() } : undefined;
};

/** An object by name that inherits nothing: a key called `constructor` is a key like any other. */
const byName = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/**
 * Reads a `.lang` file's document, keeping what is right and leaving out the rest.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param raw What the file holds, as `JSON.parse` gives it.
 * @returns The language.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const parseLanguageDoc = (raw: unknown): TLanguageDoc => {
    const said = isObject(raw) ? raw : {};
    const texts = byName<string | TLanguageForms>();
    if (isObject(said.texts)) {
        for (const [key, value] of Object.entries(said.texts)) {
            if (key === '') continue;
            if (typeof value === 'string') {
                texts[key] = value;
            } else if (isObject(value)) {
                const forms = byName<string>();
                for (const [form, words] of Object.entries(value)) if (typeof words === 'string') forms[form] = words;
                if (Object.keys(forms).length > 0) texts[key] = forms;
            }
        }
    }
    const doc: TLanguageDoc = { format: LANGUAGE_FORMAT, kind: 'language', texts };
    if (isWord(said.name)) doc.name = said.name.trim();
    if (isObject(said.numbers)) {
        const numbers: NonNullable<TLanguageDoc['numbers']> = {};
        if (typeof said.numbers.decimal === 'string' && said.numbers.decimal !== '') numbers.decimal = said.numbers.decimal;
        if (typeof said.numbers.thousands === 'string' && said.numbers.thousands !== '') numbers.thousands = said.numbers.thousands;
        if (Object.keys(numbers).length > 0) doc.numbers = numbers;
    }
    const font = fontOf(said.font);
    if (font !== undefined) doc.font = font;
    if (isObject(said.fonts)) {
        const fonts = byName<TLanguageFont>();
        for (const [key, value] of Object.entries(said.fonts)) {
            const one = fontOf(value);
            if (key !== '' && one !== undefined) fonts[key] = one;
        }
        if (Object.keys(fonts).length > 0) doc.fonts = fonts;
    }
    return doc;
};

/**
 * The language a file is of, by its name: `'languages/pt-BR.lang'` is `'pt-BR'`.
 *
 * @internal
 */
export const languageCodeOf = (file: string): string => {
    const name = file.split(/[?#]/)[0]!.split('/').pop()!;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(0, dot) : name;
};
