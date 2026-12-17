/**
 * A button's states as bits, in the order a theme puts them on top of each other: `selected`,
 * `focused` (only while the focus is shown), `hover`, `pressed`, `disabled`.
 *
 * @internal
 */
export const UI_SELECTED = 1;
/** @internal */
export const UI_FOCUSED = 2;
/** @internal */
export const UI_HOVER = 4;
/** @internal */
export const UI_PRESSED = 8;
/** @internal */
export const UI_DISABLED = 16;
