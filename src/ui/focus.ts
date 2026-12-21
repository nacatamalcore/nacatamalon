import { playUiSound } from './theme/ui_sounds';
import { isUiListEmptyBox, uiRowOf } from './list/ui_rows';
import { uiColumnsOf, uiGridLines } from './solve_ui';
import { UI_DISABLED, UI_FOCUSED, UI_HOVER, UI_PRESSED, UI_SELECTED } from './ui_states';
import { uiLookColor, uiLookNumber } from './theme/style_ui';
import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store';
import { withActiveBox, withActiveGame } from '../store';
import { markUnpickable } from '../input/unpickable';
import { getActiveBox } from '../store/active_box';
import type { TColorOption } from '../color';
import { getColor } from '../color';
import { createShapes } from '../gameobjects/shapes';
import type { TShapeRect, TShapes } from '../gameobjects/shapes/types/t_shapes';
import { useSpawn } from '../hooks/spawn/use_spawn';
import { nanoId } from '../utils';
import { ownerOfDrawable } from '../box/drawable_owner';
import { sendReport } from '../events/reports';
import type { TActionDef } from '../input/actions/types/t_action';
import type { TPointerInfo } from '../input/types/t_pointer';
import { isCancelledRelease } from '../input/create_pointer';
import { rootOf } from '../box/root_of';
import { pictureBoxOf } from '../box/view_of';
import { gameOfBox } from '../box/box_game';
import { isSceneStopped } from '../scene/stopped_scenes';
import { scrollBoxToShow, scrollDragOf, uiDrawnAfter, uiListens, uiPointOn, uiScreenRect, uiShown, uiWithin } from './layout_ui';
import type { TButtonHandle, TButtonOptions, TButtonPress, TFocusScopeHandle, TFocusScopeOptions, TUiDirection } from './types/t_button';

/**
 * The actions the focus moves by, and the keys and pad buttons they come with: a game that names any
 * of them in its own map keeps its own.
 */
export const UI_ACTIONS: readonly TActionDef[] = [
    { name: 'ui-up', bindings: [{ type: 'key', key: 'ArrowUp' }, { type: 'button', button: 'up' }, { type: 'axis', axis: 'leftY', dir: -1 }] },
    { name: 'ui-down', bindings: [{ type: 'key', key: 'ArrowDown' }, { type: 'button', button: 'down' }, { type: 'axis', axis: 'leftY', dir: 1 }] },
    { name: 'ui-left', bindings: [{ type: 'key', key: 'ArrowLeft' }, { type: 'button', button: 'left' }, { type: 'axis', axis: 'leftX', dir: -1 }] },
    { name: 'ui-right', bindings: [{ type: 'key', key: 'ArrowRight' }, { type: 'button', button: 'right' }, { type: 'axis', axis: 'leftX', dir: 1 }] },
    { name: 'ui-accept', bindings: [{ type: 'key', key: 'Enter' }, { type: 'key', key: ' ' }, { type: 'button', button: 'a' }] },
    { name: 'ui-back', bindings: [{ type: 'key', key: 'Escape' }, { type: 'button', button: 'b' }] },
];

const DIRECTIONS: readonly TUiDirection[] = ['up', 'down', 'left', 'right'];

/** How long a direction is held before it repeats, and how often it does then, in seconds. */
const REPEAT_DELAY = 0.4;
const REPEAT_EVERY = 0.1;

/** How long the scroll takes to bring a button the focus came to into view, in seconds. */
const SHOW_DURATION = 0.15;

/** How many of its last moves the focus remembers, to find where it was before a window it went into. */
const TRAIL_LENGTH = 16;

/** The frame drawn around the button with the focus: four bars, a box of its own inside it. */
type TRing = { holder: TBox; shapes: TShapes; sides: TShapeRect[] };

type TListeners<T> = Array<(value: T) => void>;

type TButton = {
    box: TBox;
    /** Its component's id in a scene written down. */
    id: string;
    options: TButtonOptions;
    /** The pointers pressing it now, by id. */
    pressers: Set<number>;
    /** Held down by `ui-accept` since it was pressed with it. */
    accepting: boolean;
    hovered: boolean;
    press: TListeners<TButtonPress>;
    focus: TListeners<void>;
    blur: TListeners<void>;
    ring: TRing | null;
    handle: TButtonHandle;
    /** What stops its pointer listeners. */
    offs: Array<() => void>;
};

type TScope = {
    box: TBox;
    /** Its component's id in a scene written down. */
    id: string;
    options: TFocusScopeOptions;
    back: TListeners<void>;
    /** The order it was made in: the first scope shown gives the focus its first button. */
    order: number;
};

type TFocus = {
    /** The game it is the focus of. */
    store: TRuntimeStore;
    buttons: Map<TBox, TButton>;
    scopes: Map<TBox, TScope>;
    focused: TButton | null;
    /**
     * The picture the player is in (`createSpriteTexture`), or `null` for the game's screen: kept when the
     * button with the focus can no longer have it, so the keys go on in that picture until the game leaves
     * it (`blurButton`).
     */
    picture: TBox | null;
    /** Whether the focus is shown: moved by the keys or a pad, not by a press of the pointer. */
    visible: boolean;
    /**
     * The windows over the rest shown last frame, where the focus was before each came, and whether
     * the focus was given to it yet (its buttons may not be laid out the frame it shows), and the
     * window shown then that button is in (`within`), kept for when the button goes and is no longer in it.
     * And the picture it is in, if any, and whether the focus was on another screen when it came
     * (`aside`): it is a window of its own screen, and leaves the focus where it is. And the picture
     * the player was in then (`from`).
     */
    open: Map<TBox, { button: TButton | null; visible: boolean; placed: boolean; within: TBox | null; picture: TBox | null; aside: boolean; from: TBox | null }>;
    /** Real time of pictures that ran no step (a fixed step slower than the screen), owed to the repeat. */
    carry: number;
    /**
     * Where the focus was before each of its last moves, the latest last, and whether it was shown
     * there: a window it went into before it was seen gives it back where it was before the first.
     */
    trail: Array<{ button: TButton | null; visible: boolean }>;
    /** Whether the moves of the focus are being told now, and the one asked meanwhile, made after. */
    telling: boolean;
    next: { button: TButton | null; visible: boolean } | null;
    /** Whether the player last used the keys or a pad on the UI, rather than the pointer. */
    keys: boolean;
    /** Whether the UI took one of its actions this frame: a game reading the same keys leaves them. */
    took: boolean;
    /** The direction held, and how long until it moves the focus again. */
    repeat: { direction: TUiDirection | null; wait: number };
    made: number;
    /**
     * A box just made that takes the focus of one that went, once it is laid out (`handFocusOver`):
     * on the same screen (`on`, `null` the game's), and while the player is still there.
     */
    heir: { boxes: readonly TBox[]; name: string | null; visible: boolean; on: TBox | null } | null;
    /**
     * What the game asked the focus for before it had its place on the screen (a scene still being
     * built, a part of a menu just shown): a button, or the first of a group (`first`). Given once it
     * is laid out, unless the player or the game moves the focus before.
     */
    asked: { box: TBox; first: boolean } | null;
};

const focusOf = new WeakMap<TRuntimeStore, TFocus>();

/** Each box's button and group, for writing a scene down without its game at hand. */
const buttonOfBox = new WeakMap<TBox, TButton>();
const scopeOfBox = new WeakMap<TBox, TScope>();

const managerOf = (store: TRuntimeStore): TFocus => {
    let focus = focusOf.get(store);
    if (focus === undefined) {
        focus = {
            store,
            buttons: new Map(),
            scopes: new Map(),
            focused: null,
            picture: null,
            visible: false,
            open: new Map(),
            trail: [],
            telling: false,
            next: null,
            keys: false,
            took: false,
            carry: 0,
            repeat: { direction: null, wait: 0 },
            made: 0,
            heir: null,
            asked: null,
        };
        focusOf.set(store, focus);
    }
    return focus;
};

/** Adds the UI actions the game's map does not name: once, and again if the game set its map anew. */
const ensureActions = (store: TRuntimeStore): void => {
    const { actions } = store.get('input');
    const missing = UI_ACTIONS.filter((action) => !actions.defs.some((have) => have.name === action.name));
    if (missing.length > 0) {
        actions.setMap([...actions.defs, ...missing]);
    }
};

/**
 * Tells each listener, one that throws said and the rest still told: the frame goes on, so a key
 * pressed is not read as pressed again on the next one.
 */
const tell = <T>(listeners: TListeners<T>, value: T): void => {
    for (const listener of [...listeners]) {
        try {
            listener(value);
        } catch (error) {
            console.error('[NacatamalOn] useButton: a listener of a button or a focus scope threw; the others were still told.', error);
        }
    }
};

/** Sends a report of the UI, one whose listener throws said and the frame kept going. */
const report = (box: TBox, name: string, payload: unknown): void => {
    if (box.destroyed) return;
    try {
        sendReport(box, name, payload);
    } catch (error) {
        console.error(`[NacatamalOn] useButton: whoever heard '${name}' from '${box.name}' threw.`, error);
    }
};

const listen = <T>(listeners: TListeners<T>, listener: (value: T) => void): (() => void) => {
    listeners.push(listener);
    return () => {
        const at = listeners.indexOf(listener);
        if (at >= 0) listeners.splice(at, 1);
    };
};

/** Whether a box's scene hears the player now: listening, and not stopped (one whose build failed). */
const hears = (store: TRuntimeStore, box: TBox): boolean => uiListens(store, box) && !isSceneStopped(rootOf(box));

/** Whether a box can be touched and seen now: shown, its scene listening, laid out. */
const usable = (store: TRuntimeStore, box: TBox): boolean => box.ui !== null && box.ui.laid && uiShown(box) && hears(store, box);

/**
 * The windows over the rest that take the pointer and the focus now, the one drawn last of those shown:
 * the screen's, over everything, and each picture's (`createSpriteTexture`), over its own UI only.
 */
type TWindows = { screen: TBox | null; pictures: Map<TBox, TBox> | null };

const windowsNow = (store: TRuntimeStore, focus: TFocus): TWindows => {
    const windows: TWindows = { screen: null, pictures: null };
    for (const { box, options } of focus.scopes.values()) {
        if (options.modal !== true || !uiShown(box) || !hears(store, box)) continue;
        const picture = pictureBoxOf(box);
        const top = topOf(windows, picture);
        if (top !== null && !uiDrawnAfter(store, box, top)) continue;
        if (picture === null) windows.screen = box;
        else (windows.pictures ??= new Map()).set(picture, box);
    }
    return windows;
};

/** The window on top of a picture, or of the screen for `null`. */
const topOf = (windows: TWindows, picture: TBox | null): TBox | null =>
    picture === null ? windows.screen : windows.pictures?.get(picture) ?? null;

/** Whether a window keeps a box from the pointer and the focus: its screen's, or one that screen is under. */
const barred = (windows: TWindows, box: TBox): boolean => {
    if (windows.screen !== null && !uiWithin(box, windows.screen)) return true;
    if (windows.pictures === null) return false;
    for (let picture = pictureBoxOf(box); picture !== null; picture = picture.parent === null ? null : pictureBoxOf(picture.parent)) {
        const window = windows.pictures.get(picture);
        if (window !== undefined && !uiWithin(box, window)) return true;
    }
    return false;
};

/** Whether the focus can come to a button now: one that can be pressed, under the window on top if any. */
const canFocus = (store: TRuntimeStore, button: TButton, windows: TWindows): boolean =>
    button.options.focusable !== false && canTake(store, button, windows);

/**
 * Whether a button can have the focus at all now, the keys passing it over or not: a press of the
 * pointer focuses one that is not `focusable`.
 */
const canTake = (store: TRuntimeStore, button: TButton, windows: TWindows | null): boolean =>
    !button.box.destroyed &&
    button.options.disabled !== true &&
    usable(store, button.box) &&
    (windows === null || !barred(windows, button.box));

/** The innermost group of buttons a box is in, on its own screen, if any. */
const scopeOf = (focus: TFocus, box: TBox): TScope | null => {
    for (let at: TBox | null = box; at !== null; at = at.parent) {
        const scope = focus.scopes.get(at);
        if (scope !== undefined) return scope;
        // What a picture on a model sits in is of another screen.
        if (at.spriteTexture !== null) return null;
    }
    return null;
};

/**
 * A button of the game by its box's name or id, among those the focus can come to: of any screen, or
 * only of the picture `on` (`null`: the game's screen).
 */
const buttonNamed = (store: TRuntimeStore, focus: TFocus, name: string, windows: TWindows, within: TBox | null = null, on?: TBox | null): TButton | null => {
    for (const button of focus.buttons.values()) {
        if (on !== undefined && pictureBoxOf(button.box) !== on) continue;
        if ((button.box.name === name || button.box.id === name) && canFocus(store, button, windows) && (within === null || uiWithin(button.box, within))) return button;
    }
    return null;
};

type TRect = { x: number; y: number; width: number; height: number };

/** The first button of a list: the one at the top, and of those on the left. */
const firstOf = (store: TRuntimeStore, buttons: readonly TButton[]): TButton | null => {
    let best: TButton | null = null;
    let bestRect: TRect | null = null;
    for (const button of buttons) {
        const rect = uiScreenRect(store, button.box);
        if (rect === null) continue;
        if (bestRect === null || rect.y < bestRect.y - 0.5 || (Math.abs(rect.y - bestRect.y) <= 0.5 && rect.x < bestRect.x)) {
            best = button;
            bestRect = rect;
        }
    }
    return best;
};

/** The buttons the focus can come to inside `within` (all of them when `null`). */
const candidates = (store: TRuntimeStore, focus: TFocus, within: TBox | null, windows: TWindows): TButton[] => {
    const out: TButton[] = [];
    for (const button of focus.buttons.values()) {
        if (canFocus(store, button, windows) && (within === null || uiWithin(button.box, within))) out.push(button);
    }
    return out;
};

/** The button in `within`, on the screen `on`, that stands for one called `name` in another like it (`null`: the box itself). */
const buttonLike = (store: TRuntimeStore, focus: TFocus, within: TBox, name: string | null, on: TBox | null): TButton | null => {
    const windows = windowsNow(store, focus);
    const own = focus.buttons.get(within);
    if (name === null && own !== undefined && pictureBoxOf(within) === on && canFocus(store, own, windows)) return own;
    return (name === null ? null : buttonNamed(store, focus, name, windows, within, on))
        ?? firstOf(store, candidates(store, focus, within, windows).filter((button) => pictureBoxOf(button.box) === on));
};

/**
 * Passes the focus on from a button about to go, in `holder`, to the first of `heirs` (other boxes
 * like it) with a button to take it: the same one of it (by its name), or its first. One not laid out
 * yet takes it once it is. Shown or not as it was.
 *
 * @internal
 */
export const handFocusOver = (store: TRuntimeStore, from: TBox, holder: TBox, heirs: readonly TBox[]): void => {
    const focus = focusOf.get(store);
    if (focus === undefined || focus.focused?.box !== from) return;
    const name = from === holder ? null : from.name;
    const { visible } = focus;
    focus.heir = { boxes: heirs, name, visible, on: pictureBoxOf(from) };
    passOn(store, focus, from);
};

/** Whether a box shown, or the first of its UI in it when it has none of its own, is still to be laid out. */
const awaitsLayout = (box: TBox): boolean =>
    box.visible && (box.ui !== null ? !box.ui.laid : box.children.some((child) => child.spriteTexture === null && awaitsLayout(child)));

/**
 * Gives the focus waiting for a box to the first that can take it: the hidden ones and those with no
 * button for it are passed over, and one still to be laid out is waited for. `leaving` holds it still.
 */
const passOn = (store: TRuntimeStore, focus: TFocus, leaving: TBox | null = null): void => {
    const { heir } = focus;
    if (heir === null) return;
    focus.heir = null;
    // Taken by another meanwhile: that one keeps it.
    if (focus.focused !== null && focus.focused.box !== leaving) return;
    // Gone to another screen meanwhile, or the one it was on went: it stays out of it.
    if (focus.picture !== heir.on) return;
    for (const [at, box] of heir.boxes.entries()) {
        if (box.destroyed || !box.visible) continue;
        if (awaitsLayout(box)) {
            focus.heir = { ...heir, boxes: heir.boxes.slice(at) };
            return;
        }
        const button = buttonLike(store, focus, box, heir.name, heir.on);
        if (button === null) continue;
        setFocus(focus, button, heir.visible);
        return;
    }
};

/** Whether a button could have the focus but for its place on the screen, or its scene not hearing the player. */
const isWanted = ({ box, options }: TButton): boolean =>
    !box.destroyed && box.ui !== null && uiShown(box) && !isSceneStopped(rootOf(box)) && options.disabled !== true && options.focusable !== false;

/** Whether a button is still to have its place on the screen. */
const isUnplaced = (button: TButton): boolean => isWanted(button) && !button.box.ui!.laid;

/** Whether a button asked for is waited for still: with no place yet, or in a scene the splash or a transition covers. */
const isOnItsWay = (store: TRuntimeStore, button: TButton): boolean =>
    isWanted(button) && (!button.box.ui!.laid || !uiListens(store, button.box));

/** The buttons of a group on its own screen. */
const buttonsIn = (focus: TFocus, within: TBox): TButton[] =>
    [...focus.buttons.values()].filter((button) => uiWithin(button.box, within) && pictureBoxOf(button.box) === pictureBoxOf(within));

/** The first button of a group: its `defaultFocus`, or the one at the top of those on its own screen. */
const firstInScope = (store: TRuntimeStore, focus: TFocus, scope: TScope): TButton | null => {
    const windows = windowsNow(store, focus);
    const on = pictureBoxOf(scope.box);
    const named = scope.options.defaultFocus;
    const byName = named !== undefined ? buttonNamed(store, focus, named, windows, scope.box, on) : null;
    return byName ?? firstOf(store, candidates(store, focus, scope.box, windows).filter((button) => pictureBoxOf(button.box) === on));
};

/**
 * Gives the focus to what the game asked it for, once it can be had: waited for while it is on its way.
 * Not when the player `acts` on this very frame: what is pressed is what was seen with the focus.
 */
const giveAsked = (store: TRuntimeStore, focus: TFocus, acts: boolean): void => {
    const { asked } = focus;
    if (asked === null) return;
    if (acts) {
        focus.asked = null;
        return;
    }
    const scope = asked.first ? focus.scopes.get(asked.box) : undefined;
    const button = scope !== undefined ? firstInScope(store, focus, scope) : focus.buttons.get(asked.box) ?? null;
    if (button !== null ? isOnItsWay(store, button) : scope !== undefined && buttonsIn(focus, asked.box).some((one) => isOnItsWay(store, one))) return;
    focus.asked = null;
    if (button === null || !canFocus(store, button, windowsNow(store, focus))) return;
    // The window it is in has its button: it does not take the focus to its first one.
    for (const [box, was] of focus.open) if (uiWithin(button.box, box)) was.placed = true;
    setFocus(focus, button, true);
};

/** The button the focus starts on: in `window`, one on top, or the first group shown, or the first of all. */
const defaultButton = (store: TRuntimeStore, focus: TFocus, windows: TWindows, window: TBox | null = windows.screen): TButton | null => {
    const on = window === null ? null : pictureBoxOf(window);
    const scopes = [...focus.scopes.values()].sort((a, b) => a.order - b.order);
    const pick = (scope: TScope | null, within: TBox | null): TButton | null => {
        const named = scope?.options.defaultFocus;
        if (named !== undefined) {
            const found = buttonNamed(store, focus, named, windows, within, on);
            if (found !== null) return found;
        }
        // Never into a picture by itself: a screen on a model takes the keys when the game says
        // (`focusUi`), or when it is pressed.
        return firstOf(store, candidates(store, focus, within, windows).filter((button) => pictureBoxOf(button.box) === on));
    };
    if (window !== null) return pick(focus.scopes.get(window) ?? null, window);
    for (const scope of scopes) {
        if (pictureBoxOf(scope.box) !== null || scope.options.defaultFocus === undefined || !uiShown(scope.box) || !hears(store, scope.box)) continue;
        const found = pick(scope, scope.box);
        if (found !== null) return found;
    }
    return pick(null, null);
};

/** The groups of buttons shown in a picture, in the order they were made. */
const scopesIn = (store: TRuntimeStore, focus: TFocus, picture: TBox): TScope[] =>
    [...focus.scopes.values()].filter((scope) => pictureBoxOf(scope.box) === picture && uiShown(scope.box) && hears(store, scope.box)).sort((a, b) => a.order - b.order);

/**
 * The button the keys start on when none has the focus: of the picture the player is in, whose own went,
 * and otherwise of the game's screen. A picture with no button left and no group to go back from holds
 * the keys no more.
 */
const startButton = (store: TRuntimeStore, focus: TFocus, windows: TWindows): TButton | null => {
    const { picture } = focus;
    if (windows.screen !== null || picture === null) return defaultButton(store, focus, windows);
    if (uiShown(picture) && hears(store, picture)) {
        const window = topOf(windows, picture);
        if (window !== null) return defaultButton(store, focus, windows, window);
        const scopes = scopesIn(store, focus, picture);
        for (const { box, options } of scopes) {
            const named = options.defaultFocus === undefined ? null : buttonNamed(store, focus, options.defaultFocus, windows, box, picture);
            if (named !== null) return named;
        }
        const first = firstOf(store, candidates(store, focus, null, windows).filter((button) => pictureBoxOf(button.box) === picture));
        // With all of them off for a while the player is in it still.
        if (first !== null || scopes.length > 0 || [...focus.buttons.keys()].some((box) => pictureBoxOf(box) === picture)) return first;
    }
    focus.picture = null;
    return defaultButton(store, focus, windows);
};

/**
 * The button the focus goes to from `from`, `direction`: the nearest that way, preferring one
 * straight across from it (in its beam) over one off to a side, and of those in its beam the one
 * that starts where it starts.
 */
const nearest = (store: TRuntimeStore, from: TRect, direction: TUiDirection, buttons: readonly TButton[], self: TButton): TButton | null => {
    const vertical = direction === 'up' || direction === 'down';
    const sign = direction === 'down' || direction === 'right' ? 1 : -1;
    const fromMid = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    let best: TButton | null = null;
    let bestBeam = false;
    let bestScore = Infinity;
    for (const button of buttons) {
        if (button === self) continue;
        const rect = uiScreenRect(store, button.box);
        if (rect === null) continue;
        const mid = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        // That way at all: its middle past the middle of the one the focus is on.
        const ahead = vertical ? (mid.y - fromMid.y) * sign : (mid.x - fromMid.x) * sign;
        if (ahead <= 0.5) continue;
        // How far it is that way, edge to edge, and across, middle to middle.
        const gap = vertical
            ? Math.max(0, sign > 0 ? rect.y - (from.y + from.height) : from.y - (rect.y + rect.height))
            : Math.max(0, sign > 0 ? rect.x - (from.x + from.width) : from.x - (rect.x + rect.width));
        const across = vertical ? Math.abs(mid.x - fromMid.x) : Math.abs(mid.y - fromMid.y);
        const beam = vertical
            ? rect.x < from.x + from.width && rect.x + rect.width > from.x
            : rect.y < from.y + from.height && rect.y + rect.height > from.y;
        // In its beam, the one that starts where it starts is the nearest: down from a wide button
        // onto a row, the first of the row, as one reads; out of it, middle to middle.
        const lead = vertical ? Math.abs(rect.x - from.x) : Math.abs(rect.y - from.y);
        const off = beam ? lead : across;
        const score = 13 * gap * gap + off * off;
        if (best === null || (beam && !bestBeam) || (beam === bestBeam && score < bestScore)) {
            best = button;
            bestBeam = beam;
            bestScore = score;
        }
    }
    return best;
};

/** The button the focus goes round to from `from`, `direction`: the farthest the other way. */
const wrapped = (store: TRuntimeStore, from: TRect, direction: TUiDirection, buttons: readonly TButton[], self: TButton): TButton | null => {
    const vertical = direction === 'up' || direction === 'down';
    const sign = direction === 'down' || direction === 'right' ? 1 : -1;
    const fromMid = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    let best: TButton | null = null;
    let bestBeam = false;
    let bestAt = Infinity;
    let bestAcross = Infinity;
    for (const button of buttons) {
        if (button === self) continue;
        const rect = uiScreenRect(store, button.box);
        if (rect === null) continue;
        const mid = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        const at = (vertical ? mid.y : mid.x) * sign;
        const across = vertical ? Math.abs(mid.x - fromMid.x) : Math.abs(mid.y - fromMid.y);
        const beam = vertical
            ? rect.x < from.x + from.width && rect.x + rect.width > from.x
            : rect.y < from.y + from.height && rect.y + rect.height > from.y;
        if (best === null || (beam && !bestBeam) || (beam === bestBeam && (at < bestAt - 0.5 || (Math.abs(at - bestAt) <= 0.5 && across < bestAcross)))) {
            best = button;
            bestBeam = beam;
            bestAt = at;
            bestAcross = across;
        }
    }
    return best;
};

/**
 * The button up or down a grid (a box with `columns`) from the one the focus is on: in the nearest row
 * that way that has one, the closest to its column, so a last row left half empty is gone into rather
 * than past. `null` when it is in no grid, or the grid has no more rows that way.
 */
const nextInGrid = (store: TRuntimeStore, from: TButton, rect: TRect, direction: TUiDirection, buttons: readonly TButton[]): TButton | null => {
    if (direction !== 'up' && direction !== 'down') return null;
    for (let item = from.box; item.parent !== null && item.spriteTexture === null; item = item.parent) {
        const grid = item.parent;
        const columns = grid.ui === null || item.ui === null ? undefined : uiColumnsOf(grid.ui.style);
        if (columns === undefined) continue;
        // Another button of the same item that way first: two, one over the other, in a shop's card.
        const within = nearest(store, rect, direction, buttons.filter((button) => uiWithin(button.box, item)), from);
        if (within !== null) return within;
        const items = grid.children.filter((child) => child.ui !== null && child.spriteTexture === null && child.visible && child.ui.style.position !== 'absolute');
        const at = items.indexOf(item);
        if (at < 0) continue;
        const step = direction === 'down' ? 1 : -1;
        const middle = rect.x + rect.width / 2;
        const lines = uiGridLines(items, columns, isUiListEmptyBox);
        for (let line = lines.findIndex((each) => each.includes(at)) + step; line >= 0 && line < lines.length; line += step) {
            const inLine = new Set(lines[line]!.map((i) => items[i]!));
            let best: TButton | null = null;
            let bestAcross = Infinity;
            let bestAlong = Infinity;
            for (const button of buttons) {
                let held: TBox | null = button.box;
                while (held !== null && held.parent !== grid) held = held.parent;
                if (held === null || !inLine.has(held)) continue;
                const to = uiScreenRect(store, button.box);
                if (to === null) continue;
                const across = Math.abs(to.x + to.width / 2 - middle);
                const along = Math.abs(to.y - rect.y);
                if (across < bestAcross - 0.5 || (across < bestAcross + 0.5 && along < bestAlong)) {
                    best = button;
                    bestAcross = across;
                    bestAlong = along;
                }
            }
            if (best !== null) return best;
        }
    }
    return null;
};

/** Moves the focus from the button it is on, `direction`. */
const move = (store: TRuntimeStore, focus: TFocus, direction: TUiDirection, windows: TWindows): void => {
    const from = focus.focused;
    if (from === null) return;
    const modal = topOf(windows, pictureBoxOf(from.box));
    const named = from.options[direction];
    if (named !== undefined) {
        // On its own screen alone: a picture on a model is gone into and out of when the game says.
        const found = buttonNamed(store, focus, named, windows, null, pictureBoxOf(from.box));
        if (found !== null) {
            setFocus(focus, found, true);
            return;
        }
    }
    const rect = uiScreenRect(store, from.box);
    if (rect === null) return;
    const scope = scopeOf(focus, from.box);
    const within = scope !== null && (modal === null || uiWithin(scope.box, modal)) ? scope.box : modal;
    // On the screen it is on: the game's, or one picture's (`createSpriteTexture`), each with its own pixels.
    const list = candidates(store, focus, within, windows).filter((button) => pictureBoxOf(button.box) === pictureBoxOf(from.box));
    const next = nextInGrid(store, from, rect, direction, list) ?? nearest(store, rect, direction, list, from) ?? (scope?.options.wrap === true ? wrapped(store, rect, direction, list, from) : null);
    if (next !== null) setFocus(focus, next, true);
};

/** The window shown, other than `except`, that `button` is in: the one drawn over the others when several. */
const windowHolding = (focus: TFocus, button: TButton | null, except: TBox): TBox | null => {
    if (button === null) return null;
    let found: TBox | null = null;
    for (const box of focus.open.keys()) {
        if (box !== except && uiWithin(button.box, box) && (found === null || uiWithin(box, found))) found = box;
    }
    return found;
};

/**
 * Forgets a button that is gone: the focus leaves it, and where the focus was and where a window
 * gives it back no longer name it, so nothing keeps its scene alive.
 */
const forget = (focus: TFocus, button: TButton): void => {
    focus.buttons.delete(button.box);
    if (focus.focused === button) focus.focused = null;
    focus.trail = focus.trail.filter((at) => at.button !== button);
    if (focus.next?.button === button) focus.next = null;
    // A window that would give the focus back to it gives it back where the window it was in would:
    // the lower window may close later, and the upper then still knows where it all began.
    // Read from what was kept when it was saved: a button destroyed is already out of its window.
    for (const entry of focus.open.values()) {
        if (entry.button !== button) continue;
        const was = entry.within !== null ? focus.open.get(entry.within) : undefined;
        entry.button = was?.button ?? null;
        entry.visible = was?.visible ?? false;
        entry.within = was?.within ?? null;
    }
};

/**
 * Gives `button` the focus (or takes it away from all), shown or not, telling who listens. A
 * listener that moves the focus while it is told waits until all are told of this move: everyone
 * hears the moves in the order they happen, each button its focus before its blur.
 */
const setFocus = (focus: TFocus, button: TButton | null, visible: boolean): void => {
    if (focus.telling) {
        focus.next = { button, visible };
        return;
    }
    focus.telling = true;
    try {
        moveFocus(focus, button, visible);
        for (let guard = 0; focus.next !== null && guard < 64; guard++) {
            const next = focus.next;
            focus.next = null;
            // Gone, or unable to take it, since it was asked for: no move.
            if (next.button !== null && (focus.buttons.get(next.button.box) !== next.button || !canTake(focus.store, next.button, windowsNow(focus.store, focus)))) continue;
            moveFocus(focus, next.button, next.visible);
        }
        focus.next = null;
    } finally {
        focus.telling = false;
    }
};

const moveFocus = (focus: TFocus, button: TButton | null, visible: boolean): void => {
    const was = focus.focused;
    const wasVisible = focus.visible;
    focus.visible = button !== null && visible;
    if (was === button) return;
    focus.trail.push({ button: was, visible: wasVisible });
    if (focus.trail.length > TRAIL_LENGTH) focus.trail.shift();
    focus.focused = button;
    if (button !== null) focus.picture = pictureBoxOf(button.box);
    // Whether it could take the focus before the blur listeners ran: one that made it unable to
    // (disabled it, hid it) keeps it from being told.
    const could = button !== null && canTake(focus.store, button, windowsNow(focus.store, focus));
    if (was !== null) {
        was.accepting = false;
        tell(was.blur, undefined);
        report(was.box, 'blur', undefined);
    }
    if (button !== null) {
        // Destroyed by a blur listener, or made unable to take it: it never has the focus.
        const lost = was !== null && could && !canTake(focus.store, button, windowsNow(focus.store, focus));
        if (lost || button.box.destroyed || focus.buttons.get(button.box) !== button) {
            if (focus.focused === button) {
                focus.focused = null;
                focus.visible = false;
            }
            return;
        }
        if (focus.visible) {
            scrollBoxToShow(button.box, SHOW_DURATION);
            // Heard moving only where it is seen moving: a click focuses without a sound.
            playUiSound(focus.store, button.box, 'focus');
        }
        tell(button.focus, undefined);
        report(button.box, 'focus', undefined);
    }
};

/** Presses a button: turns it on or off when it stays pressed, and tells who listens. */
const pressButton = (store: TRuntimeStore, button: TButton, by: TButtonPress['by']): void => {
    playUiSound(store, button.box, 'press');
    if (button.options.toggle === true) {
        button.options.selected = button.options.selected !== true;
    }
    const press: TButtonPress = { by, selected: button.options.selected === true };
    const tellRow = uiRowOf(button.box)?.press(button.box);
    tell(button.press, press);
    report(button.box, 'press', press);
    if (button.options.toggle === true) report(button.box, 'toggle', { selected: press.selected });
    // After its own: the list whose row it is in tells which one it was.
    tellRow?.();
};

/** Whether another button is drawn over `button` where the pointer is, or something else that is not its own. */
const coveredAt = (store: TRuntimeStore, focus: TFocus, button: TButton, info: TPointerInfo): boolean => {
    // What a window over the rest keeps from the pointer covers nothing.
    const windows = windowsNow(store, focus);
    for (const other of focus.buttons.values()) {
        if (other === button || uiWithin(button.box, other.box) || pictureBoxOf(other.box) !== pictureBoxOf(button.box)) continue;
        if (barred(windows, other.box)) continue;
        if (uiPointOn(store, other.box, info) && uiDrawnAfter(store, other.box, button.box)) return true;
    }
    // What is drawn on top there, when it is not the button's own: a window over it.
    const target = info.target;
    if (target !== null) {
        const owner = ownerOfDrawable(target)?.box;
        // One the window keeps from the pointer covers nothing either: it was found under the pointer
        // before a listener of this event made the window.
        if (owner !== undefined && pictureBoxOf(owner) === pictureBoxOf(button.box) && !barred(windows, owner) && !uiWithin(owner, button.box) && uiDrawnAfter(store, owner, button.box)) return true;
    }
    return false;
};

/** Whether the pointer is on `button`, and nothing is over it there. */
const pointerOn = (store: TRuntimeStore, focus: TFocus, button: TButton, info: TPointerInfo): boolean =>
    uiPointOn(store, button.box, info) && !coveredAt(store, focus, button, info);

/** Makes a button hear the pointer: a press on it focuses it, and a release on it presses it. */
const hearPointer = (store: TRuntimeStore, focus: TFocus, button: TButton): void => {
    const pointer = store.get('input').pointer;
    const box = button.box;
    button.offs.push(pointer.cover(box, (info) => focus.buttons.get(box) === button && uiPointOn(store, box, info)));
    button.offs.push(pointer.on('down', box, (info: TPointerInfo) => {
        // The main button presses: the right one opens a menu, the middle one pans.
        if (info.button !== 'main' || focus.buttons.get(box) !== button) return;
        if (button.options.disabled === true) {
            // Heard to be no use, when its theme says how.
            if (pointerOn(store, focus, button, info)) playUiSound(store, box, 'disabled');
            return;
        }
        if (!pointerOn(store, focus, button, info)) return;
        button.pressers.add(info.pointerId);
        // Its own press: nothing under it is clicked by it.
        pointer.claimPress(info.pointerId, box);
        // Focused, but not shown: the pointer shows where it is itself.
        focus.asked = null;
        setFocus(focus, button, false);
    }));
    button.offs.push(pointer.on('move', box, (info: TPointerInfo) => {
        // A press that became the drag of a list it is in is no press of it.
        if (button.pressers.has(info.pointerId) && scrollDragOf(store, info.pointerId)) button.pressers.delete(info.pointerId);
        // The main button let go while another is held (a chord): no press, and none on the other's release.
        if (button.pressers.has(info.pointerId) && info.pointerType === 'mouse' && !pointer.isMouseDown('main')) button.pressers.delete(info.pointerId);
    }));
    button.offs.push(pointer.on('up', box, (info: TPointerInfo) => {
        if (!button.pressers.delete(info.pointerId)) return;
        // A window over the rest came over it while it was held: the press is over.
        if (!pointer.holdsPress(info.pointerId, box)) return;
        // Taken back by the system (a gesture of the browser's): no press.
        if (isCancelledRelease(info) || info.button !== 'main' || button.options.disabled === true || scrollDragOf(store, info.pointerId)) return;
        if (pointerOn(store, focus, button, info)) pressButton(store, button, 'pointer');
    }));
};

/** The colour of a button's focus frame, white when it is none. */
const ringColor = (given: TColorOption | undefined): TColorOption => {
    if (given === undefined) return 0xffffff;
    try {
        getColor(given);
        return given;
    } catch {
        return 0xffffff;
    }
};

const side = (): TShapeRect => ({ type: 'rect', x: 0, y: 0, width: 0, height: 0, visible: false });

/** The box a focus frame is drawn by. */
const FocusRing = (out: { ring: TRing | null }): void => {
    const shapes = createShapes({ shapes: [side(), side(), side(), side()] });
    // Seen, never touched: a click on a button next to it goes through to that button.
    markUnpickable(shapes);
    out.ring = { holder: getActiveBox()!, shapes, sides: shapes.shapes as TShapeRect[] };
};

/** Draws a button's focus frame while it has the focus and it is shown, and hides it otherwise. */
const drawRing = (store: TRuntimeStore, button: TButton, on: boolean): void => {
    const ui = button.box.ui;
    let ring = button.ring;
    if (!on || ui === null || !ui.laid) {
        if (ring !== null && !ring.holder.destroyed) for (const piece of ring.sides) piece.visible = false;
        return;
    }
    if (ring === null || ring.holder.destroyed || ring.holder.parent !== button.box) {
        const out: { ring: TRing | null } = { ring: null };
        withActiveGame(store, () => withActiveBox(store, button.box, () => useSpawn(FocusRing, 'FocusRing')(out)));
        if (out.ring === null) return;
        ring = out.ring;
        // The engine's: never written down with the scene.
        ring.holder.spawned = true;
        button.ring = ring;
    }
    // Last of what the button holds, so drawn over it.
    const children = button.box.children;
    if (children[children.length - 1] !== ring.holder) {
        const at = children.indexOf(ring.holder);
        if (at >= 0) {
            children.splice(at, 1);
            children.push(ring.holder);
        }
    }
    fitRing(button, ring, ui);
};

/** Fits a focus frame to its button as it is laid out now, drawn around it or inside its edge. */
const fitRing = (button: TButton, ring: TRing, ui: NonNullable<TBox['ui']>): void => {
    // Its own options over its theme's look for it.
    const size = Math.max(0, button.options.focusRingSize ?? uiLookNumber(button.box, 'ringSize') ?? 1);
    const fill = button.options.focusRingColor !== undefined ? ringColor(button.options.focusRingColor) : uiLookColor(button.box, 'ringColor') ?? 0xffffff;
    const { width, height } = ui;
    // Around it, or inside its edge when it clips what it holds: drawn outside, it would be cut away.
    const clips = ui.style.overflow === 'clip' || ui.style.overflow === 'scroll';
    const across = Math.min(size, width / 2);
    const down = Math.min(size, height / 2);
    const rects: TRect[] = clips
        ? [
            { x: 0, y: 0, width, height: down },
            { x: 0, y: height - down, width, height: down },
            { x: 0, y: down, width: across, height: Math.max(0, height - down * 2) },
            { x: width - across, y: down, width: across, height: Math.max(0, height - down * 2) },
        ]
        : [
            { x: -size, y: -size, width: width + size * 2, height: size },
            { x: -size, y: height, width: width + size * 2, height: size },
            { x: -size, y: 0, width: size, height },
            { x: width, y: 0, width: size, height },
        ];
    ring.sides.forEach((piece, i) => {
        const at = rects[i]!;
        piece.visible = size > 0;
        piece.x = at.x;
        piece.y = at.y;
        piece.width = at.width;
        piece.height = at.height;
        piece.fill = fill;
    });
};

/**
 * The buttons an editor shows focused (`previewUiState`), and those it just stopped showing so: their
 * frame drawn though nothing has the focus, and hidden again once.
 */
const ringPreviews = new WeakMap<TRuntimeStore, Map<TBox, boolean>>();
/** The boxes whose preview is let go with them: a cleanup each, once. */
const ringCleanups = new WeakSet<TBox>();

/**
 * The buttons of a game shown focused by an editor, for a test.
 *
 * @internal
 */
export const uiRingPreviewsOf = (store: TRuntimeStore): ReadonlyMap<TBox, boolean> | undefined => ringPreviews.get(store);

/**
 * Draws a button's focus frame while an editor shows it focused, also in a scene only shown, where
 * nothing ever has the focus; `false` hides it again. Kept by its game, and let go with it.
 *
 * @internal
 */
export const previewUiRing = (box: TBox, on: boolean): void => {
    const game = gameOfBox(box);
    if (game === undefined) return;
    let shown = ringPreviews.get(game);
    if (shown === undefined) {
        if (!on) return;
        shown = new Map();
        ringPreviews.set(game, shown);
    }
    if (on) {
        // Once a box, however many times it is shown focused and let go.
        if (!ringCleanups.has(box)) {
            ringCleanups.add(box);
            const kept = shown;
            box.cleanups.push(() => kept.delete(box));
        }
        shown.set(box, true);
    } else if (shown.has(box)) {
        shown.set(box, false);
    }
};

/**
 * The focus frames as the focus is now, fitted to their buttons as the layout left them, just before
 * the picture is drawn: a focus moved after the focus's step (from an update) and a button that
 * changed size since are drawn right in the same picture.
 *
 * @internal
 */
export const fitUiRings = (store: TRuntimeStore): void => {
    const focus = focusOf.get(store);
    if (focus === undefined) return;
    for (const button of focus.buttons.values()) {
        if (button.box.destroyed) continue;
        const on = focus.focused === button && focus.visible && button.options.focusRing !== 'none';
        // Nothing to hide on one that never had a frame.
        if (!on && button.ring === null) continue;
        drawRing(store, button, on);
    }
    // After the focus's own: a button shown focused on purpose has its frame whatever has the focus.
    const previewed = ringPreviews.get(store);
    if (previewed === undefined) return;
    for (const [box, shown] of [...previewed]) {
        const button = buttonOfBox.get(box);
        if (box.destroyed || button === undefined) {
            previewed.delete(box);
            continue;
        }
        drawRing(store, button, shown && button.options.focusRing !== 'none');
        if (!shown) previewed.delete(box);
    }
};

/** Whether a box is no longer in the game: destroyed, or of a scene that stopped. */
const isGone = (box: TBox): boolean => box.destroyed || isSceneStopped(rootOf(box));

/**
 * The focus, a frame: windows that came and went, the direction, `ui-accept` and `ui-back`, and
 * the frames drawn. Run every frame, paused or not, after the actions are read: a pause menu is
 * moved through while the game stands still. `unscaled` is the frame as it really was.
 *
 * @internal
 */
export const stepUiFocus = (store: TRuntimeStore, unscaled: number): void => {
    const focus = focusOf.get(store);
    if (focus === undefined) return;
    focus.took = false;
    // The real time owed by pictures that ran no step comes with this one.
    const elapsed = unscaled + focus.carry;
    focus.carry = 0;
    if (focus.buttons.size === 0 && focus.scopes.size === 0) {
        focus.focused = null;
        focus.picture = null;
        focus.open.clear();
        focus.trail = [];
        focus.asked = null;
        return;
    }
    const actions = store.get('input').actions.handle('any');
    // What the player used last: a window that comes shows its focus to one on the keys or a pad.
    if (store.get('input').pointer.justPressed()) focus.keys = false;
    if (UI_ACTIONS.some((action) => actions.justPressed(action.name))) focus.keys = true;

    // Gone or no longer reachable: nothing keeps the focus.
    for (const button of focus.buttons.values()) {
        if (button.box.destroyed) forget(focus, button);
    }
    for (const box of focus.scopes.keys()) {
        if (box.destroyed) focus.scopes.delete(box);
    }

    // A picture that went, or whose scene stopped, is no longer where the player is: nor is it kept alive.
    if (focus.picture !== null && isGone(focus.picture)) focus.picture = null;
    for (const was of focus.open.values()) if (was.from !== null && isGone(was.from)) was.from = null;

    // Windows that came, and those that went: the focus goes into one that comes, and back where it
    // was when it goes.
    const shownNow = new Set<TBox>();
    for (const scope of focus.scopes.values()) {
        if (scope.options.modal === true && uiShown(scope.box) && hears(store, scope.box)) shownNow.add(scope.box);
    }
    // Those that went, the one on top first: two closed together give the focus back where it was
    // before the lower one came.
    const gone = [...focus.open].filter(([box]) => !shownNow.has(box)).sort(([a], [b]) => (uiDrawnAfter(store, a, b) ? -1 : uiDrawnAfter(store, b, a) ? 1 : 0));
    for (const [box, was] of gone) {
        focus.open.delete(box);
        if (!box.destroyed) playUiSound(store, box, 'close');
        // A window still shown that came while the focus was in this one goes back where this one would.
        for (const other of focus.open.values()) {
            if (other.within === box || (other.button !== null && uiWithin(other.button.box, box))) {
                other.button = was.button;
                other.visible = was.visible;
                other.within = was.within;
            }
        }
        const nowhere = focus.focused === null || focus.focused.box.destroyed;
        // With none: of the window still, unless it was a picture's the player is no longer in.
        const inside = nowhere ? !was.aside && (was.picture === null || focus.picture === was.picture) : uiWithin(focus.focused!.box, box);
        // The windows on top now: a listener of a focus given back before may have opened another.
        const windows = windowsNow(store, focus);
        const under = topOf(windows, was.picture) ?? windows.screen;
        if (inside && was.picture !== null && (was.button === null || pictureBoxOf(was.button.box) !== was.picture)) {
            // Gone into from another screen: the focus stays on this one, on what the window was over.
            const visible = focus.focused === null ? was.visible : focus.visible;
            setFocus(focus, firstOf(store, candidates(store, focus, topOf(windows, was.picture), windows).filter((button) => pictureBoxOf(button.box) === was.picture)), visible);
        } else if (inside && was.button !== null && canTake(store, was.button, windows)) {
            setFocus(focus, was.button, was.visible);
        } else if (inside) {
            // Where it was is gone, or under another window still shown: that window's first.
            setFocus(focus, under !== null ? defaultButton(store, focus, windows, under) : null, was.visible);
            if (focus.focused === null && under === null) focus.picture = was.picture ?? was.from;
        }
    }
    for (const box of shownNow) {
        if (focus.open.has(box)) continue;
        playUiSound(store, box, 'open');
        const picture = pictureBoxOf(box);
        // Already inside it (a click on it before this frame's step): it goes back where the focus
        // was before that, and keeps the button clicked.
        const inside = focus.focused !== null && uiWithin(focus.focused.box, box);
        if (inside) {
            // Where it was before it went in: moves inside it since are passed over.
            let back: { button: TButton | null; visible: boolean } = { button: null, visible: false };
            for (let i = focus.trail.length - 1; i >= 0; i--) {
                const at = focus.trail[i]!;
                if (at.button === null || !uiWithin(at.button.box, box)) {
                    back = at;
                    break;
                }
            }
            focus.open.set(box, { button: back.button, visible: back.visible, placed: true, within: windowHolding(focus, back.button, box), picture, aside: false, from: back.button !== null ? pictureBoxOf(back.button.box) : null });
        } else {
            // One in a picture takes the focus only from that picture: a screen on a model never
            // pulls it in by itself.
            const aside = picture !== null && focus.picture !== picture;
            focus.open.set(box, { button: focus.focused, visible: focus.visible, placed: aside, within: windowHolding(focus, focus.focused, box), picture, aside, from: focus.picture });
        }
    }
    // The direction: once when pressed, then again and again while it is held.
    let direction: TUiDirection | null = null;
    for (const way of DIRECTIONS) {
        if (actions.justPressed(`ui-${way}`)) {
            direction = way;
            focus.repeat = { direction: way, wait: REPEAT_DELAY };
        }
    }
    if (direction === null && focus.repeat.direction !== null) {
        if (actions.isDown(`ui-${focus.repeat.direction}`)) {
            focus.repeat.wait -= elapsed;
            if (focus.repeat.wait <= 0) {
                direction = focus.repeat.direction;
                focus.repeat.wait += REPEAT_EVERY;
            }
        } else {
            focus.repeat.direction = null;
        }
    }
    giveAsked(store, focus, direction !== null || UI_ACTIONS.some((action) => actions.justPressed(action.name)));
    // The window on top takes the focus once, as soon as it has a button laid out to take it. The
    // one on top now: a listener of a focus given back above may have opened another.
    const placing = windowsNow(store, focus);
    for (const window of [placing.screen, ...(placing.pictures?.values() ?? [])]) {
        const top = window !== null ? focus.open.get(window) : undefined;
        if (window === null || top === undefined || top.placed) continue;
        // Gone to another screen before the window had a button for it: it stays there, even once
        // the button gone to is no longer one that can have it.
        if (top.picture !== null && (focus.focused !== null ? pictureBoxOf(focus.focused.box) : focus.picture) !== top.picture) continue;
        const windows = windowsNow(store, focus);
        const first = topOf(windows, top.picture) === window ? defaultButton(store, focus, windows, window) : null;
        if (first !== null) {
            top.placed = true;
            setFocus(focus, first, focus.keys);
        }
    }

    // The focus of a box that went, to the one made in its place: unless the player moved it since.
    passOn(store, focus);

    // The focus where it can no longer be: taken away, quietly when shown nowhere. Under the window
    // on top now: a focus listener may have shown another and focused one of its buttons.
    // A button the keys pass over keeps the focus a click gave it.
    if (focus.focused !== null && !canTake(store, focus.focused, windowsNow(store, focus))) {
        setFocus(focus, null, false);
    }

    if (direction !== null) {
        focus.asked = null;
        // The window on top now: a listener of a focus given this frame may have opened another.
        const current = windowsNow(store, focus);
        // Taken by the UI when a button has the focus to move, before anyone is told (a listener may
        // stop the scene it is in): a menu not shown leaves the keys.
        const first = focus.focused === null ? startButton(store, focus, current) : null;
        if (focus.focused !== null || first !== null) focus.took = true;
        if (focus.focused === null) {
            setFocus(focus, first, true);
        } else if (!focus.visible) {
            // Shown where it already is first: the player sees it before moving it.
            focus.visible = true;
            scrollBoxToShow(focus.focused.box, SHOW_DURATION);
        } else if (canTake(store, focus.focused, current)) {
            // A control that takes the direction itself (a slider, a selector) keeps the focus.
            const steer = steerers.get(focus.focused.box);
            if (steer === undefined || !steer(direction)) move(store, focus, direction, current);
        }
        // Taken by the UI only when a button has the focus to move: a menu not shown leaves the keys.
        if (focus.focused !== null) focus.took = true;
    }

    // Accept: presses the button with the focus, on the frame it goes down.
    if (actions.justPressed('ui-accept')) {
        focus.asked = null;
        const button = focus.focused;
        if (button === null) {
            const first = startButton(store, focus, windowsNow(store, focus));
            if (first !== null) focus.took = true;
            setFocus(focus, first, true);
        } else if (!canTake(store, button, windowsNow(store, focus))) {
            // Asked again: a listener of a move this frame disabled it, or opened a window. No press.
            focus.took = true;
        } else {
            // Taken before the press is told: what it does may stop the scene it is in.
            focus.took = true;
            focus.visible = true;
            button.accepting = true;
            pressButton(store, button, 'action');
        }
    }
    if (focus.focused !== null && focus.focused.accepting && !actions.isDown('ui-accept')) {
        focus.focused.accepting = false;
    }

    // Back: told to the window on top, or to the group the focus is in.
    if (actions.justPressed('ui-back')) {
        // The window on top now: an accept this frame may have opened another.
        const windows = windowsNow(store, focus);
        const { picture } = focus;
        const modal = windows.screen ?? (picture !== null ? topOf(windows, picture) : null);
        // In a picture whose button with the focus went, its first group: the way out of it.
        const scope = modal !== null ? focus.scopes.get(modal) ?? null
            : focus.focused !== null ? scopeOf(focus, focus.focused.box)
                : picture !== null && uiShown(picture) ? scopesIn(store, focus, picture)[0] ?? null : null;
        if (scope !== null) {
            focus.took = true;
            tell(scope.back, undefined);
            report(scope.box, 'back', undefined);
        }
    }

    const pointer = store.get('input').pointer;
    // The window on top now: a press or a back this frame may have opened one.
    const above = windowsNow(store, focus);
    for (const button of focus.buttons.values()) {
        if (!usable(store, button.box) || barred(above, button.box)) {
            button.hovered = false;
            button.pressers.clear();
        } else {
            // A press whose pointer no longer holds it (the main button let go in a chord) is none.
            for (const id of [...button.pressers]) {
                const touch = pointer.touches().find((each) => each.pointerId === id);
                if (touch === undefined || (touch.pointerType === 'mouse' && !pointer.isMouseDown('main'))) button.pressers.delete(id);
            }
            // Where the mouse is now, over a button that may have moved under it, or off the game.
            const info = pointer.infoAt(button.box);
            button.hovered = info !== null && info.pointerType === 'mouse' && pointerOn(store, focus, button, info);
        }
        drawRing(store, button, focus.focused === button && focus.visible && button.options.focusRing !== 'none');
    }
};

/**
 * Lets go of the buttons and groups from `root` down, and of their pointer listeners: a scene whose
 * build failed is stopped and never destroyed, and would otherwise keep them for good.
 *
 * @internal
 */
export const dropFocusUnder = (store: TRuntimeStore, root: TBox): void => {
    const focus = focusOf.get(store);
    if (focus === undefined) return;
    for (const [box, button] of [...focus.buttons]) {
        if (!uiWithin(box, root)) continue;
        for (const off of button.offs.splice(0)) off();
        forget(focus, button);
    }
    for (const box of [...focus.scopes.keys()]) {
        if (uiWithin(box, root)) focus.scopes.delete(box);
    }
    for (const box of [...focus.open.keys()]) {
        if (uiWithin(box, root)) focus.open.delete(box);
    }
};

/**
 * Adds the UI actions to the game's map when a game has buttons and its map lacks them: called by the
 * loop before the actions are read, so a map changed mid-frame never drops what this frame read.
 *
 * @internal
 */
export const ensureUiActions = (store: TRuntimeStore): void => {
    const focus = focusOf.get(store);
    if (focus === undefined || (focus.buttons.size === 0 && focus.scopes.size === 0)) return;
    ensureActions(store);
};

/**
 * Owes the focus a picture's real time when it ran no step (a fixed step slower than the screen), so
 * a held direction repeats as fast at any step.
 *
 * @internal
 */
export const carryUiTime = (store: TRuntimeStore, unscaled: number): void => {
    const focus = focusOf.get(store);
    if (focus !== undefined) focus.carry += unscaled;
};

/** Keeps the pointer from what is outside the window on top: set while a game has one. */
const block = (store: TRuntimeStore, focus: TFocus): void => {
    store.get('input').pointer.setBlocker((box) => barred(windowsNow(store, focus), box));
};

/**
 * The boxes whose button a control (a slider, a selector) made for itself: written down as the
 * control, never as a `button` of its own, until one is given to it.
 */
const controlButtons = new WeakSet<TBox>();

/**
 * Whether a box's button is the one its control made, not one given to it.
 *
 * @internal
 */
export const isUiControlButton = (box: TBox): boolean => controlButtons.has(box);

/**
 * Makes a box with `ui` a button for the focus and the pointer.
 *
 * @internal
 */
export const attachButton = (store: TRuntimeStore, box: TBox, options: TButtonOptions, id: string = nanoId(), forControl = false): TButtonHandle => {
    const focus = managerOf(store);
    // A scene shown rather than played (a tool laying it out): kept to write down, never pressed.
    const shownOnly = store.get('world').buildScripts === 'attach';
    const existing = buttonOfBox.get(box);
    if (existing !== undefined) {
        Object.assign(existing.options, options);
        // Given as a button of its own over the one a control made: it is written down as a button now.
        if (!forControl && controlButtons.delete(box)) existing.id = id;
        return existing.handle;
    }
    if (forControl) controlButtons.add(box);
    const kept: TButtonOptions = { ...options };
    const button: TButton = {
        box,
        id,
        options: kept,
        pressers: new Set(),
        accepting: false,
        hovered: false,
        press: [],
        focus: [],
        blur: [],
        ring: null,
        handle: null as unknown as TButtonHandle,
        offs: [],
    };
    button.handle = {
        box,
        options: kept,
        get focused() {
            return focus.focused === button;
        },
        get focusShown() {
            return focus.focused === button && focus.visible;
        },
        get pressed() {
            return button.pressers.size > 0 || button.accepting;
        },
        get hovered() {
            return button.hovered;
        },
        get disabled() {
            return kept.disabled === true;
        },
        set disabled(value: boolean) {
            kept.disabled = value;
        },
        get selected() {
            return kept.selected === true;
        },
        set selected(value: boolean) {
            kept.selected = value;
        },
        focus: () => focusButton(store, box),
        onPress: (listener) => listen(button.press, listener),
        onFocus: (listener) => listen(button.focus, listener as () => void),
        onBlur: (listener) => listen(button.blur, listener as () => void),
    };
    buttonOfBox.set(box, button);
    if (shownOnly) return button.handle;
    focus.buttons.set(box, button);
    box.cleanups.push(() => {
        if (buttonOfBox.get(box) === button) buttonOfBox.delete(box);
        if (focus.buttons.get(box) !== button) return;
        forget(focus, button);
    });
    hearPointer(store, focus, button);
    return button.handle;
};

/**
 * Makes a box a group of buttons the focus keeps to.
 *
 * @internal
 */
export const attachFocusScope = (store: TRuntimeStore, box: TBox, options: TFocusScopeOptions, id: string = nanoId()): TFocusScopeHandle => {
    const focus = managerOf(store);
    const shownOnly = store.get('world').buildScripts === 'attach';
    const existing = scopeOfBox.get(box);
    if (existing !== undefined) {
        Object.assign(existing.options, options);
        return handleOfScope(store, existing);
    }
    const scope: TScope = { box, id, options: { ...options }, back: [], order: focus.made++ };
    scopeOfBox.set(box, scope);
    if (shownOnly) return handleOfScope(store, scope);
    focus.scopes.set(box, scope);
    box.cleanups.push(() => {
        if (scopeOfBox.get(box) === scope) scopeOfBox.delete(box);
        if (focus.scopes.get(box) === scope) focus.scopes.delete(box);
    });
    block(store, focus);
    return handleOfScope(store, scope);
};

const handleOfScope = (store: TRuntimeStore, scope: TScope): TFocusScopeHandle => ({
    box: scope.box,
    options: scope.options,
    focusFirst: () => {
        const focus = managerOf(store);
        const found = firstInScope(store, focus, scope);
        focus.asked = found === null && buttonsIn(focus, scope.box).some(isUnplaced) ? { box: scope.box, first: true } : null;
        if (found !== null) setFocus(focus, found, true);
    },
    onBack: (listener) => listen(scope.back, listener as () => void),
});

/**
 * Gives the focus to the button `box` is, shown as the keyboard and a pad show it. Answers whether it
 * could: not when it is no button, cannot be pressed now, or is outside the window on top. One shown and
 * not laid out yet gets it once it is, and the answer is no meanwhile.
 *
 * @internal
 */
export const focusButton = (store: TRuntimeStore, box: TBox): boolean => {
    const focus = focusOf.get(store);
    const button = focus?.buttons.get(box);
    if (focus === undefined || button === undefined) return false;
    focus.asked = null;
    if (!canFocus(store, button, windowsNow(store, focus))) {
        if (isUnplaced(button)) focus.asked = { box, first: false };
        return false;
    }
    // Asked while a move is told, it waits its turn; otherwise a blur listener may have kept it from coming.
    if (focus.telling) {
        setFocus(focus, button, true);
        return true;
    }
    setFocus(focus, button, true);
    return focus.focused === button;
};

/**
 * Takes the focus away from the button with it, and from one waiting to get it.
 *
 * @internal
 */
export const blurButton = (store: TRuntimeStore): void => {
    const focus = focusOf.get(store);
    if (focus === undefined) return;
    focus.heir = null;
    focus.asked = null;
    focus.picture = null;
    // Nor does a window that goes, or one still to take it, bring it back into a picture.
    for (const was of focus.open.values()) {
        if (was.picture !== null) {
            was.aside = true;
            was.placed = true;
        }
        if (was.button !== null && pictureBoxOf(was.button.box) !== null) {
            was.button = null;
            was.visible = false;
        }
        was.from = null;
    }
    setFocus(focus, null, false);
};

/**
 * The button with the focus now, if any.
 *
 * @internal
 */
export const focusedButtonBox = (store: TRuntimeStore): TBox | null => focusOf.get(store)?.focused?.box ?? null;

/**
 * The picture on a model the player is in (`focusUi`), or `null` for the game's own screen.
 *
 * @internal
 */
export const uiPictureOf = (store: TRuntimeStore): TBox | null => focusOf.get(store)?.picture ?? null;

/**
 * Whether the UI is taking the player's input now (`useUiFocus().takingInput`): a window over the rest is shown, the focus is on
 * a button and shown, or the UI took one of its actions this frame.
 *
 * @internal
 */
export const uiTakesInput = (store: TRuntimeStore): boolean => {
    const focus = focusOf.get(store);
    if (focus === undefined) return false;
    if (focus.took) return true;
    const windows = windowsNow(store, focus);
    // A window of the picture the player is in is over the rest too, whether or not a button has the focus.
    if (windows.screen !== null || (focus.picture !== null && topOf(windows, focus.picture) !== null)) return true;
    return focus.focused !== null && focus.visible && canTake(store, focus.focused, null);
};

/**
 * How a box is a button, for writing a scene down: its component's id and its options as they are
 * now, or `null`.
 *
 * @internal
 */
export const buttonOf = (box: TBox): { id: string; options: TButtonOptions } | null => {
    const button = buttonOfBox.get(box);
    return button === undefined ? null : { id: button.id, options: button.options };
};

/**
 * How a box is a group of buttons, for writing a scene down: its component's id and its options as
 * they are now, or `null`.
 *
 * @internal
 */
export const focusScopeOf = (box: TBox): { id: string; options: TFocusScopeOptions } | null => {
    const scope = scopeOfBox.get(box);
    return scope === undefined ? null : { id: scope.id, options: scope.options };
};

/**
 * The states a box is in as a button, as bits (`UI_HOVER`...): `0` for a box that is no button. Focused
 * only while the focus is shown.
 *
 * @internal
 */
export const uiStatesOf = (store: TRuntimeStore | null, box: TBox): number => {
    const button = buttonOfBox.get(box);
    if (button === undefined) return 0;
    let states = 0;
    if (button.options.selected === true) states |= UI_SELECTED;
    const focus = store === null ? undefined : focusOf.get(store);
    if (focus !== undefined && focus.focused === button && focus.visible) states |= UI_FOCUSED;
    if (button.hovered) states |= UI_HOVER;
    if (button.pressers.size > 0 || button.accepting) states |= UI_PRESSED;
    if (button.options.disabled === true) states |= UI_DISABLED;
    return states;
};

/**
 * Whether a box is a group of buttons (`useFocusScope`), which a theme's `panel` style is for.
 *
 * @internal
 */
export const isFocusScope = (box: TBox): boolean => scopeOfBox.has(box);

/** What a control that takes a direction itself does with it, by its box: `true` when it took it. */
const steerers = new WeakMap<TBox, (direction: TUiDirection) => boolean>();

/**
 * Gives a button a use for the directions while it has the focus (a slider's left and right): the
 * focus moves only when it answers `false`. `null` takes it away.
 *
 * @internal
 */
export const setUiSteer = (box: TBox, steer: ((direction: TUiDirection) => boolean) | null): void => {
    if (steer === null) steerers.delete(box);
    else steerers.set(box, steer);
};
