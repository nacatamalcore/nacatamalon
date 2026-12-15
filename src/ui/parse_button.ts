import { colorOf } from './parse_ui_style';
import type { TButtonOptions, TFocusScopeOptions } from './types/t_button';

const DIRECTION_KEYS = ['up', 'down', 'left', 'right'] as const;

/**
 * A `button` component's options as a file wrote them, keeping only what is one: a field with a
 * value that means nothing is left out, which is its default.
 *
 * @internal
 */
export const parseButtonOptions = (raw: Record<string, unknown>): TButtonOptions => {
    const options: TButtonOptions = {};
    for (const key of ['disabled', 'toggle', 'selected', 'focusable'] as const) {
        if (typeof raw[key] === 'boolean') options[key] = raw[key];
    }
    for (const key of DIRECTION_KEYS) {
        const value = raw[key];
        if (typeof value === 'string' && value.trim() !== '') options[key] = value.trim();
    }
    if (raw.focusRing === 'auto' || raw.focusRing === 'none') options.focusRing = raw.focusRing;
    const color = colorOf(raw.focusRingColor);
    if (color !== undefined) options.focusRingColor = color;
    if (typeof raw.focusRingSize === 'number' && Number.isFinite(raw.focusRingSize)) options.focusRingSize = Math.max(0, raw.focusRingSize);
    return options;
};

/**
 * A `focus-scope` component's options as a file wrote them, keeping only what is one.
 *
 * @internal
 */
export const parseFocusScopeOptions = (raw: Record<string, unknown>): TFocusScopeOptions => {
    const options: TFocusScopeOptions = {};
    if (typeof raw.modal === 'boolean') options.modal = raw.modal;
    if (typeof raw.wrap === 'boolean') options.wrap = raw.wrap;
    if (typeof raw.defaultFocus === 'string' && raw.defaultFocus.trim() !== '') options.defaultFocus = raw.defaultFocus.trim();
    return options;
};
