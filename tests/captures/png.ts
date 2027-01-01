import { crc32, deflateSync } from 'node:zlib';

/**
 * A PNG of `data` (RGBA, a row after another), to look at what a capture drew. Written only: what is
 * compared is the bytes themselves.
 */
export const encodePng = (width: number, height: number, data: Uint8Array): Buffer => {
    const chunk = (type: string, body: Buffer): Buffer => {
        const named = Buffer.concat([Buffer.from(type, 'latin1'), body]);
        const out = Buffer.alloc(named.length + 8);
        out.writeUInt32BE(body.length, 0);
        named.copy(out, 4);
        out.writeUInt32BE(crc32(named), named.length + 4);
        return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 6, 0, 0, 0], 8);
    // Each row after a byte saying it is written as it is.
    const rows = Buffer.alloc(height * (width * 4 + 1));
    for (let y = 0; y < height; y++) {
        rows.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
    ]);
};
