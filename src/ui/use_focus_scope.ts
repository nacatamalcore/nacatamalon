import { getActiveBox, getActiveGame } from '../store';
import { sceneOnly } from '../game_systems/game_systems';
import { outsideSceneBody } from '../utils/outside_scene_body';
import { attachFocusScope } from './focus';
import type { TFocusScopeHandle, TFocusScopeOptions } from './types/t_button';

/**
 * Makes this box a group of buttons the focus keeps to: a menu, a window. Moved with the keys or a
 * pad, the focus stays among the buttons inside it (`wrap` takes it round from the last to the
 * first); a button's `up`, `down`, `left` or `right` can still send it out.
 *
 * A `modal` one is a window over the rest: while it is shown nothing outside it takes the pointer or
 * the focus, the focus goes into it when it comes, and back where it was when it goes. The game's own
 * actions are not stopped by it: read `useUiFocus().takingInput`, or pause the scene underneath.
 *
 * `ui-back` (Escape, or B on a pad) is told to the window on top, or to the group the focus is in:
 * `onBack`, and the report `back` that a rule hears.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options How it behaves: change them at any time on the handle's `options`.
 * @returns The group: give the focus to its first button, hear `ui-back`.
 *
 * @example
 * ```ts
 * import { useScreenSpace } from 'nacatamalon';
 * import { useFocusScope, useUi } from 'nacatamalon/ui';
 *
 * function Settings({ close }: { close: () => void }) {
 *     useScreenSpace();
 *     useUi({ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' });
 *     useFocusScope({ modal: true, wrap: true, defaultFocus: 'Volume' }).onBack(close);
 *     // ...its buttons
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useFocusScope = (options: TFocusScopeOptions = {}): TFocusScopeHandle => {
    const box = getActiveBox();
    const store = getActiveGame();
    if (box === null || store === null) {
        throw outsideSceneBody('useFocusScope');
    }
    sceneOnly('useFocusScope');
    return attachFocusScope(store, box, options);
};
