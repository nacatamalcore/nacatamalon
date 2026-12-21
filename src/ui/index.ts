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
 * - `useButton()` makes a box a button: pressed by a click and by `ui-accept`, with a focus the
 *   keys and a pad move between buttons; `useFocusScope()` keeps the focus to a menu or a window.
 * - A theme (`createUiTheme`, a `.theme` file) says how boxes look: colours and sizes by name, a
 *   style per kind of box and named ones, each with how it looks hovered, pressed, focused,
 *   disabled and selected, and the sounds of the UI. `useUiTheme()` gives one to the whole game.
 * - `useUiBind` shows a field of a store on a box, one way: its words, whether it is shown, a bar's
 *   value. `useUiList` shows a list of one, a box per item. `useProgress`, `useSlider` and `useSelector` are the controls of an options menu.
 * - `useUiFollow` puts a UI over something in the world: a bar over an enemy, a marker at the edge of
 *   the screen that points to what is off it.
 * - `offsetX`, `scale`, `rotation`, `opacity` and `tint` in a style draw a box moved, grown, turned
 *   or faded without laying anything out again: what states and animations move.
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
export { useButton } from './use_button';
export { useFocusScope } from './use_focus_scope';
export { focusUi } from './focus_ui';
export { useUiFocus } from './use_ui_focus';
export { getSafeInsets } from './safe_area';
export { createUiTheme, setUiThemeDoc, useUiTheme } from './theme/ui_theme';
export { useUiBind } from './bind/ui_bind';
export { useUiFollow } from './follow/ui_follow';
export type { TUiFollowAt, TUiFollowHandle, TUiFollowOptions, TUiFollowScale } from './follow/types/t_ui_follow';
export { useUiList } from './list/ui_list';
export type { TUiListHandle, TUiListOptions, TUiListPress, TUiListRow } from './list/types/t_ui_list';
export { useProgress, useSelector, useSlider } from './controls/controls';
export { useTextReveal } from './reveal/use_text_reveal';
export type { TTextRevealHandle, TTextRevealOptions } from './reveal/use_text_reveal';
export type { TProgressHandle, TProgressOptions, TSelectorHandle, TSelectorOptions, TSliderHandle, TSliderOptions, TUiFillDirection } from './controls/types/t_controls';
export type { TUiBindFormat, TUiBindOptions, TUiBindTarget, TUiBindWhen } from './bind/types/t_ui_bind';
export type { TUiLook, TUiSound, TUiSounds, TUiTheme, TUiThemeDoc, TUiThemeHandle, TUiThemeStyle, TUiToken } from './theme/types/t_ui_theme';
export type { TButtonHandle, TButtonOptions, TButtonPress, TFocusScopeHandle, TFocusScopeOptions, TUiDirection, TUiFocusHandle } from './types/t_button';
export type { TUi, TUiAlign, TUiAlignContent, TUiFit, TUiFitScale, TUiInsets, TUiJustify, TUiLength, TUiMargin, TUiOffset, TUiOverflow, TUiPadding, TUiRect, TUiPictureDrag, TUiScrollAxis, TUiScrollbar, TUiScrollbarSpace, TUiStyle } from './types/t_ui';
