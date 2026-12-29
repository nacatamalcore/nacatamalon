import { decodePng } from '../../pixels/decode_png';
import type { TTexture } from './types/t_texture';

/** How much of a file is looked at: its header, and room for the colour profile some carry first. */
const HEAD_BYTES = 4096;

/** The most pixels a file is read whole for: 256 by 256. */
const MOST_READ = 65536;

/** The textures known to have no see-through pixel. Kept beside the record, like `mipmapped`. */
const solid = new WeakSet<object>();

const word = (bytes: Uint8Array, at: number): string => String.fromCharCode(bytes[at] ?? 0, bytes[at + 1] ?? 0, bytes[at + 2] ?? 0, bytes[at + 3] ?? 0);

/** A PNG with no alpha of its own and no colour named as see-through, which comes before its pixels. */
const solidPng = (bytes: Uint8Array): boolean => {
    const kind = bytes[25];
    if (kind !== 0 && kind !== 2 && kind !== 3) {
        return false;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
        const name = word(bytes, at + 4);
        if (name === 'tRNS') return false;
        if (name === 'IDAT') return true;
    }
    return false;
};

/** A WebP by its first piece: a lossy one alone has no alpha, the others say so in a bit. */
const solidWebp = (bytes: Uint8Array): boolean => {
    switch (word(bytes, 12)) {
        case 'VP8 ': return true;
        case 'VP8L': return (bytes[24]! & 0x10) === 0;
        case 'VP8X': return (bytes[20]! & 0x10) === 0;
        default: return false;
    }
};

/**
 * Whether the start of a picture's file says it has no see-through pixel. Only the header is read, so
 * one saved with an alpha it does not use says no: what is not known is never taken for solid.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const saysSolid = (bytes: Uint8Array): boolean => {
    if (bytes.length < 30) {
        return false;
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return true;
    }
    if (bytes[0] === 0x89 && word(bytes, 1).startsWith('PNG')) {
        return solidPng(bytes);
    }
    return word(bytes, 0) === 'RIFF' && word(bytes, 8) === 'WEBP' && solidWebp(bytes);
};

/**
 * Whether a picture saved with an alpha is worth reading whole to know if it uses it: a small PNG, as
 * pixel art is, that `decodePng` reads as the card gets it. Not one of 16 bits, whose alpha it cuts.
 */
const worthReading = (bytes: Uint8Array): boolean => {
    if (bytes.length < 30 || bytes[0] !== 0x89 || !word(bytes, 1).startsWith('PNG') || bytes[24] === 16 || bytes[28] !== 0) {
        return false;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return view.getUint32(16) * view.getUint32(20) <= MOST_READ;
};

/** The files of the textures nobody has needed to know about yet, or that are being read. */
const unread = new WeakMap<object, Blob>();
const reading = new WeakSet<Blob>();
/** The last file asked to be read: one at a time, each after the frame. */
let last: Promise<void> = Promise.resolve();

const read = async (texture: object, file: Blob): Promise<void> => {
    let is = false;
    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        await new Promise<void>((done) => { setTimeout(done, 0); });
        const { data } = decodePng(bytes);
        is = isSolid(data);
    } catch {
        // One it does not read is left as not known.
    }
    // Another picture may have come in its place meanwhile.
    if (unread.get(texture) !== file) {
        return;
    }
    unread.delete(texture);
    if (is) {
        solid.add(texture);
    }
};

/**
 * Whether every pixel of a picture is solid, or every one of a rectangle of it.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const isSolid = (data: Uint8Array | Uint8ClampedArray, width = data.length / 4, region: { x: number; y: number; width: number; height: number } = { x: 0, y: 0, width, height: data.length / 4 / width }): boolean => {
    // A pixel at a time, its alpha in the highest byte, where the picture starts on a whole one: a big
    // one painted again every frame is looked at every frame.
    const whole = data.byteOffset % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, data.length >> 2) : null;
    for (let y = region.y; y < region.y + region.height; y++) {
        const from = y * width + region.x;
        const to = from + region.width;
        let all = 0xff000000 | 0;
        if (whole !== null) {
            for (let at = from; at < to; at++) all &= whole[at]!;
        } else {
            for (let at = from; at < to; at++) all &= data[at * 4 + 3]! << 24;
        }
        if (all >>> 24 !== 255) return false;
    }
    return true;
};

/**
 * Notes what a picture's file says of its texture: solid by its header, or not known, and then the
 * file of a small one is kept until a model that would gain by it asks (`isSolidTexture`).
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteFile = async (texture: TTexture, file: Blob): Promise<() => void> => {
    let head = new Uint8Array(0);
    try {
        head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
    } catch {
        // Not known.
    }
    // Handed back rather than done, since it is so only once the picture is on the card.
    return () => {
        noteSolid(texture, saysSolid(head));
        if (!solid.has(texture) && worthReading(head)) {
            unread.set(texture, file);
        }
    };
};

/**
 * Notes whether a texture is solid, each time its picture is.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteSolid = (texture: TTexture, is: boolean): void => {
    unread.delete(texture);
    if (is) {
        solid.add(texture);
    } else {
        solid.delete(texture);
    }
};

/**
 * Whether a texture is known to have no see-through pixel. Asked about a small one whose file has an
 * alpha, it says no and has the file read, and says what it found from a few frames later.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const isSolidTexture = (texture: object): boolean => {
    if (solid.has(texture)) {
        return true;
    }
    const file = unread.get(texture);
    if (file !== undefined && !reading.has(file)) {
        reading.add(file);
        last = last.then(() => read(texture, file));
    }
    return false;
};
