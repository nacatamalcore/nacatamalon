import { textureByKey } from '../../loaders/texture/texture_by_key';
import { atlasFrame } from "../../atlas";
import { showFrame } from "../../atlas/set_sprite_frame";
import { whenLoaded } from "../../loaders";
import type { TLoadable } from "../../loaders";
import { getColor } from "../../color";
import { trackDrawableOwner } from "../../box";
import { getActiveBox, getActiveGame } from "../../store";
import { createRecord } from "../create_record";
import type { TTexture } from "../../loaders";
import type { TSprite, TSpriteOptions } from "./types";
import type { TSpriteAtlas } from "../../atlas";
import { listen } from "../../events/listen";
import { outsideSceneBody } from "../../utils/outside_scene_body";

/**
 * Finds the texture the options ask for: an explicit record wins, then a key looked up in this
 * game's cache. A key that is not there throws, because a key is always a deliberate reference and
 * a silent white square would hide the typo.
 */
const resolveTexture = (options: TSpriteOptions): TTexture | null => {
    if (options.texture !== undefined) {
        return typeof options.texture === 'string' ? textureByKey('createSprite', options.texture) : options.texture;
    }
    if (options.atlas !== undefined) {
        return options.atlas.texture;
    }
    return options.key === undefined ? null : textureByKey('createSprite', options.key);
};

/**
 * The window into the image and the image itself, whichever way they were asked for: a sheet plus
 * a frame number, or spelled out by hand. What is written explicitly wins, so a sprite can take
 * its picture from a sheet and still crop it differently.
 */
const resolveFrame = (options: TSpriteOptions) => {
    // No sheet, or one read from a file that has not arrived: nothing to work out yet. The
    // waiting is arranged below, once the record exists.
    if (options.atlas === undefined || options.atlas.frames === 0) {
        return { uvOffset: options.uvOffset, uvScale: options.uvScale };
    }

    const frame = atlasFrame(options.atlas, options.frame ?? 0);
    return {
        uvOffset: options.uvOffset ?? frame.uvOffset,
        uvScale: options.uvScale ?? frame.uvScale,
    };
};

const cleanSpriteOptions = (options: TSpriteOptions) => {
    const { width, height, smooth, blend, anchor, pivot, zIndex, flipX, flipY, tile, tileOffset, parallax, visible, material, uniforms, tint: tintOption = 'white' } = options;
    const tint = getColor(tintOption);
    const { uvOffset, uvScale } = resolveFrame(options);

    // Default transform
    const transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, ...options.transform };

    return { width, height, smooth, blend, anchor, pivot, zIndex, flipX, flipY, tile, tileOffset, parallax, visible, material, uniforms, uvOffset, uvScale, atlas: options.atlas, texture: resolveTexture(options), transform, tint };
};

/**
 * The two ways to call `createSprite`. Given a `width` and a `height` (a coloured rectangle, or a
 * picture drawn at a size of its own), the sprite that comes back has them as numbers, so
 * `paddle.width` can be used in sums straight away. Given neither, they stay optional: the size is
 * the picture's, and it is not known until the picture has loaded.
 *
 * @category Sprites
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCreateSprite = {
    (options: TSpriteOptions & { width: number; height: number }): TSprite & { width: number; height: number };
    (options: TSpriteOptions): TSprite;
};

/**
 * Where each sprite keeps its `frame` and `atlas`, behind the two fields that show them.
 */
const liveFields = new WeakMap<TSprite, { frame: number | undefined; atlas: TSpriteAtlas | undefined }>();

/**
 * The two fields, the same pair for every sprite. One pair for all of them, and laid on as each
 * sprite is made rather than over fields it already had: a sprite given functions of its own, or
 * fields turned into others after it was made, is one the browser stops holding as a plain record
 * and reads every field of slowly, the renderer's too, for every sprite every frame.
 */
const FRAME_FIELD: PropertyDescriptor = {
    configurable: true,
    enumerable: true,
    get(this: TSprite) {
        return liveFields.get(this)?.frame;
    },
    set(this: TSprite, next: number | undefined) {
        const fields = liveFields.get(this);
        if (fields === undefined) {
            return;
        }
        if (next !== undefined) showFrame(this, fields.atlas, next);
        fields.frame = next;
    },
};

const ATLAS_FIELD: PropertyDescriptor = {
    configurable: true,
    enumerable: true,
    get(this: TSprite) {
        return liveFields.get(this)?.atlas;
    },
    set(this: TSprite, next: TSpriteAtlas | undefined) {
        const fields = liveFields.get(this);
        if (fields === undefined) {
            return;
        }
        fields.atlas = next;
        if (next === undefined) {
            return;
        }
        if (fields.frame === undefined || (next.frames > 0 && fields.frame >= next.frames)) {
            // A frame the new sheet has: the first, when the old one was past its end.
            fields.frame = 0;
        }
        if (next.frames > 0) {
            showFrame(this, next, fields.frame);
            return;
        }
        // A sheet still on its way: shown when it lands, if it is still this sprite's sheet.
        const sprite = this;
        void whenLoaded(next as unknown as TLoadable).then(() => {
            if (fields.atlas === next) showFrame(sprite, next, fields.frame ?? 0);
        });
    },
};

/**
 * Makes `frame` and `atlas` show what they say the moment they are set, like every other field of a
 * sprite: `coin.frame = 3` shows frame 3 on the next frame, and `hero.atlas = attacking` the same
 * frame of the other sheet. Underneath, what a sprite draws is its image through a window
 * (`texture`, `uvOffset`, `uvScale`); these two are worked into that window as they are written, so
 * the window stays the one thing the renderer reads.
 *
 * Still plain to read and to save: both are ordinary enumerable values on the record, in the place
 * they had in it. The sprite is made again from `record`, field by field in the same order, with
 * these two laid on where they were.
 */
const liveFrame = <T extends TSprite>(record: T): T => {
    const sprite = {} as T;
    for (const key of Object.keys(record)) {
        if (key === 'frame') {
            Object.defineProperty(sprite, key, FRAME_FIELD);
        } else if (key === 'atlas') {
            Object.defineProperty(sprite, key, ATLAS_FIELD);
        } else {
            (sprite as Record<string, unknown>)[key] = (record as Record<string, unknown>)[key];
        }
    }
    liveFields.set(sprite, { frame: record.frame, atlas: record.atlas });
    return sprite;
};

/**
 * Puts a picture in the scene: an image from `useLoadTexture`, a frame of a sheet, or a plain
 * coloured rectangle when it has neither.
 *
 * It is placed by its anchor, its middle unless you say otherwise, so `transform: { x: 160, y: 120 }`
 * centres it there. Everything about it is a plain field you can change at any time
 * (`hero.transform.x += 1`, `hero.tint = red`), and the next frame shows it.
 *
 * @example
 * ```ts
 * export const Level: TSceneFn = () => {
 *     const texture = useLoadTexture({ src: '/assets/hero.png' });
 *     const hero = createSprite({ texture, transform: { x: 160, y: 120 } });
 *     // No picture: a coloured rectangle, placed by its top-left corner.
 *     createSprite({ width: 320, height: 16, tint: '#3a2a1a', anchor: { x: 0, y: 0 }, transform: { y: 224 } });
 *
 *     useUpdate((delta) => {
 *         hero.transform.rotation += delta;
 *     });
 *
 *     return createScene();
 * };
 * ```
 *
 * @param options - Its picture, size, place and look: see {@link TSpriteOptions}.
 * @returns The sprite. Change its fields to move or change it; `destroy(sprite)` removes it.
 *
 * @category Sprites
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createSprite = ((options: TSpriteOptions): TSprite => {
    // Checked before the options are cleaned: resolving a `key` needs the active game, and outside a
    // scene body the honest error is this one, not "no texture under that key".
    const box = getActiveBox();
    const store = getActiveGame();

    if (!box || !store) {
        throw outsideSceneBody('createSprite');
    }

    const { width, height, smooth, blend, anchor, pivot, zIndex, flipX, flipY, tile, tileOffset, parallax, visible, material, uniforms, uvOffset, uvScale, atlas, texture, transform, tint } = cleanSpriteOptions(options);

    // Create a record
    // The frame only means something with a sheet, and is kept so a saved scene keeps its picture.
    const frame = atlas !== undefined ? options.frame ?? 0 : undefined;
    // Left out when not given, rather than written as `undefined`, so a sprite that never mentions them
    // looks as it always did to whatever reads it.
    const extras = {
        ...(tile !== undefined ? { tile } : {}),
        ...(tileOffset !== undefined ? { tileOffset } : {}),
        ...(parallax !== undefined ? { parallax } : {}),
        ...(pivot !== undefined ? { pivot } : {}),
    };
    const sprite = liveFrame(createRecord('sprite', { width, height, smooth, blend, anchor, zIndex, flipX, flipY, ...extras, visible, material, uniforms, uvOffset, uvScale, atlas, frame, texture, transform, tint, destroyed: false }));
    if (options.tags !== undefined && options.tags.length > 0) Object.assign(sprite, { tags: [...options.tags] });

    box.drawables.push(sprite);

    // Where it ended up, kept outside the record so the record stays plain data. It is what lets
    // `destroy(sprite)` work later, from gameplay code, with no active scene to ask.
    trackDrawableOwner(sprite, box, store);

    // Events are not copied into the sprite: a function is the one thing plain data cannot hold. The
    // pointer keeps them, and forgets them when this part of the scene goes away.
    listen(sprite, options);

    // A sheet from a file only knows its grid once its image has landed, so the frame is set
    // then. Nothing is lost by waiting: the sprite has no image to draw until that same moment.
    // The frame it has by then, which a game may have changed while the image was on its way.
    if (options.atlas !== undefined && options.atlas.frames === 0) {
        const sheet = options.atlas;
        whenLoaded(sheet as unknown as TLoadable).then(() => {
            if (sprite.atlas === sheet) showFrame(sprite, sheet, sprite.frame ?? 0);
        });
    }

    // return the sprite
    return sprite;
}) as TCreateSprite;
