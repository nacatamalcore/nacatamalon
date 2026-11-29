import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store';
import { inspectStateMachines, listenStateMachineChanges } from '../hooks/state/use_state_machine';
import type { TStateMachineChange, TStateMachineInspection } from '../hooks/state/use_state_machine';

/**
 * The state machines an object has (`useStateMachine`, in its body or in a behaviour on it), as
 * they are now: what each is called, whose it is, every state it has and the one it is in, and the
 * machine itself, whose `go` takes it to another as the game would.
 *
 * For a tool that shows a running game: an inspector that says a character is `jumping`, and lets
 * it be put in `hurt` to see what that does. The game itself never needs it: it holds its machines.
 * Read it again when it is needed; what it hands back is how they were when asked. A machine that
 * lived inside one of another piece's machines is left out once that piece is gone: it runs no more.
 *
 * @example
 * ```ts
 * import { stateMachinesOf } from 'nacatamalon/extend';
 * import type { TGameObject } from 'nacatamalon';
 *
 * declare const hero: TGameObject;
 *
 * for (const machine of stateMachinesOf(hero)) {
 *     console.log(`${machine.name || 'machine'}: ${machine.state} for ${machine.time.toFixed(1)} s of ${machine.states.join(', ')}`);
 * }
 * stateMachinesOf(hero).find((machine) => machine.name === 'life')?.machine.go('hurt');
 * ```
 *
 * @param box - The object, as the game's tree holds it.
 * @returns Its machines, in the order they were made; none for an object that has none.
 *
 * @category Extending
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const stateMachinesOf = (box: TBox): TStateMachineInspection[] => inspectStateMachines(box);

/**
 * Calls `listener` on every change of state of the machines of one game, as it happens: which
 * object, which machine, from what and to what. A machine coming in (on its first frame, or as the
 * one it lives inside enters its state) comes `from` `null`; one going out with it goes `to`
 * `null`.
 *
 * For a tool that keeps the story of a run (what a character did, and in which order) or shows a
 * change as it happens. Unlike `onScenesChanged`, which is told once a frame however many things
 * changed, this is told at each change, in the order they happened: as a machine arrives in a state
 * and before its `onEnter`, so what that does (another machine sent somewhere, the object
 * destroyed) is told after it. An object destroyed tells its machines going out, `to: null`.
 * Nothing is told while nobody listens, and a game that ships with no such tool pays nothing for it.
 *
 * @example
 * ```ts
 * import { registerGameSystem, useCleanup } from 'nacatamalon';
 * import { getActiveGame, onStateMachineChange } from 'nacatamalon/extend';
 *
 * export const installStateLog = () => registerGameSystem('my-plugin-state-log', () => {
 *     const store = getActiveGame()!;
 *     useCleanup(onStateMachineChange(store, ({ box, name, from, to }) => {
 *         console.log(`${box.name} ${name}: ${from ?? '(in)'} → ${to ?? '(out)'}`);
 *     }));
 * });
 * ```
 *
 * @param store - The game, as `getActiveGame()` hands it.
 * @param listener - What to call. One that throws is said, and the others are still called.
 * @returns How to stop listening.
 *
 * @category Extending
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const onStateMachineChange = (store: TRuntimeStore, listener: (change: TStateMachineChange) => void): (() => void) =>
    listenStateMachineChanges(store, listener);
