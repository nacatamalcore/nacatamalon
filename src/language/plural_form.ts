/**
 * Which form of a word goes with a number, for the languages games are most often written in. Written
 * here, and not asked of the browser, so a game says the same wherever it runs: the native runtimes
 * have no `Intl`. Each takes the number without its sign.
 */
type TRule = (n: number) => string;

const whole = (n: number): boolean => Number.isInteger(n);

const none: TRule = () => 'other';
const one: TRule = (n) => (n === 1 ? 'one' : 'other');
/** One is singular, and whole millions take an "of" (`un millón de monedas`). */
const oneAndMillions: TRule = (n) => (n === 1 ? 'one' : n !== 0 && whole(n) && n % 1_000_000 === 0 ? 'many' : 'other');
/** Nothing and one and a half are singular too. */
const underTwo: TRule = (n) => (n < 2 ? 'one' : n % 1_000_000 === 0 ? 'many' : 'other');
const upToOne: TRule = (n) => (n <= 1 ? 'one' : 'other');
const eastSlavic: TRule = (n) => {
    if (!whole(n)) return 'other';
    const last = n % 10;
    const two = n % 100;
    if (last === 1 && two !== 11) return 'one';
    return last >= 2 && last <= 4 && (two < 12 || two > 14) ? 'few' : 'many';
};
const polish: TRule = (n) => {
    if (!whole(n)) return 'other';
    if (n === 1) return 'one';
    const last = n % 10;
    const two = n % 100;
    return last >= 2 && last <= 4 && (two < 12 || two > 14) ? 'few' : 'many';
};
const czech: TRule = (n) => (!whole(n) ? 'many' : n === 1 ? 'one' : n >= 2 && n <= 4 ? 'few' : 'other');
const romanian: TRule = (n) => (n === 1 ? 'one' : !whole(n) || n === 0 || (n % 100 >= 1 && n % 100 <= 19) ? 'few' : 'other');
const lithuanian: TRule = (n) => {
    if (!whole(n)) return 'many';
    const teen = n % 100 >= 11 && n % 100 <= 19;
    if (n % 10 === 1 && !teen) return 'one';
    return n % 10 >= 2 && !teen ? 'few' : 'other';
};
const arabic: TRule = (n) => {
    if (n === 0) return 'zero';
    if (n === 1) return 'one';
    if (n === 2) return 'two';
    if (!whole(n)) return 'other';
    const two = n % 100;
    return two >= 3 && two <= 10 ? 'few' : two >= 11 ? 'many' : 'other';
};

/** By their codes in small letters: a file can be called `pt-pt.lang`, or `pt_PT.lang`. */
const RULES: ReadonlyMap<string, TRule> = new Map<string, TRule>([
    ...['ja', 'zh', 'ko', 'th', 'vi', 'id', 'ms'].map((code): [string, TRule] => [code, none]),
    ...['en', 'de', 'nl', 'sv', 'nb', 'nn', 'no', 'fi', 'et', 'el', 'hu', 'tr', 'bg', 'eu', 'gl', 'eo'].map((code): [string, TRule] => [code, one]),
    // Between one and two they differ; a count of things never falls there but in these.
    ['da', (n) => (n > 0 && n < 2 ? 'one' : 'other')],
    ...['es', 'it', 'ca', 'pt-pt'].map((code): [string, TRule] => [code, oneAndMillions]),
    ...['fr', 'pt'].map((code): [string, TRule] => [code, underTwo]),
    ...['hi', 'fa', 'bn'].map((code): [string, TRule] => [code, upToOne]),
    ...['ru', 'uk', 'be'].map((code): [string, TRule] => [code, eastSlavic]),
    ['pl', polish],
    ...['cs', 'sk'].map((code): [string, TRule] => [code, czech]),
    ['ro', romanian],
    ['lt', lithuanian],
    ['ar', arabic],
]);

/** The browser's own rules for a language not among ours, kept: making one is slow. */
const browsers = new Map<string, TRule>();

const browserRule = (code: string): TRule => {
    let rule = browsers.get(code);
    if (rule === undefined) {
        rule = one;
        try {
            if (typeof Intl !== 'undefined') {
                const rules = new Intl.PluralRules(code);
                rule = (n) => rules.select(n);
            }
        } catch {
            // A code the browser cannot read (`klingon`): it counts as English does.
        }
        browsers.set(code, rule);
    }
    return rule;
};

/**
 * The form a language uses with a number: `one`, `few`, `other`…
 *
 * @internal
 */
export const pluralFormOf = (code: string, n: number): string => {
    const size = Math.abs(n);
    const known = code.toLowerCase().replaceAll('_', '-');
    return (RULES.get(known) ?? RULES.get(known.split('-')[0]!) ?? browserRule(known))(size);
};

/**
 * The forms a text with a number has in a language, for a tool that asks for each: `['one', 'other']`
 * in English, `['one', 'few', 'many', 'other']` in Polish. Those of whole numbers a game counts up to:
 * `other` always among them, the last. Not the one some give only to whole millions (`many` in Spanish,
 * "un millón de monedas"): a text that has it says it, and no tool asks for it in every one.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param code The language, by its code.
 * @returns Its forms.
 *
 * @category Language
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const languageForms = (code: string): string[] => {
    const used = new Set(Array.from({ length: 201 }, (_, n) => pluralFormOf(code, n)));
    return ['zero', 'one', 'two', 'few', 'many', 'other'].filter((form) => form === 'other' || used.has(form));
};
