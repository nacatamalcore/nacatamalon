import type { TBox } from '../../box/types/t_box';
import { spawnBox } from '../../box/spawn_box';
import { destroy } from '../../destroy';
import { sendReport } from '../../events/reports';
import { getGameStore } from '../../game_store/store_registry';
import { sceneOnly } from '../../game_systems/game_systems';
import type { TBoxNode } from '../../scene/document/types/t_scene_doc';
import type { TRuntimeStore } from '../../store';
import { getActiveBox, getActiveGame } from '../../store';
import { nanoId } from '../../utils/nano_id';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import { focusedButtonBox, handFocusOver } from '../focus';
import { setUiListEmpty, setUiRow, uiRowAt } from './ui_rows';
import type { TUiRow } from './ui_rows';
import type { TUiListHandle, TUiListOptions, TUiListPress, TUiListRow } from './types/t_ui_list';

/** What builds a row's box: run with that box active. */
type TRowBody = (row: TUiListRow) => unknown;

type TList = {
    id: string;
    box: TBox;
    game: TRuntimeStore;
    options: TUiListOptions;
    path: string[];
    name: string;
    body: TRowBody;
    rows: TUiRow[];
    /** Its items now: its store's, or those an editor shows it with; `null` while its store is not there. */
    items: () => readonly unknown[] | null;
    /** Stops it listening to its store; `null` until it found it. */
    stop: (() => void) | null;
    dirty: boolean;
    press: Array<(press: TUiListPress) => void>;
    emptyBox: TBox | null;
    /** Whether it makes rows: not in a scene only shown, which keeps it as it is written. */
    runs: boolean;
    /** What each row is made of in a scene written down, which its rows stand in for while it runs. */
    template: TBoxNode | null;
    /** The box its rows come after, for an editor's; the first ones in it otherwise. */
    after: TBox | null;
};

const listsOf = new WeakMap<TRuntimeStore, Set<TList>>();
const listOfBox = new WeakMap<TBox, TList>();

const warned = new WeakMap<TList, Set<string>>();
const warnOnce = (list: TList, about: string, message: string): void => {
    const said = warned.get(list) ?? new Set();
    warned.set(list, said);
    if (said.has(about)) return;
    said.add(about);
    console.warn(`[NacatamalOn] useUiList: the list on '${list.box.name}' (${list.options.store}.${list.options.field}) ${message}`);
};

const fieldOf = (value: unknown, name: string): unknown =>
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined;

/**
 * A list as a file wrote it, or `null` when it does not say a store and a field.
 *
 * @internal
 */
export const parseUiList = (raw: Record<string, unknown>): TUiListOptions | null => {
    const word = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
    const store = word(raw.store);
    const field = word(raw.field);
    if (store === '' || field === '') return null;
    const key = word(raw.key);
    const empty = word(raw.empty);
    return { store, field, ...(key !== '' ? { key } : {}), ...(empty !== '' ? { empty } : {}) };
};

const storeItems = (list: TList): readonly unknown[] | null => {
    const store = getGameStore(list.options.store);
    if (store === null) return null;
    let at: unknown = store.state;
    for (const part of list.path) at = fieldOf(at, part);
    if (Array.isArray(at)) return at;
    if (at !== undefined && at !== null) warnOnce(list, 'no-list', 'is bound to a field that holds no list, so it shows nothing.');
    return [];
};

/** Which item one is, by the list's `key`: `null` when its field is no word or number to tell it by. */
const keyIn = (list: TList, item: unknown): string | number | null => {
    const key = fieldOf(item, list.options.key!);
    return typeof key === 'string' || (typeof key === 'number' && !Number.isNaN(key)) ? key : null;
};

/** What the item of each place goes by, each key once, and whether that is only its place. */
const keysOf = (list: TList, items: readonly unknown[]): Array<{ key: string | number; byPlace: boolean }> => {
    if (list.options.key === undefined) return items.map((_, index) => ({ key: index, byPlace: true }));
    const own = items.map((item) => keyIn(list, item));
    // Those of the items first: a place's name is never one of them.
    const names = new Set<string | number | null>(own);
    const used = new Set<string | number>();
    return items.map((_, index) => {
        const key = own[index]!;
        if (key !== null && !used.has(key)) {
            used.add(key);
            return { key, byPlace: false };
        }
        warnOnce(list, key === null ? 'no-key' : `twice:${key}`, key === null
            ? `has an item with no '${list.options.key}' to tell it by: it goes by its place.`
            : `has two items whose '${list.options.key}' is ${JSON.stringify(key)}: the second goes by its place. Give each one its own.`);
        let place = `#${index}`;
        while (names.has(place)) place += '#';
        return { key: place, byPlace: true };
    });
};

/** A row's item as its store holds it now, or `undefined` once it is not there. */
const itemNow = (list: TList, row: TUiRow): { item: unknown } | undefined => {
    const items = list.items();
    if (items === null) return undefined;
    if (row.byPlace) {
        // The same one if it moved, when a `key` was asked for; otherwise the one in its place.
        const at = list.options.key === undefined ? -1 : items.indexOf(row.item);
        const index = at < 0 ? row.index : at;
        return index < items.length ? { item: items[index] } : undefined;
    }
    const is = (item: unknown): boolean => item === row.item || keyIn(list, item) === row.key;
    if (row.index < items.length && is(items[row.index])) return { item: items[row.index] };
    const found = items.find(is);
    return found === undefined ? undefined : { item: found };
};

const newRow = (list: TList, key: string | number, byPlace: boolean, index: number, item: unknown): TUiRow => {
    const row: TUiRow = {
        box: null,
        key,
        byPlace,
        index,
        item,
        shows: new Set(),
        view: {
            get item() {
                const now = itemNow(list, row);
                return now === undefined ? row.item : now.item;
            },
            get index() { return row.index; },
            get key() { return row.key; },
            get box() { return row.box!; },
        },
        write: (change) => {
            const now = itemNow(list, row);
            const store = getGameStore(list.options.store);
            if (now === undefined || store === null) return false;
            store.set(() => change(now.item));
            return true;
        },
        press: (button) => {
            const { view } = row;
            // As it is when pressed: what hears the button first may take it out, or move it.
            const press: TUiListPress = { item: view.item, index: row.index, key: row.key, box: row.box!, button };
            // Its plain fields too, for a rule: what it asks about, the words it says.
            const told: Record<string, unknown> = {};
            if (typeof press.item === 'object' && press.item !== null) {
                for (const [name, value] of Object.entries(press.item)) {
                    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') told[name] = value;
                }
            }
            return () => {
                for (const listener of [...list.press]) {
                    try {
                        listener(press);
                    } catch (error) {
                        console.error('[NacatamalOn] useUiList: a listener of a list threw; the others were still told.', error);
                    }
                }
                if (list.box.destroyed) return;
                try {
                    sendReport(list.box, 'row-press', { ...told, key: press.key, index: press.index, button: button.name });
                } catch (error) {
                    console.error(`[NacatamalOn] useUiList: whoever heard 'row-press' from '${list.box.name}' threw.`, error);
                }
            };
        },
    };
    return row;
};

/** Builds a row's box under the list's. It is the game's, not the author's: never written down. */
const build = (list: TList, row: TUiRow): void => {
    try {
        spawnBox(list.game, list.box, list.name, () => {
            setUiRow(getActiveBox()!, row);
            list.body(row.view);
        }, []);
    } finally {
        if (row.box !== null) row.box.spawned = true;
    }
};

/** Puts the boxes of the rows in order, first in their box (or after the one they follow). */
const arrange = (list: TList): void => {
    const children = list.box.children;
    const wanted: TBox[] = [];
    const putRows = (): void => {
        for (const row of list.rows) if (row.box !== null && !row.box.destroyed) wanted.push(row.box);
    };
    const mine = new Set(list.rows.map((row) => row.box));
    if (list.after === null) putRows();
    for (const child of children) {
        if (!mine.has(child)) wanted.push(child);
        if (child === list.after) putRows();
    }
    if (wanted.length === children.length && wanted.every((child, i) => child === children[i])) return;
    children.splice(0, children.length, ...wanted);
};

/** The box shown only while the list is empty, looked for until it is there. */
const showEmpty = (list: TList): void => {
    const name = list.options.empty;
    if (name === undefined) return;
    if (list.emptyBox === null || list.emptyBox.destroyed) {
        list.emptyBox = list.box.children.find((child) => child.name === name && uiRowAt(child) === undefined) ?? null;
    }
    if (list.emptyBox !== null) list.emptyBox.visible = list.stop !== null && list.rows.length === 0;
};

/**
 * Makes the rows what the list holds now: those whose item is gone go, those new are made, the rest
 * stay the boxes they were, in the list's order. `strict` lets what a row's body throws through, as
 * any body's does while its scene is built; otherwise it is said and the frame goes on.
 */
const sync = (list: TList, strict: boolean): void => {
    list.dirty = false;
    const items = list.items();
    if (items === null) return;
    const before = list.rows;
    // One that went by its place is that of its place, whatever it was called: not the item whose key
    // is the same word.
    const nameOf = (row: { key: string | number; byPlace: boolean; index: number }): string => (row.byPlace ? `place ${row.index}` : `${typeof row.key} ${row.key}`);
    const byKey = new Map(before.map((row) => [nameOf(row), row]));
    const made: TUiRow[] = [];
    const now = keysOf(list, items).map(({ key, byPlace }, index) => {
        const name = nameOf({ key, byPlace, index });
        let row = byKey.get(name);
        if (row === undefined) {
            row = newRow(list, key, byPlace, index, items[index]);
            made.push(row);
        } else {
            byKey.delete(name);
            row.key = key;
            row.index = index;
            row.item = items[index];
        }
        return row;
    });
    list.rows = now;
    try {
        for (const row of made) {
            try {
                build(list, row);
            } catch (error) {
                if (strict) throw error;
                console.error(`[NacatamalOn] useUiList: a row of the list on '${list.box.name}' threw while it was made.`, error);
            }
        }
    } finally {
        // What the rows show first: whether a button in one can take the focus may hang on it.
        for (const row of now) for (const show of [...row.shows]) show();
        // Those left over are gone: the focus of one goes to the row after it, or else before it, or
        // to the one now in its place.
        if (byKey.size > 0) {
            const focused = focusedButtonBox(list.game);
            if (focused !== null) {
                let holder: TBox | null = focused;
                while (holder !== null && holder.parent !== list.box) holder = holder.parent;
                const lost = holder === null ? -1 : before.findIndex((row) => row.box === holder && byKey.get(nameOf(row)) === row);
                if (lost >= 0) {
                    const stays = (row: TUiRow): boolean => byKey.get(nameOf(row)) !== row && row.box !== null && !row.box.destroyed;
                    const next = [...before.slice(lost + 1).filter(stays), ...before.slice(0, lost).filter(stays).reverse()];
                    const there = now[Math.min(lost, now.length - 1)];
                    if (there !== undefined && !next.includes(there)) next.push(there);
                    handFocusOver(list.game, focused, holder!, next.map((row) => row.box).filter((box): box is TBox => box !== null));
                }
            }
            for (const row of byKey.values()) {
                row.shows.clear();
                if (row.box !== null && !row.box.destroyed) destroy(row.box as never, { immediate: true });
            }
        }
        arrange(list);
        showEmpty(list);
    }
};

/** Starts listening to its store once it is there: whether it is. */
const listen = (list: TList): boolean => {
    if (list.stop !== null) return true;
    const store = getGameStore(list.options.store);
    if (store === null) return false;
    list.stop = store.subscribe(() => { list.dirty = true; });
    list.dirty = true;
    return true;
};

const drop = (list: TList): void => {
    list.stop?.();
    list.stop = null;
    listsOf.get(list.game)?.delete(list);
    if (listOfBox.get(list.box) !== list) return;
    listOfBox.delete(list.box);
    setUiListEmpty(list.box, undefined);
};

const keep = (list: TList): void => {
    const set = listsOf.get(list.game) ?? new Set();
    set.add(list);
    listsOf.set(list.game, set);
    list.box.cleanups.push(() => drop(list));
};

const newList = (game: TRuntimeStore, box: TBox, options: TUiListOptions, name: string, body: TRowBody, id: string): TList => {
    const list: TList = {
        id, box, game, options, path: options.field.split('.'), name, body, rows: [], items: () => storeItems(list), stop: null,
        dirty: false, press: [], emptyBox: null, runs: true, template: null, after: null,
    };
    return list;
};

/**
 * Shows a list on a box, as a `list` component does: `body` builds each row's box, called `name`.
 * The rows are made by `syncUiList`, or before the next layout. In a scene only shown (an editor's)
 * it is recorded and makes none.
 *
 * @internal
 */
export const attachUiList = (game: TRuntimeStore, box: TBox, options: TUiListOptions, name: string, body: TRowBody, id: string = nanoId(), template: TBoxNode | null = null): TUiListHandle => {
    if (listOfBox.has(box)) console.warn(`[NacatamalOn] useUiList: '${box.name}' shows a list already: one box shows one. Give the other a box of its own.`);
    const list = newList(game, box, options, name, body, id);
    list.template = template;
    listOfBox.set(box, list);
    setUiListEmpty(box, options.empty);
    list.runs = game.get('world').buildScripts !== 'attach';
    if (list.runs) keep(list);
    return {
        get rows() { return list.rows.map((row) => row.view); },
        onPress: (listener) => {
            list.press.push(listener);
            return () => {
                const at = list.press.indexOf(listener);
                if (at >= 0) list.press.splice(at, 1);
            };
        },
    };
};

/**
 * Makes a box's rows now, if its store is there: the scene being built has them from its start.
 *
 * @internal
 */
export const syncUiList = (box: TBox): void => {
    const list = listOfBox.get(box);
    if (list === undefined || listsOf.get(list.game)?.has(list) !== true) return;
    if (listen(list)) sync(list, true);
    else showEmpty(list);
};

/**
 * Brings every list of a game whose store changed since the last time up to date: run before each
 * layout, so however many changes a frame makes, its rows are worked out once.
 *
 * @internal
 */
export const stepUiLists = (game: TRuntimeStore): void => {
    const set = listsOf.get(game);
    if (set === undefined || set.size === 0) return;
    for (const list of [...set]) {
        if (list.box.destroyed) {
            drop(list);
            continue;
        }
        if (listen(list) && list.dirty) sync(list, false);
        else if (list.options.empty !== undefined && (list.emptyBox === null || list.emptyBox.destroyed)) showEmpty(list);
    }
};

/**
 * Stops the list of a box in a tree that will never run (a scene whose body failed): its cleanups
 * never run.
 *
 * @internal
 */
export const dropUiListOf = (box: TBox): void => {
    const list = listOfBox.get(box);
    if (list !== undefined) drop(list);
};

/**
 * A box's list, for writing a scene down: its component's id, its options and what its rows are made
 * of. `null` for a box with none, or one whose rows are made by code, which no document can say.
 *
 * @internal
 */
export const uiListOf = (box: TBox): { id: string; options: TUiListOptions; template: TBoxNode | null } | null => {
    const list = listOfBox.get(box);
    return list === undefined || (list.runs && list.template === null)
        ? null
        : { id: list.id, options: list.options, template: list.template };
};

/** The rows an editor shows a list with, by the list's box. */
const previews = new WeakMap<TBox, TList>();

/**
 * Shows rows on the list of a scene only shown (an editor's), after `after` (the box each row is
 * made from): `body` builds each, with its bindings showing its item. They are none of the
 * document's. Called again, those shown before go; with no `items`, that is all.
 *
 * @internal
 */
export const previewUiList = (game: TRuntimeStore, box: TBox, after: TBox, items: readonly unknown[], body: TRowBody): TBox[] => {
    const shown = previews.get(box);
    if (shown !== undefined) {
        previews.delete(box);
        for (const row of shown.rows) if (row.box !== null && !row.box.destroyed) destroy(row.box as never, { immediate: true });
    }
    const options = listOfBox.get(box)?.options;
    if (items.length === 0 || options === undefined || box.destroyed) return [];
    const list = newList(game, box, { store: options.store, field: options.field }, after.name, body, nanoId());
    list.items = () => items;
    list.after = after;
    previews.set(box, list);
    sync(list, false);
    return list.rows.map((row) => row.box).filter((each): each is TBox => each !== null);
};

/**
 * Shows a list of a store on this box: a box inside it for each item, made by `Row` when the item
 * comes and destroyed when it goes, in the list's order. Change the store and the rows follow before
 * the next frame is drawn, however many changes were made.
 *
 * The rows are laid out by this box's own `useUi`: one under another, in a `columns` grid, in one that
 * scrolls. `Row` is given its item, and reads it as it is now (`row.item`) whenever it needs to; what
 * only shows a field is simpler with `useUiBind({ from: 'row', field, to })`.
 *
 * - Give a `key` when items are sorted or taken out of the middle: each keeps its own box, with what
 *   it was doing, and a `layoutTransition` slides it to its new place.
 * - The focus on a row that goes passes to the next one, or to the one before when it was the last.
 * - A button pressed in a row is told by the list (`onPress`), and as the report `row-press` with the
 *   item's plain fields, its `key`, its `index` and the `button`'s name.
 *
 * Sorting and filtering are the game's: keep the list in the store as it is to be shown.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options The store, its field that holds the list, and what tells its items apart.
 * @param Row What makes the box of one item.
 * @returns The rows shown now, and who to tell of a press.
 *
 * @example
 * ```ts
 * import { createSprite, createText } from 'nacatamalon';
 * import { useButton, useUi, useUiBind, useUiList } from 'nacatamalon/ui';
 *
 * // bag.state.items = [{ id: 'potion', icon: 'items/potion.png', amount: 3 }, …]
 * const Slot = () => {
 *     useUi({ aspectRatio: 1, padding: 2 });
 *     createSprite({});
 *     createText({ text: '' });
 *     useButton();
 *     useUiBind({ from: 'row', field: 'icon', to: 'image' });
 *     useUiBind({ from: 'row', field: 'amount', to: 'text', format: { prefix: 'x' } });
 * };
 *
 * export const Bag = () => {
 *     useUi({ columns: 4, gap: 4, width: 120 });
 *     const list = useUiList<{ id: string }>({ store: 'bag', field: 'items', key: 'id' }, Slot);
 *     list.onPress(({ item }) => console.log('used', item.id));
 * };
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useUiList = <T = unknown>(options: TUiListOptions, Row: (row: TUiListRow<T>) => unknown): TUiListHandle<T> => {
    const box = getActiveBox();
    const game = getActiveGame();
    if (box === null || game === null) {
        throw outsideSceneBody('useUiList');
    }
    sceneOnly('useUiList');
    const name = Row.name !== undefined && Row.name !== '' ? Row.name : 'Row';
    const handle = attachUiList(game, box, options, name, Row as TRowBody);
    syncUiList(box);
    return handle as TUiListHandle<T>;
};
