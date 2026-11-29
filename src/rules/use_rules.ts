import { getActiveBox, getActiveGame } from '../store';
import { outsideSceneBody } from '../utils/outside_scene_body';
import { nanoId } from '../utils';
import { useReady } from '../hooks/scene/use_ready';
import { useUpdate } from '../hooks/loop/use_update';
import { useActions } from '../hooks/input/use_actions';
import { traceRule, tracingRules } from './trace';
import { conditionReadable } from './parse_rules';
import type { TRuleTrace } from './trace';
import { watchReports } from '../events/reports';
import { getGameStore } from '../game_store/store_registry';
import { rootOf } from '../box/root_of';
import { sayOnce, useRuleRunner } from './rule_runner';
import type { TRunFor } from './rule_runner';
import type { TBox } from '../box';
import type { TRule, TRuleBox } from './types/t_rule';

/**
 * The rules each object carries, by attachment, as they were given: what writing a scene down
 * writes back. A map beside the objects, as reports are, so an object stays plain data.
 */
const attached = new WeakMap<TBox, Array<{ id: string; rules: TRule[] }>>();

/**
 * The rules `box` carries, one entry per `useRules`, in the order they were attached.
 *
 * @internal
 */
export const rulesOf = (box: TBox): ReadonlyArray<{ id: string; rules: readonly TRule[] }> => attached.get(box) ?? [];

/**
 * Options of `useRules`.
 *
 * @category Rules
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUseRulesOptions = {
    /**
     * The attachment's identity, kept across saving and opening: what a scene read from a file
     * passes. Left out, it gets a fresh one.
     */
    id?: string;
};

/** How deep rules may set one another off in one go before it is taken for a loop. */
const MOST_NESTED = 32;
let nested = 0;

/**
 * Gives an object rules: when something happens, if these hold, do these (`TRule`). A scene's
 * `rules` component is this, and a game can call it too.
 *
 * Rules run while the game is played and not while a scene is being edited, as behaviours do. They
 * start listening once the scene is ready, so a box placed after this one in the file is there to
 * be found, and they keep listening for as long as the object lives.
 *
 * What a rule waits for it hears from the whole scene, copies made later included, after whoever
 * listens with `onReport` and without taking it from them. What it acts on is found when it acts,
 * so a box that is gone by then is said once and passed by, and the rest of the rule goes on.
 *
 * Rules are their box's: gone with it, a rule still doing its steps stops at its next `wait`, as its
 * box's timers do. Rules that wait for something beyond their box (a coin picked, then a door
 * opened a second later) go on a box that stays: the scene's root, or one of its own.
 *
 * @param rules The rules.
 * @param options Its identity, for a scene read from a file.
 *
 * @example
 * ```ts
 * useRules([{
 *     id: 'open-when-picked',
 *     when: { on: 'report', box: 'Key', report: 'picked' },
 *     do: [{ do: 'call', box: 'Door', script: 'door', action: 'open' }],
 *     once: true,
 * }]);
 * ```
 *
 * @category Rules
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useRules = (rules: readonly TRule[], options: TUseRulesOptions = {}): void => {
    const self = getActiveBox();
    const game = getActiveGame();
    if (self === null || game === null) {
        throw outsideSceneBody('useRules');
    }
    const own = structuredClone([...rules]) as TRule[];
    const list = attached.get(self) ?? [];
    list.push({ id: options.id ?? nanoId(), rules: own });
    attached.set(self, list);

    // A scene shown rather than played keeps its rules and runs none, as with its behaviours.
    if (game.get('world').buildScripts === 'attach') {
        return;
    }

    // The seconds the scene has run, for what is traced. Before the timer, so a step after a wait is
    // traced at the time it runs, not the frame before. One assignment a frame per box with rules.
    let time = 0;
    useUpdate((_delta, now) => {
        time = now;
    });
    const runner = useRuleRunner(self, game);
    const done = new Set<TRule>();
    const where = (rule: TRule): string => `[NacatamalOn] rule '${rule.id}' on '${self.name}'`;
    const trace = (rule: TRule, what: TRuleTrace['what'], more: Partial<TRuleTrace> = {}): void => {
        if (tracingRules()) traceRule({ what, box: self.id, boxName: self.name, rule, time, ...more });
    };
    /** Who the runner works for: this rule, its problems said once, its steps traced. */
    const owners = new Map<TRule, TRunFor>();
    const ownerOf = (rule: TRule): TRunFor => {
        let owner = owners.get(rule);
        if (owner === undefined) {
            owner = { key: rule.id, get where() { return where(rule); }, rest: 'the rest of this rule', trace: (what, more) => trace(rule, what, more) };
            owners.set(rule, owner);
        }
        return owner;
    };

    const fire = (rule: TRule, payload: unknown, from: TBox | null): void => {
        if (self.destroyed) return;
        const sender = from === null ? {} : { from: { id: from.id, name: from.name } };
        if (rule.once === true && done.has(rule)) {
            trace(rule, 'once', sender);
            return;
        }
        const conditions = rule.if ?? [];
        const failing = runner.failing(ownerOf(rule), conditions, payload);
        if (failing >= 0) {
            const held = conditions[failing]!;
            const unread = !conditionReadable(held);
            const missing = !unread && !('payload' in held) && getGameStore(held.store) === null;
            const said = unread ? 'its condition cannot be read' : missing ? `there is no store '${held.store}'` : null;
            trace(rule, 'held', { ...sender, condition: failing, seen: unread ? null : runner.seenBy(held, payload) ?? null, ...(said === null ? {} : { said }) });
            return;
        }
        if (nested >= MOST_NESTED) {
            sayOnce(self, `${rule.id}\u0000loop`, `${where(rule)}: rules set one another off more than ${MOST_NESTED} deep at once, so it stops here. Look for a rule that reports what it listens to.`);
            trace(rule, 'passed', { ...sender, said: `rules set one another off more than ${MOST_NESTED} deep` });
            return;
        }
        done.add(rule);
        trace(rule, 'fired', sender);
        nested++;
        try {
            runner.run(ownerOf(rule), rule.do, from, payload);
        } finally {
            nested--;
        }
    };

    /**
     * Whether a report from `from` is one a rule waiting on `ref` waits for: sent by that box or by
     * anything inside it, as `onReport` on it would hear (a coin whose pickup is on a piece of it).
     */
    const sentBy = (from: TBox, ref: TRuleBox): boolean => {
        for (let box: TBox | null = from; box !== null; box = box.parent) {
            if (ref === '' ? box === self : box.id === ref || box.name === ref) return true;
        }
        return false;
    };
    /** The same for a rule waiting on a tag: sent by a box carrying it, or by anything inside one. */
    const sentByTagged = (from: TBox, tag: string): boolean => {
        if (tag === '') return false;
        for (let box: TBox | null = from; box !== null; box = box.parent) if (box.tags.includes(tag)) return true;
        return false;
    };

    for (const rule of own) trace(rule, 'armed');

    // Listening from now, as the object is built and before anything in the scene is ready, so a
    // report sent by another rule as the scene starts, or from another ready, is heard. On the scene,
    // so whatever is in it is heard, made later or not; let go with this box.
    const heard = own.filter((rule) => rule.when.on === 'report');
    if (heard.length > 0) {
        watchReports(rootOf(self), (name, payload, from) => {
            for (const rule of heard) {
                const when = rule.when as Extract<TRule['when'], { on: 'report' }>;
                if (when.report !== name) continue;
                if ('tag' in when ? sentByTagged(from, when.tag) : sentBy(from, when.box)) fire(rule, payload, from);
            }
        });
    }

    const pressing = own.filter((rule) => rule.when.on === 'action');
    if (pressing.length > 0) {
        const actions = useActions();
        useUpdate(() => {
            for (const rule of pressing) {
                const when = rule.when as Extract<TRule['when'], { on: 'action' }>;
                if (when.action === '') continue;
                if (!actions.has(when.action)) {
                    sayOnce(self, `${rule.id}\u0000action\u0000${when.action}`, `${where(rule)}: it waits for the action '${when.action}', which the game does not have. Add it to the actions of createGame or of the project.`);
                    continue;
                }
                if (when.phase === 'released' ? actions.justReleased(when.action) : actions.justPressed(when.action)) fire(rule, undefined, null);
            }
        });
    }

    for (const rule of own) {
        const when = rule.when;
        if (when.on !== 'click') continue;
        game.get('input').pointer.claimClicks(self, {
            // In its own scene, as a report is heard: another's "Continue" is not this one's.
            matches: (box) => rootOf(box) === rootOf(self) && !rootOf(self).paused
                && ('tag' in when ? when.tag !== '' && box.tags.includes(when.tag)
                    : when.box === '' ? box === self : box.id === when.box || box.name === when.box),
            click: (box) => fire(rule, undefined, box),
        });
    }
    useReady(() => {
        for (const rule of own) {
            if (rule.when.on === 'start') fire(rule, undefined, null);
        }
    });
};
