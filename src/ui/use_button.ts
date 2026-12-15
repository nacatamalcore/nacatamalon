import { getActiveBox, getActiveGame } from '../store';
import { sceneOnly } from '../game_systems/game_systems';
import { outsideSceneBody } from '../utils/outside_scene_body';
import { attachButton } from './focus';
import type { TButtonHandle, TButtonOptions } from './types/t_button';

/**
 * Makes this box a button: pressed by a click or a tap on it, and by `ui-accept` while it has the
 * focus, which the player moves between buttons with `ui-up`, `ui-down`, `ui-left` and `ui-right`.
 * The box needs `useUi` too: the focus goes by where the layout put it.
 *
 * Nothing has the focus until the player first moves it with the keys or a pad: then the first
 * button (the one at the top, and of those on the left) or the `defaultFocus` of a group
 * (`useFocusScope`) takes it. A press of the pointer focuses the button too, without showing it. The
 * focus goes to the nearest button the way it is moved, or to the one named in `up`, `down`, `left`
 * or `right`.
 *
 * The engine draws a frame around the button with the focus while it is shown (`focusRing`); a game
 * that shows it its own way reads `focusShown` (the focus is on it and shown) and `pressed`, or
 * listens to `onFocus` and `onBlur`. The button tells whoever placed it too: the reports `press`
 * (with how and whether it is `selected`), `toggle`, `focus` and `blur`, which a rule hears.
 *
 * The UI actions come with keys and pad buttons of their own (the arrows, the d-pad and the left
 * stick; Enter, Space and A; Escape and B), added to the game's actions when it has none with those
 * names: rebind them as any other action.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options How it behaves: change them at any time on the handle's `options`.
 * @returns The button: whether it has the focus, is pressed or hovered, and what it tells.
 *
 * @example
 * ```ts
 * import { createText, useSpawn } from 'nacatamalon';
 * import { useButton, useUi } from 'nacatamalon/ui';
 *
 * function MenuButton({ label, onPress }: { label: string; onPress: () => void }) {
 *     useUi({ padding: [2, 6] });
 *     createText({ text: label });
 *     useButton().onPress(onPress);
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useButton = (options: TButtonOptions = {}): TButtonHandle => {
    const box = getActiveBox();
    const store = getActiveGame();
    if (box === null || store === null) {
        throw outsideSceneBody('useButton');
    }
    sceneOnly('useButton');
    return attachButton(store, box, options);
};
