import type { TBox } from '../../box/types/t_box';

/** What kind of control each box is, for its theme: kept apart so the theme needs nothing else of it. */
const kinds = new WeakMap<TBox, 'progress' | 'slider' | 'selector'>();

/**
 * Marks a box as a control of a kind, or forgets it (`null`).
 *
 * @internal
 */
export const markUiControl = (box: TBox, kind: 'progress' | 'slider' | 'selector' | null): void => {
    if (kind === null) kinds.delete(box);
    else kinds.set(box, kind);
};

/**
 * What kind of control a box is, or `null`: the style of its theme named after it is what it starts from.
 *
 * @internal
 */
export const uiControlKindOf = (box: TBox): 'progress' | 'slider' | 'selector' | null => kinds.get(box) ?? null;
