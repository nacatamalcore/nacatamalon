import type { TRuleCondition, TRuleStep, TRuleWhen } from '../../rules/types/t_rule';

/**
 * What an arrow of a `.machine` waits for: what a rule waits for, but the scene starting, which is
 * what `start` is. A box left empty (`box: ''`) is the one the machine is on, or anything inside it.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineWhen = Exclude<TRuleWhen, { on: 'start' }>;

/**
 * One of the states an arrow can lead to at random, and how likely it is against the others: two
 * with weights 2 and 3 are taken two times in five and three in five.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineChoice = {
    state: string;
    weight: number;
};

/**
 * An arrow from one state to another: when it is taken, if what holds, where to, and what is done
 * on the way.
 *
 * It waits for something (`when`), or for a time in the state (`after`), or, with neither, is
 * looked at every frame, which with an `if` is "as soon as the store says so". It goes `to` a state,
 * or to one of several at random, or `back` to the one before.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineArrow = {
    /**
     * What it waits for: a report, an action of the player, a click. Not with `after`.
     */
    when?: TMachineWhen;
    /**
     * Seconds in the state before it is taken: a number, or `[min, max]` for a time drawn each time
     * the state is entered, from the game's random numbers (a playtest's seed repeats it). Not with
     * `when`.
     */
    after?: number | readonly [number, number];
    /**
     * What must hold for it to be taken, as a rule's `if`. When it does not, the next arrow is looked
     * at; one with `after` whose time has come, or with neither, is looked at again every frame.
     */
    if?: TRuleCondition[];
    /**
     * Where it goes: a state, or one of several at random by their weights. Not with `back`.
     */
    to?: string | TMachineChoice[];
    /**
     * Back to the state it was in before this one. Not with `to`.
     */
    back?: true;
    /**
     * Steps done when it is taken, before the state is left: what a rule's `do` does.
     */
    do?: TRuleStep[];
};

/**
 * An arrow that leaves from any state, but those in `except` (and the one it goes to).
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineAnyArrow = TMachineArrow & {
    except?: string[];
};

/**
 * One state of a `.machine`: steps done on the way in and on the way out, and the arrows that leave
 * it, looked at in order.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineState = {
    enter?: TRuleStep[];
    exit?: TRuleStep[];
    go?: TMachineArrow[];
};

/**
 * A `.machine` file: a state machine written as data, its states and the arrows between them, for
 * a tool to draw as boxes and arrows and a game to run with `useLoadMachine` and `useStateMachine`.
 *
 * What it waits for, checks and does are a rule's words. What happens every frame (moving, looking
 * around) stays in the behaviour's code, which gives each state its `onUpdate` and tells the
 * machine what it saw with a report.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineDoc = {
    /**
     * The state it starts in.
     */
    start: string;
    /**
     * Each state by name, in the order a tool lists them. A name that is a whole number (`"2"`) comes
     * before the others whatever its place, as an object's keys do, so a state is better named in words.
     */
    states: Record<string, TMachineState>;
    /**
     * Arrows that leave from any state, looked at after the state's own.
     */
    any?: TMachineAnyArrow[];
    /**
     * What a tool keeps of it (where each state is drawn): the game never reads it, and a file
     * written back keeps it as it was.
     */
    editor?: Record<string, unknown>;
};

/**
 * What a `.machine` file says it is, checked on the way in.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const MACHINE_FORMAT = 'nacatamalon-machine';

/**
 * The version of `.machine` files this engine writes.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const MACHINE_VERSION = 1;
