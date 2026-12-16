import { gameOfBox } from '../box/box_game';
import { measureSafeInsets, NO_INSETS, type TSafeInsets } from '../DOM/safe_insets';
import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store';
import type { TUiInsets } from './types/t_ui';

/**
 * How far in from each edge a game's screen is covered by its device, in game pixels: what a tool
 * shows it as (`TEditorHandle.setSafeInsets`), none while a tool shows the game in a view of its
 * own, or the device's own where the canvas is shown.
 *
 * @internal
 */
export const safeInsetsOf = (store: TRuntimeStore): TSafeInsets => {
    const viewport = store.get('viewport');
    if (viewport.safeInsets !== null) return viewport.safeInsets;
    if (viewport.screenSize2d !== null) return NO_INSETS;
    const canvas = store.get('screen').canvas as HTMLCanvasElement | null | undefined;
    if (canvas === null || canvas === undefined) return NO_INSETS;
    return measureSafeInsets(canvas);
};

/**
 * How far in from each edge of the game's screen the device covers it or keeps it for itself (a
 * phone's notch, its rounded corners, its home bar), in game pixels: where a HUD should not put
 * what has to be seen or touched. Only where the game is shown: a game letterboxed clear of the
 * notch is covered nowhere. All `0` on a screen the device covers nowhere, a desktop's.
 *
 * In a browser the page must reach under the notch for the device to say where it is: its
 * `<meta name="viewport">` with `viewport-fit=cover`. A UI root with `safeArea` keeps clear of
 * these by itself.
 *
 * @param box A box of the game to ask about (`useSelf()` in a body): which game's screen.
 * @returns A new object each call, in game pixels, rounded up.
 *
 * @example
 * ```ts
 * import { createText, useSelf, useUpdate } from 'nacatamalon';
 * import { getSafeInsets } from 'nacatamalon/ui';
 *
 * // A score drawn by hand, under the notch.
 * function Score() {
 *     const self = useSelf();
 *     const score = createText({ text: '0' });
 *     useUpdate(() => {
 *         score.transform.y = 4 + getSafeInsets(self).top;
 *     });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const getSafeInsets = (box: TBox): TUiInsets => {
    const store = gameOfBox(box);
    const insets = store === undefined ? NO_INSETS : safeInsetsOf(store);
    return { top: insets.top, right: insets.right, bottom: insets.bottom, left: insets.left };
};
