import type { TBox } from '../box/types/t_box';
import { gameOfBox } from '../box/box_game';
import { focusButton } from './focus';

/**
 * Gives the focus to a button (`useButton`), shown as the keyboard and a pad show it: the first
 * button of a screen that just came, the one a game wants the player on. Answers whether it could:
 * not when the box is no button, cannot be pressed now (hidden, disabled, its scene paused) or is
 * outside the window on top.
 *
 * Asked for a button that has no place on the screen yet (the scene is still being built, or the
 * part of the menu it is in was just shown for the first time), it answers `false` and the button
 * gets the focus as soon as it is laid out, unless the player or the game moves it before.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param box The button's box.
 * @returns Whether it has the focus now: `false` too for one that gets it once it is laid out.
 *
 * @example
 * ```ts
 * import { findObject, registerScript } from 'nacatamalon';
 * import { focusUi } from 'nacatamalon/ui';
 *
 * // A menu that comes with the player on CONTINUE.
 * registerScript('menu', (self) => {
 *     const button = findObject(self, 'Continue');
 *     if (button !== null) focusUi(button);
 * });
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const focusUi = (box: TBox): boolean => {
    const store = gameOfBox(box);
    return store !== undefined && focusButton(store, box);
};
