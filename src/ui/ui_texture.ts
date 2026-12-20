import type { TRuntimeStore } from '../store';
import type { TLoadedAtlas, TTexture } from '../loaders';
import { loadAtlas, loadTexture, newAtlas, newTexture, trackLoad } from '../loaders';
import { assetKey } from '../loaders/asset_key';
import { GAME, hold } from '../loaders/asset_holds';

/**
 * A picture the UI shows by its file, asked for once per game and file and kept for the game.
 *
 * @internal
 */
export const uiTextureFor = (store: TRuntimeStore, src: string): TTexture => {
    const key = assetKey(src);
    const { textures } = store.get('assets');
    let texture = textures.get(key);
    if (texture === undefined) {
        texture = newTexture(src, key);
        textures.set(key, texture);
        trackLoad(texture, loadTexture(store, texture));
    }
    hold(texture, GAME);
    return texture;
};

/**
 * A sheet the UI draws from by its file, asked for once per game and file and kept for the game.
 *
 * @internal
 */
export const uiAtlasFor = (store: TRuntimeStore, src: string): TLoadedAtlas => {
    const key = assetKey(src);
    const { atlases } = store.get('assets');
    let atlas = atlases.get(key);
    if (atlas === undefined) {
        atlas = newAtlas(src, key);
        atlases.set(key, atlas);
        trackLoad(atlas, loadAtlas(store, atlas));
    }
    hold(atlas, GAME);
    return atlas;
};
