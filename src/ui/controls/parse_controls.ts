import type { TProgressOptions, TSelectorOptions, TSliderOptions } from './types/t_controls';

const numberOf = (value: unknown): number | undefined => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};

/**
 * A progress bar's options as a file wrote them, keeping only what is one.
 *
 * @internal
 */
export const parseProgressOptions = (raw: Record<string, unknown>): TProgressOptions => {
    const options: TProgressOptions = {};
    const value = numberOf(raw.value);
    if (value !== undefined) options.value = value;
    const max = numberOf(raw.max);
    if (max !== undefined) options.max = max;
    if (raw.direction === 'ltr' || raw.direction === 'rtl' || raw.direction === 'up' || raw.direction === 'down'
        || raw.direction === 'clockwise' || raw.direction === 'counterclockwise') options.direction = raw.direction;
    for (const key of ['startAngle', 'sweep', 'thickness'] as const) {
        const number = numberOf(raw[key]);
        if (number !== undefined) options[key] = number;
    }
    return options;
};

/**
 * A slider's options as a file wrote them, keeping only what is one.
 *
 * @internal
 */
export const parseSliderOptions = (raw: Record<string, unknown>): TSliderOptions => {
    const options: TSliderOptions = {};
    for (const key of ['value', 'min', 'max'] as const) {
        const value = numberOf(raw[key]);
        if (value !== undefined) options[key] = value;
    }
    const step = numberOf(raw.step);
    if (step !== undefined) options.step = Math.max(0, step);
    if (raw.direction === 'ltr' || raw.direction === 'rtl') options.direction = raw.direction;
    if (typeof raw.disabled === 'boolean') options.disabled = raw.disabled;
    return options;
};

/**
 * A selector's options as a file wrote them, keeping only what is one. Its choices are words: a list,
 * kept as it is, or one line with them between commas.
 *
 * @internal
 */
export const parseSelectorOptions = (raw: Record<string, unknown>): TSelectorOptions => {
    // A line typed by a person drops what is left empty between its commas; a list is kept as it is,
    // an empty choice too, so the index written with it still points at the same one.
    const choices = typeof raw.choices === 'string'
        ? raw.choices.split(',').map((choice) => choice.trim()).filter((choice) => choice !== '')
        : Array.isArray(raw.choices) ? raw.choices.filter((choice): choice is string => typeof choice === 'string') : [];
    const options: TSelectorOptions = { choices };
    // In the order of the choices: an empty one is a choice with no key.
    const keys = typeof raw.choiceKeys === 'string' ? raw.choiceKeys.split(',').map((key) => key.trim())
        : Array.isArray(raw.choiceKeys) ? raw.choiceKeys.map((key) => (typeof key === 'string' ? key.trim() : '')) : [];
    if (keys.some((key) => key !== '')) options.choiceKeys = keys;
    const index = numberOf(raw.index);
    // Signed, as code gives it: -1 is the last, wrapped or held by the control as its `wrap` says.
    if (index !== undefined) options.index = Math.round(index);
    for (const key of ['wrap', 'arrows', 'disabled'] as const) {
        if (typeof raw[key] === 'boolean') options[key] = raw[key] as boolean;
    }
    return options;
};
