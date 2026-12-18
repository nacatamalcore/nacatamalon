import type { TRuntimeStore } from '../store';
import type { TTexture } from '../loaders';
import { loadTexture, newTexture, trackLoad } from '../loaders';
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
