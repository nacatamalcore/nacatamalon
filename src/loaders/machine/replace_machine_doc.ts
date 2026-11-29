import { bumpVersion } from '../../store/record_version';
import type { TRuntimeStore } from '../../store';
import type { TMachineDoc } from '../../machine/types/t_machine_doc';

/**
 * Gives every loaded state machine from `src` (or kept under that key) a new document, and says so,
 * so each `useStateMachine` running it takes its new states and arrows on its next frame, staying in
 * the state it is in when the file still has it. What the editor's `updateMachine` does when a
 * `.machine` is saved while the game runs.
 *
 * @param store - The game's store.
 * @param src - Where the file is, as the game fetched it (`/machines/pig.machine`) or relative to the
 * site (`machines/pig.machine`), or the key it was kept under.
 * @param doc - Its new states and arrows.
 * @returns How many files took it: none when the game has not loaded that file.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const replaceMachineDoc = (store: TRuntimeStore, src: string, doc: TMachineDoc): number => {
    const relative = src.replace(/^\/+/, '');
    let changed = 0;
    for (const file of store.get('assets').machines.values()) {
        if (file.src === '' || (file.src !== src && file.key !== src && file.src.replace(/^\/+/, '') !== relative)) {
            continue;
        }
        file.doc = doc;
        file.status = 'ready';
        bumpVersion(file);
        changed += 1;
    }
    return changed;
};
