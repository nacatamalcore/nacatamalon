import type { TBox } from '../box/types/t_box';
import { scrollBoxTo } from './layout_ui';

/**
 * Scrolls a box that scrolls (`overflow: 'scroll'`) to a place: at once, or over `duration` seconds,
 * slowing as it arrives. What is left out stays where it is, and it never goes past either end. A
 * wheel, a drag or another call on the way takes over; a paused scene holds it where it is.
 *
 * @param box A box with `ui` whose `overflow` is `'scroll'`.
 * @param to How far across (`x`) and down (`y`) it should be scrolled, as `ui.scrollX` and `ui.scrollY`
 *   count it: `0` is the start.
 * @param options `duration`, in seconds: how long it takes to get there. Left out, at once.
 *
 * @example
 * ```ts
 * import { findObject, sceneOf, useSelf, useReady } from 'nacatamalon';
 * import { scrollUiTo } from 'nacatamalon/ui';
 *
 * const self = useSelf();
 * useReady(() => {
 *     // Back to the top of the list, in a quarter of a second.
 *     const list = findObject(sceneOf(self), 'List');
 *     if (list !== null) scrollUiTo(list, { y: 0 }, { duration: 0.25 });
 * });
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const scrollUiTo = (box: TBox, to: { x?: number; y?: number }, options: { duration?: number } = {}): void => {
    scrollBoxTo(box, to, options.duration ?? 0);
};
