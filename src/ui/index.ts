/**
 * UI: boxes laid out in rows and columns that adapt to the screen and to what is in them, like a
 * small flexbox, written the same in code (`useUi`), in a scene document (a `ui` component) and in
 * the editor's inspector.
 *
 * - `useUi(style)` makes a box part of a UI: its size, its padding and gap, how it lays out the boxes
 *   with `ui` under it and how its parent lays it out.
 * - `getUiRect(box)` is where the layout put a box, on the screen.
 * - A box with `overflow: 'clip'` cuts what does not fit at its edges; with `'scroll'` it is moved
 *   inside it by the wheel, a drag or its `scrollX`/`scrollY`.
 *
 * Experimental: the UI is new, and what is here can change from one version to the next before it is
 * kept as it is.
 *
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export { useUi } from './use_ui';
export { getUiRect } from './get_ui_rect';
export { scrollUiTo } from './scroll_ui_to';
export { scrollUiToShow } from './scroll_ui_to_show';
export type { TUi, TUiAlign, TUiJustify, TUiLength, TUiOverflow, TUiPadding, TUiRect, TUiPictureDrag, TUiScrollAxis, TUiScrollbar, TUiScrollbarSpace, TUiStyle } from './types/t_ui';
