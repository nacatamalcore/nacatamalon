import type { TBox } from '../../box/types/t_box';
import type { TUiListRow } from './types/t_ui_list';

/**
 * One row of a list bound to a store: the box made for one item of it.
 *
 * @internal
 */
export type TUiRow = {
    /** Its box, from the moment its body runs. */
    box: TBox | null;
    /** Which item it is, for as long as it lives: its `key` field, or its place in the list. */
    key: string | number;
    /** Whether it goes by its place, its item having no `key` of its own to tell it by. */
    byPlace: boolean;
    index: number;
    /** What the list last held for it. */
    item: unknown;
    /** What it gives its component. */
    view: TUiListRow;
    /** What shows its item's fields again, each only when its own changed: its bindings. */
    shows: Set<() => void>;
    /** Changes its item in its store, if it is still there; whether it was. */
    write(change: (item: unknown) => void): boolean;
    /** A button in it is pressed: what tells the list's listeners which row it was, as it is now. */
    press(button: TBox): () => void;
};

const rows = new WeakMap<TBox, TUiRow>();

/**
 * Makes `box` the box of a row.
 *
 * @internal
 */
export const setUiRow = (box: TBox, row: TUiRow): void => {
    row.box = box;
    rows.set(box, row);
};

/**
 * The row a box is, not one it is in.
 *
 * @internal
 */
export const uiRowAt = (box: TBox): TUiRow | undefined => rows.get(box);

/**
 * The row a box is or is in, the innermost, or `null`.
 *
 * @internal
 */
export const uiRowOf = (box: TBox): TUiRow | null => {
    for (let at: TBox | null = box; at !== null; at = at.parent) {
        const row = rows.get(at);
        if (row !== undefined) return row;
    }
    return null;
};

/** The name of the box each list shows while it has nothing in it, by the list's box. */
const emptyNames = new WeakMap<TBox, string>();

/**
 * Says which box in `list` it shows only while it has nothing in it; `undefined`, none.
 *
 * @internal
 */
export const setUiListEmpty = (list: TBox, name: string | undefined): void => {
    if (name === undefined) emptyNames.delete(list);
    else emptyNames.set(list, name);
};

/**
 * Whether a box is the one the list around it shows while it has nothing in it: in a grid it takes a
 * whole line, not a row's place.
 *
 * @internal
 */
export const isUiListEmptyBox = (box: TBox): boolean =>
    box.parent !== null && emptyNames.get(box.parent) === box.name && rows.get(box) === undefined;
