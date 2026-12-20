import { DEFAULT_FONT_ATLAS_SIZE, isMipmapped } from '../../loaders';
import type { TRuntimeStore } from '../../store';
import type { TAssetEntry } from './types/t_asset_entry';
import type { TBoxNode } from './types/t_scene_doc';

/** The files the documents of each game listed, by key: one of each type at most. */
const entriesOf = new WeakMap<TRuntimeStore, Map<string, TAssetEntry[]>>();

/**
 * Keeps what a document listed, for writing down again a part of it nothing was built from.
 *
 * @internal
 */
export const noteAssetEntries = (store: TRuntimeStore, entries: readonly TAssetEntry[]): void => {
    const kept = entriesOf.get(store) ?? new Map<string, TAssetEntry[]>();
    for (const entry of entries) {
        kept.set(entry.key, [...(kept.get(entry.key) ?? []).filter((each) => each.type !== entry.type), entry]);
    }
    entriesOf.set(store, kept);
};

/**
 * An entry as the game holds its file: another document may have listed another file by the same key,
 * and the first one loaded is the one shown.
 */
const asHeld = (store: TRuntimeStore, entry: TAssetEntry): TAssetEntry => {
    const assets = store.get('assets');
    const from = <T extends { src: string }>(of: T, held: { src?: string } | undefined): T => (held?.src ? { ...of, src: held.src } : of);
    switch (entry.type) {
        case 'texture': {
            const held = assets.textures.get(entry.key);
            if (!held?.src) return entry;
            return { type: 'texture', key: entry.key, src: held.src, ...(isMipmapped(held) ? { mipmaps: true as const } : {}) };
        }
        case 'atlas': return from(entry, assets.atlases.get(entry.key));
        case 'shader': return from(entry, assets.shaders.get(entry.key));
        case 'particles': return from(entry, assets.particles.get(entry.key));
        case 'audio': return from(entry, assets.sounds.get(entry.key));
        case 'song': return from(entry, assets.songs.get(entry.key));
        case 'motion': return from(entry, assets.motions.get(entry.key));
        case 'machine': return from(entry, assets.machines.get(entry.key));
        case 'font': {
            const held = assets.fonts.get(entry.key);
            if (!held?.src) return entry;
            return { type: 'font', key: entry.key, src: held.src, ...(held.size !== DEFAULT_FONT_ATLAS_SIZE ? { size: held.size } : {}) };
        }
        case 'bitmap-font': {
            const held = assets.bitmapFonts.get(entry.key);
            return held?.src ? { ...entry, json: held.src, atlas: held.texture?.src || entry.atlas } : entry;
        }
        case 'geometry': {
            const source = assets.geometries.get(entry.key)?.source ?? null;
            return source === null ? entry : { ...entry, source };
        }
        // Named by its own path, or a plugin's to read.
        case 'tilemap':
        case 'plugin': return entry;
        default: {
            const never: never = entry;
            return never;
        }
    }
};

/** What each field of a component names, when files of several types go by the same key. */
const TYPE_OF = new Map<string, readonly TAssetEntry['type'][]>([
    ['texture', ['texture']],
    ['emissiveTexture', ['texture']],
    ['atlas', ['atlas']],
    ['icons', ['atlas']],
    ['font', ['font', 'bitmap-font']],
    ['audio', ['audio']],
    ['song', ['song']],
    ['motion', ['motion']],
    // An effect of particles on a box, a shader in a material.
    ['effect', ['particles', 'shader']],
    ['geometry', ['geometry']],
]);

/**
 * What a node of a document names among the files its game's documents listed: its pictures, its
 * fonts, its sounds, and those of the boxes in it.
 *
 * @internal
 */
export const assetEntriesIn = (store: TRuntimeStore, node: TBoxNode): TAssetEntry[] => {
    const kept = entriesOf.get(store);
    if (kept === undefined) return [];
    const found = new Set<TAssetEntry>();
    const look = (value: unknown, field: string): void => {
        if (typeof value === 'string') {
            const named = kept.get(value) ?? [];
            const ofField = named.filter((entry) => TYPE_OF.get(field)?.includes(entry.type));
            for (const entry of ofField.length > 0 ? ofField : named) found.add(entry);
        } else if (typeof value === 'object' && value !== null) {
            for (const [name, each] of Object.entries(value)) look(each, Array.isArray(value) ? field : name);
        }
    };
    look(node, '');
    return [...found].map((entry) => asHeld(store, entry));
};
