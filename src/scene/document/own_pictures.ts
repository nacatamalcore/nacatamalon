import type { TRuntimeStore } from '../../store';
import { pictureOwner } from '../../gameobjects/sprite_texture/create_sprite_texture';
import { rootOf } from '../../box/root_of';
import { isSceneStopped } from '../stopped_scenes';
import type { TBoxNode } from './types/t_scene_doc';

/** The fields that name a picture, whatever component they are in: `texture`, `emissiveTexture`, `backgroundImage`. */
const NAMES_A_PICTURE = /texture$|^backgroundImage$/i;

const renameIn = (value: unknown, renamed: ReadonlyMap<string, string>): void => {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
        for (const each of value) renameIn(each, renamed);
        return;
    }
    const record = value as Record<string, unknown>;
    for (const [key, held] of Object.entries(record)) {
        if (typeof held === 'string') {
            if (NAMES_A_PICTURE.test(key) && renamed.has(held)) record[key] = renamed.get(held);
        } else {
            renameIn(held, renamed);
        }
    }
};

/**
 * Gives a copy made while the game runs pictures of its own (`createSpriteTexture`): one whose name an
 * object alive already draws into takes the next free (`atm`, `atm-2`), and what in the copy shows it
 * shows the copy's. Two drawing into one would show the same, and a press on either screen would be
 * the last one's. A name let go of is used again, so copies that come and go add no pictures.
 *
 * Changes `node`, which is the copy's own.
 *
 * @internal
 */
export const ownPictures = (node: TBoxNode, store: TRuntimeStore): void => {
    const { textures } = store.get('assets');
    const mine = new Set<string>();
    const gather = (box: TBoxNode): void => {
        for (const component of box.components) if (component.type === 'sprite-texture') mine.add(component.key);
        box.children.forEach(gather);
    };
    gather(node);
    const alive = (key: string): boolean => {
        const texture = textures.get(key);
        const owner = texture === undefined ? null : pictureOwner(texture);
        // A scene that stopped lets go of its names without destroying its boxes.
        return owner !== null && !isSceneStopped(rootOf(owner));
    };
    const renamed = new Map<string, string>();
    for (const key of mine) {
        if (!alive(key)) continue;
        let n = 2;
        while (mine.has(`${key}-${n}`) || alive(`${key}-${n}`)) n++;
        mine.add(`${key}-${n}`);
        renamed.set(key, `${key}-${n}`);
    }
    if (renamed.size === 0) return;
    const visit = (box: TBoxNode): void => {
        for (const component of box.components) {
            // A behaviour's settings and the rules are the game's own words.
            if (component.type === 'script' || component.type === 'rules') continue;
            if (component.type === 'sprite-texture') component.key = renamed.get(component.key) ?? component.key;
            else renameIn(component, renamed);
        }
        box.children.forEach(visit);
    };
    visit(node);
};
