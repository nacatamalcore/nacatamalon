import { spriteHeight, spriteWidth } from './sprite_size';
import type { TDrawSprite } from '../interface';

/**
 * How many times a repeated sprite lays its picture across itself, and where the pattern starts, in
 * pictures: what both backends hand their shader, so a pattern lands on the same pixels in each.
 *
 * `1, 1` and `0, 0` for a sprite that does not repeat, which the shader reads as "do not wrap".
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const spriteRepeat = (sprite: TDrawSprite): TSpriteRepeat => spriteRepeatInto(sprite, { tilesX: 1, tilesY: 1, shiftX: 0, shiftY: 0 });

/**
 * How a sprite repeats, as `spriteRepeat` works it out, written into `out`: for the writers that do
 * it for every sprite of a frame and keep one to write it into.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const spriteRepeatInto = (sprite: TDrawSprite, out: TSpriteRepeat): TSpriteRepeat => {
    out.tilesX = 1;
    out.tilesY = 1;
    out.shiftX = 0;
    out.shiftY = 0;
    if (sprite.tile !== true || sprite.texture === null) {
        return out;
    }
    // The picture's size in pixels: the frame of a sheet, or the whole image.
    const pictureWidth = sprite.texture.width * Math.abs(sprite.uvScale?.x ?? 1);
    const pictureHeight = sprite.texture.height * Math.abs(sprite.uvScale?.y ?? 1);
    if (pictureWidth <= 0 || pictureHeight <= 0) {
        return out;
    }
    out.tilesX = spriteWidth(sprite) / pictureWidth;
    out.tilesY = spriteHeight(sprite) / pictureHeight;
    out.shiftX = (sprite.tileOffset?.x ?? 0) / pictureWidth;
    out.shiftY = (sprite.tileOffset?.y ?? 0) / pictureHeight;
    return out;
};

/** @internal */
export type TSpriteRepeat = { tilesX: number; tilesY: number; shiftX: number; shiftY: number };
