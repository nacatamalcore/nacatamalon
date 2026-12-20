import { isMotionEase } from '../../motion/motion_eases';
import { colorOf } from '../parse_ui_style';
import type { TUiLook, TUiSound, TUiSounds, TUiThemeDoc, TUiThemeStyle } from './types/t_ui_theme';

/**
 * The version of the theme file this engine writes.
 *
 * @internal
 */
export const UI_THEME_FORMAT = 1;

const LOOK_COLORS = ['background', 'borderColor', 'color', 'tint', 'ringColor', 'fill', 'knob'] as const;
const LOOK_NUMBERS = ['border', 'radius', 'offsetX', 'offsetY', 'scale', 'rotation', 'opacity', 'ringSize', 'knobSize'] as const;
const STATES = ['hover', 'pressed', 'focused', 'disabled', 'selected'] as const;
const SOUNDS = ['focus', 'press', 'disabled', 'open', 'close'] as const;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isToken = (value: unknown): value is `$${string}` => typeof value === 'string' && value.startsWith('$') && value.length > 1;
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A number, or the name of a size. */
const numberOf = (value: unknown): number | `$${string}` | undefined => {
    if (isToken(value)) return value;
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return isNumber(number) ? number : undefined;
};

const lookOf = (raw: Record<string, unknown>): TUiLook => {
    const look: Record<string, unknown> = {};
    for (const key of LOOK_COLORS) {
        const value = isToken(raw[key]) ? raw[key] : colorOf(raw[key]);
        if (value !== undefined) look[key] = value;
    }
    for (const key of LOOK_NUMBERS) {
        const value = numberOf(raw[key]);
        if (value !== undefined) look[key] = value;
    }
    if (typeof raw.backgroundImage === 'string' && raw.backgroundImage.trim() !== '') look.backgroundImage = raw.backgroundImage.trim();
    return look as TUiLook;
};

const soundOf = (raw: unknown): TUiSound | undefined => {
    if (typeof raw === 'string') return raw.trim() === '' ? undefined : raw.trim();
    if (!isObject(raw)) return undefined;
    const volume = isNumber(raw.volume) ? { volume: Math.max(0, raw.volume) } : {};
    if (typeof raw.src === 'string' && raw.src.trim() !== '') return { src: raw.src.trim(), ...volume };
    if (isObject(raw.sfx) && typeof raw.sfx.preset === 'string') return { sfx: { ...raw.sfx } as never, ...volume };
    return undefined;
};

const soundsOf = (raw: unknown): TUiSounds | undefined => {
    if (!isObject(raw)) return undefined;
    const sounds: TUiSounds = {};
    for (const key of SOUNDS) {
        const sound = soundOf(raw[key]);
        if (sound !== undefined) sounds[key] = sound;
    }
    return sounds;
};

const sidesOf = (value: unknown): TUiThemeStyle['padding'] | undefined => {
    if (isToken(value)) return value;
    if (typeof value === 'string') {
        const sides = value.trim().split(/[\s,]+/).map(Number);
        // One number written as words ('8') is that number.
        return sidesOf(sides.length === 1 ? sides[0] : sides);
    }
    if (isNumber(value)) return Math.max(0, value);
    if (Array.isArray(value) && (value.length === 2 || value.length === 4) && value.every(isNumber)) {
        return value.map((side) => Math.max(0, side)) as unknown as TUiThemeStyle['padding'];
    }
    return undefined;
};

const styleOf = (raw: Record<string, unknown>): TUiThemeStyle => {
    const style: TUiThemeStyle = lookOf(raw);
    if (typeof raw.basedOn === 'string' && raw.basedOn.trim() !== '') style.basedOn = raw.basedOn.trim();
    const padding = sidesOf(raw.padding);
    if (padding !== undefined) style.padding = padding;
    if (typeof raw.font === 'string' && raw.font.trim() !== '') style.font = raw.font.trim();
    if (isMotionEase(raw.layoutEasing)) style.layoutEasing = raw.layoutEasing;
    for (const key of ['gap', 'minWidth', 'minHeight', 'fontSize', 'transition', 'layoutTransition'] as const) {
        const value = numberOf(raw[key]);
        if (value !== undefined) style[key] = value;
    }
    const slice = raw.backgroundSlice;
    if (isNumber(slice)) style.backgroundSlice = Math.max(0, slice);
    else if (Array.isArray(slice) && slice.length === 4 && slice.every(isNumber)) style.backgroundSlice = slice.map((side) => Math.max(0, side)) as unknown as [number, number, number, number];
    for (const state of STATES) {
        if (isObject(raw[state])) style[state] = lookOf(raw[state]);
    }
    const sounds = soundsOf(raw.sounds);
    if (sounds !== undefined) style.sounds = sounds;
    return style;
};

/**
 * Reads a `.theme` file, a UI theme, keeping only what is one: a field with a value that means
 * nothing is left out, and nothing in it is required. What a game loading one with `useUiTheme().set`
 * or `useUi({ theme })` needs none of: this is for a tool that reads one itself.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param raw What the file holds, parsed as JSON.
 * @returns The theme's document.
 *
 * @example
 * ```ts
 * import { parseUiThemeDoc } from 'nacatamalon/files';
 *
 * const doc = parseUiThemeDoc({ colors: { accent: '#ffcc00' }, styles: { button: { background: '$accent' } } });
 * console.log(Object.keys(doc.styles ?? {}));
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const parseUiThemeDoc = (raw: unknown): TUiThemeDoc => {
    const doc: TUiThemeDoc = { format: UI_THEME_FORMAT, kind: 'theme' };
    if (!isObject(raw)) return doc;
    if (typeof raw.name === 'string') doc.name = raw.name;
    if (isObject(raw.colors)) {
        const colors: Record<string, NonNullable<ReturnType<typeof colorOf>>> = {};
        for (const [name, value] of Object.entries(raw.colors)) {
            const color = colorOf(value);
            if (color !== undefined) colors[name] = color;
        }
        doc.colors = colors;
    }
    if (isObject(raw.sizes)) {
        const sizes: Record<string, number> = {};
        for (const [name, value] of Object.entries(raw.sizes)) {
            const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
            if (isNumber(number)) sizes[name] = number;
        }
        doc.sizes = sizes;
    }
    if (isObject(raw.fonts)) {
        const fonts: Record<string, string> = {};
        for (const [name, value] of Object.entries(raw.fonts)) {
            if (typeof value === 'string' && value.trim() !== '') fonts[name] = value.trim();
        }
        doc.fonts = fonts;
    }
    if (typeof raw.icons === 'string' && raw.icons.trim() !== '') doc.icons = raw.icons.trim();
    if (isObject(raw.styles)) {
        const styles: Record<string, TUiThemeStyle> = {};
        for (const [name, value] of Object.entries(raw.styles)) {
            if (isObject(value)) styles[name] = styleOf(value);
        }
        doc.styles = styles;
    }
    const sounds = soundsOf(raw.sounds);
    if (sounds !== undefined) doc.sounds = sounds;
    return doc;
};

/**
 * Writes a UI theme as the text of a `.theme` file: what `parseUiThemeDoc` reads back.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param doc The theme's document.
 * @returns The file's text.
 *
 * @example
 * ```ts
 * import { serializeUiThemeDoc } from 'nacatamalon/authoring';
 *
 * const text = serializeUiThemeDoc({ styles: { button: { background: '#2e2b40', hover: { background: '#3d3955' } } } });
 * console.log(text);
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const serializeUiThemeDoc = (doc: TUiThemeDoc): string => {
    const { format: _format, kind: _kind, ...rest } = doc;
    return `${JSON.stringify({ format: UI_THEME_FORMAT, kind: 'theme', ...rest }, null, 4)}\n`;
};
