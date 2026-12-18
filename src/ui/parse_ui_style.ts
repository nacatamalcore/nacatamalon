import { isMotionEase } from '../motion/motion_eases';
import type { TColorOption } from '../color';
import type { TUiAlign, TUiAlignContent, TUiJustify, TUiLength, TUiMargin, TUiOffset, TUiPadding, TUiStyle } from './types/t_ui';

const JUSTIFY: readonly TUiJustify[] = ['start', 'center', 'end', 'space-between', 'space-around', 'space-evenly'];
const ALIGN: readonly TUiAlign[] = ['start', 'center', 'end', 'stretch'];
const ALIGN_CONTENT: readonly TUiAlignContent[] = ['start', 'center', 'end', 'stretch', 'space-between', 'space-around', 'space-evenly'];

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * A length as a file may write it: a number, `"50%"` or `"auto"`, or a number written as text (`"120"`,
 * what a form field gives); anything else is not one.
 */
const lengthOf = (value: unknown): TUiLength | undefined => {
    if (isNumber(value)) return Math.max(0, value);
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    if (text === 'auto') return 'auto';
    // Whatever a number reads as (`.5%`, `1e1%`), as the layout reads it, written back plainly.
    if (text.endsWith('%')) {
        const share = Number(text.slice(0, -1));
        return text.length > 1 && Number.isFinite(share) ? (`${Math.max(0, share)}%` as `${number}%`) : undefined;
    }
    const number = text === '' ? Number.NaN : Number(text);
    return Number.isFinite(number) ? Math.max(0, number) : undefined;
};

/** Padding as a file may write it: a number, two or four of them, or the same as text (`"2 6"`). */
const paddingOf = (value: unknown): TUiPadding | undefined => {
    if (typeof value === 'string') {
        const sides = value.trim().split(/[\s,]+/).map(Number);
        if (sides.length === 1 && isNumber(sides[0])) return Math.max(0, sides[0]);
        return paddingOf(sides);
    }
    if (isNumber(value)) return Math.max(0, value);
    if (Array.isArray(value) && (value.length === 2 || value.length === 4) && value.every(isNumber)) {
        return value.map((side) => Math.max(0, side)) as unknown as TUiPadding;
    }
    return undefined;
};

/** A margin as a file may write it: as padding is, less than none kept. */
const marginOf = (value: unknown): TUiMargin | undefined => {
    if (typeof value === 'string') {
        const sides = value.trim().split(/[\s,]+/).map(Number);
        if (sides.length === 1 && isNumber(sides[0])) return sides[0];
        return marginOf(sides);
    }
    if (isNumber(value)) return value;
    if (Array.isArray(value) && (value.length === 2 || value.length === 4) && value.every(isNumber)) {
        return [...value] as unknown as TUiMargin;
    }
    return undefined;
};

/** How far from an edge, as a file may write it: a number (less than none kept), `"10%"`, or a number as text. */
const offsetOf = (value: unknown): TUiOffset | undefined => {
    if (isNumber(value)) return value;
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    if (text.endsWith('%')) {
        const share = Number(text.slice(0, -1));
        return text.length > 1 && Number.isFinite(share) ? (`${share}%` as `${number}%`) : undefined;
    }
    const number = text === '' ? Number.NaN : Number(text);
    return Number.isFinite(number) ? number : undefined;
};

/** A number as a file may write it, or as text (what a form field gives). */
const numberOf = (value: unknown): number | undefined => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return isNumber(number) ? number : undefined;
};

/** A point of a rectangle as a file may write it: `{ x, y }`, two numbers, or the same as text (`"0.5 1"`). */
const pivotOf = (value: unknown): { x: number; y: number } | undefined => {
    if (typeof value === 'string') {
        return pivotOf(value.trim().split(/[\s,]+/).map(Number));
    }
    if (Array.isArray(value)) {
        return value.length === 2 && value.every(isNumber) ? { x: value[0], y: value[1] } : undefined;
    }
    if (typeof value === 'object' && value !== null) {
        const x = numberOf((value as Record<string, unknown>).x);
        const y = numberOf((value as Record<string, unknown>).y);
        return x !== undefined && y !== undefined ? { x, y } : undefined;
    }
    return undefined;
};

/** A colour as a file may write it: CSS text (`"#ffcc00"`, `"white"`), a number, or `{ r, g, b, a }`. */
export const colorOf = (value: unknown): TColorOption | undefined => {
    if (typeof value === 'string') return value.trim() === '' ? undefined : value.trim();
    if (isNumber(value)) return value;
    if (typeof value === 'object' && value !== null) {
        const { r, g, b, a } = value as Record<string, unknown>;
        if (isNumber(r) && isNumber(g) && isNumber(b)) return { r, g, b, a: isNumber(a) ? a : 1 };
    }
    return undefined;
};

/**
 * A `ui` component's style as a file wrote it, keeping only what is one: a field with a value that
 * means nothing is left out, which is its default. Nothing in it is required.
 *
 * @internal
 */
export const parseUiStyle = (raw: Record<string, unknown>): TUiStyle => {
    const style: TUiStyle = {};
    const width = lengthOf(raw.width);
    if (width !== undefined) style.width = width;
    const height = lengthOf(raw.height);
    if (height !== undefined) style.height = height;
    for (const key of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'gap', 'rowGap', 'columnGap', 'grow', 'shrink'] as const) {
        const value = typeof raw[key] === 'string' ? Number(raw[key]) : raw[key];
        if (isNumber(value) && raw[key] !== '') style[key] = Math.max(0, value);
    }
    if (raw.direction === 'row' || raw.direction === 'column') style.direction = raw.direction;
    if (JUSTIFY.includes(raw.justifyContent as TUiJustify)) style.justifyContent = raw.justifyContent as TUiJustify;
    if (ALIGN.includes(raw.alignItems as TUiAlign)) style.alignItems = raw.alignItems as TUiAlign;
    if (raw.alignSelf === 'auto' || ALIGN.includes(raw.alignSelf as TUiAlign)) style.alignSelf = raw.alignSelf as TUiAlign | 'auto';
    const padding = paddingOf(raw.padding);
    if (padding !== undefined) style.padding = padding;
    if (typeof raw.wrap === 'boolean') style.wrap = raw.wrap;
    const columns = numberOf(raw.columns);
    if (columns !== undefined && columns >= 1) style.columns = Math.floor(columns);
    if (typeof raw.safeArea === 'boolean') style.safeArea = raw.safeArea;
    if (ALIGN_CONTENT.includes(raw.alignContent as TUiAlignContent)) style.alignContent = raw.alignContent as TUiAlignContent;
    const margin = marginOf(raw.margin);
    if (margin !== undefined) style.margin = margin;
    if (raw.position === 'relative' || raw.position === 'absolute') style.position = raw.position;
    for (const key of ['top', 'right', 'bottom', 'left'] as const) {
        const offset = offsetOf(raw[key]);
        if (offset !== undefined) style[key] = offset;
    }
    const ratio = numberOf(raw.aspectRatio);
    if (ratio !== undefined && ratio > 0) style.aspectRatio = ratio;
    if (raw.fit === 'none' || raw.fit === 'fill' || raw.fit === 'contain' || raw.fit === 'cover') style.fit = raw.fit;
    if (raw.fitScale === 'any' || raw.fitScale === 'whole') style.fitScale = raw.fitScale;
    const basis = lengthOf(raw.basis);
    if (typeof basis === 'number' || basis === 'auto') style.basis = basis;
    if (raw.overflow === 'visible' || raw.overflow === 'clip' || raw.overflow === 'scroll') style.overflow = raw.overflow;
    if (typeof raw.followEnd === 'boolean') style.followEnd = raw.followEnd;
    if (raw.scrollAxis === 'x' || raw.scrollAxis === 'y' || raw.scrollAxis === 'both') style.scrollAxis = raw.scrollAxis;
    if (raw.scrollbar === 'auto' || raw.scrollbar === 'always' || raw.scrollbar === 'none') style.scrollbar = raw.scrollbar;
    const size = numberOf(raw.scrollbarSize);
    if (size !== undefined) style.scrollbarSize = Math.max(0, size);
    const thumb = colorOf(raw.scrollbarColor);
    if (thumb !== undefined) style.scrollbarColor = thumb;
    const track = colorOf(raw.scrollbarTrack);
    if (track !== undefined) style.scrollbarTrack = track;
    if (raw.scrollbarSpace === 'over' || raw.scrollbarSpace === 'auto' || raw.scrollbarSpace === 'keep') style.scrollbarSpace = raw.scrollbarSpace;
    if (typeof raw.scrollInertia === 'boolean') style.scrollInertia = raw.scrollInertia;
    const deceleration = numberOf(raw.scrollDeceleration);
    if (deceleration !== undefined) style.scrollDeceleration = Math.min(1, Math.max(0, deceleration));
    if (typeof raw.scrollBounce === 'boolean') style.scrollBounce = raw.scrollBounce;
    const wheelSpeed = numberOf(raw.scrollWheelSpeed);
    if (wheelSpeed !== undefined) style.scrollWheelSpeed = Math.max(0, wheelSpeed);
    if (raw.pictureDrag === 'picture' || raw.pictureDrag === 'across') style.pictureDrag = raw.pictureDrag;
    const layoutTransition = numberOf(raw.layoutTransition);
    if (layoutTransition !== undefined) style.layoutTransition = Math.max(0, layoutTransition);
    if (isMotionEase(raw.layoutEasing)) style.layoutEasing = raw.layoutEasing;
    for (const key of ['offsetX', 'offsetY', 'rotation'] as const) {
        const value = numberOf(raw[key]);
        if (value !== undefined) style[key] = value;
    }
    const scale = numberOf(raw.scale);
    if (scale !== undefined) style.scale = scale;
    const opacity = numberOf(raw.opacity);
    if (opacity !== undefined) style.opacity = Math.min(1, Math.max(0, opacity));
    const pivot = pivotOf(raw.pivot);
    if (pivot !== undefined) style.pivot = pivot;
    const tint = colorOf(raw.tint);
    if (tint !== undefined) style.tint = tint;
    for (const key of ['style', 'theme', 'backgroundImage', 'font'] as const) {
        const value = raw[key];
        if (typeof value === 'string' && value.trim() !== '') style[key] = value.trim();
    }
    for (const key of ['background', 'borderColor', 'color', 'fill', 'knob'] as const) {
        const color = colorOf(raw[key]);
        if (color !== undefined) style[key] = color;
    }
    for (const key of ['border', 'radius', 'fontSize', 'knobSize'] as const) {
        const value = numberOf(raw[key]);
        if (value !== undefined) style[key] = Math.max(0, value);
    }
    const slice = raw.backgroundSlice;
    const sides = typeof slice === 'string' ? slice.trim().split(/[\s,]+/).map(Number) : slice;
    if (isNumber(sides)) style.backgroundSlice = Math.max(0, sides);
    else if (Array.isArray(sides) && sides.length === 1 && isNumber(sides[0])) style.backgroundSlice = Math.max(0, sides[0]);
    else if (Array.isArray(sides) && sides.length === 4 && sides.every(isNumber)) style.backgroundSlice = sides.map((side) => Math.max(0, side)) as unknown as [number, number, number, number];
    return style;
};
