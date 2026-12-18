import type { TBox } from '../../../box/types/t_box';

/**
 * A list of a store shown by a box, a box inside it per item: which list, and what tells its items
 * apart.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiListOptions = {
    /** The store's name. */
    store: string;
    /** The field that holds the list, by its path in the store's state (`'items'`, `'player.bag'`). */
    field: string;
    /**
     * The field of each item that says which one it is (`'id'`), a word or a number no other item has:
     * its box goes with it when the list is put in another order, keeping what it was doing and the
     * focus. Left out, an item is its place in the list.
     */
    key?: string;
    /** The name of a box in this one shown only while the list has nothing in it ("Nothing here yet"). */
    empty?: string;
};

/**
 * One item of a list as its box sees it: always as it is now.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiListRow<T = unknown> = {
    /** The item, as the store holds it now; once it has been taken out, as it last was. */
    readonly item: T;
    /** Its place in the list now, from 0. */
    readonly index: number;
    /** Which item it is: its `key` field, or its place when the list says no `key`. */
    readonly key: string | number;
    /** The box made for it. */
    readonly box: TBox;
};

/**
 * What a list tells when a button in one of its rows is pressed: the row, and the button's box.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiListPress<T = unknown> = TUiListRow<T> & { readonly button: TBox };

/**
 * A list shown by a box, as `useUiList` gives it.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiListHandle<T = unknown> = {
    /** Its rows as shown now, in order. */
    readonly rows: ReadonlyArray<TUiListRow<T>>;
    /** Told when a button in a row is pressed. Gives back what stops it. */
    onPress(listener: (press: TUiListPress<T>) => void): () => void;
};
