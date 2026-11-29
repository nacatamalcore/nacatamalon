import { parseCondition, parseStep, parseWhen } from '../rules/parse_rules';
import type { TRuleStep } from '../rules/types/t_rule';
import { MACHINE_FORMAT, MACHINE_VERSION } from './types/t_machine_doc';
import type { TMachineAnyArrow, TMachineArrow, TMachineChoice, TMachineDoc, TMachineState, TMachineWhen } from './types/t_machine_doc';

const record = (value: unknown): Record<string, unknown> | null =>
    typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

/** What each part of a file may hold: anything else is a misspelling or a newer engine's, and is said. */
const ARROW_KEYS = ['when', 'after', 'if', 'to', 'back', 'do'];
const STATE_KEYS = ['enter', 'exit', 'go'];
const CHOICE_KEYS = ['state', 'weight'];
const FILE_KEYS = ['format', 'version', 'start', 'states', 'any', 'editor'];

/** Says, once per part, the keys it does not know: they are left out, and not written back. */
const unknownKeys = (src: string, where: string, value: Record<string, unknown>, known: readonly string[]): void => {
    const extra = Object.keys(value).filter((key) => !known.includes(key));
    if (extra.length > 0) {
        console.warn(`[NacatamalOn] machine "${src}": ${where} has ${extra.map((key) => `"${key}"`).join(', ')}, which a machine does not know, so it is left out. It knows ${known.map((key) => `"${key}"`).join(', ')}.`);
    }
};

const seconds = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * Every refusal goes through here, so the file always names itself.
 */
const fail = (src: string, message: string): never => {
    throw new Error(`[NacatamalOn] machine "${src}": ${message}`);
};

/**
 * Steps as a file holds them. One this engine does not know (from a newer one) is left out and said,
 * as a rule's is left out: the rest still run.
 */
const parseSteps = (src: string, where: string, raw: unknown): TRuleStep[] | undefined => {
    if (raw === undefined) return undefined;
    if (!Array.isArray(raw)) fail(src, `${where} is not a list of steps.`);
    const steps: TRuleStep[] = [];
    for (const entry of raw as unknown[]) {
        const step = parseStep(entry);
        if (step === null) {
            console.warn(`[NacatamalOn] machine "${src}": ${where} has a step this engine does not know (${JSON.stringify(entry)}), so it is left out.`);
            continue;
        }
        steps.push(step);
    }
    return steps;
};

/**
 * Reads one arrow; `named` says whether a state of the machine is called so.
 */
const parseArrow = (src: string, where: string, raw: unknown, named: (state: string) => boolean, fromAny: boolean): TMachineArrow => {
    const arrow = record(raw);
    if (arrow === null) return fail(src, `${where} is not an arrow: an object with "to" (or "back") and "when" or "after".`);
    if (!fromAny && arrow.except !== undefined) {
        fail(src, `${where} leaves out states ("except"), which only an arrow from any state does: it leaves its own state only.`);
    }
    unknownKeys(src, where, arrow, fromAny ? [...ARROW_KEYS, 'except'] : ARROW_KEYS);
    const kept: TMachineArrow = {};

    if (arrow.when !== undefined && arrow.after !== undefined) {
        fail(src, `${where} waits for something ("when") and for a time ("after"): it can only wait for one. Make it two arrows.`);
    }
    if (arrow.when !== undefined) {
        const when = parseWhen(arrow.when);
        if (when === null) fail(src, `${where} waits for ${JSON.stringify(arrow.when)}, which is not something to wait for: { on: "report", report, box } (box "" for its own), { on: "report", report, tag }, { on: "action", action }, { on: "click", box } or { on: "click", tag }.`);
        if (when!.on === 'start') fail(src, `${where} waits for the scene to start, which a state never sees: use "after": 0.`);
        kept.when = when as TMachineWhen;
    }
    if (arrow.after !== undefined) {
        const after = arrow.after;
        if (seconds(after)) {
            kept.after = after;
        } else if (Array.isArray(after) && after.length === 2 && seconds(after[0]) && seconds(after[1]) && after[0] <= after[1]) {
            kept.after = [after[0], after[1]];
        } else {
            fail(src, `${where} waits ${JSON.stringify(after)}: "after" is seconds, 0 or more, or [min, max] with min not over max.`);
        }
    }
    if (arrow.if !== undefined) {
        if (!Array.isArray(arrow.if)) fail(src, `${where}'s "if" is not a list of conditions.`);
        // A condition it cannot read is kept as written, and never holds, as a rule's.
        const conditions = (arrow.if as unknown[]).map(parseCondition);
        if (conditions.length > 0) kept.if = conditions;
    }

    if (arrow.to !== undefined && arrow.back !== undefined) fail(src, `${where} goes "to" a state and "back": it can only do one.`);
    if (arrow.back !== undefined) {
        if (arrow.back !== true) fail(src, `${where}'s "back" is ${JSON.stringify(arrow.back)}: it is true, or left out.`);
        kept.back = true;
    } else if (typeof arrow.to === 'string') {
        if (!named(arrow.to)) fail(src, `${where} goes to '${arrow.to}', which is not one of its states.`);
        kept.to = arrow.to;
    } else if (Array.isArray(arrow.to)) {
        const choices: TMachineChoice[] = [];
        for (const entry of arrow.to as unknown[]) {
            const choice = record(entry);
            if (choice === null || typeof choice.state !== 'string' || typeof choice.weight !== 'number' || !Number.isFinite(choice.weight) || choice.weight <= 0) {
                return fail(src, `${where} goes to ${JSON.stringify(entry)}: each choice is { "state", "weight" }, the weight over 0.`);
            }
            unknownKeys(src, `${where}'s choice of '${choice.state}'`, choice, CHOICE_KEYS);
            if (!named(choice.state)) fail(src, `${where} goes to '${choice.state}', which is not one of its states.`);
            choices.push({ state: choice.state, weight: choice.weight });
        }
        if (choices.length === 0) fail(src, `${where} goes to none of its states: give "to" at least one.`);
        kept.to = choices;
    } else {
        fail(src, `${where} goes nowhere: give it "to" (a state, or a list of { state, weight }) or "back": true.`);
    }

    const steps = parseSteps(src, `${where}'s "do"`, arrow.do);
    if (steps !== undefined && steps.length > 0) kept.do = steps;
    return kept;
};

/**
 * Reads a `.machine` file: its states, the arrows between them and the steps on the way.
 *
 * It refuses what it could not run, saying what and where: another format, a machine with no states,
 * a start or an arrow that names a state it does not have, an arrow that waits for two things or goes
 * nowhere. A step this engine does not know (one a newer engine wrote) is left out and said, and a
 * condition it cannot read is kept as written and never holds, as with rules.
 *
 * @param raw - The file, as `JSON.parse` gives it.
 * @param src - Where it came from, to name it in what is said.
 * @returns The machine.
 *
 * @example
 * ```ts
 * import { parseMachineDoc } from 'nacatamalon/files';
 *
 * const lamp = parseMachineDoc({
 *     format: 'nacatamalon-machine', version: 1, start: 'off',
 *     states: { off: { go: [{ after: 1, to: 'on' }] }, on: { go: [{ after: 1, to: 'off' }] } },
 * }, 'machines/lamp.machine');
 * ```
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const parseMachineDoc = (raw: unknown, src: string): TMachineDoc => {
    const file = record(raw);
    if (file === null) return fail(src, 'it is not an object.');
    if (file.format !== MACHINE_FORMAT) {
        fail(src, `it does not say it is a state machine: "format" has to be "${MACHINE_FORMAT}", and it is ${JSON.stringify(file.format)}.`);
    }
    unknownKeys(src, 'the file', file, FILE_KEYS);
    if (file.version !== undefined && !(typeof file.version === 'number' && Number.isInteger(file.version) && file.version >= 1)) {
        fail(src, `its "version" is ${JSON.stringify(file.version)}: it is a whole number, 1 or more, or left out.`);
    }
    const version = typeof file.version === 'number' ? file.version : MACHINE_VERSION;
    if (version > MACHINE_VERSION) {
        console.warn(`[NacatamalOn] machine "${src}": it is version ${version}, newer than this engine reads (${MACHINE_VERSION}). What it can read runs.`);
    }

    const rawStates = record(file.states);
    if (rawStates === null || Object.keys(rawStates).length === 0) {
        return fail(src, 'it has no states: "states" is an object with at least the one it starts in.');
    }
    const names = Object.keys(rawStates);
    const named = (state: string): boolean => names.includes(state);
    for (const name of names) {
        if (name === '') fail(src, 'a state has no name.');
        // Kept as a plain object's key, which this one is not: it would be lost on the way.
        if (name === '__proto__') fail(src, 'a state is called "__proto__", which a state cannot be called. Give it another name.');
        // `@` is kept for what a tool shows beside the states ("from any state"), never one of them.
        if (name.startsWith('@')) fail(src, `a state is called "${name}": a state's name does not start with "@". Give it another name.`);
    }
    if (typeof file.start !== 'string' || !named(file.start)) {
        fail(src, `it starts in ${JSON.stringify(file.start)}, which is not one of its states: ${names.map((n) => `'${n}'`).join(', ')}.`);
    }

    const states: Record<string, TMachineState> = {};
    for (const name of names) {
        const state = record(rawStates[name]);
        if (state === null) return fail(src, `the state '${name}' is not an object.`);
        unknownKeys(src, `the state '${name}'`, state, STATE_KEYS);
        const kept: TMachineState = {};
        const enter = parseSteps(src, `the state '${name}'s "enter"`, state.enter);
        if (enter !== undefined && enter.length > 0) kept.enter = enter;
        const exit = parseSteps(src, `the state '${name}'s "exit"`, state.exit);
        if (exit !== undefined && exit.length > 0) kept.exit = exit;
        if (state.go !== undefined) {
            if (!Array.isArray(state.go)) fail(src, `the state '${name}'s "go" is not a list of arrows.`);
            const arrows = (state.go as unknown[]).map((arrow, i) => parseArrow(src, `the state '${name}'s arrow ${i + 1}`, arrow, named, false));
            if (arrows.length > 0) kept.go = arrows;
        }
        states[name] = kept;
    }

    const doc: TMachineDoc = { start: file.start as string, states };
    if (file.any !== undefined) {
        if (!Array.isArray(file.any)) fail(src, '"any" is not a list of arrows.');
        const any = (file.any as unknown[]).map((raw, i): TMachineAnyArrow => {
            const where = `the arrow ${i + 1} from any state`;
            const arrow = parseArrow(src, where, raw, named, true);
            const except = record(raw)?.except;
            if (except === undefined) return arrow;
            if (!Array.isArray(except) || except.some((state) => typeof state !== 'string')) fail(src, `${where}'s "except" is not a list of states.`);
            for (const state of except as string[]) {
                if (!named(state)) fail(src, `${where} leaves out '${state}', which is not one of its states.`);
            }
            const left = [...new Set(except as string[])];
            return left.length > 0 ? { ...arrow, except: left } : arrow;
        });
        if (any.length > 0) doc.any = any;
    }
    if (file.editor !== undefined) {
        const editor = record(file.editor);
        if (editor === null) fail(src, `its "editor" is ${JSON.stringify(file.editor)}: it is an object, for the tool that drew it, or left out.`);
        doc.editor = structuredClone(editor!);
    }
    return doc;
};
