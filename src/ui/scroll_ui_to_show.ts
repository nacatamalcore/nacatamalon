import type { TBox } from '../box/types/t_box';
import { scrollBoxToShow } from './layout_ui';

/**
 * Scrolls the nearest box above `box` that scrolls as little as it takes for `box` to be seen whole
 * in it: the row a menu's cursor moved to, the newest entry of a list. Not moved when it is already
 * seen. At once, or over `duration` seconds.
 *
 * @param box A box with `ui` inside a box whose `overflow` is `'scroll'`.
 * @param options `duration`, in seconds: how long it takes to get there. Left out, at once.
 * @returns The box that was scrolled, or `null` when there is none above it, or `box` is not laid out yet.
 *
 * @example
 * ```ts
 * import { useAction, useSelf, useUpdate } from 'nacatamalon';
 * import { scrollUiToShow } from 'nacatamalon/ui';
 *
 * const self = useSelf();
 * const down = useAction('down');
 * let chosen = 0;
 * useUpdate(() => {
 *     if (!down.justPressed()) return;
 *     const rows = self.children;
 *     chosen = Math.min(rows.length - 1, chosen + 1);
 *     // The cursor never leaves the list: it scrolls along with it.
 *     scrollUiToShow(rows[chosen]!, { duration: 0.15 });
 * });
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const scrollUiToShow = (box: TBox, options: { duration?: number } = {}): TBox | null =>
    scrollBoxToShow(box, options.duration ?? 0);
