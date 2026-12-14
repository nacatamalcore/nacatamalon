import { getActiveBox } from '../store';
import { sceneOnly } from '../game_systems/game_systems';
import { outsideSceneBody } from '../utils/outside_scene_body';
import { attachUi } from './layout_ui';
import type { TUi, TUiStyle } from './types/t_ui';

/**
 * Makes this box part of a UI: laid out by its parent when the parent has one too, and laying out
 * the boxes with one under it, in a column or a row, like a small flexbox.
 *
 * The layout never writes the box's `transform`. It works out a rectangle and puts the box's corner
 * there, before its transform, the way `anchorTo` does: what the transform says is an extra on top
 * (a button that grows when focused does not push the others, a menu that slides in slides whole).
 * What the box draws goes in that rectangle by its anchor: a nine-slice is stretched to it, a text
 * wraps at it and a picture keeps its size.
 *
 * A box with one whose parent has none is the top of a UI. Pinned to the screen (`useScreenSpace`),
 * the screen is its room: `width: '100%'` is the screen's width on any screen, and it is laid out
 * again when the screen changes size. Its `anchorTo` still works, the same point of the screen and
 * of it together.
 *
 * Laid out only when something it depends on changes: a field of `style` (change them at any time,
 * `ui.style.gap = 8`), a text's words, a picture's size, a child added, removed or hidden, the room
 * it is given. Calling it again on the same box changes its style.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param style How it is laid out and lays its children out. Left out, a column that is as big as
 *   what is in it.
 * @returns Its part in the UI: its `style`, and what the layout made of it.
 *
 * @example
 * ```ts
 * import { createScene, createText, useScreenSpace, useSpawn } from 'nacatamalon';
 * import { useUi } from 'nacatamalon/ui';
 *
 * function Label({ text }: { text: string }) {
 *     useUi();
 *     createText({ text });
 * }
 *
 * export const Hud = () => {
 *     useScreenSpace();
 *     // The whole screen: lives on the left, the score on the right, on every width.
 *     useUi({ width: '100%', height: '100%', direction: 'row', justifyContent: 'space-between', alignItems: 'start', padding: 8 });
 *     useSpawn(Label)({ text: 'HP 3' });
 *     useSpawn(Label)({ text: '000000' });
 *     return createScene();
 * };
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useUi = (style: TUiStyle = {}): TUi => {
    const box = getActiveBox();
    if (box === null) {
        throw outsideSceneBody('useUi');
    }
    sceneOnly('useUi');
    return attachUi(box, style);
};
