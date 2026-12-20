import { textOfKey } from '../../language/language_state';
import type { TBox } from '../../box/types/t_box';
import { disposeDrawable } from '../../destroy/dispose_drawable';
import type { TColor } from '../../color';
import type { TRuntimeStore } from '../../store';
import { getActiveBox, getActiveGame } from '../../store';
import type { TShapePolygon, TShapeRect, TShapes } from '../../gameobjects/shapes/types/t_shapes';
import { createRecord } from '../../gameobjects/create_record';
import { trackDrawableOwner } from '../../box/drawable_owner';
import { ownTexts, setText } from '../../box/set_text';
import { sendReport } from '../../events/reports';
import { nanoId } from '../../utils/nano_id';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import { sceneOnly, isShownOnlyBox } from '../../game_systems/game_systems';
import type { TPointerInfo } from '../../input/types/t_pointer';
import { attachButton, buttonOf, setUiSteer } from '../focus';
import { uiLocalPoint } from '../layout_ui';
import { uiLookColor, uiLookNumber } from '../theme/style_ui';
import { uiBindsOf, uiBoundNumbers, writeUiBound } from '../bind/ui_bind';
import { markUiControl } from './control_kinds';
import type { TUiDirection } from '../types/t_button';
import type {
    TProgressHandle, TProgressOptions, TSelectorHandle, TSelectorOptions, TSliderHandle, TSliderOptions,
} from './types/t_controls';

type TControl =
    | { kind: 'progress'; id: string; box: TBox; options: TProgressOptions }
    | { kind: 'slider'; id: string; box: TBox; options: TSliderOptions; changes: Array<(value: number) => void> }
    | { kind: 'selector'; id: string; box: TBox; options: TSelectorOptions; changes: Array<(index: number, value: string) => void> };

/** Each box's control, for drawing it and for writing a scene down. */
const controls = new WeakMap<TBox, TControl>();
/** The controls of each game, for the numbers their bindings bring each frame. */
const byGame = new WeakMap<TRuntimeStore, Set<TControl>>();
/** The fill and knob drawn for each control, kept off its drawables. */
const parts = new WeakMap<TControl, { shapes: TShapes; list: TShapes[] }>();
/** The numbers a control's bindings last brought, to tell one that changed from one that did not. */
const lastBound = new WeakMap<TControl, { valueGiven: number; maxGiven: number }>();
/**
 * Whether a control's own options last said it is disabled: its button follows them only when they
 * change, so a binding that disables the button is not taken back the next frame.
 */
const lastDisabled = new WeakMap<TControl, boolean>();
/** The words a selector last wrote, to write them again only when its choice or arrows change. */
const lastWords = new WeakMap<TControl, string>();

/**
 * Whether a control can not be used now: its button says, which its options and a `disabled`
 * binding both set.
 */
const isOff = (control: Exclude<TControl, { kind: 'progress' }>): boolean => {
    const button = buttonOf(control.box);
    return button !== null ? button.options.disabled === true : control.options.disabled === true;
};

/** Starts a control's button as its options say, and notes what they said. */
const startDisabled = (control: Exclude<TControl, { kind: 'progress' }>): void => {
    const said = control.options.disabled === true;
    lastDisabled.set(control, said);
    const button = buttonOf(control.box);
    // A `disabled` binding on the box already wrote what the button is: its store says, not these options.
    if (uiBindsOf(control.box).some((bind) => bind.options.to === 'disabled')) return;
    if (said && button !== null) button.options.disabled = true;
};

const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

const report = (box: TBox, name: string, payload: unknown): void => {
    if (box.destroyed) return;
    try {
        sendReport(box, name, payload);
    } catch (error) {
        console.error(`[NacatamalOn] ui: whoever heard '${name}' from '${box.name}' threw.`, error);
    }
};

/** The game each control is in, for its parts: they are drawn when no game may be the active one. */
const gameOf = new WeakMap<TControl, TRuntimeStore>();

/**
 * Lets go of a box's control in a tree that will never run (a scene whose body failed): its
 * cleanups never run.
 *
 * @internal
 */
export const dropUiControlOf = (store: TRuntimeStore, box: TBox): void => {
    const control = controls.get(box);
    if (control === undefined) return;
    byGame.get(store)?.delete(control);
    // What it listens to: kept, it would keep the whole abandoned tree.
    letGoOf.get(control)?.();
    letGoOf.delete(control);
    dropParts(store, control);
};

/** Lets go of what a control's fill and knob hold on the card: they are none of its box's drawables. */
const dropParts = (store: TRuntimeStore, control: TControl): void => {
    const kept = parts.get(control);
    if (kept === undefined) return;
    parts.delete(control);
    disposeDrawable(store, kept.shapes);
};

/** What each control listens to and lets go of: run by its cleanup, or by `dropUiControlOf`. */
const letGoOf = new WeakMap<TControl, () => void>();
/** The pointers dragging each slider. */
const heldOf = new WeakMap<TControl, Set<number>>();

const keep = (store: TRuntimeStore, control: TControl): void => {
    controls.set(control.box, control);
    gameOf.set(control, store);
    markUiControl(control.box, control.kind);
    const set = byGame.get(store) ?? new Set();
    set.add(control);
    byGame.set(store, set);
    control.box.cleanups.push(() => {
        set.delete(control);
        dropParts(store, control);
        if (controls.get(control.box) === control) {
            controls.delete(control.box);
            markUiControl(control.box, null);
            setUiSteer(control.box, null);
        }
    });
};

/** A slider's least, most and step, as its options say them now. */
const rangeOf = (options: TSliderOptions): { min: number; max: number; step: number } => {
    const min = finite(options.min, 0);
    const max = Math.max(min, finite(options.max, 1));
    return { min, max, step: Math.max(0, finite(options.step, 0)) };
};

/** A value kept between a slider's ends, on one of its steps. */
const onSlider = (options: TSliderOptions, value: number): number => {
    const { min, max, step } = rangeOf(options);
    let at = Math.min(max, Math.max(min, finite(value, min)));
    if (step > 0) at = Math.min(max, min + Math.round((at - min) / step) * step);
    return at;
};

/** Where a slider's value is along it, `0` to `1`. */
const sliderRatio = (options: TSliderOptions): number => {
    const { min, max } = rangeOf(options);
    return max === min ? 0 : (onSlider(options, finite(options.value, min)) - min) / (max - min);
};

/** A selector's index kept among its choices. */
/**
 * The choice a selector shows, as an index into its choices: wrapped or held as its options say.
 *
 * @internal
 */
export const uiSelectorIndex = (options: TSelectorOptions): number => onSelector(options, finite(options.index, 0));

const onSelector = (options: TSelectorOptions, index: number): number => {
    const count = options.choices.length;
    if (count === 0) return 0;
    const at = Math.round(finite(index, 0));
    if (options.wrap === false) return Math.min(count - 1, Math.max(0, at));
    return ((at % count) + count) % count;
};

/** Shows a selector's choice on its first text, with arrows unless it says none. */
const showChoice = (control: Extract<TControl, { kind: 'selector' }>, store: TRuntimeStore): void => {
    // A scene only shown keeps the words it was written with.
    if (isShownOnlyBox(store, control.box)) return;
    const { options } = control;
    const at = onSelector(options, finite(options.index, 0));
    const key = options.choiceKeys?.[at];
    const said = key === undefined || key === '' ? undefined : textOfKey(store, key, undefined, ownTexts(control.box)[0]?.rich === true);
    const choice = said ?? options.choices[at] ?? '';
    const words = options.arrows === false ? choice : `◀ ${choice} ▶`;
    if (lastWords.get(control) === words) return;
    // Its text not made yet (a text component after it): written once it is, without a warning.
    if (ownTexts(control.box).length === 0) return;
    if (setText(control.box, words)) lastWords.set(control, words);
};

/** Tells one who listens to a control: one that throws is said, and the rest are still told. */
const tell = (box: TBox, run: () => void): void => {
    try {
        run();
    } catch (error) {
        console.error(`[NacatamalOn] ui: a listener of '${box.name}' changing threw.`, error);
    }
};

/** Changes a slider as the player did: kept on it, told, and written into its bound field. */
const slideTo = (control: Extract<TControl, { kind: 'slider' }>, value: number): void => {
    const next = onSlider(control.options, value);
    if (next === finite(control.options.value, rangeOf(control.options).min)) return;
    control.options.value = next;
    writeUiBound(control.box, next);
    for (const listener of [...control.changes]) tell(control.box, () => listener(next));
    report(control.box, 'change', { value: next });
};

/** Changes a selector as the player did. */
const chooseAt = (store: TRuntimeStore, control: Extract<TControl, { kind: 'selector' }>, index: number): void => {
    const next = onSelector(control.options, index);
    if (next === onSelector(control.options, finite(control.options.index, 0))) return;
    control.options.index = next;
    showChoice(control, store);
    writeUiBound(control.box, next);
    const value = control.options.choices[next] ?? '';
    for (const listener of [...control.changes]) tell(control.box, () => listener(next, value));
    report(control.box, 'change', { index: next, value });
};

/**
 * Makes a box a progress bar, as a `progress` component does.
 *
 * @internal
 */
export const attachProgress = (store: TRuntimeStore, box: TBox, options: TProgressOptions, id: string = nanoId()): TProgressHandle => {
    const control: TControl = { kind: 'progress', id, box, options };
    keep(store, control);
    return {
        box,
        options,
        get ratio() {
            const max = finite(options.max, 1);
            return max <= 0 ? 0 : Math.min(1, Math.max(0, finite(options.value, 0) / max));
        },
    };
};

/**
 * Makes a box a slider, as a `slider` component does: a button the focus comes to, moved by
 * `ui-left` and `ui-right` while it has it, and by dragging along it.
 *
 * @internal
 */
export const attachSlider = (store: TRuntimeStore, box: TBox, options: TSliderOptions, id: string = nanoId()): TSliderHandle => {
    const control: Extract<TControl, { kind: 'slider' }> = { kind: 'slider', id, box, options, changes: [] };
    keep(store, control);
    if (buttonOf(box) === null) attachButton(store, box, { disabled: options.disabled === true }, undefined, true);
    startDisabled(control);
    setUiSteer(box, (direction: TUiDirection) => {
        if (direction !== 'left' && direction !== 'right') return false;
        if (isOff(control)) return true;
        const { min, max, step } = rangeOf(options);
        const by = step > 0 ? step : (max - min) / 10;
        const sign = (direction === 'right') === (options.direction !== 'rtl') ? 1 : -1;
        // From where it is shown: a value past a max lowered since is at the max.
        slideTo(control, onSlider(options, finite(options.value, min)) + by * sign);
        return true;
    });
    // Dragged along: where the pointer is along it is its value.
    const pointer = store.get('input').pointer;
    const held = new Set<number>();
    heldOf.set(control, held);
    // Where in its knob each pointer took it, from the knob's middle: kept while it drags, so the
    // knob does not jump under it.
    const grip = new Map<number, number>();
    /** Its knob as drawn (inside its padding), and where a pointer is along it: `null` for nowhere. */
    const measure = (info: TPointerInfo): { from: number; knob: number; room: number; middle: number } | null => {
        // Along it as it is drawn: turned, flipped or stretched with what it is in.
        const ui = box.ui;
        const local = uiLocalPoint(store, box, info.screenX, info.screenY);
        if (ui === null || local === null) return null;
        const pad = ui.padding;
        const width = Math.max(0, ui.width - pad.left - pad.right);
        if (width <= 0) return null;
        const knob = Math.min(width, Math.max(0, uiLookNumber(box, 'knobSize') ?? Math.max(0, ui.height - pad.top - pad.bottom)));
        const room = width - knob;
        const ratio = sliderRatio(options);
        const at = options.direction === 'rtl' ? room * (1 - ratio) : room * ratio;
        return { from: local.x - pad.left, knob, room, middle: at + knob / 2 };
    };
    const follow = (info: TPointerInfo): void => {
        const at = measure(info);
        if (at === null) return;
        // Over the way its knob goes, by the knob's middle, less where the pointer took it.
        const middle = at.from - (grip.get(info.pointerId) ?? 0);
        // A knob as wide as it is goes nowhere: left as it is.
        if (at.room <= 0) return;
        let along = Math.min(1, Math.max(0, (middle - at.knob / 2) / at.room));
        if (options.direction === 'rtl') along = 1 - along;
        const { min, max } = rangeOf(options);
        slideTo(control, min + along * (max - min));
    };
    const offs = [
        pointer.on('down', box, (info: TPointerInfo) => {
            // Only a press its button took: on it, with nothing over it (its button heard it first).
            if (info.button !== 'main' || isOff(control) || !pointer.holdsPress(info.pointerId, box)) return;
            held.add(info.pointerId);
            // On its knob: taken where it was pressed, and left there. Anywhere else, it comes there.
            const at = measure(info);
            const off = at === null ? 0 : at.from - at.middle;
            grip.set(info.pointerId, at !== null && Math.abs(off) <= at.knob / 2 ? off : 0);
            follow(info);
        }),
        pointer.on('move', box, (info: TPointerInfo) => {
            if (!held.has(info.pointerId)) return;
            // Let go when a window came over it or it was disabled while held.
            if (isOff(control) || !pointer.holdsPress(info.pointerId, box)) held.delete(info.pointerId);
            else follow(info);
        }),
        pointer.on('up', box, (info: TPointerInfo) => {
            held.delete(info.pointerId);
            grip.delete(info.pointerId);
        }),
    ];
    const letGo = (): void => {
        offs.forEach((off) => off());
        offs.length = 0;
        held.clear();
    };
    letGoOf.set(control, letGo);
    box.cleanups.push(letGo);
    return {
        box,
        options,
        get value() {
            return onSlider(options, finite(options.value, rangeOf(options).min));
        },
        set value(value: number) {
            options.value = onSlider(options, value);
        },
        onChange: (listener) => {
            control.changes.push(listener);
            return () => {
                const at = control.changes.indexOf(listener);
                if (at >= 0) control.changes.splice(at, 1);
            };
        },
    };
};

/**
 * Makes a box a selector, as a `selector` component does: a button the focus comes to that goes
 * through its choices with `ui-left` and `ui-right`, and to the next when pressed.
 *
 * @internal
 */
export const attachSelector = (store: TRuntimeStore, box: TBox, options: TSelectorOptions, id: string = nanoId()): TSelectorHandle => {
    const control: Extract<TControl, { kind: 'selector' }> = { kind: 'selector', id, box, options, changes: [] };
    keep(store, control);
    // Its button, made here or already given (a `button` component written before it).
    const button = attachButton(store, box, buttonOf(box) === null ? { disabled: options.disabled === true } : {}, undefined, true);
    startDisabled(control);
    button.onPress(() => {
        // From the choice it shows: an index past its choices (fewer since) is at the last.
        if (!isOff(control)) chooseAt(store, control, uiSelectorIndex(options) + 1);
    });
    setUiSteer(box, (direction: TUiDirection) => {
        if (direction !== 'left' && direction !== 'right') return false;
        if (!isOff(control)) chooseAt(store, control, uiSelectorIndex(options) + (direction === 'right' ? 1 : -1));
        return true;
    });
    showChoice(control, store);
    return {
        box,
        options,
        get index() {
            return onSelector(options, finite(options.index, 0));
        },
        set index(index: number) {
            options.index = onSelector(options, index);
            showChoice(control, store);
        },
        get value() {
            return options.choices[onSelector(options, finite(options.index, 0))] ?? '';
        },
        onChange: (listener) => {
            control.changes.push(listener);
            return () => {
                const at = control.changes.indexOf(listener);
                if (at >= 0) control.changes.splice(at, 1);
            };
        },
    };
};

/**
 * Brings each control the numbers its bindings hold (a bar's value and most, a slider's value, a
 * selector's index), and keeps its button as its options say: run before each layout.
 *
 * @internal
 */
export const stepUiControls = (store: TRuntimeStore): void => {
    const set = byGame.get(store);
    if (set === undefined) return;
    for (const control of set) {
        if (control.box.destroyed) continue;
        const bound = uiBoundNumbers(control.box);
        const last = lastBound.get(control) ?? { valueGiven: 0, maxGiven: 0 };
        if (bound !== undefined) {
            // Only what its store gave since: set in code meanwhile, it is not taken back by a field
            // that did not change (a binding made again gives its number again).
            if (bound.value !== undefined && bound.valueGiven !== last.valueGiven) {
                if (control.kind === 'selector') {
                    control.options.index = onSelector(control.options, bound.value);
                    showChoice(control, store);
                } else {
                    control.options.value = bound.value;
                }
            }
            if (bound.max !== undefined && bound.maxGiven !== last.maxGiven && control.kind !== 'selector') control.options.max = bound.max;
            lastBound.set(control, { valueGiven: bound.valueGiven, maxGiven: bound.maxGiven });
        }
        if (control.kind !== 'progress') {
            // Its options changed (set in code, or by the inspector): its button follows.
            const said = control.options.disabled === true;
            if (lastDisabled.get(control) !== said) {
                lastDisabled.set(control, said);
                const button = buttonOf(control.box);
                if (button !== null) button.options.disabled = said;
            }
            // Disabled while dragged: the drag is over, and does not come back with it.
            if (isOff(control)) heldOf.get(control)?.clear();
        }
        // Its choice, its choices or its arrows changed in its options: its words follow.
        if (control.kind === 'selector') showChoice(control, store);
    }
};

const WHITE: TColor = { r: 1, g: 1, b: 1, a: 1 };

const rect = (): TShapeRect => ({ type: 'rect', x: 0, y: 0, width: 0, height: 0, visible: false, fill: { r: 1, g: 1, b: 1, a: 1 } });

const polygon = (): TShapePolygon => ({ type: 'polygon', points: [], visible: false, fill: { r: 1, g: 1, b: 1, a: 1 } });

/** Where each round bar's slice was last cut: its corners are made again only when it changes. */
const sliceCut = new WeakMap<TShapePolygon, string>();

/** No more than this many degrees between two corners of a slice's curve: round at any size a UI has. */
const ARC_STEP = 6;

/** The extent of a round bar's whole sweep on a circle of radius 1 about its middle, its middle too. */
const sweepExtent = (startAngle: number, sweep: number): { minX: number; maxX: number; minY: number; maxY: number } => {
    let minX = 0;
    let maxX = 0;
    let minY = 0;
    let maxY = 0;
    const take = (degrees: number) => {
        const turn = (degrees * Math.PI) / 180;
        const x = Math.sin(turn);
        const y = -Math.cos(turn);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    };
    const from = Math.min(startAngle, startAngle + sweep);
    const to = Math.max(startAngle, startAngle + sweep);
    take(from);
    take(to);
    // Where it passes the top, the right, the bottom or the left of the circle: five at most.
    const first = Math.ceil(from / 90);
    for (let i = 0; i < 5 && (first + i) * 90 < to; i += 1) take((first + i) * 90);
    return { minX, maxX, minY, maxY };
};

/**
 * A round bar's slice: of the circle as large as its whole sweep fits in the room (`x`, `y`, `width`,
 * `height`), so a half gauge takes a room twice as wide as tall, from `startAngle` (degrees clockwise
 * from the top) round `turned` degrees of the `sweep` it has, clockwise when positive; a ring
 * `thickness` thick, or a whole slice to the middle when `0`.
 */
const setSlice = (
    piece: TShapePolygon, x: number, y: number, width: number, height: number,
    startAngle: number, sweep: number, turned: number, thickness: number, fill: TColor,
): void => {
    const extent = sweepExtent(startAngle, sweep);
    const spanX = extent.maxX - extent.minX;
    const spanY = extent.maxY - extent.minY;
    const outer = Math.max(0, Math.min(spanX > 0 ? width / spanX : Infinity, spanY > 0 ? height / spanY : Infinity));
    const inner = thickness > 0 ? Math.max(0, outer - thickness) : 0;
    // A whole circle is cut a hair short: its two ends would meet on one edge, which no corner list can hold.
    const span = Math.max(-359.9, Math.min(359.9, turned));
    const shown = Number.isFinite(outer) && outer > 0 && outer > inner && Math.abs(span) > 1e-6 && fill.a > 0;
    if (piece.visible !== shown) piece.visible = shown;
    if (!shown) return;
    // Its whole sweep in the middle of the room.
    const cx = x + (width - spanX * outer) / 2 - extent.minX * outer;
    const cy = y + (height - spanY * outer) / 2 - extent.minY * outer;
    const key = `${cx},${cy},${outer},${inner},${startAngle},${span}`;
    if (sliceCut.get(piece) !== key) {
        sliceCut.set(piece, key);
        const steps = Math.max(1, Math.ceil(Math.abs(span) / ARC_STEP));
        const at = (radius: number, i: number) => {
            const turn = ((startAngle + (span * i) / steps) * Math.PI) / 180;
            return { x: cx + Math.sin(turn) * radius, y: cy - Math.cos(turn) * radius };
        };
        const points: Array<{ x: number; y: number }> = [];
        for (let i = 0; i <= steps; i += 1) points.push(at(outer, i));
        if (inner > 0) for (let i = steps; i >= 0; i -= 1) points.push(at(inner, i));
        else points.push({ x: cx, y: cy });
        // A new list: the shape's triangles are kept for the list it is given.
        piece.points = points;
    }
    const was = piece.fill as TColor;
    if (was.r !== fill.r || was.g !== fill.g || was.b !== fill.b || was.a !== fill.a) piece.fill = { ...fill };
};

const setRect = (piece: TShapeRect, x: number, y: number, width: number, height: number, fill: TColor, radius: number): void => {
    const shown = width > 0 && height > 0 && fill.a > 0;
    if (piece.visible !== shown) piece.visible = shown;
    if (!shown) return;
    if (piece.x !== x) piece.x = x;
    if (piece.y !== y) piece.y = y;
    if (piece.width !== width) piece.width = width;
    if (piece.height !== height) piece.height = height;
    const r = radius > 0 ? radius : undefined;
    if (piece.radius !== r) piece.radius = r;
    const was = piece.fill as TColor;
    if (was.r !== fill.r || was.g !== fill.g || was.b !== fill.b || was.a !== fill.a) piece.fill = { ...fill };
};

/**
 * What a control draws over its background and under what it holds: a bar's fill, a slider's fill
 * and knob, in the room inside its padding. Empty for a box that is no control, or one that draws
 * nothing of its own (a selector).
 *
 * @internal
 */
export const uiControlPartsOf = (box: TBox): readonly TShapes[] => {
    const control = controls.get(box);
    const ui = box.ui;
    if (control === undefined || control.kind === 'selector' || ui === null || !ui.laid) return NONE;
    let kept = parts.get(control);
    if (kept === undefined) {
        const shapes = createRecord('shapes', {
            transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
            shapes: [rect(), rect(), polygon()],
            tint: { r: 1, g: 1, b: 1, a: 1 }, zIndex: 0, destroyed: false,
        }) as unknown as TShapes;
        const store = gameOf.get(control) ?? getActiveGame();
        if (store !== null) trackDrawableOwner(shapes, box, store);
        kept = { shapes, list: [shapes] };
        parts.set(control, kept);
    }
    const pad = ui.padding;
    const x = pad.left;
    const y = pad.top;
    const width = Math.max(0, ui.width - pad.left - pad.right);
    const height = Math.max(0, ui.height - pad.top - pad.bottom);
    const fill = uiLookColor(box, 'fill') ?? WHITE;
    const radius = Math.max(0, uiLookNumber(box, 'radius') ?? 0);
    const [bar, knob, slice] = kept.shapes.shapes as [TShapeRect, TShapeRect, TShapePolygon];
    if (control.kind === 'progress') {
        const max = finite(control.options.max, 1);
        const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, finite(control.options.value, 0) / max));
        const direction = control.options.direction ?? 'ltr';
        const round = direction === 'clockwise' || direction === 'counterclockwise';
        if (round) {
            setRect(bar, 0, 0, 0, 0, WHITE, 0);
            const way = direction === 'clockwise' ? 1 : -1;
            const sweep = Math.min(360, Math.max(0, finite(control.options.sweep, 360))) * way;
            // Once round: a start of any size is the same angle, and keeps its figures.
            const start = ((finite(control.options.startAngle, 0) % 360) + 360) % 360;
            setSlice(slice, x, y, width, height, start, sweep, sweep * ratio, Math.max(0, finite(control.options.thickness, 0)), fill);
        } else if (slice.visible) {
            slice.visible = false;
        }
        switch (round ? null : direction) {
            case 'ltr': setRect(bar, x, y, width * ratio, height, fill, radius); break;
            case 'rtl': setRect(bar, x + width * (1 - ratio), y, width * ratio, height, fill, radius); break;
            case 'up': setRect(bar, x, y + height * (1 - ratio), width, height * ratio, fill, radius); break;
            case 'down': setRect(bar, x, y, width, height * ratio, fill, radius); break;
        }
        setRect(knob, 0, 0, 0, 0, WHITE, 0);
        return kept.list;
    }
    if (slice.visible) slice.visible = false;
    const ratio = sliderRatio(control.options);
    const knobWidth = Math.min(width, Math.max(0, uiLookNumber(box, 'knobSize') ?? height));
    const room = width - knobWidth;
    const rtl = control.options.direction === 'rtl';
    const at = rtl ? x + room * (1 - ratio) : x + room * ratio;
    // The fill runs from its start to the middle of the knob.
    const middle = at + knobWidth / 2;
    if (rtl) setRect(bar, middle, y, x + width - middle, height, fill, radius);
    else setRect(bar, x, y, middle - x, height, fill, radius);
    setRect(knob, at, y, knobWidth, height, uiLookColor(box, 'knob') ?? WHITE, radius);
    return kept.list;
};

const NONE: readonly TShapes[] = Object.freeze([]) as readonly TShapes[];

/**
 * A box's control, for writing a scene down: its kind, its component's id and its options.
 *
 * @internal
 */
export const uiControlOf = (box: TBox): { kind: 'progress' | 'slider' | 'selector'; id: string; options: TProgressOptions | TSliderOptions | TSelectorOptions } | null => {
    const control = controls.get(box);
    return control === undefined ? null : { kind: control.kind, id: control.id, options: control.options };
};

const begin = (name: string): { store: TRuntimeStore; box: TBox } => {
    const box = getActiveBox();
    const store = getActiveGame();
    if (box === null || store === null) throw outsideSceneBody(name);
    sceneOnly(name);
    return { store, box };
};

/**
 * Makes this box a progress bar: its background (its theme's or its own `background`) with a part
 * filled, as much of it as `value` is of `max`, in the colour of its `fill`, inside its padding. Bind
 * it to a store (`to: 'value'`, `to: 'max'`) and it follows a field. Round (`direction:
 * 'clockwise'` or `'counterclockwise'`), it fills a slice of the circle as large as its whole sweep fits there, or a
 * ring `thickness` thick: a cooldown, or a half gauge with `startAngle: -90` and `sweep: 180`.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options How full and which way it fills: change them at any time on the handle.
 * @returns The bar.
 *
 * @example
 * ```ts
 * import { useUi, useProgress, useUiBind } from 'nacatamalon/ui';
 *
 * export function HealthBar() {
 *     useUi({ width: 60, height: 6, padding: 1, background: '#301018', fill: '#e8404f' });
 *     useProgress({ max: 100 });
 *     useUiBind({ store: 'player', field: 'hp', to: 'value' });
 * }
 *
 * export function Cooldown() {
 *     useUi({ width: 24, height: 24, fill: '#ffcc00' });
 *     useProgress({ max: 3, direction: 'clockwise', thickness: 4 });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useProgress = (options: TProgressOptions = {}): TProgressHandle => {
    const { store, box } = begin('useProgress');
    return attachProgress(store, box, options);
};

/**
 * Makes this box a slider: a button the focus comes to, moved by `ui-left` and `ui-right` while it
 * has it (up and down still move the focus), and by dragging along it. Drawn as its background with a
 * part filled up to a knob, in the colours of its `fill` and `knob`. It tells `change` with its value.
 *
 * Bound to a store with `to: 'value'`, it follows the field and writes into it when the player moves
 * it: the one binding that goes both ways.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options Between what, by what steps: change them at any time on the handle.
 * @returns The slider.
 *
 * @example
 * ```ts
 * import { useUi, useSlider, useUiBind } from 'nacatamalon/ui';
 *
 * export function Volume() {
 *     useUi({ width: 80, height: 8, background: '#222', fill: '#6c6', knob: 'white' });
 *     useSlider({ min: 0, max: 1, step: 0.1 });
 *     useUiBind({ store: 'settings', field: 'volume', to: 'value' });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useSlider = (options: TSliderOptions = {}): TSliderHandle => {
    const { store, box } = begin('useSlider');
    return attachSlider(store, box, options);
};

/**
 * Makes this box a selector (`◀ Normal ▶`): a button the focus comes to that goes through its
 * choices with `ui-left` and `ui-right`, and to the next when pressed. It shows its choice on its
 * first text, and tells `change` with its index and choice. Bound to a store with `to: 'value'`, it
 * follows the field, an index, and writes into it when the player changes it.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options What it chooses from: change them at any time on the handle.
 * @returns The selector.
 *
 * @example
 * ```ts
 * import { createText } from 'nacatamalon';
 * import { useUi, useSelector } from 'nacatamalon/ui';
 *
 * export function Difficulty() {
 *     useUi({ padding: [2, 6] });
 *     createText({ text: '' });
 *     useSelector({ choices: ['Easy', 'Normal', 'Hard'], index: 1 }).onChange((index) => {
 *         console.log('difficulty', index);
 *     });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useSelector = (options: TSelectorOptions): TSelectorHandle => {
    const { store, box } = begin('useSelector');
    return attachSelector(store, box, options);
};
