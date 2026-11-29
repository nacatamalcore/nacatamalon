import { warnIfKeyTaken } from '../../loaders/key_taken';
import { getActiveBox, getActiveGame } from '../../store';
import { loadMachine, newMachineFile } from '../../loaders/machine';
import { rootOf } from '../../box';
import { trackLoad } from '../../loaders/track_load';
import type { TMachineFile } from '../../loaders/machine';
import { assetKey } from '../../loaders/asset_key';
import { outsideSceneBody } from '../../utils/outside_scene_body';

/**
 * What `useLoadMachine` is asked for.
 *
 * @category Assets & loading
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUseLoadMachineOptions = {
    /**
     * Where the `.machine` file is.
     */
    src: string;
    /**
     * What to keep it under, so another box can reach the same one. Defaults to `src` as the page
     * resolves it, so one file written two ways is kept once and found by either.
     */
    key?: string;
};

/**
 * Loads a state machine written as a file (`.machine`): its states, the arrows between them and the
 * steps on the way, as a tool draws them. Hand it to `useStateMachine`, with what the code does in
 * each state.
 *
 * Handed back at once and filled in when it lands, like every other asset, and counted by a loading
 * scene the same way. Every copy of a box that loads the same file reads it once.
 *
 * @param options Where the file is, and what to keep it under.
 * @returns The file, to hand to `useStateMachine`.
 *
 * @example
 * ```ts
 * import { registerScript, useLoadMachine, useStateMachine } from 'nacatamalon';
 *
 * registerScript('lamp', (self, props) => {
 *     const light = useStateMachine(useLoadMachine({ src: String(props.machine) }), {
 *         on: { onUpdate: () => { self.visible = true; } },
 *         off: { onUpdate: () => { self.visible = false; } },
 *     }, { name: 'light' });
 * }, { fields: [{ key: 'machine', type: 'machine', default: 'machines/lamp.machine' }] });
 * ```
 *
 * @category Assets & loading
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useLoadMachine = ({ src, key }: TUseLoadMachineOptions): TMachineFile => {
    const store = getActiveGame();
    const box = getActiveBox();
    if (store === null || box === null) {
        throw outsideSceneBody('useLoadMachine');
    }

    const cacheKey = key ?? assetKey(src);
    const { machines } = store.get('assets');

    let file = machines.get(cacheKey);
    if (file !== undefined) warnIfKeyTaken('useLoadMachine', cacheKey, file.src, src);
    if (file === undefined) {
        file = newMachineFile(src, cacheKey);
        machines.set(cacheKey, file);
        trackLoad(file, loadMachine(store, file));
    }

    const { loads } = rootOf(box);
    if (!loads.includes(file)) {
        loads.push(file);
    }

    return file;
};
