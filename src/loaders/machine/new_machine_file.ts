import { markWatchable } from '../../store/record_version';
import type { TMachineDoc } from '../../machine/types/t_machine_doc';
import type { TMachineFile } from './types/t_machine_file';

/**
 * A machine record that has not loaded yet, handed back the moment one is asked for.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const newMachineFile = (src: string, key: string): TMachineFile => markWatchable({
    type: 'machine-file',
    key,
    src,
    status: 'loading',
    doc: null,
});

/**
 * A machine record for a machine already in hand, written in code rather than fetched.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const machineFileOf = (doc: TMachineDoc, key: string): TMachineFile => markWatchable({
    type: 'machine-file',
    key,
    src: '',
    status: 'ready',
    doc,
});
