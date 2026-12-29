import { afterEach, describe, expect, mock, test } from 'bun:test';
import { isSolid, isSolidTexture, noteFile, noteSolid } from '../src/loaders/texture/solid_texture';
import { uploadTexture } from '../src/loaders/texture/upload_texture';
import { newTexture } from '../src/loaders/texture/new_texture';
import { createPixelTexture, updatePixelTexture } from '../src/gameobjects/pixel_texture';
import { createPixels } from '../src/pixels';
import { crc32, deflateSync } from 'node:zlib';
import { decodePng } from '../src/pixels/decode_png';
import { encodePng } from '../src/pixels/encode_png';
import { createTestGame, startTestScene } from './helpers/test_game';
import { createScene } from '../src/scene/create_scene';

const png = (alpha: (i: number) => number, width = 8, height = 8): Uint8Array => {
    const pixels = createPixels(width, height, '#336699');
    for (let i = 0; i < width * height; i++) pixels.data[i * 4 + 3] = alpha(i);
    return encodePng(pixels);
};
/** One pixel of 16 bits a colour. */
const deepPng = (): Uint8Array => {
    const piece = (name: string, body: number[]) => {
        const named = new Uint8Array([...[...name].map((c) => c.charCodeAt(0)), ...body]);
        const [size, check] = [new Uint8Array(4), new Uint8Array(4)];
        new DataView(size.buffer).setUint32(0, body.length);
        new DataView(check.buffer).setUint32(0, crc32(named));
        return [...size, ...named, ...check];
    };
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10,
        ...piece('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 16, 6, 0, 0, 0]),
        ...piece('IDAT', [...deflateSync(new Uint8Array([0, 9, 9, 9, 9, 9, 9, 255, 0]))]), ...piece('IEND', [])]);
};
const fileOf = (bytes: Uint8Array): Blob => new Blob([bytes as Uint8Array<ArrayBuffer>]);
const wait = (ms = 30) => new Promise((done) => setTimeout(done, ms));
/** Asked, and asked again once there was time to read it. */
const learned = async (texture: object): Promise<boolean> => {
    expect(isSolidTexture(texture)).toBe(false);
    await wait();
    return isSolidTexture(texture);
};
const noted = async (bytes: Uint8Array) => {
    const texture = newTexture('/a.png', '/a.png');
    (await noteFile(texture, fileOf(bytes)))();
    return texture;
};

describe('a picture is looked at', () => {
    test('whole, and by a rectangle of it', () => {
        const { data } = createPixels(6, 5, '#ffffff');
        expect(isSolid(data)).toBe(true);
        data[(3 * 6 + 5) * 4 + 3] = 254;
        expect(isSolid(data)).toBe(false);
        expect(isSolid(data, 6, { x: 0, y: 0, width: 6, height: 3 })).toBe(true);
        expect(isSolid(data, 6, { x: 0, y: 3, width: 5, height: 2 })).toBe(true);
        expect(isSolid(data, 6, { x: 5, y: 3, width: 1, height: 1 })).toBe(false);
        expect(isSolid(data, 6, { x: 4, y: 2, width: 2, height: 3 })).toBe(false);
    });

    test('the same when it does not start on a whole pixel of its buffer', () => {
        const data = new Uint8Array(new ArrayBuffer(4 * 9 + 1), 1, 36).fill(255);
        expect(isSolid(data)).toBe(true);
        data[35] = 0;
        expect(isSolid(data)).toBe(false);
        data[35] = 255;
        data[34] = 0;
        expect(isSolid(data)).toBe(true);
    });
});

describe('a file saved with an alpha', () => {
    test('that it does not use is solid, once asked', async () => {
        expect(await learned(await noted(png(() => 255)))).toBe(true);
    });

    test('that one pixel uses is not', async () => {
        expect(await learned(await noted(png((i) => (i === 63 ? 254 : 255))))).toBe(false);
    });

    test('is not read until somebody asks, and once however many ask', async () => {
        const file = fileOf(png(() => 255));
        const read = mock(file.arrayBuffer.bind(file));
        Object.defineProperty(file, 'arrayBuffer', { value: read });
        const texture = newTexture('/a.png', '/a.png');
        (await noteFile(texture, file))();
        await wait();
        expect(read).not.toHaveBeenCalled();
        for (let i = 0; i < 5; i++) isSolidTexture(texture);
        await wait();
        expect(isSolidTexture(texture)).toBe(true);
        expect(read).toHaveBeenCalledTimes(1);
    });

    test('is not read when it is big, of 16 bits, or damaged', async () => {
        expect(await learned(await noted(png(() => 255, 256, 256)))).toBe(true);
        expect(await learned(await noted(png(() => 255, 257, 256)))).toBe(false);
        // An alpha just short of solid, that cut to its top 8 bits would look it.
        const deep = deepPng();
        expect(isSolid(decodePng(deep).data)).toBe(true);
        expect(await learned(await noted(deep))).toBe(false);
        const broken = png(() => 255);
        broken[50] = broken[50]! ^ 0xff;
        expect(await learned(await noted(broken))).toBe(false);
        // And one that cannot be read does not stop those after it.
        expect(await learned(await noted(png(() => 255)))).toBe(true);
    });

    test('is forgotten when another picture comes while it is read', async () => {
        const texture = await noted(png(() => 255));
        const see = await noteFile(texture, fileOf(png(() => 0)));
        expect(isSolidTexture(texture)).toBe(false);
        see();
        await wait();
        expect(await learned(texture)).toBe(false);
        const other = await noted(png(() => 255));
        isSolidTexture(other);
        noteSolid(other, false);
        await wait();
        expect(isSolidTexture(other)).toBe(false);
    });
});

describe('through the doors a game uses', () => {
    const { createImageBitmap } = globalThis;
    afterEach(() => { Object.assign(globalThis, { createImageBitmap }); });

    test('a file uploaded, and uploaded again', async () => {
        const { store } = createTestGame();
        Object.assign(globalThis, { createImageBitmap: async () => ({ width: 8, height: 8, close() {} }) });
        const texture = newTexture('/a.png', '/a.png');
        await uploadTexture(store, texture, fileOf(png(() => 255)));
        expect(await learned(texture)).toBe(true);
        await uploadTexture(store, texture, fileOf(png(() => 9)));
        expect(await learned(texture)).toBe(false);
        await uploadTexture(store, texture, new Blob([new Uint8Array(40).map((_, i) => [0xff, 0xd8, 0xff][i] ?? 1)]));
        expect(isSolidTexture(texture)).toBe(true);
    });

    test('one painted in code, by what was sent and not by what was painted', () => {
        const { store } = createTestGame();
        startTestScene(store, 'S', () => {
            const art = createPixels(8, 8, '#336699');
            const texture = createPixelTexture(art, { key: 'art' });
            expect(isSolidTexture(texture)).toBe(true);
            art.data[3] = 0;
            expect(isSolidTexture(texture)).toBe(true);
            // A part without the hole, one with it, and one that does not tell of the rest.
            updatePixelTexture(texture, { x: 4, y: 4, width: 4, height: 4 });
            expect(isSolidTexture(texture)).toBe(true);
            updatePixelTexture(texture, { x: 0, y: 0, width: 2, height: 2 });
            expect(isSolidTexture(texture)).toBe(false);
            updatePixelTexture(texture, { x: 4, y: 4, width: 4, height: 4 });
            expect(isSolidTexture(texture)).toBe(false);
            art.data[3] = 255;
            updatePixelTexture(texture);
            expect(isSolidTexture(texture)).toBe(true);
            // Made again under its name.
            expect(createPixelTexture(createPixels(8, 8), { key: 'art' })).toBe(texture);
            expect(isSolidTexture(texture)).toBe(false);
            expect(isSolidTexture(createPixelTexture(createPixels(8, 8)))).toBe(false);
            return createScene();
        });
    });
});
