import { getActiveGame } from '../../store';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import { watchReports } from '../../events/reports';
import { rootOf } from '../../box/root_of';
import { useActions } from '../input/use_actions';
import { sayOnce, useRuleRunner } from '../../rules/rule_runner';
import type { TRunFor } from '../../rules/rule_runner';
import type { TBox } from '../../box/types/t_box';
import type { TMachineFile } from '../../loaders/machine/types/t_machine_file';
import type { TMachineAnyArrow, TMachineArrow, TMachineDoc, TMachineWhen } from '../../machine/types/t_machine_doc';
import type { TStateDef, TStateMachine } from './use_state_machine';

/**
 * What a machine made from a file hands the machine itself (`useStateMachine`): the states it fills
 * in when the file comes, and what it does around each frame.
 *
 * @internal
 */
export type TLateMachine = {
    /** Filled in when the file comes, by name: the file's steps around the code's own. */
    states: Record<string, TStateDef>;
    /** The file's states, in its order, once it has come. */
    names: string[];
    /** Whether its states are there. */
    built(): boolean;
    /** Asked each frame until it starts: fills the states once the file is here, and says where it starts. */
    ready(): string | null;
    /** The machine, once made, to send where its arrows say. */
    attach(machine: TStateMachine<string>): void;
    /** After each frame of the machine: the arrows that wait for the player's actions. */
    afterStep(): void;
    /**
     * Before each frame once it has started: a new document for its file (saved while the game
     * runs) is taken, its states and arrows made again. The state it is in stays, with its time,
     * when the new file has it: `null`. Else the answer is where it goes, the new file's start, and
     * how to leave the state that is gone (its way out, the old one's), for the machine to do in its
     * own change.
     */
    refresh(current: string): { to: string; leave: () => void } | null;
    /**
     * Runs `fn` with what the arrows hear held until `drain`: a way out run outside an arrow.
     */
    quietly(fn: () => void): void;
    /** What was heard while held, taken now from where the machine is. */
    drain(): void;
};

/** How many things heard while an arrow's steps ran are taken one after another before it stops. */
const MOST_HELD = 32;

/** Whether a report from `from` is one an arrow waiting on `ref` hears: from that box or anything inside it. */
const sentBy = (self: TBox, from: TBox, ref: string): boolean => {
    for (let box: TBox | null = from; box !== null; box = box.parent) {
        if (ref === '' ? box === self : box.id === ref || box.name === ref) return true;
    }
    return false;
};

/** The same for a tag: from a box carrying it, or anything inside one. */
const sentByTagged = (from: TBox, tag: string): boolean => {
    if (tag === '') return false;
    for (let box: TBox | null = from; box !== null; box = box.parent) if (box.tags.includes(tag)) return true;
    return false;
};

/**
 * The arrows of a machine made from a file, run on `self`: made in its body, as every hook is,
 * listening from then on and doing nothing until the file has come.
 *
 * @internal
 */
export const useFileMachine = (self: TBox, file: TMachineFile, code: Record<string, TStateDef>, name: string): TLateMachine => {
    const game = getActiveGame();
    if (game === null) {
        throw outsideSceneBody('useStateMachine');
    }
    const runner = useRuleRunner(self, game);
    const actions = useActions();
    const random = game.get('random').rng;

    const states: Record<string, TStateDef> = {};
    const names: string[] = [];
    let doc: TMachineDoc | null = null;
    let machine: TStateMachine<string> | null = null;
    // Each time a state is entered, its own count: steps still waiting from an earlier visit stop.
    let visit = 0;
    // The seconds each arrow with `after` waits, drawn as its state is entered.
    let waits = new Map<TMachineArrow, number>();
    // The last state it was in that is not the one it is in: where `back` goes, even after a restart.
    let before: string | null = null;
    // While an arrow's steps run, what they set off (a report it hears itself) waits its turn, so
    // the arrow ends its change first and what came after is taken after it, from where it went.
    let taking = 0;
    let draining = false;
    const held: Array<() => void> = [];
    const said = name === '' ? `machine '${file.src}'` : `machine '${name}'`;

    /** Who the runner works for, by the arrow or the state's steps. */
    const owners = new Map<object, TRunFor>();
    const ownerOf = (key: object, label: string): TRunFor => {
        let owner = owners.get(key);
        if (owner === undefined) {
            owner = { key: `${file.src}\u0000${label}`, get where() { return `[NacatamalOn] ${said} on '${self.name}', ${label}`; }, rest: 'the rest of its steps' };
            owners.set(key, owner);
        }
        return owner;
    };

    /** The arrows that leave `state` now: its own, then those from any state that do not leave it out. */
    const arrowsFrom = (state: string): Array<{ arrow: TMachineArrow; any: boolean; label: string }> => {
        if (doc === null) return [];
        const own = (doc.states[state]?.go ?? []).map((arrow, i) => ({ arrow, any: false, label: `state '${state}', arrow ${i + 1}` }));
        const any = (doc.any ?? [])
            .filter((arrow: TMachineAnyArrow) => !(arrow.except ?? []).includes(state))
            .map((arrow, i) => ({ arrow, any: true, label: `arrow ${i + 1} from any state` }));
        return [...own, ...any];
    };

    /** Where an arrow goes: its state, one drawn by the weights, or the one before. `null` when nowhere. */
    const targetOf = (arrow: TMachineArrow): string | null => {
        if (arrow.back === true) return before;
        if (typeof arrow.to === 'string') return arrow.to;
        const choices = arrow.to ?? [];
        const total = choices.reduce((sum, choice) => sum + choice.weight, 0);
        let left = random.rand(total);
        for (const choice of choices) {
            left -= choice.weight;
            if (left < 0) return choice.state;
        }
        return choices[choices.length - 1]?.state ?? null;
    };

    /** Takes an arrow if what it asks holds: its steps, then the change. Whether it was taken. */
    const take = (arrow: TMachineArrow, any: boolean, label: string, payload: unknown, from: TBox | null): boolean => {
        if (machine === null) return false;
        const owner = ownerOf(arrow, label);
        if (runner.failing(owner, arrow.if ?? [], payload) >= 0) return false;
        const to = targetOf(arrow);
        // From any state to the one it is in: there is nowhere to go. Back with nothing before: the same.
        if (to === null || (any && to === machine.state)) return false;
        const at = visit;
        if (arrow.do !== undefined) {
            taking += 1;
            try {
                runner.run(owner, arrow.do, from, payload, () => !self.destroyed);
            } finally {
                taking -= 1;
            }
        }
        // A step sent it elsewhere (an action that changed its state): it stays there. Else an arrow
        // of a state to itself is that state again.
        if (visit === at && !self.destroyed) machine.go(to, { restart: !any && to === machine.state });
        if (taking === 0 && !draining) takeHeld();
        return true;
    };

    /** What was heard while arrows' steps ran, in the order it came, each from where it is then. */
    const takeHeld = (): void => {
        draining = true;
        try {
            let taken = 0;
            while (held.length > 0) {
                if (++taken > MOST_HELD) {
                    held.length = 0;
                    sayOnce(self, `${file.src}\u0000loop`, `[NacatamalOn] ${said} on '${self.name}': its arrows set one another off more than ${MOST_HELD} times at once, so it stops here. Look for an arrow whose steps report what it waits for.`);
                    break;
                }
                held.shift()!();
            }
        } finally {
            draining = false;
        }
    };

    /** Something happened: the first arrow of the state it is in that waits for it, and holds, is taken. */
    const heard = (matches: (when: TMachineWhen) => boolean, payload: unknown, from: TBox | null): void => {
        if (taking > 0) {
            held.push(() => heard(matches, payload, from));
            return;
        }
        if (machine === null || doc === null || !machine.active || machine.state === '') return;
        for (const { arrow, any, label } of arrowsFrom(machine.state)) {
            if (arrow.when !== undefined && matches(arrow.when) && take(arrow, any, label, payload, from)) return;
        }
    };

    // Listening from now, as rules do, so a report sent as the scene starts is heard; for as long as
    // the box lives.
    watchReports(rootOf(self), (report, payload, from) => {
        heard((when) => when.on === 'report' && when.report === report
            && ('tag' in when ? sentByTagged(from, when.tag) : sentBy(self, from, when.box)), payload, from);
    });

    /** The arrows that wait for time, or for nothing, after the state's own frame. */
    const lookEveryFrame = (state: string): void => {
        if (machine === null) return;
        const at = visit;
        for (const { arrow, any, label } of arrowsFrom(state)) {
            if (arrow.when !== undefined) continue;
            const wait = waits.get(arrow);
            if (wait !== undefined && machine.time < wait) continue;
            if (take(arrow, any, label, undefined, null)) return;
            // Taking one may have sent it elsewhere even when it said no (a step that went): stop then.
            if (visit !== at || machine.state !== state) return;
        }
    };

    /** Each arrow's time in `state`, drawn now: the same visit waits the same. */
    const drawWaits = (state: string): void => {
        waits = new Map();
        for (const { arrow } of arrowsFrom(state)) {
            if (arrow.after === undefined) continue;
            waits.set(arrow, typeof arrow.after === 'number' ? arrow.after : random.rand(arrow.after[0], arrow.after[1]));
        }
    };

    let clicksClaimed = false;

    /** The file's state, around what the code does in it. Made again, in place, for a new file. */
    const build = (from: TMachineDoc): void => {
        doc = from;
        names.length = 0;
        for (const state of Object.keys(states)) delete states[state];
        for (const state of Object.keys(from.states)) {
            names.push(state);
            const own = from.states[state]!;
            const hooks = Object.hasOwn(code, state) ? code[state] : undefined;
            states[state] = {
                onEnter: () => {
                    const came = machine?.previous ?? null;
                    if (came !== null && came !== state && doc !== null && Object.hasOwn(doc.states, came)) before = came;
                    visit += 1;
                    const at = visit;
                    drawWaits(state);
                    if (own.enter !== undefined) {
                        runner.run(ownerOf(own.enter, `state '${state}', on the way in`), own.enter, null, undefined, () => visit === at && machine?.state === state);
                    }
                    hooks?.onEnter?.();
                },
                onUpdate: (delta) => {
                    const at = visit;
                    hooks?.onUpdate?.(delta);
                    // The code sent it elsewhere this frame: the arrows of the state it left are not looked at.
                    if (visit !== at || machine?.state !== state) return;
                    lookEveryFrame(state);
                },
                onExit: () => {
                    hooks?.onExit?.();
                    if (own.exit !== undefined) {
                        runner.run(ownerOf(own.exit, `state '${state}', on the way out`), own.exit, null, undefined, () => !self.destroyed);
                    }
                },
            };
        }
        // The code may give more states than a file has: one behaviour can run several files (a pig
        // that walks about, one that only eats). None of them in it is a wrong file, or a misspelling.
        const given = Object.keys(code);
        if (given.length > 0 && !given.some((state) => Object.hasOwn(from.states, state))) {
            sayOnce(self, `${file.src}\u0000code`, `[NacatamalOn] ${said} on '${self.name}': the code gives ${given.map((n) => `'${n}'`).join(', ')} what to do, but the file has none of them, so none is done. Its states are ${names.map((n) => `'${n}'`).join(', ')}.`);
        }
        // Clicks only when an arrow waits for one: a claim on a box covers what is under it.
        const clicks = [...Object.values(from.states).flatMap((state) => state.go ?? []), ...(from.any ?? [])]
            .some((arrow) => arrow.when?.on === 'click');
        if (clicks && !clicksClaimed) {
            clicksClaimed = true;
            const matching = (box: TBox) => (when: TMachineWhen): boolean => when.on === 'click'
                && ('tag' in when ? when.tag !== '' && box.tags.includes(when.tag)
                    : when.box === '' ? box === self : box.id === when.box || box.name === when.box);
            game.get('input').pointer.claimClicks(self, {
                // In its own scene, as a report is heard; and only what an arrow of the state it is in waits for.
                matches: (box) => rootOf(box) === rootOf(self) && !rootOf(self).paused && machine !== null && machine.active
                    && arrowsFrom(machine.state).some(({ arrow }) => arrow.when !== undefined && matching(box)(arrow.when)),
                click: (box) => heard(matching(box), undefined, box),
            });
        }
    };

    return {
        states,
        names,
        built: () => doc !== null,
        ready: () => {
            if (doc === null) {
                if (file.status !== 'ready' || file.doc === null) return null;
                build(file.doc);
            }
            return doc!.start;
        },
        refresh: (current) => {
            const next = file.doc;
            if (doc === null || next === null || next === doc) return null;
            const stays = Object.hasOwn(next.states, current);
            // Its way out as the old file had it, for the machine to run in its change.
            const old = states[current];
            build(next);
            // `back` to a state the new file has not got would go nowhere.
            if (before !== null && !Object.hasOwn(next.states, before)) before = null;
            if (!stays) return { to: next.start, leave: () => old?.onExit?.() };
            // The arrows of the state it is in are new: their times drawn again, against the time it
            // has been there.
            visit += 1;
            drawWaits(current);
            return null;
        },
        quietly: (fn) => {
            taking += 1;
            try {
                fn();
            } finally {
                taking -= 1;
            }
        },
        drain: () => {
            if (taking === 0 && !draining) takeHeld();
        },
        attach: (made) => {
            machine = made;
        },
        afterStep: () => {
            if (machine === null || !machine.active || machine.state === '') return;
            heard((when) => {
                if (when.on !== 'action' || when.action === '') return false;
                if (!actions.has(when.action)) {
                    sayOnce(self, `${file.src}\u0000action\u0000${when.action}`, `[NacatamalOn] ${said} on '${self.name}': an arrow waits for the action '${when.action}', which the game does not have. Add it to the actions of createGame or of the project.`);
                    return false;
                }
                return when.phase === 'released' ? actions.justReleased(when.action) : actions.justPressed(when.action);
            }, undefined, null);
        },
    };
};
