import type { TLoadStatus } from '../../types/t_load_status';
import type { TMachineDoc } from '../../../machine/types/t_machine_doc';

/**
 * A `.machine` file, on its way in or already here: what `useLoadMachine` hands back, for
 * `useStateMachine` to run.
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMachineFile = {
    readonly type: 'machine-file';
    /**
     * What it is kept under in this game. The `src` unless a `key` was given.
     */
    key: string;
    src: string;
    status: TLoadStatus;
    /**
     * `null` until it is `'ready'`, and after an error.
     */
    doc: TMachineDoc | null;
};
