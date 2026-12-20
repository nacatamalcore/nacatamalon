import { ownerOfDrawable } from '../box/drawable_owner';
import { rootOf } from '../box/root_of';
import { isShownOnlyBox } from '../game_systems/game_systems';
import { isSceneStopped } from '../scene/stopped_scenes';
import { languageRevision, textOfKey } from './language_state';
import type { TBox } from '../box/types/t_box';
import type { TText } from '../gameobjects/text/types/t_text';
import type { TRuntimeStore } from '../store';
import type { TLanguageValues } from './types/t_language';

/** What a text with a key was last written from. */
type TKeyed = {
    key: string;
    values: TLanguageValues;
    rich: boolean;
    revision: number;
    /** What its author wrote: shown while no language has its key, and what a scene saves. */
    sample: string;
    written: string;
    /** In a scene only shown (an editor's), where words written on it are its author's. */
    authored: boolean;
};

/** The texts with a key of each game: none in a game that gives none, which then never looks. */
const byGame = new WeakMap<TRuntimeStore, Set<TText>>();
const keyed = new WeakMap<TText, TKeyed>();

/** The boxes whose texts are let go of as they leave. */
const watched = new WeakSet<TBox>();

const NO_VALUES: TLanguageValues = {};

const sameValues = (a: TLanguageValues, b: TLanguageValues): boolean => {
    let count = 0;
    for (const name in b) {
        if (!Object.is(a[name], b[name])) return false;
        count++;
    }
    for (const _ in a) count--;
    return count === 0;
};

/** Writes on a text what its key says now, when any of it changed. */
const write = (store: TRuntimeStore, text: TText, note: TKeyed, revision: number): void => {
    const key = text.textKey!;
    const values = text.textValues ?? NO_VALUES;
    const rich = text.rich === true;
    if (note.revision === revision && note.key === key && note.rich === rich && sameValues(note.values, values)) return;
    note.key = key;
    note.rich = rich;
    note.revision = revision;
    note.values = { ...values };
    note.written = textOfKey(store, key, values, rich) ?? note.sample;
    text.text = note.written;
};

/** Stops writing on a text. */
const letGo = (store: TRuntimeStore | undefined, text: TText): void => {
    if (store !== undefined) byGame.get(store)?.delete(text);
    keyed.delete(text);
};

/**
 * Stops writing on the texts of a box that leaves, or of one in a tree that will never run (a scene
 * whose body failed), whose cleanups never do.
 *
 * @internal
 */
export const dropKeyedTextsOf = (store: TRuntimeStore, box: TBox): void => {
    for (const drawable of box.drawables) if (drawable.type === 'text') letGo(store, drawable);
};

/**
 * Starts writing on a text what its `textKey` says, and again whenever that changes. What it says now
 * is its sample.
 *
 * @internal
 */
export const followKey = (store: TRuntimeStore, text: TText): void => {
    const owner = ownerOfDrawable(text);
    if (owner !== undefined) {
        const { box } = owner;
        // Gone already: something that was still on its way spoke to it.
        if (box.destroyed || isSceneStopped(rootOf(box))) return;
        if (!watched.has(box)) {
            watched.add(box);
            // A scene that stops takes its texts with it, and they are not marked as destroyed.
            box.cleanups.push(() => dropKeyedTextsOf(store, box));
        }
    }
    let texts = byGame.get(store);
    if (texts === undefined) {
        texts = new Set();
        byGame.set(store, texts);
    }
    texts.add(text);
    const note: TKeyed = {
        key: '', values: NO_VALUES, rich: false, revision: -1, sample: text.text, written: text.text,
        authored: owner !== undefined && isShownOnlyBox(store, owner.box),
    };
    keyed.set(text, note);
    write(store, text, note, languageRevision(store));
};

/**
 * Brings every text with a key what it says now: run before each layout.
 *
 * @internal
 */
export const stepKeyedTexts = (store: TRuntimeStore): void => {
    const texts = byGame.get(store);
    if (texts === undefined || texts.size === 0) return;
    const revision = languageRevision(store);
    for (const text of texts) {
        const note = keyed.get(text);
        if (text.destroyed || note === undefined || text.textKey === undefined || text.textKey === '') {
            letGo(store, text);
            continue;
        }
        if (text.text !== note.written) {
            if (!note.authored) {
                // The game wrote words of its own over it: they are what it says from now on.
                text.textKey = undefined;
                text.textValues = undefined;
                letGo(store, text);
                continue;
            }
            note.sample = text.text;
            note.revision = -1;
        }
        write(store, text, note, revision);
    }
};

/**
 * What a text's author wrote on it, for saving it: its sample when it has a key, whatever language it
 * is shown in.
 *
 * @internal
 */
export const authoredWords = (text: TText): string => {
    const note = keyed.get(text);
    return note === undefined || text.textKey === undefined || text.textKey === '' || text.text !== note.written ? text.text : note.sample;
};

/**
 * Takes a text's key from it: what it says is its own from now on, whatever the language.
 *
 * @internal
 */
export const dropKey = (text: TText): void => {
    if (text.textKey === undefined && !keyed.has(text)) return;
    text.textKey = undefined;
    text.textValues = undefined;
    letGo(ownerOfDrawable(text)?.store, text);
};

/**
 * Gives a text a key to say, with what fills its gaps.
 *
 * @internal
 */
export const giveKey = (text: TText, key: string, values: TLanguageValues | undefined, sample?: string): void => {
    const store = ownerOfDrawable(text)?.store;
    const followed = keyed.get(text);
    // Its sample goes on being its own, not what it said in some language.
    const own = sample ?? authoredWords(text);
    text.textKey = key;
    text.textValues = values;
    if (store === undefined) return;
    if (followed !== undefined && sample === undefined && text.text === followed.written) {
        write(store, text, followed, languageRevision(store));
        return;
    }
    text.text = own;
    followKey(store, text);
};
