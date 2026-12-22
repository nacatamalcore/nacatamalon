import { giveKey } from '../language/keyed_texts';
import type { TLanguageValues } from '../language/types/t_language';
import type { TRuntimeStore } from '../store';
import { ownTexts, setText } from '../box/set_text';
import { getColor } from '../color/get_color';
import { playAttachment, soundOf } from '../audio/attachment_players';
import { useTimer } from '../hooks/timer/use_timer';
import { useScene } from '../hooks/scene/use_scene';
import { conditionReadable } from './parse_rules';
import { sendReport } from '../events/reports';
import { getGameStore } from '../game_store/store_registry';
import { findBoxRef } from '../box/find_object';
import { destroy } from '../destroy/destroy';
import type { TBox } from '../box';
import type { TGameObject } from '../hooks/spawn/use_spawn';
import type { TRuleBox, TRuleCompare, TRuleCondition, TRuleStep } from './types/t_rule';

/**
 * Who a condition is read or a step is done for, to say it: a rule, or an arrow of a state machine.
 * `key` tells its problems apart, so each is said once; `where` starts what is said
 * (`[NacatamalOn] rule 'open' on 'Door'`); `trace` is told each step, when someone is watching.
 *
 * @internal
 */
export type TRunFor = {
    key: string;
    where: string;
    /** What is passed by when a step throws: "the rest of this rule", "the rest of its steps". */
    rest: string;
    trace?: (what: 'step' | 'passed' | 'threw', more: { step: number; said?: string }) => void;
};

/** Each problem said once per box and key, not every time it comes. */
const said = new WeakMap<TBox, Set<string>>();

/**
 * Says `message` once for this box and key.
 *
 * @internal
 */
export const sayOnce = (box: TBox, key: string, message: string): void => {
    const known = said.get(box) ?? new Set<string>();
    said.set(box, known);
    if (known.has(key)) return;
    known.add(key);
    console.warn(message);
};

/**
 * A sound by its name on a box, or on one of the boxes inside it, nearest first: a box of sounds,
 * each sound a box of its own, named by its sound or by its own name (its first sound then, so the
 * file it plays can change). What plays it, or `null`.
 */
const soundInside = (box: TBox, name: string): (() => boolean) | null => {
    let level: TBox[] = [box];
    while (level.length > 0) {
        for (const each of level) {
            const own = soundOf(each, name);
            if (own !== null) return () => (own.play(), true);
            const first = each !== box && each.name === name ? each.sounds[0] : undefined;
            if (first !== undefined) return () => playAttachment(first);
        }
        level = level.flatMap((each) => each.children.filter((child) => !child.destroyed));
    }
    return null;
};

/**
 * What came with a report under `key`: its own field (never one it inherits, `constructor`), or,
 * when it came with one plain value (`useReport<number>`), that value as `value`.
 *
 * @internal
 */
export const payloadAt = (payload: unknown, key: string): unknown => {
    if (typeof payload === 'object' && payload !== null) return Object.hasOwn(payload, key) ? (payload as Record<string, unknown>)[key] : undefined;
    return key === 'value' ? payload : undefined;
};

/**
 * Words with `{key}` given what came with a report: `"{by} HITS IT OUT!"` with `{ by: 'NACA' }`. A
 * key it did not bring (or a rule that heard no report, one that starts with the scene) is left as
 * it is written, so the mistake shows.
 */
const fillIn = (words: string, payload: unknown): string =>
    words.replace(/\{(\w+)\}/g, (whole, key: string) => {
        const value = payloadAt(payload, key);
        if (value === undefined || value === null) return whole;
        return typeof value === 'object' ? JSON.stringify(value) : String(value);
    });

/** What came with a report, as what fills the gaps of a text with a key. */
const valuesOf = (payload: unknown): TLanguageValues => {
    const values: TLanguageValues = {};
    const brought = typeof payload === 'object' && payload !== null ? Object.entries(payload) : [['value', payload]] as Array<[string, unknown]>;
    for (const [name, value] of brought) {
        if (typeof value === 'number' || typeof value === 'string') values[name] = value;
        else if (typeof value === 'boolean') values[name] = String(value);
    }
    return values;
};

/**
 * Compares as a person reads it: numbers as numbers, and anything else as text for `==` and `!=`.
 */
const holds = (seen: unknown, is: TRuleCompare, value: string | number | boolean): boolean => {
    if (is === '==' || is === '!=') {
        const same = typeof seen === 'number' && typeof value === 'number' ? seen === value : String(seen) === String(value);
        return is === '==' ? same : !same;
    }
    const a = Number(seen);
    const b = Number(value);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    return is === '<' ? a < b : is === '<=' ? a <= b : is === '>' ? a > b : a >= b;
};

/**
 * What reads the conditions and does the steps of a box's rules, and of the arrows of a state
 * machine made from a file: the same words, done the same way, for both. Made in the body of the
 * box that carries them (it takes the box's timer and scene).
 *
 * @internal
 */
export type TRuleRunner = {
    /** What a condition reads now. */
    seenBy(condition: TRuleCondition, payload: unknown): unknown;
    /** The first condition that does not hold (said once when it cannot be read), or -1 when all do. */
    failing(owner: TRunFor, conditions: readonly TRuleCondition[], payload: unknown): number;
    /**
     * Does `steps` from `at`, a wait handing the rest to the timer; one that throws ends them. While
     * waiting, `alive` says whether to go on (a state left since, for a machine's).
     */
    run(owner: TRunFor, steps: readonly TRuleStep[], from: TBox | null, payload: unknown, alive?: () => boolean, at?: number): void;
};

/**
 * Makes the runner for `self`, in its body.
 *
 * @internal
 */
export const useRuleRunner = (self: TBox, _game: TRuntimeStore): TRuleRunner => {
    const timer = useTimer();
    const scene = useScene();

    /** The box a step means, or why there is none, said once. */
    const boxFor = (owner: TRunFor, ref: TRuleBox, from: TBox | null): TBox | string => {
        const box = ref === '' ? self : ref === '@from' ? from : findBoxRef(self, ref);
        if (box === null || box.destroyed) {
            const why = `there is no box '${ref}' to act on`;
            sayOnce(self, `${owner.key}\u0000box\u0000${ref}`, `${owner.where}: ${why}, so that step is passed by. Name a box of the scene, by its id or its name.`);
            return why;
        }
        return box;
    };

    const seenBy = (condition: TRuleCondition, payload: unknown): unknown => {
        if ('payload' in condition) return payloadAt(payload, condition.payload);
        const store = getGameStore(condition.store);
        return store === null ? undefined : (store.get() as Record<string, unknown>)[condition.field];
    };

    const passes = (owner: TRunFor, condition: TRuleCondition, payload: unknown): boolean => {
        if (!conditionReadable(condition)) {
            sayOnce(self, `${owner.key}\u0000if\u0000${JSON.stringify(condition)}`, `${owner.where}: its condition ${JSON.stringify(condition)} cannot be read, so it never holds. Write it as { store, field, is, value } or { payload, is, value }, is one of == != < <= > >=.`);
            return false;
        }
        if (!('payload' in condition) && getGameStore(condition.store) === null) {
            sayOnce(self, `${owner.key}\u0000if\u0000${condition.store}`, `${owner.where}: its condition reads the store '${condition.store}', which there is not, so it never holds. Make stores/${condition.store}.store.`);
            return false;
        }
        return holds(seenBy(condition, payload), condition.is, condition.value);
    };

    /** Does one step: nothing when it was done, why when it was passed by. */
    const step = (owner: TRunFor, todo: TRuleStep, from: TBox | null, payload: unknown): string | null => {
        switch (todo.do) {
            case 'call': {
                const box = boxFor(owner, todo.box, from);
                if (typeof box === 'string') return box;
                const api = box.scriptApis.get(todo.script) as Record<string, unknown> | undefined;
                const fn = api?.[todo.action];
                if (typeof fn !== 'function') {
                    const why = `'${box.name}' has no '${todo.script}' that can be told to '${todo.action}'`;
                    sayOnce(self, `${owner.key}\u0000call\u0000${box.id}\u0000${todo.script}\u0000${todo.action}`,
                        `${owner.where}: ${why}. Give it that behaviour, or call an action it declares.`);
                    return why;
                }
                (fn as (params: unknown) => unknown).call(api, { ...todo.params });
                return null;
            }
            case 'destroy': {
                const box = boxFor(owner, todo.box, from);
                if (typeof box === 'string') return box;
                destroy(box as TGameObject);
                return null;
            }
            case 'show':
            case 'hide': {
                const box = boxFor(owner, todo.box, from);
                if (typeof box === 'string') return box;
                box.visible = todo.do === 'show';
                return null;
            }
            case 'say': {
                const box = boxFor(owner, todo.box, from);
                if (typeof box === 'string') return box;
                // The texts it is laid out with: not those a behaviour made on it (a waving title's letters).
                const texts = ownTexts(box);
                if (texts.length === 0) {
                    const why = `'${box.name}' has no text to say it with`;
                    sayOnce(self, `${owner.key}\u0000say\u0000${box.id}`, `${owner.where}: ${why}, so that step is passed by. Say it on a box with a text.`);
                    return why;
                }
                const words = fillIn(todo.text, payload);
                if (todo.textKey !== undefined && todo.textKey !== '') {
                    const values = valuesOf(payload);
                    for (const label of texts) giveKey(label, todo.textKey, values, words);
                } else {
                    setText(box, words);
                }
                // The one in front: a shadow comes before it.
                if (todo.color !== undefined) texts[texts.length - 1]!.tint = getColor(todo.color);
                return null;
            }
            case 'sound': {
                const box = boxFor(owner, todo.box, from);
                if (typeof box === 'string') return box;
                const name = fillIn(todo.sound, payload);
                const first = box.sounds[0];
                const play = name === '' ? (first === undefined ? null : () => playAttachment(first)) : soundInside(box, name);
                if (play === null || !play()) {
                    const why = name === '' ? `'${box.name}' carries no sound` : `'${box.name}' carries no sound '${name}'`;
                    sayOnce(self, `${owner.key}\u0000sound\u0000${box.id}\u0000${name}`, `${owner.where}: ${why}, so that step is passed by. Give the box a sound component, or name one it carries.`);
                    return why;
                }
                return null;
            }
            case 'store': {
                const store = getGameStore(todo.store);
                if (store === null) {
                    const why = `there is no store '${todo.store}'`;
                    sayOnce(self, `${owner.key}\u0000store\u0000${todo.store}`, `${owner.where}: ${why}, so that step is passed by. Make stores/${todo.store}.store.`);
                    return why;
                }
                store.set((state) => {
                    const fields = state as Record<string, unknown>;
                    if (todo.add !== undefined) fields[todo.field] = (Number(fields[todo.field]) || 0) + todo.add;
                    else if (todo.set !== undefined) fields[todo.field] = todo.set;
                });
                return null;
            }
            // Empty, a step still being written: nothing to do yet.
            case 'report':
                if (todo.report === '') return 'it tells nothing yet';
                sendReport(self, todo.report, undefined);
                return null;
            case 'scene':
                if (todo.scene === '') return 'it names no scene yet';
                scene.change(todo.scene, todo.props === undefined ? undefined : { props: todo.props });
                return null;
            default: {
                const why = `it does '${String((todo as { do?: unknown }).do)}', which this engine does not know`;
                sayOnce(self, `${owner.key}\u0000do\u0000${String((todo as { do?: unknown }).do)}`, `${owner.where}: ${why}, so that step is passed by.`);
                return why;
            }
        }
    };

    const run = (owner: TRunFor, steps: readonly TRuleStep[], from: TBox | null, payload: unknown, alive: () => boolean = () => true, at = 0): void => {
        if (self.destroyed || !alive()) return;
        for (let i = at; i < steps.length; i++) {
            const todo = steps[i]!;
            if (todo.do === 'wait') {
                owner.trace?.('step', { step: i });
                timer.after(Math.max(0, Number(todo.seconds) || 0), () => run(owner, steps, from, payload, alive, i + 1));
                return;
            }
            let why: string | null;
            try {
                why = step(owner, todo, from, payload);
            } catch (error) {
                // One broken (an action that threw, a scene not there) is its own: the others, and the
                // scene starting, go on.
                console.error(`${owner.where}: step ${i + 1} threw, so ${owner.rest} is passed by. Look at the action it calls, or the scene it goes to.`, error);
                owner.trace?.('threw', { step: i, said: error instanceof Error ? error.message : String(error) });
                return;
            }
            owner.trace?.(why === null ? 'step' : 'passed', { step: i, ...(why === null ? {} : { said: why }) });
        }
    };

    return {
        seenBy,
        failing: (owner, conditions, payload) => conditions.findIndex((condition) => !passes(owner, condition, payload)),
        run,
    };
};
