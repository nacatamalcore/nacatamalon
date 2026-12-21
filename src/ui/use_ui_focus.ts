import { getActiveGame } from '../store';
import { sceneOnly } from '../game_systems/game_systems';
import { outsideSceneBody } from '../utils/outside_scene_body';
import { blurButton, focusedButtonBox, uiTakesInput } from './focus';
import type { TUiFocusHandle } from './types/t_button';

/**
 * The focus of this game's UI, read at any time: whether the UI is taking the player's input now,
 * and which button has the focus. A game whose own actions share keys with the UI's (Space to jump
 * and to press, Escape to pause and to go back) leaves them alone while `takingInput` is on: a
 * window over the rest is shown, the focus is shown on a button, or the UI took one of its actions
 * this frame (the Escape that closed the pause menu does not open it again). `blur()` takes the focus
 * away: a player who leaves a machine whose screen (`createSpriteTexture`) the keys were in.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @returns The game's UI focus, read through as it is now.
 *
 * @example
 * ```ts
 * import { useActions, useUpdate } from 'nacatamalon';
 * import { useUiFocus } from 'nacatamalon/ui';
 *
 * const actions = useActions();
 * const ui = useUiFocus();
 * let paused = false;
 * useUpdate(() => {
 *     // The Escape that closed the pause menu is the UI's: it does not open it again.
 *     if (ui.takingInput) return;
 *     if (actions.justPressed('pause')) paused = true;
 * });
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useUiFocus = (): TUiFocusHandle => {
    const store = getActiveGame();
    if (store === null) {
        throw outsideSceneBody('useUiFocus');
    }
    sceneOnly('useUiFocus');
    return {
        get takingInput() {
            return uiTakesInput(store);
        },
        get focused() {
            return focusedButtonBox(store);
        },
        blur: () => blurButton(store),
    };
};
