import type { TBox } from '../../box/types/t_box';
import type { TRuntimeStore } from '../../store';
import { getActiveBox, getActiveGame } from '../../store';
import { getGameStore } from '../../game_store/store_registry';
import { ownTexts, setText } from '../../box/set_text';
import { nanoId } from '../../utils/nano_id';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import { sceneOnly } from '../../game_systems/game_systems';
import { documentComponentIds } from '../../scene/document/built_from';
import type { TSprite } from '../../gameobjects/sprite/types/t_sprite';
import { buttonOf } from '../focus';
import { languageRevision, numbersNow, textOfKey } from '../../language/language_state';
import { numberInWords } from '../../language/fill_text';
import { uiRowOf } from '../list/ui_rows';
import type { TUiRow } from '../list/ui_rows';
import { uiTextureFor } from '../ui_texture';
import type { TUiBindFormat, TUiBindOptions, TUiBindTarget, TUiBindWhen } from './types/t_ui_bind';

const TARGETS: readonly TUiBindTarget[] = ['text', 'visible', 'disabled', 'selected', 'value', 'max', 'image'];
const OPS: ReadonlyArray<TUiBindWhen['op']> = ['==', '!=', '<', '<=', '>', '>='];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** What a field's path goes through: an object or a list (`'players.0.hp'`). */
const isHolder = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const numberOf = (value: unknown): number | undefined => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
};

/**
 * A binding as a file wrote it, or `null` when it does not say a store (or its row), a field and what
 * it writes.
 *
 * @internal
 */
export const parseUiBind = (raw: Record<string, unknown>): TUiBindOptions | null => {
    const store = typeof raw.store === 'string' ? raw.store.trim() : '';
    const field = typeof raw.field === 'string' ? raw.field.trim() : '';
    const to = raw.to as TUiBindTarget;
    const row = raw.from === 'row';
    if ((store === '' && !row) || field === '' || !TARGETS.includes(to)) return null;
    const bind: TUiBindOptions = row ? { from: 'row', field, to } : { store, field, to };
    if (isObject(raw.format)) {
        const format: TUiBindFormat = {};
        if (typeof raw.format.prefix === 'string' && raw.format.prefix !== '') format.prefix = raw.format.prefix;
        if (typeof raw.format.suffix === 'string' && raw.format.suffix !== '') format.suffix = raw.format.suffix;
        const digits = numberOf(raw.format.digits);
        if (digits !== undefined && digits > 0) format.digits = Math.min(20, Math.round(digits));
        const decimals = numberOf(raw.format.decimals);
        if (decimals !== undefined && decimals >= 0) format.decimals = Math.min(10, Math.round(decimals));
        if (raw.format.percent === true) format.percent = true;
        if (raw.format.time === 'mm:ss') format.time = 'mm:ss';
        if (typeof raw.format.textKey === 'string' && raw.format.textKey.trim() !== '') format.textKey = raw.format.textKey.trim();
        if (Object.keys(format).length > 0) bind.format = format;
    }
    if (isObject(raw.when) && OPS.includes(raw.when.op as TUiBindWhen['op'])) {
        const value = raw.when.value;
        if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
            bind.when = { op: raw.when.op as TUiBindWhen['op'], value };
        }
    }
    return bind;
};

/**
 * A field's value as a binding writes it in words (`TUiBindFormat`).
 *
 * @internal
 */
export const formatUiValue = (value: unknown, format: TUiBindFormat | undefined, store?: TRuntimeStore, rich = false): string => {
    const numbers = store === undefined ? undefined : numbersNow(store);
    let words: string;
    if (typeof value === 'number' && Number.isFinite(value)) {
        if (format?.time === 'mm:ss') {
            const seconds = Math.max(0, Math.floor(value));
            words = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
        } else {
            const number = format?.percent === true ? value * 100 : value;
            const negative = number < 0;
            let body = format?.decimals !== undefined ? Math.abs(number).toFixed(format.decimals) : String(Math.abs(number));
            if (format?.digits !== undefined) {
                const [whole, part] = body.split('.');
                body = whole.padStart(format.digits, '0') + (part === undefined ? '' : `.${part}`);
            }
            // With zeros before, it is a counter's and not a number read: no marks between its thousands.
            const written = numberInWords(number, format?.digits !== undefined && numbers !== undefined ? { decimal: numbers.decimal } : numbers, body);
            words = `${negative ? '-' : ''}${written}${format?.percent === true ? '%' : ''}`;
        }
    } else {
        words = value === undefined || value === null ? '' : String(value);
    }
    if (format?.textKey !== undefined && store !== undefined) {
        const given = typeof value === 'number' ? value : words;
        const key = format.textKey.replaceAll('{value}', String(value ?? ''));
        words = textOfKey(store, key, { n: given, value: given }, rich, { n: words, value: words }) ?? words;
    }
    return `${format?.prefix ?? ''}${words}${format?.suffix ?? ''}`;
};

/** Whether a field says yes to a binding: compared as its `when` says, or taken as it is. */
const says = (value: unknown, when: TUiBindWhen | undefined): boolean => {
    if (when === undefined) return typeof value === 'boolean' ? value : value !== 0 && value !== '' && value !== null && value !== undefined;
    const other = when.value;
    switch (when.op) {
        case '==': return value === other;
        case '!=': return value !== other;
        case '<': return (value as number) < (other as number);
        case '<=': return (value as number) <= (other as number);
        case '>': return (value as number) > (other as number);
        case '>=': return (value as number) >= (other as number);
    }
};

const valueAt = (state: unknown, path: readonly string[]): unknown => {
    let at = state;
    for (const part of path) {
        if (!isHolder(at)) return undefined;
        at = at[part];
    }
    return at;
};

type TBind = {
    id: string;
    box: TBox;
    options: TUiBindOptions;
    /** What stops it listening, once it found its store. */
    stop: (() => void) | null;
    /** The game it is in. */
    game: TRuntimeStore;
    /** The row of a list it reads, one that does. */
    row: TUiRow | null;
    /** For a `selected` binding, what it last gave its button: a toggle pressed since is written back. */
    selected?: boolean;
};

/** Each box's bindings, for writing a scene down. */
const bindsOfBox = new WeakMap<TBox, TBind[]>();
/** The bindings of each game still waiting for their store to be made. */
const waiting = new WeakMap<TRuntimeStore, Set<TBind>>();

/**
 * The bindings of each game that had nothing to write on yet (a text or a button made after them):
 * written again before each layout until they have.
 */
const unshown = new WeakMap<TRuntimeStore, Set<TBind>>();

/** The `selected` bindings of each game, both ways (no `when`): looked at for a toggle pressed. */
const toggles = new WeakMap<TRuntimeStore, Set<TBind>>();

/**
 * The `text` bindings of each game, which write again when its language changes, and the revision of
 * its language they last wrote in.
 */
const worded = new WeakMap<TRuntimeStore, { binds: Set<TBind>; revision: number }>();

/** The numbers bindings gave a box: a control's `value` and `max`. */
const numbers = new WeakMap<TBox, TBoundNumbers>();

/**
 * The numbers bindings gave a box, each with how many times it was given: a binding made again with
 * the same number still gives it.
 */
type TBoundNumbers = { value?: number; max?: number; valueGiven: number; maxGiven: number };

/**
 * The `value` and `max` bindings gave a box, for a control to show.
 *
 * @internal
 */
export const uiBoundNumbers = (box: TBox): Readonly<TBoundNumbers> | undefined => numbers.get(box);

/** Writes what a field is now on its box, as the binding says, and notes whether it had where to. */
const show = (bind: TBind, value: unknown): void => {
    const shown = showOn(bind, value);
    const set = unshown.get(bind.game);
    if (shown) {
        set?.delete(bind);
    } else if (!bind.box.destroyed) {
        const kept = set ?? new Set();
        kept.add(bind);
        unshown.set(bind.game, kept);
    }
};

/** The sprites a binding hid for having no picture to show: shown again when there is one. */
const emptied = new WeakSet<TSprite>();

/** The sheet of each sprite a binding shows another picture on: its frames, for a number again. */
const sheets = new WeakMap<TSprite, { atlas: TSprite['atlas']; texture: TSprite['texture'] }>();

/** Shows a picture on a box's own first sprite: `false` while it has none, or the picture has not come. */
const showImage = (store: TRuntimeStore, box: TBox, value: unknown): boolean => {
    const own = documentComponentIds(box, 'sprite');
    const sprite = box.drawables.find((drawable): drawable is TSprite => drawable.type === 'sprite' && (own === null || own.has(drawable.id)));
    if (sprite === undefined) return false;
    const src = typeof value === 'string' ? value.trim() : value;
    if (src === '' || (typeof src !== 'string' && typeof src !== 'number')) {
        if (sprite.visible !== false) {
            sprite.visible = false;
            emptied.add(sprite);
        }
        return true;
    }
    if (typeof src === 'number') {
        const sheet = sprite.atlas === undefined ? sheets.get(sprite) : undefined;
        if (sheet !== undefined) {
            sprite.atlas = sheet.atlas;
            sprite.texture = sheet.texture;
            sheets.delete(sprite);
        }
        if (sprite.atlas === undefined) return false;
        sprite.frame = Math.max(0, Math.floor(src));
    } else {
        // One the game loaded, by its key; else a file or an address, loaded now. A plain word with
        // no such key is one still to be loaded: looked for again.
        const texture = store.get('assets').textures.get(src) ?? (/[./:]/.test(src) ? uiTextureFor(store, src) : undefined);
        if (texture === undefined) return false;
        if (sprite.atlas !== undefined) {
            sheets.set(sprite, { atlas: sprite.atlas, texture: sprite.texture });
            sprite.atlas = undefined;
            sprite.frame = undefined;
            sprite.uvOffset = undefined;
            sprite.uvScale = undefined;
        }
        sprite.texture = texture;
    }
    if (emptied.delete(sprite)) sprite.visible = true;
    return true;
};

/** `false` when its box has nothing yet to write it on. */
const showOn = (bind: TBind, value: unknown): boolean => {
    const { box, options } = bind;
    if (box.destroyed) return true;
    switch (options.to) {
        case 'text':
            // Its text not made yet (a text component after it): written once it is.
            if (ownTexts(box).length === 0) return false;
            return setText(box, formatUiValue(value, options.format, bind.game, ownTexts(box)[0]!.rich === true));
        case 'visible':
            box.visible = says(value, options.when);
            return true;
        case 'disabled': {
            const button = buttonOf(box);
            if (button === null) return false;
            button.options.disabled = says(value, options.when);
            return true;
        }
        case 'selected': {
            const button = buttonOf(box);
            if (button === null) return false;
            bind.selected = says(value, options.when);
            button.options.selected = bind.selected;
            return true;
        }
        case 'image': return showImage(bind.game, box, value);
        case 'value':
        case 'max': {
            const number = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
            const kept = numbers.get(box) ?? { valueGiven: 0, maxGiven: 0 };
            kept[options.to] = number;
            if (options.to === 'value') kept.valueGiven++;
            else kept.maxGiven++;
            numbers.set(box, kept);
            return true;
        }
    }
    return true;
};

const storeOf = (bind: TBind) => (bind.options.store === undefined ? null : getGameStore(bind.options.store));

/** What the field it reads is now. */
const valueNow = (bind: TBind): unknown =>
    valueAt(bind.row !== null ? bind.row.item : storeOf(bind)?.get(), bind.options.field.split('.'));

/** Starts showing a field of the row it is in, again whenever the list finds it changed. */
const listenRow = (bind: TBind): boolean => {
    const row = uiRowOf(bind.box);
    if (row === null) {
        console.warn(`[NacatamalOn] useUiBind: '${bind.box.name}' shows '${bind.options.field}' of its row, and it is in no row of a list: put it in what useUiList (a List) makes each row of.`);
        return true;
    }
    bind.row = row;
    const path = bind.options.field.split('.');
    let last = valueAt(row.item, path);
    const again = (): void => {
        const value = valueAt(row.item, path);
        if (Object.is(value, last)) return;
        last = value;
        show(bind, value);
    };
    row.shows.add(again);
    bind.stop = () => { row.shows.delete(again); };
    show(bind, last);
    return true;
};

/** Starts listening to its store, when it is there: `false` when it is not yet. */
const listen = (bind: TBind): boolean => {
    if (bind.options.from === 'row') return listenRow(bind);
    const store = storeOf(bind);
    if (store === null) return false;
    const path = bind.options.field.split('.');
    show(bind, valueAt(store.get(), path));
    bind.stop = store.subscribe((state: unknown) => valueAt(state, path), (value: unknown) => show(bind, value));
    return true;
};

/**
 * Binds a box to a field of a store, as a `bind` component does. Recorded, and not listening, in a
 * scene only shown (an editor's): what it would write is the game's, never the scene's.
 *
 * @internal
 */
export const attachUiBind = (store: TRuntimeStore, box: TBox, options: TUiBindOptions, id: string = nanoId()): () => void => {
    const bind: TBind = { id, box, options, stop: null, game: store, row: null };
    const list = bindsOfBox.get(box) ?? [];
    list.push(bind);
    bindsOfBox.set(box, list);
    const stop = (): void => {
        bind.stop?.();
        bind.stop = null;
        waiting.get(store)?.delete(bind);
        unshown.get(store)?.delete(bind);
        toggles.get(store)?.delete(bind);
        worded.get(store)?.binds.delete(bind);
        const kept = bindsOfBox.get(box);
        if (kept !== undefined) bindsOfBox.set(box, kept.filter((other) => other !== bind));
    };
    box.cleanups.push(stop);
    // In a scene only shown, only in a row an editor shows it with, which is none of the scene's.
    if (store.get('world').buildScripts === 'attach' && !(options.from === 'row' && uiRowOf(box) !== null)) return stop;
    if (options.to === 'text') {
        const texts = worded.get(store) ?? { binds: new Set(), revision: languageRevision(store) };
        texts.binds.add(bind);
        worded.set(store, texts);
    }
    if (options.to === 'selected' && options.when === undefined) {
        const set = toggles.get(store) ?? new Set();
        set.add(bind);
        toggles.set(store, set);
    }
    if (!listen(bind)) {
        const set = waiting.get(store) ?? new Set();
        set.add(bind);
        waiting.set(store, set);
    }
    return stop;
};

/**
 * Stops a box's bindings in a tree that will never run (a scene whose body failed): its cleanups
 * never run.
 *
 * @internal
 */
export const dropUiBindsOf = (box: TBox): void => {
    for (const bind of bindsOfBox.get(box) ?? []) {
        bind.stop?.();
        bind.stop = null;
        waiting.get(bind.game)?.delete(bind);
        unshown.get(bind.game)?.delete(bind);
        toggles.get(bind.game)?.delete(bind);
        worded.get(bind.game)?.binds.delete(bind);
    }
};

/**
 * Starts the bindings whose store has been made since: run before each layout.
 *
 * @internal
 */
export const stepUiBinds = (store: TRuntimeStore): void => {
    const set = waiting.get(store);
    if (set !== undefined && set.size > 0) {
        for (const bind of [...set]) {
            if (bind.box.destroyed) {
                set.delete(bind);
            } else if (listen(bind)) {
                set.delete(bind);
            }
        }
    }
    // Another language since: every text bound to a field says it in that one.
    const texts = worded.get(store);
    if (texts !== undefined && texts.revision !== languageRevision(store)) {
        texts.revision = languageRevision(store);
        for (const bind of texts.binds) {
            if (!bind.box.destroyed && bind.stop !== null) show(bind, valueNow(bind));
        }
    }
    // A toggle the player pressed since: whether it is on, into its field.
    const pressed = toggles.get(store);
    if (pressed !== undefined && pressed.size > 0) {
        for (const bind of pressed) {
            if (bind.box.destroyed || bind.stop === null || bind.selected === undefined) continue;
            const button = buttonOf(bind.box);
            if (button === null) continue;
            const now = button.options.selected === true;
            if (now === bind.selected) continue;
            bind.selected = now;
            writeField(bind, now);
        }
    }
    // What had nothing to write on yet, written again now that it may.
    const missed = unshown.get(store);
    if (missed !== undefined && missed.size > 0) {
        for (const bind of [...missed]) {
            if (bind.box.destroyed || bind.stop === null || (bind.row === null && storeOf(bind) === null)) {
                missed.delete(bind);
                continue;
            }
            show(bind, valueNow(bind));
        }
    }
};

/**
 * A box's bindings, for writing a scene down: each one's component id and options.
 *
 * @internal
 */
export const uiBindsOf = (box: TBox): ReadonlyArray<{ id: string; options: TUiBindOptions }> => bindsOfBox.get(box) ?? [];

/**
 * Writes a number into the field a box's `value` binding reads: a slider moved by the player. `false`
 * when it has none, or its store is not there.
 *
 * @internal
 */
export const writeUiBound = (box: TBox, value: number): boolean => {
    const bind = bindsOfBox.get(box)?.find((one) => one.options.to === 'value');
    return bind === undefined ? false : writeField(bind, value);
};

/** Writes a value into the field a binding reads: `false` when its store is not there. */
const writeField = (bind: TBind, value: unknown): boolean => {
    const path = bind.options.field.split('.');
    const last = path.pop()!;
    const change = (state: unknown): void => {
        const holder = valueAt(state, path);
        // Into a list only at a place it has: a path never makes one longer.
        if (Array.isArray(holder)) {
            const index = Number(last);
            if (Number.isInteger(index) && index >= 0 && index < holder.length) holder[index] = value;
        } else if (isHolder(holder)) {
            holder[last] = value;
        }
    };
    if (bind.row !== null) {
        if (!bind.row.write(change)) return false;
        // Shown at once, as a store's own field is, and not when the list is next worked out.
        for (const again of [...bind.row.shows]) again();
        return true;
    }
    const store = storeOf(bind);
    if (store === null) return false;
    store.set(change);
    return true;
};

/**
 * Binds this box to a field of a store: whenever the field changes, the box shows it, its first
 * text's words (`to: 'text'`, written as `format` says), whether it is shown (`'visible'`), whether
 * its button can be used (`'disabled'`, compared as `when` says), whether its toggle button is on
 * (`'selected'`), or a control's `value` or `max`. A slider's `value` and a toggle's `selected`
 * (without `when`) go both ways: what the player does is written into the field. The store is found
 * by its name, also once it is made later; the binding stops with the box. `to: 'image'` shows a
 * picture on its first sprite.
 *
 * In a row of a list (`useUiList`), `from: 'row'` in place of the store reads a field of the row's item.
 *
 * What it writes is the game's: a scene only shown (an editor's) is left as it was written.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param options The store, the field, and what it writes.
 * @returns What stops it.
 *
 * @example
 * ```ts
 * import { createText } from 'nacatamalon';
 * import { useUi, useUiBind } from 'nacatamalon/ui';
 *
 * export function Timer() {
 *     useUi();
 *     createText({ text: '00:00' });
 *     useUiBind({ store: 'match', field: 'secondsLeft', to: 'text', format: { time: 'mm:ss' } });
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useUiBind = (options: TUiBindOptions): () => void => {
    const box = getActiveBox();
    const store = getActiveGame();
    if (box === null || store === null) {
        throw outsideSceneBody('useUiBind');
    }
    sceneOnly('useUiBind');
    return attachUiBind(store, box, options);
};
