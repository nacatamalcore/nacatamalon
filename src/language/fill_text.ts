import type { TLanguageDoc, TLanguageForms, TLanguageValues } from './types/t_language';
import { pluralFormOf } from './plural_form';

/**
 * A number as a language writes it: its own decimal mark, and its own between the thousands.
 *
 * @internal
 */
export const numberInWords = (value: number, numbers: TLanguageDoc['numbers'], written: string = String(value)): string => {
    // Not a plain row of digits (`1e+21`, `Infinity`): as it is.
    if (numbers === undefined || !/^-?\d+(\.\d+)?$/.test(written)) return written;
    const minus = written.startsWith('-') ? '-' : '';
    const [digits, part] = (minus === '' ? written : written.slice(1)).split('.');
    const whole = numbers.thousands === undefined ? digits! : digits!.replace(/\B(?=(\d{3})+$)/g, () => numbers.thousands!);
    return `${minus}${whole}${part === undefined ? '' : `${numbers.decimal ?? '.'}${part}`}`;
};

/** The number a text with forms is chosen by: `n`, or the first number given. */
const counted = (values: TLanguageValues | undefined): number | undefined => {
    if (values === undefined) return undefined;
    if (Object.hasOwn(values, 'n') && typeof values.n === 'number') return values.n;
    for (const value of Object.values(values)) if (typeof value === 'number') return value;
    return undefined;
};

const own = (forms: TLanguageForms, form: string): string | undefined => {
    const words = Object.hasOwn(forms, form) ? forms[form] : undefined;
    return words === undefined || words === '' ? undefined : words;
};

/**
 * The words of a text with forms that go with these values, or `undefined` when it has none that do.
 *
 * @internal
 */
export const formFor = (text: string | TLanguageForms, values: TLanguageValues | undefined, code: string): string | undefined => {
    if (typeof text === 'string') return text === '' ? undefined : text;
    const n = counted(values);
    if (n === undefined) return own(text, 'other') ?? Object.values(text).find((words) => words !== '');
    return own(text, String(n)) ?? own(text, pluralFormOf(code, n)) ?? own(text, 'other');
};

/** A gap (`{name}`), or a brace written as itself (`{{`, `}}`). */
const GAPS = /\{\{|\}\}|\{([\w.-]+)\}/g;

/**
 * The gaps of a text, by name, in order and once each: for a tool that checks a translation keeps
 * them all.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param words The text: `'{name} has {n} coins'`.
 * @returns Their names: `['name', 'n']`.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const languageTextGaps = (words: string): string[] => [...new Set([...words.matchAll(GAPS)].flatMap((found) => (found[1] === undefined ? [] : [found[1]])))];

/**
 * A text with its gaps filled. A gap nothing was given for is left as it is written, so the mistake
 * shows. For a text with marks, what fills a gap is never one: its brackets are doubled.
 *
 * @internal
 */
export const fillGaps = (
    words: string, values: TLanguageValues | undefined, numbers: TLanguageDoc['numbers'], rich: boolean, shown?: Readonly<Record<string, string>>,
): string => {
    if (!words.includes('{') && !words.includes('}')) return words;
    return words.replace(GAPS, (whole, name: string | undefined) => {
        if (name === undefined) return whole[0]!;
        const value = values !== undefined && Object.hasOwn(values, name) ? values[name] : undefined;
        if (value === undefined || value === null) return whole;
        const said = shown !== undefined && Object.hasOwn(shown, name) ? shown[name]!
            : typeof value === 'number' ? numberInWords(value, numbers) : String(value);
        return rich ? said.replaceAll('[', '[[') : said;
    });
};

/**
 * A text made about four tenths longer, as German or Finnish would, its gaps and its marks left
 * alone: for seeing that a menu has room before anybody translates it.
 *
 * @internal
 */
export const stretchWords = (words: string, rich: boolean): string => {
    // Every other vowel twice, and a tail for what is still missing: words without vowels grow too.
    const kept = rich ? /\{\{|\}\}|\{[\w.-]+\}|\[\[|\[[^\]]*\]/g : /\{\{|\}\}|\{[\w.-]+\}/g;
    let letters = 0;
    let added = 0;
    const longer = (part: string): string => part.replace(/\S/gu, (letter) => {
        letters++;
        if (added + 1 > letters * 0.4 || !/[aeiouáéíóúàèòäöü]/iu.test(letter)) return letter;
        added++;
        return letter + letter;
    });
    let at = 0;
    let out = '';
    for (const found of words.matchAll(kept)) {
        out += longer(words.slice(at, found.index)) + found[0];
        at = found.index + found[0].length;
    }
    out += longer(words.slice(at));
    const missing = Math.ceil(letters * 0.4) - added;
    return missing > 0 ? `${out}${'~'.repeat(missing)}` : out;
};
