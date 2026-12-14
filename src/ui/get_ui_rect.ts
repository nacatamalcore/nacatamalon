import type { TBox } from '../box/types/t_box';
import { worldPlacementOf } from '../box/world_placement_of';
import type { TUiRect } from './types/t_ui';

/**
 * Where a box of a UI is, and how big: its rectangle on the screen (in the world, for a UI that is
 * not pinned to it), in game pixels, as it is drawn: with its own `transform` and those of the boxes
 * above it, not turned.
 *
 * @param box A box with `ui`.
 * @returns Its rectangle, or `null` for a box with no `ui` or one not laid out yet (before its scene
 *   has started).
 *
 * @example
 * ```ts
 * import { findObject, sceneOf, useReady, useSelf } from 'nacatamalon';
 * import { getUiRect } from 'nacatamalon/ui';
 *
 * const self = useSelf();
 * useReady(() => {
 *     const window = findObject(sceneOf(self), 'Window');
 *     const rect = window === null ? null : getUiRect(window);
 *     if (rect !== null) console.log(`the window is ${rect.width} wide`);
 * });
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const getUiRect = (box: TBox): TUiRect | null => {
    const ui = box.ui;
    if (ui === null || !ui.laid) {
        return null;
    }
    const place = worldPlacementOf(box);
    // Its corner and the one across, so a mirrored box (a negative scale) still gives its left and top.
    const right = place.x + ui.width * place.scaleX;
    const bottom = place.y + ui.height * place.scaleY;
    return { x: Math.min(place.x, right), y: Math.min(place.y, bottom), width: Math.abs(right - place.x), height: Math.abs(bottom - place.y) };
};
