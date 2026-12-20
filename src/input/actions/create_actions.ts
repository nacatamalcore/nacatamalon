import { deadzoneRadial, deadzoneScalar, GAMEPAD_AXES, GAMEPAD_BUTTONS, gamepadAxisIndex } from '../gamepad';
import { noteFoundByName } from '../../box/named_by_function';
import { momentOf } from '../moment';
import { DEFAULT_ACTION_PRESS, DEFAULT_DEADZONE } from '../../DEFAULTS';
import { bindingKey } from './normalize_action_map';
import { POINTER_BUTTONS } from '../pointer_buttons';
import type { TBox } from '../../box';
import type { TGamepad } from '../gamepad';
import type { TKeyboardSource } from '../types/t_keyboard';
import type { TPointerSource } from '../types/t_pointer';
import type {
    TActionBinding, TActionCaptureOptions, TActionDef, TActionDevice, TActionMap, TActionName,
    TActionOverrides, TActionsHandle,
} from './types/t_action';

/**
 * How many ports `'any'` listens to.
 */
const ANY_DEVICE_PORTS = 4;

/**
 * One action, worked out into what a frame really needs.
 */
type TCompiled = {
    name: TActionName;
    bindings: readonly TActionBinding[];
    deadzone: number;
    press: number;
};

/**
 * One device's readings.
 *
 * The buffers are swapped rather than copied, like the pads', and they are **per device**, which is
 * what keeps two players reading the same action names from eating each other's presses.
 */
type TRow = {
    device: TActionDevice;
    keyboard: boolean;
    /**
     * Whether a finger on an on-screen button counts: only for a handle on every device, since a
     * touch belongs to no pad and is not the keyboard.
     */
    touch: boolean;
    pads: TGamepad[];
    cur: Float32Array;
    prev: Float32Array;
    /**
     * How long each action has been held, in seconds of game time. See `heldFor`. Doubles, as it is
     * a sum: in singles a long charge would drift off the steps it was made of.
     */
    held: Float64Array;
    /**
     * Each pad's sticks as the last sample read them, pad after pad: what an action added since
     * started from, so a stick that only now goes past the press is a press of it.
     */
    axes: Float32Array;
    /** Each pad's buttons as the last sample read them, pad after pad, the same way. */
    buttons: Float32Array;
};

/**
 * Nothing under any finger.
 */
const NO_TOUCH: ReadonlySet<TBox> = new Set();
const NO_ACTIONS: ReadonlySet<TActionName> = new Set();

/**
 * Someone waiting for the player to press anything.
 */
type TCapture = {
    done: (binding: TActionBinding | null) => void;
    sources: Set<'key' | 'button' | 'axis' | 'mouse'>;
    row: TRow;
    cancelKey: string | null;
    threshold: number;
    /**
     * Sticks seen at rest since the wait began: only those can be bound.
     */
    settled: Set<string>;
    offKey: () => void;
};

/**
 * What the action layer needs from the rest of the input.
 *
 * @internal
 */
export type TActionSourceOptions = {
    keyboard: TKeyboardSource;
    /**
     * How a row gets hold of a pad. It has to go through the game's own gamepads and not around
     * them: a port is only asked about once someone holds a handle for it, so a row that read pads
     * by itself would read zeros for ever with nothing in the console to say why.
     */
    gamepad: (index: number) => TGamepad;
    actions?: TActionMap;
    /**
     * The objects a finger is on, and everything they sit in, asked once per sample, for touch
     * bindings. A game with no pointer (a test) has none.
     */
    touch?: () => ReadonlySet<TBox>;
    /**
     * When the first finger of this frame touched, for an action a touch started. See
     * `TPointerSource.pressedAt`.
     */
    touchMoment?: () => number | null;
    /**
     * The mouse's buttons, fingers left out, for mouse bindings. A game with no pointer (a test) has
     * no mouse.
     */
    mouse?: Pick<TPointerSource, 'isMouseDown' | 'mouseJustPressed' | 'mouseJustReleased' | 'mousePressedAt'>;
};

/**
 * The action layer of one game.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TActionSource = {
    /**
     * The handle a scene reads actions through.
     */
    handle(device?: TActionDevice): TActionsHandle;
    /**
     * Works out every row again. Called by the loop, after the pads have been sampled, with the
     * frame's game time, which is what `heldFor` grows by.
     */
    sample(dt?: number): void;
    /**
     * The game's map, as installed.
     */
    readonly defs: readonly TActionDef[];
    /**
     * Replaces the game's map. The player's own bindings survive.
     */
    setMap(actions: TActionMap): void;
    /**
     * What an action listens to now: the player's if they changed it, the game's if not.
     */
    bindingsOf(action: TActionName): readonly TActionBinding[];
    /**
     * What the game itself says.
     */
    defaultsOf(action: TActionName): readonly TActionBinding[];
    /**
     * Puts the player's bindings in. Can arrive before or after the map.
     */
    setOverrides(overrides: TActionOverrides): void;
    /**
     * Replaces one action's bindings in the player's layer. `null` removes their change.
     */
    setOverride(action: TActionName, bindings: TActionBinding[] | null): void;
    /**
     * The player's layer.
     */
    overrides(): TActionOverrides;
    /**
     * Waits for the player to press anything.
     */
    capture(done: (binding: TActionBinding | null) => void, options?: TActionCaptureOptions): () => void;
    /**
     * Holds `action` while a finger is on `box` or on anything inside it, beside whatever the map
     * binds it to. Not a binding: it is the game's own, so no controls screen lists, changes or saves
     * it. Gives back what stops it. See `useTouchAction`.
     */
    touchAction(box: TBox, action: TActionName): () => void;
    /**
     * What the player used last: a key or the mouse, or a pad's button or stick. The keyboard until a
     * pad is used. Nothing is watched until this is first asked.
     */
    deviceInUse(): 'keyboard' | 'gamepad';
    /**
     * A number that changes when what shows a control has to look again: another map, another binding,
     * another device in use.
     */
    controlsRevision(): number;
};

/** How far a stick or a trigger goes before it says the player is on the pad: past any drift at rest. */
const PAD_IN_USE = 0.5;

export const createActions = (options: TActionSourceOptions): TActionSource => {
    const { keyboard, gamepad } = options;
    /**
     * What fingers are on this sample, asked once for every row and binding.
     */
    let touched: ReadonlySet<TBox> = NO_TOUCH;
    /**
     * Whether a finger is on an object of that name, worked out from `touched` the first time a
     * binding by name asks in a sample, then kept until the next.
     */
    let touchedByName: Map<string, TBox> | null = null;
    const touchedNamed = (name: string): boolean => {
        if (touchedByName === null) {
            touchedByName = new Map();
            for (const box of touched) {
                if (!touchedByName.has(box.name)) {
                    touchedByName.set(box.name, box);
                }
            }
        }
        const box = touchedByName.get(name);
        if (box === undefined) {
            return false;
        }
        noteFoundByName(box, name);
        return true;
    };
    /**
     * Whether any action listens to a touch. Without one nothing asks what the fingers are on, which
     * would lay the scene out every frame a finger is down for no one.
     */
    let anyTouch = false;
    /**
     * The objects that say themselves which action a finger on them holds (`useTouchAction`), and
     * which of those actions are held this sample.
     */
    const touchButtons: Array<{ box: TBox; action: TActionName }> = [];
    let touchedActions: ReadonlySet<TActionName> = NO_ACTIONS;

    let defs: TActionDef[] = [...(options.actions ?? [])];
    const overrideMap = new Map<TActionName, TActionBinding[]>();
    const rows = new Map<string, TRow>();

    let plan: TCompiled[] = [];
    let slots = new Map<TActionName, number>();
    let dirty = true;

    const compile = (): void => {
        plan = defs.map((def) => ({
            name: def.name,
            bindings: overrideMap.get(def.name) ?? def.bindings,
            deadzone: def.deadzone ?? DEFAULT_DEADZONE,
            press: def.press ?? DEFAULT_ACTION_PRESS,
        }));
        const was = slots;
        slots = new Map(plan.map((action, i) => [action.name, i]));
        anyTouch = plan.some((action) => action.bindings.some((binding) => binding.type === 'touch'));
        // Each action keeps what it read, by its name, wherever it sits in the new map: one held
        // through a map that grew or moved is not pressed again.
        for (const row of rows.values()) {
            const cur = new Float32Array(plan.length);
            const prev = new Float32Array(plan.length);
            const held = new Float64Array(plan.length);
            for (const [name, at] of slots) {
                const from = was.get(name);
                if (from === undefined || from >= row.cur.length) {
                    // New to a map already read: what holds it now was pressed before it was there,
                    // so it is held and not pressed (a key that opened the first menu does not also
                    // press its first button).
                    let best = 0;
                    for (const binding of plan[at]!.bindings) {
                        // A key that went down this very frame is a press all the same.
                        if (binding.type === 'key' && keyboard.justPressed(binding.key)) continue;
                        if (binding.type === 'button') {
                            // How far it was pulled at the last sample: a trigger that only now
                            // goes past this action's press presses it.
                            const at = GAMEPAD_BUTTONS.indexOf(binding.button);
                            for (let p = 0; p < row.pads.length; p++) best = Math.max(best, row.buttons[p * GAMEPAD_BUTTONS.length + at] ?? 0);
                            continue;
                        }
                        if (binding.type === 'axis') {
                            // Where the stick was at the last sample: pushed only now, it is pushed now.
                            const axis = gamepadAxisIndex[binding.axis];
                            for (let p = 0; p < row.pads.length; p++) {
                                const value = row.axes[p * GAMEPAD_AXES.length + axis] ?? 0;
                                best = Math.max(best, binding.dir > 0 ? Math.max(0, value) : Math.max(0, -value));
                            }
                            continue;
                        }
                        best = Math.max(best, strengthOf(binding, row));
                    }
                    // Before and now alike: read before the next sample too, it is held, not pressed.
                    cur[at] = best;
                    prev[at] = best;
                    continue;
                }
                cur[at] = row.cur[from]!;
                prev[at] = row.prev[from]!;
                held[at] = row.held[from]!;
            }
            row.cur = cur;
            row.prev = prev;
            row.held = held;
        }
        dirty = false;
    };

    /**
     * Rebuilt at the start of a frame's sample, never at the moment of a rebind. Rebinding from
     * inside an update would otherwise split the frame: whoever already read that action saw the old
     * binding and everyone after sees the new one.
     */
    const ensureCompiled = (): void => {
        if (dirty) {
            compile();
        }
    };

    /**
     * How hard one binding is being pressed, 0 to 1, **raw**: no dead zone anywhere. The dead zone
     * is applied once, later, by whoever asked, which is what keeps a diagonal a diagonal.
     */
    const strengthOf = (binding: TActionBinding, row: TRow): number => {
        if (binding.type === 'key') {
            return row.keyboard && keyboard.isDown(binding.key) ? 1 : 0;
        }
        if (binding.type === 'touch') {
            if (!row.touch) {
                return 0;
            }
            return touchedNamed(binding.box) ? 1 : 0;
        }
        if (binding.type === 'mouse') {
            return row.keyboard && options.mouse?.isMouseDown(binding.button) === true ? 1 : 0;
        }
        if (binding.type === 'button') {
            let best = 0;
            // A button's value is already undeadzoned and is analogue on the triggers, so one call
            // covers a digital button and a half pulled trigger alike.
            for (const pad of row.pads) {
                best = Math.max(best, pad.value(binding.button));
            }
            return best;
        }
        let best = 0;
        const axis = gamepadAxisIndex[binding.axis];
        for (const pad of row.pads) {
            const value = pad.rawAxis(axis);
            best = Math.max(best, binding.dir > 0 ? Math.max(0, value) : Math.max(0, -value));
        }
        return best;
    };

    const sampleRow = (row: TRow): void => {
        const retired = row.prev;
        row.prev = row.cur;
        row.cur = retired;
        row.cur.fill(0);

        for (let i = 0; i < plan.length; i++) {
            let best = 0;
            // The strongest source wins. Not the sum: a key gives 1, so key plus trigger would go
            // past 1 and hide the analogue source entirely while the key was held. Not the first
            // that is not zero either: that would depend on the order of a list the editor lets you
            // reorder. The strongest is the same answer whatever the order, and that is a test.
            for (const binding of plan[i].bindings) {
                best = Math.max(best, strengthOf(binding, row));
            }
            if (row.touch && touchedActions.has(plan[i].name)) {
                best = 1;
            }
            row.cur[i] = best;
        }
        for (let p = 0; p < row.pads.length; p++) {
            for (let a = 0; a < GAMEPAD_AXES.length; a++) row.axes[p * GAMEPAD_AXES.length + a] = row.pads[p]!.rawAxis(a);
            for (let b = 0; b < GAMEPAD_BUTTONS.length; b++) row.buttons[p * GAMEPAD_BUTTONS.length + b] = row.pads[p]!.value(GAMEPAD_BUTTONS[b]!);
        }
    };

    /**
     * Moves every action's held time on by a frame: on while it is down, from nothing on the frame
     * it went down, and left as it was on the frame it is let go, so the release can still read how
     * long the press lasted. Back to nothing the frame after.
     */
    const timeHeld = (row: TRow, dt: number): void => {
        for (let i = 0; i < plan.length; i++) {
            const down = row.cur[i] >= plan[i].press;
            const wasDown = row.prev[i] >= plan[i].press;
            if (down) {
                row.held[i] = wasDown ? row.held[i] + dt : 0;
            } else if (!wasDown) {
                row.held[i] = 0;
            }
        }
    };

    const rowFor = (device: TActionDevice): TRow => {
        const key = String(device);
        const existing = rows.get(key);
        if (existing !== undefined) {
            return existing;
        }

        ensureCompiled();
        const pads: TGamepad[] = [];
        if (device === 'any') {
            for (let i = 0; i < ANY_DEVICE_PORTS; i++) {
                pads.push(gamepad(i));
            }
        } else if (typeof device === 'number') {
            pads.push(gamepad(device));
        }

        const row: TRow = {
            device,
            // A keyboard is not a port, so naming a port means pad only, which is exactly what
            // player two wants while player one is on the keys.
            keyboard: device === 'any' || device === 'keyboard',
            touch: device === 'any',
            pads,
            cur: new Float32Array(plan.length),
            prev: new Float32Array(plan.length),
            held: new Float64Array(plan.length),
            axes: new Float32Array(pads.length * GAMEPAD_AXES.length),
            buttons: new Float32Array(pads.length * GAMEPAD_BUTTONS.length),
        };
        rows.set(key, row);
        // Read the moment it exists, and seeded so its first frame reports nothing as just pressed.
        // A row is made when it is first asked for, so one made after this frame's sample would read
        // zeros until the next one: a handle answering "nothing is pressed" while a button is held.
        // Seeding is the same trick a pad uses on the frame it appears, and for the same reason.
        sampleRow(row);
        row.prev.set(row.cur);
        return row;
    };

    /**
     * Whether any of an action's keys or mouse buttons reports an edge this frame. Both come from
     * real events, so a tap or a click that went down and up between two frames is still seen.
     */
    const keyEdge = (action: TCompiled, row: TRow, released: boolean): boolean => {
        if (!row.keyboard) {
            return false;
        }
        for (const binding of action.bindings) {
            if (binding.type === 'key') {
                if (released ? keyboard.justReleased(binding.key) : keyboard.justPressed(binding.key)) {
                    return true;
                }
            } else if (binding.type === 'mouse' && options.mouse !== undefined) {
                if (released ? options.mouse.mouseJustReleased(binding.button) : options.mouse.mouseJustPressed(binding.button)) {
                    return true;
                }
            }
        }
        return false;
    };

    /**
     * The earliest moment any of an action's sources says it went down this frame, or `null` when
     * none says: a stick, or a trigger pulled past the action's `press` without a click.
     */
    const firstMoment = (action: TCompiled, row: TRow): number | null => {
        let first: number | null = null;
        const take = (moment: number | null): void => {
            if (moment !== null && (first === null || moment < first)) {
                first = moment;
            }
        };
        for (const binding of action.bindings) {
            if (binding.type === 'key' && row.keyboard) {
                take(keyboard.pressedAt(binding.key));
            } else if (binding.type === 'button') {
                for (const pad of row.pads) {
                    take(pad.pressedAt(binding.button));
                }
            } else if (binding.type === 'mouse' && row.keyboard) {
                take(options.mouse?.mousePressedAt(binding.button) ?? null);
            } else if (binding.type === 'touch' && row.touch) {
                take(options.touchMoment?.() ?? null);
            }
        }
        if (row.touch && touchedActions.has(action.name)) {
            take(options.touchMoment?.() ?? null);
        }
        return first;
    };

    /**
     * The dead zone a composed reading uses when none is given: the **strictest** of the actions
     * involved. Not their average: "the strictest of the four" is a sentence somebody can hold in
     * their head, and it is a number that really appears in one of the four actions.
     */
    const widestDeadzone = (names: TActionName[]): number => {
        ensureCompiled();
        let widest = 0;
        for (const name of names) {
            const at = slots.get(name);
            if (at !== undefined) {
                widest = Math.max(widest, plan[at].deadzone);
            }
        }
        return widest;
    };

    const buildHandle = (device: TActionDevice): TActionsHandle => {
        const row = rowFor(device);

        const slotOf = (name: TActionName): number => {
            ensureCompiled();
            return slots.get(name) ?? -1;
        };
        const raw = (name: TActionName): number => {
            const at = slotOf(name);
            return at === -1 ? 0 : row.cur[at];
        };

        return {
            device,
            isDown: (name) => {
                const at = slotOf(name);
                return at !== -1 && row.cur[at] >= plan[at].press;
            },
            justPressed: (name) => {
                const at = slotOf(name);
                if (at === -1) {
                    return false;
                }
                const action = plan[at];
                const rose = row.cur[at] >= action.press && row.prev[at] < action.press;
                // A key's edges come from real events and a pad's from comparing two answers, so an
                // action with a key keeps the keyboard's faithfulness and one on the pad alone
                // inherits the pad's limit.
                return rose || keyEdge(action, row, false);
            },
            pressedAt: (name) => {
                const at = slotOf(name);
                if (at === -1) {
                    return null;
                }
                const action = plan[at];
                const rose = row.cur[at] >= action.press && row.prev[at] < action.press;
                if (!rose && !keyEdge(action, row, false)) {
                    return null;
                }
                return firstMoment(action, row) ?? momentOf({});
            },
            justReleased: (name) => {
                const at = slotOf(name);
                if (at === -1) {
                    return false;
                }
                const action = plan[at];
                const fell = row.cur[at] < action.press && row.prev[at] >= action.press;
                return fell || keyEdge(action, row, true);
            },
            heldFor: (name) => {
                const at = slotOf(name);
                return at === -1 ? 0 : row.held[at];
            },
            value: (name) => {
                const at = slotOf(name);
                return at === -1 ? 0 : deadzoneScalar(row.cur[at], plan[at].deadzone);
            },
            rawValue: raw,
            strength: (negative, positive, deadzone) =>
                deadzoneScalar(raw(positive) - raw(negative), deadzone ?? widestDeadzone([negative, positive])),
            direction: (negX, posX, negY, posY, deadzone) => deadzoneRadial(
                raw(posX) - raw(negX),
                raw(posY) - raw(negY),
                deadzone ?? widestDeadzone([negX, posX, negY, posY]),
            ),
            has: (name) => slotOf(name) !== -1,
            get names() {
                ensureCompiled();
                return plan.map((action) => action.name);
            },
        };
    };

    let controls = 0;
    let inUse: 'keyboard' | 'gamepad' = 'keyboard';
    /** The pads watched for what the player uses, or `null` while nobody asks. */
    let watched: readonly TGamepad[] | null = null;
    const use = (device: typeof inUse): void => {
        if (inUse === device) return;
        inUse = device;
        controls++;
    };
    const watchDevice = (): void => {
        if (watched !== null) return;
        watched = rowFor('any').pads;
        // As it arrives, so a key tapped between two frames counts.
        keyboard.onKey(() => use('keyboard'));
    };
    /** Notes the mouse or a pad taken up this frame. */
    const lookAtDevice = (): void => {
        if (watched === null) return;
        for (const button of POINTER_BUTTONS) {
            if (options.mouse?.mouseJustPressed(button) === true) {
                use('keyboard');
                return;
            }
        }
        if (inUse === 'gamepad') return;
        for (const pad of watched) {
            if (GAMEPAD_BUTTONS.some((button) => pad.justPressed(button)) || GAMEPAD_AXES.some((_axis, at) => Math.abs(pad.rawAxis(at)) > PAD_IN_USE)) {
                use('gamepad');
                return;
            }
        }
    };

    const captures = new Set<TCapture>();

    /**
     * Stops waiting without reporting anything. What the returned function does.
     */
    const stop = (capture: TCapture): void => {
        if (!captures.delete(capture)) {
            return;
        }
        capture.offKey();
    };

    const finish = (capture: TCapture, binding: TActionBinding | null): void => {
        if (!captures.has(capture)) {
            return;
        }
        stop(capture);
        capture.done(binding);
    };

    /**
     * Looks for what a waiting capture wants. Runs after the rows are read, so an edge is this frame's.
     */
    const pollCapture = (capture: TCapture): void => {
        if (capture.sources.has('mouse') && capture.row.keyboard && options.mouse !== undefined) {
            for (const button of POINTER_BUTTONS) {
                // Just pressed, like a pad's button: one already held when the wait began is not it.
                if (options.mouse.mouseJustPressed(button)) {
                    finish(capture, { type: 'mouse', button });
                    return;
                }
            }
        }
        if (capture.sources.has('button')) {
            for (const pad of capture.row.pads) {
                for (const button of GAMEPAD_BUTTONS) {
                    // Just pressed **is** the arming rule for buttons, for free: one already held
                    // when the wait began cannot report a press until it is let go first.
                    if (pad.justPressed(button)) {
                        finish(capture, { type: 'button', button });
                        return;
                    }
                }
            }
        }
        if (capture.sources.has('axis')) {
            for (const pad of capture.row.pads) {
                for (const axis of GAMEPAD_AXES) {
                    const value = pad.rawAxis(gamepadAxisIndex[axis]);
                    const id = `${pad.index}:${axis}`;
                    // A stick has no press to arm against, so it has to be seen at rest first.
                    // Otherwise a controller held to one side while the box opens binds itself, and
                    // a worn stick that drifts binds itself at random.
                    if (Math.abs(value) < capture.threshold) {
                        capture.settled.add(id);
                        continue;
                    }
                    if (!capture.settled.has(id)) {
                        continue;
                    }
                    finish(capture, { type: 'axis', axis, dir: value > 0 ? 1 : -1 });
                    return;
                }
            }
        }
    };

    return {
        handle: (device = 'any') => buildHandle(device),
        sample: (dt = 0) => {
            ensureCompiled();
            touched = anyTouch || touchButtons.length > 0 ? options.touch?.() ?? NO_TOUCH : NO_TOUCH;
            touchedByName = null;
            touchedActions = touched.size === 0 ? NO_ACTIONS : new Set(touchButtons.filter((button) => touched.has(button.box)).map((button) => button.action));
            for (const row of rows.values()) {
                sampleRow(row);
                timeHeld(row, dt);
            }
            lookAtDevice();
            for (const capture of [...captures]) {
                pollCapture(capture);
            }
        },
        capture: (done, captureOptions = {}) => {
            const capture: TCapture = {
                done,
                sources: new Set(captureOptions.sources ?? ['key', 'button', 'axis']),
                row: rowFor(captureOptions.device ?? 'any'),
                cancelKey: captureOptions.cancelKey === undefined ? 'Escape' : captureOptions.cancelKey,
                threshold: captureOptions.axisThreshold ?? 0.7,
                settled: new Set(),
                offKey: () => {},
            };

            // The key event itself and not this frame's edges: a key tapped between two frames can
            // still be bound, which is the faithfulness the keyboard already has.
            capture.offKey = keyboard.onKey((key) => {
                if (!captures.has(capture)) {
                    return;
                }
                if (capture.cancelKey !== null && key === capture.cancelKey) {
                    finish(capture, null);
                    return;
                }
                if (capture.sources.has('key')) {
                    finish(capture, { type: 'key', key });
                }
            });

            captures.add(capture);
            // Cancelling is silent: a screen closing half way through is not the player choosing
            // nothing, and reporting there would clear a binding they never touched. The cancel
            // **key** is different, because that is a choice, and it reports nothing chosen.
            return () => stop(capture);
        },
        get defs() { return defs; },
        setMap: (actions) => {
            defs = [...actions];
            dirty = true;
            controls++;
        },
        bindingsOf: (action) => overrideMap.get(action) ?? defs.find((def) => def.name === action)?.bindings ?? [],
        defaultsOf: (action) => defs.find((def) => def.name === action)?.bindings ?? [],
        setOverrides: (next) => {
            overrideMap.clear();
            for (const [name, bindings] of Object.entries(next)) {
                if (Array.isArray(bindings)) {
                    overrideMap.set(name, [...bindings]);
                }
            }
            dirty = true;
            controls++;
        },
        setOverride: (action, bindings) => {
            if (bindings === null) {
                overrideMap.delete(action);
            } else {
                // Repeats dropped on the way in: the strongest source wins, so a repeat does nothing
                // at runtime and would only be clutter on the screen the player is looking at.
                const seen = new Set<string>();
                const unique: TActionBinding[] = [];
                for (const binding of bindings) {
                    const key = bindingKey(binding);
                    if (seen.has(key)) {
                        continue;
                    }
                    seen.add(key);
                    unique.push(binding);
                }
                overrideMap.set(action, unique);
            }
            dirty = true;
            controls++;
        },
        touchAction: (box, action) => {
            const button = { box, action };
            touchButtons.push(button);
            return () => {
                const at = touchButtons.indexOf(button);
                if (at !== -1) {
                    touchButtons.splice(at, 1);
                }
            };
        },
        deviceInUse: () => {
            watchDevice();
            return inUse;
        },
        controlsRevision: () => {
            watchDevice();
            return controls;
        },
        overrides: () => {
            const out: TActionOverrides = {};
            for (const [name, bindings] of overrideMap) {
                out[name] = bindings.map((binding) => ({ ...binding }));
            }
            return out;
        },
    };
};
