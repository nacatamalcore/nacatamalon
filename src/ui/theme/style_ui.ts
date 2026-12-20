import type { TMotionEase } from '../../motion/types/t_motion_doc';
import type { TBox } from '../../box/types/t_box';
import { disposeDrawable } from '../../destroy/dispose_drawable';
import { isShownOnlyBox } from '../../game_systems/game_systems';
import type { TColor, TColorOption } from '../../color';
import { getColor } from '../../color';
import type { TRuntimeStore } from '../../store';
import type { TShapeRect, TShapes } from '../../gameobjects/shapes/types/t_shapes';
import type { TNineSlice } from '../../gameobjects/nine_slice/types/t_nine_slice';
import { createRecord } from '../../gameobjects/create_record';
import { trackDrawableOwner } from '../../box/drawable_owner';
import { uiAtlasFor, uiTextureFor } from '../ui_texture';
import { setTextRichTheme, setTextThemeFont, setTextThemeSize } from '../../gameobjects/text/text_wrap';
import type { TRichTheme } from '../../gameobjects/text/text_wrap';
import { fontByKey } from '../../gameobjects/text/create_text';
import type { TText } from '../../gameobjects/text/types/t_text';
import { buttonOf, isFocusScope, previewUiRing, uiStatesOf } from '../focus';
import { UI_DISABLED, UI_FOCUSED, UI_HOVER, UI_PRESSED, UI_SELECTED } from '../ui_states';
import { defaultUiTheme, uiThemeFrom, uiThemeVersion } from './ui_theme';
import { DEFAULT_UI_THEME } from './default_ui_theme';
import { warmUiSounds } from './ui_sounds';
import { uiControlKindOf } from '../controls/control_kinds';
import type { TUiPadding, TUiStyle } from '../types/t_ui';
import type { TUiLook, TUiSounds, TUiTheme, TUiThemeStyle } from './types/t_ui_theme';

const COLOR_KEYS = ['background', 'borderColor', 'color', 'tint', 'ringColor', 'fill', 'knob'] as const;
const NUMBER_KEYS = ['border', 'radius', 'offsetX', 'offsetY', 'scale', 'rotation', 'opacity', 'ringSize', 'knobSize'] as const;

type TColorKey = typeof COLOR_KEYS[number];
type TNumberKey = typeof NUMBER_KEYS[number];

/** A look with its tokens worked out: colours as colours, sizes as numbers. */
type TLookValues = Partial<Record<TColorKey, TColor>> & Partial<Record<TNumberKey, number>> & { backgroundImage?: string };

/** The states in the order they are put on top of each other, with the bit each is. */
const STATE_ORDER: ReadonlyArray<readonly [keyof Pick<TUiThemeStyle, 'selected' | 'focused' | 'hover' | 'pressed' | 'disabled'>, number]> = [
    ['selected', UI_SELECTED], ['focused', UI_FOCUSED], ['hover', UI_HOVER], ['pressed', UI_PRESSED], ['disabled', UI_DISABLED],
];

/**
 * A style of a theme with what it is based on folded in and its tokens worked out: what a box reads
 * each frame without looking anything up.
 */
type TFlat = {
    base: TLookValues;
    /** Each state's look, in `STATE_ORDER`. */
    states: Array<TLookValues | null>;
    layout: { padding?: TUiPadding; gap?: number; minWidth?: number; minHeight?: number; layoutTransition?: number; layoutEasing?: TMotionEase };
    fontSize?: number;
    /** Its texts' font, by its key. */
    font?: string;
    slice?: number | readonly [number, number, number, number];
    transition: number;
    /** Whether a style said its `transition` (an explicit 0 included): one that did not keeps the one under it. */
    timed: boolean;
    sounds: TUiSounds;
    /** Where each value came from, for an editor: the style's name, with `role:` for a kind of box. */
    from: Record<string, string>;
    fromState: Array<Record<string, string>>;
};

const EMPTY_FLAT = (): TFlat => ({ base: {}, states: [null, null, null, null, null], layout: {}, transition: 0, timed: false, sounds: {}, from: {}, fromState: [{}, {}, {}, {}, {}] });

/** The flat styles of each theme, by `role` and name, for the version of it they were made from. */
const flats = new WeakMap<TUiTheme, { version: number; byKey: Map<string, TFlat | null> }>();

const warned = new Set<string>();
const warnOnce = (key: string, message: string): void => {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(`[NacatamalOn] ui theme: ${message}`);
};

/** A colour of a theme: one written out, or the one of its `colors` a `$name` says. */
const themeColor = (theme: TUiTheme, value: unknown): TColor | undefined => {
    let option = value;
    if (typeof value === 'string' && value.startsWith('$')) {
        option = theme.doc.colors?.[value.slice(1)];
        if (option === undefined) {
            warnOnce(`color:${theme.src}:${value}`, `${theme.src ?? 'a theme'} has no colour called '${value.slice(1)}'.`);
            return undefined;
        }
    }
    if (option === undefined || option === null) return undefined;
    try {
        return getColor(option as TColorOption);
    } catch {
        warnOnce(`bad:${theme.src}:${String(option)}`, `'${String(option)}' in ${theme.src ?? 'a theme'} is not a colour.`);
        return undefined;
    }
};

/** A number of a theme: one written out, or the one of its `sizes` a `$name` says. */
const themeNumber = (theme: TUiTheme, value: unknown): number | undefined => {
    if (typeof value === 'string' && value.startsWith('$')) {
        const size = theme.doc.sizes?.[value.slice(1)];
        if (size === undefined) warnOnce(`size:${theme.src}:${value}`, `${theme.src ?? 'a theme'} has no size called '${value.slice(1)}'.`);
        return size;
    }
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
};

const lookValues = (theme: TUiTheme, look: TUiLook, into: TLookValues, from: Record<string, string> | null, source: string): void => {
    for (const key of COLOR_KEYS) {
        const color = look[key] === undefined ? undefined : themeColor(theme, look[key]);
        if (color !== undefined) {
            into[key] = color;
            if (from !== null) from[key] = source;
        }
    }
    for (const key of NUMBER_KEYS) {
        const number = look[key] === undefined ? undefined : themeNumber(theme, look[key]);
        if (number !== undefined) {
            into[key] = number;
            if (from !== null) from[key] = source;
        }
    }
    if (look.backgroundImage !== undefined) {
        into.backgroundImage = look.backgroundImage;
        if (from !== null) from.backgroundImage = source;
    }
};

/** One style of a theme flat, what it is based on first; `null` for one the theme does not have. */
const flatten = (theme: TUiTheme, name: string, source: string, seen: string[] = []): TFlat | null => {
    const style = theme.doc.styles?.[name];
    if (style === undefined) return null;
    if (seen.includes(name)) {
        warnOnce(`loop:${theme.src}:${name}`, `in ${theme.src ?? 'a theme'}, '${[...seen, name].join("' is based on '")}' goes round, so '${name}' is not based on anything.`);
        return EMPTY_FLAT();
    }
    let flat = EMPTY_FLAT();
    if (style.basedOn !== undefined) {
        const base = flatten(theme, style.basedOn, `style:${style.basedOn}`, [...seen, name]);
        if (base === null) warnOnce(`base:${theme.src}:${style.basedOn}`, `in ${theme.src ?? 'a theme'}, '${name}' is based on '${style.basedOn}', which it does not have.`);
        else flat = base;
    }
    lookValues(theme, style, flat.base, flat.from, source);
    STATE_ORDER.forEach(([state], at) => {
        const look = style[state];
        if (look === undefined) return;
        const values = flat.states[at] ?? {};
        lookValues(theme, look, values, flat.fromState[at], source);
        flat.states[at] = values;
    });
    const padding = style.padding;
    if (typeof padding === 'string') {
        const size = themeNumber(theme, padding);
        if (size !== undefined) flat.layout.padding = size;
    } else if (padding !== undefined) {
        flat.layout.padding = padding;
    }
    for (const key of ['gap', 'minWidth', 'minHeight', 'layoutTransition'] as const) {
        const number = style[key] === undefined ? undefined : themeNumber(theme, style[key]);
        if (number !== undefined) flat.layout[key] = Math.max(0, number);
    }
    if (style.layoutEasing !== undefined) flat.layout.layoutEasing = style.layoutEasing;
    for (const key of ['padding', 'gap', 'minWidth', 'minHeight', 'layoutTransition', 'layoutEasing'] as const) {
        if (flat.layout[key] !== undefined && style[key] !== undefined) flat.from[key] = source;
    }
    const fontSize = style.fontSize === undefined ? undefined : themeNumber(theme, style.fontSize);
    if (fontSize !== undefined) {
        flat.fontSize = Math.max(0, fontSize);
        flat.from.fontSize = source;
    }
    if (style.font !== undefined) {
        const font = style.font.startsWith('$') ? theme.doc.fonts?.[style.font.slice(1)] : style.font;
        if (font === undefined) warnOnce(`font:${theme.src}:${style.font}`, `in ${theme.src ?? 'a theme'}, '${name}' says font '${style.font}', which its fonts do not name.`);
        else {
            flat.font = font;
            flat.from.font = source;
        }
    }
    if (style.backgroundSlice !== undefined) flat.slice = style.backgroundSlice;
    const transition = style.transition === undefined ? undefined : themeNumber(theme, style.transition);
    if (transition !== undefined) {
        flat.transition = Math.max(0, transition);
        flat.timed = true;
    }
    if (style.sounds !== undefined) flat.sounds = { ...flat.sounds, ...style.sounds };
    return flat;
};

/** `over` put on top of `under`, value by value. */
const combine = (under: TFlat, over: TFlat): TFlat => ({
    base: { ...under.base, ...over.base },
    states: under.states.map((state, at) => (state === null && over.states[at] === null ? null : { ...state, ...over.states[at] })),
    layout: { ...under.layout, ...over.layout },
    fontSize: over.fontSize ?? under.fontSize,
    font: over.font ?? under.font,
    slice: over.slice ?? under.slice,
    transition: over.timed ? over.transition : under.transition,
    timed: over.timed || under.timed,
    sounds: { ...under.sounds, ...over.sounds },
    from: { ...under.from, ...over.from },
    fromState: under.fromState.map((state, at) => ({ ...state, ...over.fromState[at] })),
});

/** What a box of a kind, naming a style or none, looks as in a theme: kept per version of it. */
const flatFor = (theme: TUiTheme, role: string, name: string | undefined): TFlat | null => {
    const version = uiThemeVersion(theme);
    let kept = flats.get(theme);
    if (kept === undefined || kept.version !== version) {
        kept = { version, byKey: new Map() };
        flats.set(theme, kept);
    }
    const key = `${role}\u0000${name ?? ''}`;
    if (kept.byKey.has(key)) return kept.byKey.get(key)!;
    const ofRole = role === '' ? null : flatten(theme, role, `role:${role}`);
    const named = name === undefined ? null : flatten(theme, name, `style:${name}`);
    // The engine's own theme has none but its kinds': a game that swaps it for its own names styles
    // it does not have, and that is no mistake.
    if (name !== undefined && named === null && theme.src !== DEFAULT_UI_THEME) {
        warnOnce(`style:${theme.src}:${name}`, `${theme.src ?? 'the theme'} has no style called '${name}'.`);
    }
    let flat: TFlat | null = ofRole === null ? named : named === null ? ofRole : combine(ofRole, named);
    if (flat !== null || theme.doc.sounds !== undefined) {
        flat = flat ?? EMPTY_FLAT();
        flat = { ...flat, sounds: { ...theme.doc.sounds, ...flat.sounds } };
    }
    kept.byKey.set(key, flat);
    return flat;
};

/** What kind of box this is, for the style of a theme named after it: `''` for none. */
const roleOf = (box: TBox): string => {
    const control = uiControlKindOf(box);
    if (control !== null) return control;
    if (buttonOf(box) !== null) return 'button';
    if (isFocusScope(box)) return 'panel';
    for (const drawable of box.drawables) {
        if (drawable.type === 'text') return 'label';
    }
    for (const drawable of box.drawables) {
        if (drawable.type === 'sprite') return 'image';
    }
    return '';
};

/** What a box with a UI looks as now, kept between frames. */
type TStyled = {
    /** The game it is in, for the pictures of its background; `null` outside one (a test). */
    store: TRuntimeStore | null;
    theme: TUiTheme | null;
    version: number;
    role: string;
    name: string | undefined;
    flat: TFlat | null;
    states: number;
    /** What its theme says it looks as now, its states on top. */
    target: TLookValues;
    /** What it looked as when the last change of `target` began, and how far into the change it is. */
    from: TLookValues;
    elapsed: number;
    /** Whether it is drawn as `target` already, with nothing left to move. */
    settled: boolean;
    /** What it is drawn as this frame: on the way from `from` to `target`. */
    shown: TLookValues;
    /** The colour and size of its texts, its own or the boxes' above. */
    ink: TColor | null;
    fontSize: number | undefined;
    backdrop: TShapes | TNineSlice | null;
    /** Its style with what its theme gives its room under it, for the layout. */
    laid: TUiStyle | null;
    /** What its theme gave its room when `laid` was made. */
    laidFrom: TFlat['layout'] | null;
    /** What its own style said when last looked at, key by key: what tells that nothing changed. */
    saidBy: TUiStyle | null;
    saidKeys: string[];
    saidValues: unknown[];
    /** Whether going through its keys shows all it has: not one with a key that is not listed. */
    saidAll: boolean;
    /** What the layout read of its style then, as `LAYOUT_KEYS`, and the number it was given. */
    laidValues: unknown[];
    stamp: number;
};

const styledBoxes = new WeakMap<TBox, TStyled>();

/** The look of a box its theme says nothing of: shared, never written. */
const NO_LOOK: TLookValues = Object.freeze({}) as TLookValues;

/** A state an editor shows a box in, by its bit: only an editor sets one. */
const previews = new WeakMap<TBox, number>();

/**
 * Shows a box in the editor as it looks in a state (`'hover'`...), or as it is (`null`).
 *
 * @internal
 */
export const previewUiState = (box: TBox, state: 'hover' | 'pressed' | 'focused' | 'disabled' | 'selected' | null): void => {
    previewUiRing(box, state === 'focused');
    if (state === null) {
        previews.delete(box);
        return;
    }
    previews.set(box, STATE_ORDER.find(([name]) => name === state)![1]);
};

const sameColor = (a: TColor | undefined, b: TColor | undefined): boolean =>
    a === b || (a !== undefined && b !== undefined && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a);

const sameLook = (a: TLookValues, b: TLookValues): boolean => {
    if (a === b) return true;
    for (const key of COLOR_KEYS) if (!sameColor(a[key], b[key])) return false;
    for (const key of NUMBER_KEYS) if (a[key] !== b[key]) return false;
    return a.backgroundImage === b.backgroundImage;
};

/** What a style looks as in some states, made once per style and set of states. */
const targets = new WeakMap<TFlat, Map<number, TLookValues>>();

const targetOf = (flat: TFlat, states: number): TLookValues => {
    let byStates = targets.get(flat);
    if (byStates === undefined) {
        byStates = new Map();
        targets.set(flat, byStates);
    }
    let target = byStates.get(states);
    if (target === undefined) {
        const made: TLookValues = { ...flat.base };
        STATE_ORDER.forEach(([, bit], at) => {
            const look = flat.states[at];
            if (look !== null && (states & bit) !== 0) Object.assign(made, look);
        });
        target = made;
        byStates.set(states, target);
    }
    return target;
};

/** What a value is when a look does not say it: where one that goes away goes to. */
const NUMBER_REST: Record<TNumberKey, number> = { border: 0, radius: 0, offsetX: 0, offsetY: 0, scale: 1, rotation: 0, opacity: 1, ringSize: 1, knobSize: 0 };

/**
 * Where a colour a look does not say goes to: a background or a border fades out in its own hue, the
 * ink of its texts goes to what they take from above (`inherited`), anything else to white.
 */
const restColor = (key: TColorKey, near: TColor | undefined, inherited: TColor | null): TColor => {
    if (key === 'background' || key === 'borderColor') return { r: near?.r ?? 1, g: near?.g ?? 1, b: near?.b ?? 1, a: 0 };
    if (key === 'color' && inherited !== null) return inherited;
    return { r: 1, g: 1, b: 1, a: 1 };
};

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);

/**
 * Moves what a box is drawn as towards what its theme says now, over its `transition`. `inherited` is
 * the ink of the boxes above, what its texts take where its look says no colour.
 */
const stepShown = (styled: TStyled, target: TLookValues, delta: number, inherited: TColor | null): void => {
    const duration = styled.flat?.transition ?? 0;
    // A first look that says nothing is a look all the same: kept, so the next is gone to over time.
    if (target !== styled.target && (styled.target === NO_LOOK || !sameLook(target, styled.target))) {
        // From no look at all (its first frame, or a theme just come) it is seen at once: nothing to go from.
        const fromNothing = styled.target === NO_LOOK;
        styled.from = styled.shown;
        styled.target = target;
        styled.elapsed = fromNothing ? duration : 0;
        styled.settled = false;
    }
    if (styled.settled) return;
    styled.elapsed += delta;
    const k = duration <= 0 ? 1 : Math.min(1, styled.elapsed / duration);
    if (k >= 1) {
        styled.shown = target;
        styled.settled = true;
        return;
    }
    const e = easeOut(k);
    const shown: TLookValues = {};
    for (const key of COLOR_KEYS) {
        const a = styled.from[key];
        const b = target[key];
        if (a === undefined && b === undefined) continue;
        const start = a ?? restColor(key, b, inherited);
        const end = b ?? restColor(key, a, inherited);
        shown[key] = { r: start.r + (end.r - start.r) * e, g: start.g + (end.g - start.g) * e, b: start.b + (end.b - start.b) * e, a: start.a + (end.a - start.a) * e };
    }
    for (const key of NUMBER_KEYS) {
        const a = styled.from[key];
        const b = target[key];
        if (a === undefined && b === undefined) continue;
        const start = a ?? NUMBER_REST[key];
        const end = b ?? NUMBER_REST[key];
        shown[key] = start + (end - start) * e;
    }
    // A picture changes at once: there is no halfway between two.
    if (target.backgroundImage !== undefined) shown.backgroundImage = target.backgroundImage;
    styled.shown = shown;
};

/** A colour a box's own style gives, worked out once per colour it is given. */
const ownColors = new WeakMap<object, { option: TColorOption; color: TColor | null }>();

const ownColor = (box: TBox, key: string, option: TColorOption | undefined): TColor | undefined => {
    if (option === undefined) return undefined;
    const holder = `${key}`;
    let byKey = ownColors.get(box) as unknown as Map<string, { option: TColorOption; r?: number; g?: number; b?: number; a?: number; color: TColor | null }> | undefined;
    if (byKey === undefined) {
        byKey = new Map();
        ownColors.set(box, byKey as never);
    }
    const kept = byKey.get(holder);
    const object = typeof option === 'object' ? option : null;
    if (kept !== undefined && kept.option === option && (object === null || (object.r === kept.r && object.g === kept.g && object.b === kept.b && object.a === kept.a))) {
        return kept.color ?? undefined;
    }
    let color: TColor | null;
    try {
        color = getColor(option);
    } catch {
        color = null;
    }
    byKey.set(holder, { option, r: object?.r, g: object?.g, b: object?.b, a: object?.a, color });
    return color ?? undefined;
};

/** What a box's own style says, over what its theme draws it as. */
const finalColor = (box: TBox, styled: TStyled | undefined, key: TColorKey): TColor | undefined =>
    ownColor(box, key, (box.ui?.style as Record<string, TColorOption | undefined> | undefined)?.[key]) ?? styled?.shown[key];

const finalNumber = (box: TBox, styled: TStyled | undefined, key: TNumberKey): number | undefined => {
    const own = (box.ui?.style as Record<string, unknown> | undefined)?.[key];
    return typeof own === 'number' && Number.isFinite(own) ? own : styled?.shown[key];
};

/**
 * A number of how a box looks, its own style's over what its theme draws it as now: `undefined`
 * when neither says.
 *
 * @internal
 */
export const uiLookNumber = (box: TBox, key: TNumberKey): number | undefined => finalNumber(box, styledBoxes.get(box), key);

/**
 * A colour of how a box looks, its own style's over what its theme draws it as now.
 *
 * @internal
 */
export const uiLookColor = (box: TBox, key: TColorKey): TColor | undefined => finalColor(box, styledBoxes.get(box), key);

/**
 * The colour a box's texts are multiplied by, its own or the boxes' above: `null` for none.
 *
 * @internal
 */
export const uiInkOf = (box: TBox): TColor | null => styledBoxes.get(box)?.ink ?? null;

/**
 * What the layout reads as a box's style: its own, with the padding, gap and least size its theme
 * gives under it.
 *
 * @internal
 */
export const uiLaidStyleOf = (box: TBox): TUiStyle => styledBoxes.get(box)?.laid ?? box.ui!.style;

/**
 * A number that changes when something the layout reads of a box's style does (`LAYOUT_KEYS`), so it
 * compares one value and not each of them. `undefined` for a box not styled yet. As of this frame's
 * `styleUiRoot`, which goes before the layout.
 *
 * @internal
 */
export const uiStyleStampOf = (box: TBox): number | undefined => styledBoxes.get(box)?.stamp;

/**
 * What a box is drawn as by its theme this frame, under what its own style says.
 *
 * @internal
 */
export const uiShownLookOf = (box: TBox): Readonly<TLookValues> | undefined => styledBoxes.get(box)?.shown;

/**
 * The background a box's look draws behind what it holds, kept off its drawables: never written down
 * with its scene, never picked.
 *
 * @param seen Whether the box's rectangle is in sight. Out of it there is none to draw; a picture is
 * asked for all the same, so it is there when it is scrolled to.
 *
 * @internal
 */
export const uiBackdropOf = (box: TBox, seen = true): TShapes | TNineSlice | null => {
    const styled = styledBoxes.get(box);
    if (styled === undefined || box.ui === null || !box.ui.laid) return null;
    if (!seen && (box.ui.style.backgroundImage ?? styled.shown.backgroundImage) === undefined) return null;
    // Fitted as it is drawn, after the layout: at the size it was just laid out to.
    fitBackdrop(styled.store, box, styled);
    const backdrop = styled.backdrop;
    return backdrop !== null && backdrop.visible !== false ? backdrop : null;
};

/**
 * The sounds a box's theme gives it, or `null`.
 *
 * @internal
 */
export const uiSoundsOf = (box: TBox): TUiSounds | null => styledBoxes.get(box)?.flat?.sounds ?? null;

/**
 * Where a value of how a box looks comes from, for an editor's inspector: `'local'` (its own style),
 * `'state:hover'`, `'style:primary'`, `'role:button'`, `'inherited'` (a box above), or `'engine'`.
 *
 * @internal
 */
export const uiStyleSourceOf = (box: TBox, key: string): string => {
    const own = (box.ui?.style as Record<string, unknown> | undefined)?.[key];
    if (own !== undefined) return 'local';
    const styled = styledBoxes.get(box);
    const flat = styled?.flat ?? null;
    if (flat !== null && styled !== undefined) {
        for (let at = STATE_ORDER.length - 1; at >= 0; at -= 1) {
            if ((styled.states & STATE_ORDER[at][1]) !== 0 && flat.fromState[at][key] !== undefined) {
                return `state:${STATE_ORDER[at][0]}`;
            }
        }
        if (flat.from[key] !== undefined) return flat.from[key];
    }
    if ((key === 'color' || key === 'fontSize' || key === 'font') && box.parent !== null) {
        for (let at: TBox | null = box.parent; at !== null; at = at.parent) {
            if (at.ui !== null && uiStyleSourceOf(at, key) !== 'engine') return 'inherited';
        }
    }
    return 'engine';
};

/** The styles named after a kind of box, which every box of that kind takes without naming them. */
const ROLE_STYLES = new Set(['button', 'label', 'image', 'panel', 'progress', 'slider', 'selector']);

/**
 * The styles a box can name in the theme it is under, as last styled: for an editor's list. None
 * while it has no theme, or its theme has not come.
 *
 * @internal
 */
export const uiStyleNamesOf = (box: TBox): string[] => {
    const styles = styledBoxes.get(box)?.theme?.doc.styles;
    return styles === undefined ? [] : Object.keys(styles).filter((name) => !ROLE_STYLES.has(name));
};

const WHITE: TColor = { r: 1, g: 1, b: 1, a: 1 };

/**
 * Lets go of what a box's backdrop holds on the card (a set of shapes' corners and palette): it is
 * none of the box's drawables, so destroying the box would not.
 */
const dropBackdrop = (styled: TStyled): void => {
    const backdrop = styled.backdrop;
    styled.backdrop = null;
    if (backdrop !== null && styled.store !== null) disposeDrawable(styled.store, backdrop);
};

/** Draws the background and border a box's look says, or hides the one it had. */
const fitBackdrop = (store: TRuntimeStore | null, box: TBox, styled: TStyled): void => {
    const ui = box.ui!;
    const background = finalColor(box, styled, 'background');
    const image = ui.style.backgroundImage ?? styled.shown.backgroundImage;
    const border = Math.max(0, finalNumber(box, styled, 'border') ?? 0);
    const radius = Math.max(0, finalNumber(box, styled, 'radius') ?? 0);
    const borderColor = finalColor(box, styled, 'borderColor') ?? WHITE;
    if (image !== undefined && store !== null) {
        const texture = uiTextureFor(store, image);
        let slice = styled.backdrop?.type === 'nine-slice' ? styled.backdrop : null;
        if (slice === null) {
            dropBackdrop(styled);
            slice = createRecord('nine-slice', {
                width: 0, height: 0, transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, texture,
                tint: { r: 1, g: 1, b: 1, a: 1 }, slice: { left: 0, top: 0, right: 0, bottom: 0 }, mode: 'stretch',
                anchor: { x: 0, y: 0 }, destroyed: false,
            }) as unknown as TNineSlice;
            trackDrawableOwner(slice, box, store);
            styled.backdrop = slice;
        }
        slice.texture = texture;
        slice.width = ui.width;
        slice.height = ui.height;
        const sides = ui.style.backgroundSlice ?? styled.flat?.slice ?? 0;
        const [top, right, bottom, left] = typeof sides === 'number' ? [sides, sides, sides, sides] : sides;
        slice.slice.top = top;
        slice.slice.right = right;
        slice.slice.bottom = bottom;
        slice.slice.left = left;
        const tint = background ?? WHITE;
        slice.tint.r = tint.r;
        slice.tint.g = tint.g;
        slice.tint.b = tint.b;
        slice.tint.a = tint.a;
        slice.visible = true;
        return;
    }
    const fills = background !== undefined && background.a > 0;
    const strokes = border > 0 && borderColor.a > 0;
    if (!fills && !strokes) {
        if (styled.backdrop !== null) styled.backdrop.visible = false;
        return;
    }
    let shapes = styled.backdrop?.type === 'shapes' ? styled.backdrop : null;
    if (shapes === null) {
        dropBackdrop(styled);
        shapes = createRecord('shapes', {
            transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
            shapes: [{ type: 'rect', x: 0, y: 0, width: 0, height: 0 } as TShapeRect],
            tint: { r: 1, g: 1, b: 1, a: 1 }, zIndex: 0, destroyed: false,
        }) as unknown as TShapes;
        if (store !== null) trackDrawableOwner(shapes, box, store);
        styled.backdrop = shapes;
    }
    shapes.visible = true;
    const rect = shapes.shapes[0] as TShapeRect;
    // The border inside the edge: its line runs along the middle of where it is drawn.
    const half = strokes ? border / 2 : 0;
    const set = <K extends keyof TShapeRect>(key: K, value: TShapeRect[K]): void => {
        if (rect[key] !== value) rect[key] = value;
    };
    set('x', half);
    set('y', half);
    set('width', Math.max(0, ui.width - half * 2));
    set('height', Math.max(0, ui.height - half * 2));
    set('radius', radius > 0 ? Math.max(0, radius - half) : undefined);
    const fill = fills ? background : null;
    const was = rect.fill as TColor | null | undefined;
    if (fill === null ? was !== null : !sameColor(was ?? undefined, fill)) rect.fill = fill === null ? null : { ...fill };
    const stroke = rect.stroke;
    if (!strokes) {
        if (stroke !== null && stroke !== undefined) rect.stroke = null;
    } else if (stroke === null || stroke === undefined || stroke.width !== border || !sameColor(stroke.color as TColor, borderColor)) {
        rect.stroke = { width: border, color: { ...borderColor } };
    }
};

/** The theme a box with a UI names, or `undefined` when it names none. */
const themeNamed = (store: TRuntimeStore | null, box: TBox): TUiTheme | undefined => {
    const named = box.ui?.style.theme;
    if (named === undefined) return undefined;
    if (typeof named !== 'string') return named;
    return store === null ? undefined : uiThemeFrom(store, named);
};

/** What each theme gives the marks of the formatted texts under it, in each game, and for which version of it. */
const richThemes = new WeakMap<TRuntimeStore, WeakMap<TUiTheme, { version: number; status: TUiTheme['status']; rich: TRichTheme }>>();

const richThemeFor = (store: TRuntimeStore, theme: TUiTheme): TRichTheme => {
    let themes = richThemes.get(store);
    if (themes === undefined) {
        themes = new WeakMap();
        richThemes.set(store, themes);
    }
    const version = uiThemeVersion(theme);
    const kept = themes.get(theme);
    const { colors, icons } = theme.doc;
    // Its sheet is the one the game has under that name now: loaded again by an editor, it is another.
    if (kept !== undefined && kept.version === version && kept.status === theme.status
        && (kept.rich.icons === undefined || store.get('assets').atlases.get(kept.rich.icons.key) === kept.rich.icons)) return kept.rich;
    const rich: TRichTheme = {
        colors: colors ?? {},
        icons: icons === undefined ? undefined : uiAtlasFor(store, icons),
        pending: theme.status === 'loading',
    };
    themes.set(theme, { version, status: theme.status, rich });
    return rich;
};

/**
 * Works out how a box with a UI looks this frame, and the boxes under it: its theme's styles, its
 * states and its own style, moved towards over its `transition`. Run before each layout.
 *
 * @internal
 */
const styleBox = (
    store: TRuntimeStore | null,
    box: TBox,
    theme: TUiTheme | null,
    ink: TColor | null,
    fontSize: number | undefined,
    font: string | undefined,
    delta: number,
): void => {
    if (box.destroyed) return;
    let here = theme;
    let ownInk = ink;
    let ownSize = fontSize;
    let ownFont = font;
    if (box.ui !== null) {
        here = themeNamed(store, box) ?? theme;
        const ready = here !== null && here.status === 'ready' ? here : null;
        let styled = styledBoxes.get(box);
        if (styled === undefined) {
            styled = {
                store, theme: null, version: -1, role: '', name: undefined, flat: null, states: 0,
                target: NO_LOOK, from: NO_LOOK, elapsed: 0, settled: true, shown: NO_LOOK, ink: null, fontSize: undefined, backdrop: null, laid: null,
                laidFrom: null, saidBy: null, saidKeys: [], saidValues: [], saidAll: false, laidValues: [], stamp: 0,
            };
            styledBoxes.set(box, styled);
            const kept = styled;
            box.cleanups.push(() => dropBackdrop(kept));
        }
        const role = roleOf(box);
        const name = box.ui.style.style;
        const version = ready === null ? -1 : uiThemeVersion(ready);
        if (styled.theme !== ready || styled.version !== version || styled.role !== role || styled.name !== name) {
            styled.theme = ready;
            styled.version = version;
            styled.role = role;
            styled.name = name;
            styled.flat = ready === null ? null : flatFor(ready, role, name);
            // Its sounds asked for now, so a file has time to come before the first press.
            const sounds = styled.flat?.sounds;
            if (store !== null && sounds !== undefined && Object.keys(sounds).length > 0) {
                try {
                    warmUiSounds(store, sounds);
                } catch {
                    // No sound where the page has none: the UI works without it.
                }
            }
        }
        styled.states = previews.get(box) ?? uiStatesOf(store, box);
        const flat = styled.flat;
        const target = flat === null ? NO_LOOK : targetOf(flat, styled.states);
        // A scene only shown (an editor) and a state shown on purpose are seen at once, not on their way.
        const instant = previews.has(box) || rootShownOnly;
        stepShown(styled, target, instant ? Number.POSITIVE_INFINITY : delta, ink);
        // Its texts: its own colour over its theme's, or the boxes' above.
        const color = finalColor(box, styled, 'color');
        // Its own over what is above, not on top of it: a label's colour is the label's.
        if (color !== undefined) ownInk = color;
        styled.ink = ownInk;
        const size = box.ui.style.fontSize ?? flat?.fontSize;
        if (size !== undefined) ownSize = size;
        styled.fontSize = ownSize;
        const typeface = localFont(box.ui.style.font, here) ?? flat?.font;
        if (typeface !== undefined) ownFont = typeface;
        // What its theme gives its room, under what its own style says.
        noteStyle(box.ui.style, flat?.layout ?? null, styled);
    }
    const typeface = ownFont === undefined ? undefined : themeFont(store, box, ownFont);
    for (const drawable of box.drawables) {
        if (drawable.type !== 'text') continue;
        setTextThemeSize(drawable, ownSize);
        setTextThemeFont(drawable, typeface);
        if (drawable.rich === true) setTextRichTheme(drawable, here === null || store === null ? undefined : richThemeFor(store, here));
    }
    for (const child of box.children) {
        styleBox(store, child, here, ownInk, ownSize, ownFont, delta);
    }
};

/** What the layout reads of a style, but its `padding` and `margin`, which can be lists. */
const LAYOUT_KEYS: ReadonlyArray<keyof TUiStyle> = [
    'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'direction', 'justifyContent',
    'alignItems', 'alignSelf', 'gap', 'grow', 'shrink', 'basis', 'overflow',
    'rowGap', 'columnGap', 'wrap', 'columns', 'alignContent', 'position', 'top', 'right', 'bottom', 'left', 'aspectRatio',
    // How its pictures take its room: written when it is laid out.
    'fit', 'fitScale', 'safeArea',
    // Where its bars take room: what it holds is laid out clear of them.
    'scrollbar', 'scrollbarSize', 'scrollbarSpace', 'scrollAxis',
];

/** The last number given to a style for the layout: never the same one twice, whatever box it is of. */
let stamps = 0;

/**
 * Whether a style says what it said when last looked at: the keys it has, in order, and their values.
 * What it has is gone through and not every key there is, which is most of what a still UI costs.
 */
const saysTheSame = (style: TUiStyle, styled: TStyled): boolean => {
    const proto: unknown = Object.getPrototypeOf(style);
    // One made by a class can answer with what a walk of its keys does not show.
    if (styled.saidBy !== style || !styled.saidAll || (proto !== Object.prototype && proto !== null)) return false;
    const keys = styled.saidKeys;
    const values = styled.saidValues;
    let at = 0;
    for (const key in style) {
        if (keys[at] !== key || values[at] !== (style as Record<string, unknown>)[key]) return false;
        at += 1;
    }
    return at === keys.length;
};

/**
 * Keeps a box's style as the layout reads it, its own over what its theme gives its room (`layout`),
 * and gives it a new number when something the layout reads changed.
 */
const noteStyle = (style: TUiStyle, layout: TFlat['layout'] | null, styled: TStyled): void => {
    if (styled.stamp !== 0 && styled.laidFrom === layout && saysTheSame(style, styled)) return;
    styled.laidFrom = layout;
    styled.saidBy = style;
    styled.saidKeys.length = 0;
    styled.saidValues.length = 0;
    for (const key in style) {
        styled.saidKeys.push(key);
        styled.saidValues.push((style as Record<string, unknown>)[key]);
    }
    styled.saidAll = Object.getOwnPropertyNames(style).length === styled.saidKeys.length;
    if (layout !== null && (layout.padding !== undefined || layout.gap !== undefined || layout.minWidth !== undefined || layout.minHeight !== undefined
        || layout.layoutTransition !== undefined || layout.layoutEasing !== undefined)) {
        const laid = { ...layout, ...style };
        for (const key of ['padding', 'gap', 'minWidth', 'minHeight', 'layoutTransition', 'layoutEasing'] as const) {
            if (style[key] === undefined && layout[key] !== undefined) (laid as Record<string, unknown>)[key] = layout[key];
        }
        styled.laid = laid;
    } else {
        styled.laid = null;
    }
    const read = styled.laid ?? style;
    let same = styled.stamp !== 0;
    for (let at = 0; at < LAYOUT_KEYS.length; at += 1) {
        const value = read[LAYOUT_KEYS[at]!];
        if (styled.laidValues[at] !== value) {
            styled.laidValues[at] = value;
            same = false;
        }
    }
    // A colour or an offset being moved is none of the layout's: the same number.
    if (!same) styled.stamp = ++stamps;
};

/** Whether the root being styled is in a scene shown and not played (an editor's): looks snap there. */
let rootShownOnly = false;

/**
 * A box's own font: a key, or `$name` of one of its theme's fonts (none, said once, when its theme
 * names no such font).
 */
const localFont = (said: string | undefined, theme: TUiTheme | null): string | undefined => {
    if (said === undefined || !said.startsWith('$')) return said;
    if (theme === null || theme.status !== 'ready') return undefined;
    const font = theme.doc.fonts?.[said.slice(1)];
    if (font === undefined) warnOnce(`font:${theme.src}:${said}`, `a box says font '${said}', which the fonts of ${theme.src ?? 'its theme'} do not name.`);
    return font;
};

/**
 * The font a theme names, by its key: one of the engine's or one the game loaded. None, said once,
 * for a key the game has no font under, or outside a game.
 */
const themeFonts = new WeakMap<TRuntimeStore, Map<string, TText['font']>>();

const themeFont = (store: TRuntimeStore | null, box: TBox, key: string): TText['font'] | undefined => {
    if (store === null) return undefined;
    let fonts = themeFonts.get(store);
    if (fonts === undefined) {
        fonts = new Map();
        themeFonts.set(store, fonts);
    }
    const kept = fonts.get(key);
    // One released since (its key loaded again with another) is looked for again.
    if (kept !== undefined && kept.status !== 'released' && kept.texture?.status !== 'released') return kept;
    fonts.delete(key);
    try {
        const font = fontByKey(store, box, key);
        fonts.set(key, font);
        return font;
    } catch {
        warnOnce(`font:${key}`, `a UI theme says font '${key}', which this game has not loaded, so its texts keep their own. Load it with useLoadFont or useLoadBitmapFont under that key first.`);
        return undefined;
    }
};

/**
 * How a UI looks this frame, from its root down: run before it is laid out.
 *
 * @internal
 */
export const styleUiRoot = (store: TRuntimeStore | null, root: TBox, delta: number): void => {
    // Under a box with a UI (past a group without one), it is styled by that box's walk, which goes
    // through the boxes without a UI: styled here too, it would lose what its texts take from above,
    // and its transitions would move twice a frame.
    for (let at = root.parent; at !== null; at = at.parent) {
        if (at.ui !== null) return;
    }
    rootShownOnly = store !== null && isShownOnlyBox(store, root);
    styleBox(store, root, store === null ? null : defaultUiTheme(store), null, undefined, undefined, delta);
};

/**
 * Whether a box has a look of its own that needs the walk: kept for a box that loses its UI.
 *
 * @internal
 */
export const forgetUiLook = (box: TBox): void => {
    const styled = styledBoxes.get(box);
    if (styled !== undefined) dropBackdrop(styled);
    styledBoxes.delete(box);
};
