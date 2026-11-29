import { bumpVersion } from '../../store/record_version';
import { parseMachineDoc } from '../../machine/parse_machine_doc';
import type { TRuntimeStore } from '../../store';
import type { TMachineFile } from './types/t_machine_file';

/**
 * Fetches a `.machine` file and reads it into its record.
 *
 * Never rejects. A file that is missing or cannot be read ends as `'error'` with a warning that says
 * why, and the machines made from it never start: a machine that did not arrive costs that machine,
 * not the scene.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const loadMachine = async (store: TRuntimeStore, file: TMachineFile): Promise<void> => {
    try {
        const response = await fetch(file.src);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const doc = parseMachineDoc(await response.json(), file.src);
        // The game ended, or let go of it, while it was on its way: it is thrown away.
        if (store.get('loop').destroyed || file.status === 'released') {
            return;
        }
        file.doc = doc;
        file.status = 'ready';
        bumpVersion(file);
    } catch (error: unknown) {
        if (file.status === 'released') {
            return;
        }
        file.status = 'error';
        bumpVersion(file);
        console.warn(`[NacatamalOn] useLoadMachine: '${file.src}' could not be loaded, so the machines made from it never start.`, error);
    }
};
