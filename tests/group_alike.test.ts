import { describe, expect, test, beforeEach } from 'bun:test';
import { groupAlike, startGroups } from '../src/game/loop/helper/group_alike';
import { noteCorners } from '../src/geometry/solid_corners';
import { noteSolid, saysSolid } from '../src/loaders/texture/solid_texture';
import { computeModelMatrix } from '../src/render/shared/compute_mvp_3d';

type TAny = any;

const SIDES = [4, 5, 6, 4, 6, 7, 1, 0, 3, 1, 3, 2, 5, 1, 2, 5, 2, 6, 0, 4, 7, 0, 7, 3, 7, 6, 2, 7, 2, 3, 0, 1, 5, 0, 5, 4];

/** A box, its faces looking out of it, or into it. */
const boxShape = (w = 1, h = 1, d = 1, inward = false, solid = true): TAny => {
    const [x, y, z] = [w / 2, h / 2, d / 2];
    const shape = {
        type: 'geometry',
        positions: new Float32Array([-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z, -x, -y, z, x, -y, z, x, y, z, -x, y, z]),
        indices: new Uint16Array(inward ? SIDES.slice().reverse() : SIDES),
        indexCount: 36,
        bounds: { min: { x: -x, y: -y, z: -z }, max: { x, y, z } },
    };
    noteCorners(shape, new Uint32Array([0xffffffff, solid ? 0xff102030 : 0x80ffffff]));
    return shape;
};

/** A shape built off its own middle, as a character standing on its feet is. */
const offMiddle = (shape: TAny, x: number, y: number, z: number): TAny => {
    const by = [x, y, z];
    shape.positions = shape.positions.map((v: number, i: number) => v + by[i % 3]!);
    const { min, max } = shape.bounds;
    shape.bounds = { min: { x: min.x + x, y: min.y + y, z: min.z + z }, max: { x: max.x + x, y: max.y + y, z: max.z + z } };
    return shape;
};

let made = 0;
const model = (geometry: TAny, at: TAny = {}, material: TAny = {}, own: TAny = {}): TAny => ({
    type: 'mesh', id: `m${made++}`, geometry, skeleton: null,
    transform: { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1, ...at },
    material: { texture: null, tint: { r: 1, g: 1, b: 1, a: 1 }, alpha: 1, fragment: null, vertex: null, fragmentGlsl: null, vertexGlsl: null, ...material },
    ...own,
});

/** The order they are drawn in, by where each was. */
const orderOf = (models: TAny[], levels: TAny[] | null = null, flat = false, start = 0): number[] => {
    const drawn = models.slice();
    const cameras = models.map((_, i) => i - 1);
    groupAlike(drawn, cameras, start, levels, flat);
    const order = drawn.map((m) => models.indexOf(m));
    // Each camera goes with its own.
    expect(cameras).toEqual(order.map((i) => i - 1));
    expect(order.slice().sort((a, b) => a - b)).toEqual(models.map((_, i) => i));
    return order;
};
const asTheyWere = (models: TAny[]) => models.map((_, i) => i);
const runsOf = (models: TAny[], order: number[]): number => order.reduce((n, at, i) => n + (i > 0 && models[at].geometry !== models[order[i - 1]!].geometry ? 1 : 0), 1);

const cube = boxShape();
const tall = boxShape(1, 2, 1);
const low = boxShape(1, 0.5, 1);
/** Far apart, two shapes by turns. */
const byTurns = (count = 40, each: (i: number) => TAny = () => ({}), own: (i: number) => TAny = () => ({})) => Array.from({ length: count }, (_, i) => model(i % 2 ? cube : tall, { x: i * 5 }, each(i), own(i)));

/** The box of a model, exactly, from its corners. */
const reachOf = (m: TAny, flat = false) => {
    const w = m.worldMatrix ?? computeModelMatrix(m.transform);
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    const p = m.geometry.positions;
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
        const v = w[k] * p[i] + w[4 + k] * (flat ? -p[i + 1] : p[i + 1]) + w[8 + k] * p[i + 2] + w[12 + k];
        low[k] = Math.min(low[k]!, v); high[k] = Math.max(high[k]!, v);
    }
    return { low, high };
};
/** Every two that run into one another are drawn in the order they were in. */
const expectKept = (models: TAny[], order: number[], flat = false) => {
    const place = new Array<number>(order.length);
    order.forEach((at, i) => { place[at] = i; });
    const reach = models.map((m) => reachOf(m, flat));
    for (let a = 0; a < models.length; a++) for (let b = a + 1; b < models.length; b++) {
        const meet = [0, 1, 2].every((k) => reach[a]!.low[k]! < reach[b]!.high[k]! - 1e-3 && reach[b]!.low[k]! < reach[a]!.high[k]! - 1e-3);
        if (meet && place[a]! > place[b]!) throw new Error(`${b} is drawn before ${a}, which it runs into`);
    }
};

beforeEach(() => { startGroups(); startGroups(); });

describe('models drawn alike are put together', () => {
    test('two shapes made by turns, apart, are two runs, each in its order', () => {
        const models = byTurns();
        expect(orderOf(models)).toEqual([...models.keys()].sort((a, b) => a % 2 - b % 2 || a - b));
    });

    test('by what the card draws with, not by the numbers each brings', () => {
        const wall = {};
        const floor = {};
        noteSolid(wall as TAny, true);
        noteSolid(floor as TAny, true);
        for (const [a, b] of [[{ texture: wall }, { texture: floor }], [{ cull: 'none' }, {}], [{ smooth: true }, {}], [{ wrap: 'clamp' }, {}], [{ emissiveTexture: wall }, {}], [{ occlusion: { texture: wall } }, {}], [{ occlusion: { texture: wall, uv: 'uv2' } }, { occlusion: { texture: wall } }], [{ perPixel: true }, {}]] as TAny[]) {
            const models = Array.from({ length: 40 }, (_, i) => model(cube, { x: i * 5 }, i % 2 ? a : b));
            startGroups();
            startGroups();
            expect(orderOf(models).map((i) => i % 2)).toEqual([...new Array(20).fill(0), ...new Array(20).fill(1)]);
        }
        const tinted = Array.from({ length: 40 }, (_, i) => model(cube, { x: i * 5 }, { tint: { r: i, g: 0, b: 0, a: 1 }, wrap: i % 2 ? 'repeat' : { u: 'repeat', v: 'repeat' } }));
        expect(orderOf(tinted)).toEqual(asTheyWere(tinted));
    });

    test('what is before the start is left alone', () => {
        expect(orderOf(byTurns(60), null, false, 11).slice(0, 11)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    });

    test('few, or together already, stay as they are', () => {
        const few = byTurns(6);
        expect(orderOf(few)).toEqual(asTheyWere(few));
        const sorted = Array.from({ length: 200 }, (_, i) => model(i < 100 ? cube : tall, { x: i * 5 }));
        expect(orderOf(sorted)).toEqual(asTheyWere(sorted));
    });
});

describe('a few odd ones do not keep the rest from being grouped', () => {
    const grid = (odd: (i: number) => TAny) => Array.from({ length: 1000 }, (_, i) => model(i % 2 ? cube : tall, { x: (i % 32) * 3, z: Math.floor(i / 32) * 3, ...odd(i) }));
    const sized = (scale: number) => ({ scaleX: scale, scaleY: scale, scaleZ: scale });

    for (const [name, odd] of Object.entries<(i: number) => TAny>({
        'one sized to nothing': (i) => (i === 7 ? sized(0) : {}),
        'a tenth sized to nothing': (i) => (i % 10 === 0 ? sized(0) : {}),
        'a tenth nearly gone': (i) => (i % 10 === 0 ? sized(0.001) : {}),
        'a few huge ones out of the way': (i) => (i < 5 ? { y: -9000, ...sized(1000) } : {}),
        'one further than cells are told apart': (i) => (i === 7 ? { x: 1e18 } : {}),
        'one as far the other way': (i) => (i === 7 ? { z: -1e30 } : {}),
    })) {
        test(name, () => {
            const models = grid(odd);
            const order = orderOf(models);
            expect(runsOf(models, order)).toBeLessThan(8);
            expectKept(models, order);
        });
    }

    test('all sized to nothing', () => {
        const models = grid(() => sized(0));
        expect(runsOf(models, orderOf(models))).toBeLessThan(8);
    });
});

test('those whose shape changes are grouped anew', () => {
    // Of one size, so nothing else says so.
    const other = boxShape();
    const models = Array.from({ length: 40 }, (_, i) => model(i % 2 ? cube : other, { x: i * 5 }));
    orderOf(models);
    models.forEach((m, i) => { m.geometry = i % 4 < 2 ? cube : other; });
    startGroups();
    expect(runsOf(models, orderOf(models))).toBe(2);
});

describe('nothing goes past what its order shows through', () => {
    const soft = {};
    const kinds: Record<string, TAny> = {
        'a picture not known to be solid': model(cube, {}, { texture: soft }),
        'a see-through model': model(cube, {}, { alpha: 0.5 }),
        'one see-through by its tint': model(cube, {}, { tint: { r: 1, g: 1, b: 1, a: 0.5 } }),
        'one drawn solid with an alpha': model(cube, {}, { alpha: 0.5, transparent: false }),
        'one said to be transparent': model(cube, {}, { transparent: true }),
        'one that adds its colour': model(cube, {}, { blend: 'additive' }),
        'corners painted see-through': model(boxShape(1, 1, 1, false, false)),
        'a shape nobody noted': model({ ...boxShape() }),
        'a shader of its own': model(cube, {}, { fragment: 'x' }),
        'a corner shader for one card': model(cube, {}, { vertexGlsl: 'x' }),
        'one that bends': model(cube, {}, {}, { skeleton: {} }),
        'one drawn as many': model(cube, {}, {}, { instances: { count: 3 } }),
        'one with no shape': model(null),
        'one whose place is no number': model(cube, { x: NaN }),
        lines: { type: 'lines' },
        particles: { type: 'particles-3d' },
        'a sprite': { type: 'sprite' },
    };
    for (const [name, odd] of Object.entries(kinds)) {
        test(name, () => {
            const models = [...byTurns(40), odd, ...byTurns(40)];
            const order = orderOf(models);
            if (name === 'one whose place is no number') {
                expect(order).toEqual(asTheyWere(models));
                return;
            }
            expect(order[40]).toBe(40);
            expect(order.slice(0, 40).every((i) => i < 40)).toBe(true);
            expect(runsOf(models.slice(0, 40), order.slice(0, 40))).toBe(2);
            expect(runsOf(models, order.slice(41))).toBe(2);
        });
    }

    test('a change of zIndex', () => {
        const models = byTurns(80, undefined, (i) => (i < 40 ? {} : { zIndex: 1 }));
        const order = orderOf(models);
        expect(order.slice(0, 40).every((i) => i < 40)).toBe(true);
        expect(runsOf(models, order)).toBe(4);
    });

    test('a change of mask', () => {
        const [one, two] = [{}, {}];
        const levels = Array.from({ length: 90 }, (_, i) => (i < 30 ? null : i < 60 ? one : two));
        const order = orderOf(byTurns(90), levels);
        order.forEach((was, i) => expect(Math.floor(was / 30)).toBe(Math.floor(i / 30)));
    });
});

describe('two that may be at one depth are drawn in their order', () => {
    const spread = (count = 40) => byTurns(count).map((m) => { m.transform.z = 50; return m; });

    test('in the same place', () => {
        const models = [...spread(), model(cube), model(tall), model(cube)];
        const order = orderOf(models);
        expect(order.indexOf(40)).toBeLessThan(order.indexOf(41));
        expect(order.indexOf(41)).toBeLessThan(order.indexOf(42));
    });

    test('a decal on a floor, and one just over it', () => {
        const sheet = boxShape(1, 0, 1);
        for (const y of [0.5, 0.505]) {
            const models = [model(cube), ...spread(), model(sheet, { y }), model(cube, { x: 0.2 })];
            const order = orderOf(models);
            expect(order.indexOf(41)).toBeGreaterThan(order.indexOf(0));
            expect(order.indexOf(42)).toBeGreaterThan(order.indexOf(41));
        }
    });

    test('something huge is measured against all', () => {
        const ground = boxShape(1000, 1, 1000);
        const models = [...spread(), model(ground), ...spread().map((m) => { m.transform.y = 1.2; return m; })];
        const order = orderOf(models);
        expect(order[40]).toBe(40);
        expect(runsOf(models, order)).toBe(5);
    });

    test('two that come together from any way off, a little each frame', () => {
        for (const axis of ['x', 'y', 'z']) for (const step of [0.02, 0.09, 0.3]) {
            startGroups();
            startGroups();
            // The second of each pair is of the group that is drawn first.
            const models = [model(cube, { x: -50 })];
            for (let i = 0; i < 40; i++) models.push(model(low, { x: i * 9.13 }, { cull: 'none' }), model(cube, { x: i * 9.13 + (axis === 'x' ? 1.02 + (i % 8) * 0.05 : 0), y: axis === 'y' ? 0.77 + (i % 8) * 0.05 : 0, z: axis === 'z' ? 1.02 + (i % 8) * 0.05 : 0 }));
            expect(runsOf(models, orderOf(models))).toBeLessThan(8);
            for (let moved = 0; moved < 3; moved += step) {
                for (let i = 2; i < models.length; i += 2) models[i]!.transform[axis] -= step;
                startGroups();
                expectKept(models, orderOf(models));
            }
        }
    });

    test('a shape off its middle is where it is turned to', () => {
        for (const flat of [false, true]) for (const rotationY of [0, 0.7, Math.PI / 2, Math.PI, -Math.PI / 2]) {
            const off = offMiddle(boxShape(), 3, 2, 1);
            const one = model(off, { rotationY });
            const { low: a, high: b } = reachOf(one, flat);
            const there = { x: (a[0]! + b[0]!) / 2, y: (a[1]! + b[1]!) / 2, z: (a[2]! + b[2]!) / 2 };
            startGroups();
            startGroups();
            const models = [model(cube, { z: 90 }), one, model(cube, there), ...spread()];
            expectKept(models, orderOf(models, null, flat), flat);
        }
    });

    test('a scene thrown together at random, moved for a while', () => {
        const shapes = [cube, tall, low, boxShape(2, 0, 2), boxShape(0.3, 3, 0.3), boxShape(6, 0.2, 6), offMiddle(boxShape(0.6, 1.5, 0.4), 0.8, 0.75, -0.5)];
        for (let seed = 1; seed <= 12; seed++) {
            let s = seed * 7919;
            const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
            const flat = seed % 4 === 0;
            const wide = 6 + (seed % 3) * 40;
            const models = Array.from({ length: 220 }, (_, i) => {
                const turned = Math.floor(r() * 5);
                const m = model(shapes[Math.floor(r() * (seed % 2 ? 7 : 5))], {
                    x: r() * wide, y: r() * 4, z: r() * wide, scaleX: (0.5 + r()) * (r() < 0.1 ? -1 : 1), scaleY: 0.5 + r(),
                    rotationY: turned > 1 ? r() * 6 : turned * Math.PI / 2, rotationX: turned > 2 ? r() * 6 : 0,
                    ...(turned === 4 ? { pivot: { x: r() * 2, y: r(), z: 0 } } : {}), ...(i % 23 === 0 ? { quaternion: [0, Math.sin(1), 0, Math.cos(1)] } : {}),
                }, { cull: r() < 0.1 ? 'none' : undefined });
                if (i % 5 === 0) m.worldMatrix = computeModelMatrix(m.transform);
                return m;
            });
            startGroups();
            startGroups();
            let least = Infinity;
            for (let frame = 0; frame < 30; frame++) {
                startGroups();
                const order = orderOf(models, null, flat);
                expectKept(models, order, flat);
                least = Math.min(least, runsOf(models, order));
                for (let i = 0; i < models.length; i += 3) {
                    const m = models[i]!;
                    m.transform.x += (r() - 0.5) * 0.3;
                    m.transform.rotationY += i % 2 ? 0.1 : 0;
                    if (m.worldMatrix !== undefined) m.worldMatrix = computeModelMatrix(m.transform);
                }
                if (frame === 15) models[7]!.geometry = shapes[5];
                if (frame === 20) models.splice(50, 3);
            }
            // It does group: the check above is of something.
            if (wide > 20) expect(least).toBeLessThan(runsOf(models, asTheyWere(models)) / 2);
        }
    });
});

describe('pieces set side by side', () => {
    const level = (a = cube, b = low, material: TAny = {}) => Array.from({ length: 144 }, (_, i) => model((i + Math.floor(i / 12)) % 2 ? a : b, { x: i % 12, z: Math.floor(i / 12), rotationY: (i % 4) * Math.PI / 2 }, material));

    test('are apart, and go together', () => {
        const models = level();
        expect(runsOf(models, orderOf(models))).toBe(2);
    });

    test('are not when a face that meets can be seen from the other side', () => {
        for (const models of [level(cube, low, { cull: 'none' }), level(boxShape(1, 1, 1, true), low)]) {
            startGroups();
            startGroups();
            const order = orderOf(models);
            const place = order.map((_, i) => order.indexOf(i));
            for (let i = 0; i + 1 < 144; i++) if (i % 12 !== 11) expect(place[i]!).toBeLessThan(place[i + 1]!);
        }
    });

    test('one that moves into its neighbour is put after it at once', () => {
        const models = level();
        orderOf(models);
        models[14]!.transform.x += 0.05;
        startGroups();
        const order = orderOf(models);
        expectKept(models, order);
        expect(order.indexOf(14)).toBeLessThan(order.indexOf(15));
    });

    test('a shape that turns inside out is looked at again', () => {
        const other = boxShape(1, 0.5, 1);
        const models = level(cube, other);
        expect(runsOf(models, orderOf(models))).toBe(2);
        Object.assign(other, { positions: other.positions.slice(), indices: boxShape(1, 1, 1, true).indices });
        startGroups();
        expect(runsOf(models, orderOf(models))).toBeGreaterThan(2);
    });
});

describe('what is known to be solid', () => {
    const png = (kind: number, ...pieces: string[]) => {
        const bytes = new Uint8Array(33 + pieces.length * 12);
        bytes.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
        bytes[25] = kind;
        pieces.forEach((name, i) => bytes.set([0, 0, 0, 0, ...[...name].map((c) => c.charCodeAt(0))], 33 + i * 12));
        return bytes;
    };
    const webp = (name: string, at: number, bits: number) => {
        const bytes = new Uint8Array(40);
        bytes.set([...'RIFF????WEBP', ...name].map((c) => c.charCodeAt(0)));
        bytes[at] = bits;
        return bytes;
    };

    test('is read from a file, and what is not known is not solid', () => {
        expect(saysSolid(new Uint8Array(40).fill(1).map((v, i) => [0xff, 0xd8, 0xff][i] ?? v))).toBe(true);
        expect(saysSolid(png(2, 'IDAT'))).toBe(true);
        expect(saysSolid(png(3, 'PLTE', 'IDAT'))).toBe(true);
        expect(saysSolid(png(3, 'PLTE', 'tRNS', 'IDAT'))).toBe(false);
        expect(saysSolid(png(2, 'gAMA'))).toBe(false);
        expect(saysSolid(png(6, 'IDAT'))).toBe(false);
        expect(saysSolid(png(4, 'IDAT'))).toBe(false);
        expect(saysSolid(webp('VP8 ', 20, 0xff))).toBe(true);
        expect(saysSolid(webp('VP8L', 24, 0x00))).toBe(true);
        expect(saysSolid(webp('VP8L', 24, 0x10))).toBe(false);
        expect(saysSolid(webp('VP8X', 20, 0x00))).toBe(true);
        expect(saysSolid(webp('VP8X', 20, 0x10))).toBe(false);
        expect(saysSolid(new Uint8Array(40))).toBe(false);
        expect(saysSolid(new Uint8Array(3))).toBe(false);
    });

    test('and forgotten when its picture or its corners change', () => {
        const texture = {} as TAny;
        noteSolid(texture, true);
        const shape = boxShape();
        const models = [...byTurns(20), model(shape, { x: -9 }, { texture }), ...byTurns(20)];
        expect(orderOf(models)[20]).not.toBe(20);
        noteSolid(texture, false);
        expect(orderOf(models)[20]).toBe(20);
        noteSolid(texture, true);
        noteCorners(shape, new Uint32Array([0x7fffffff]));
        expect(orderOf(models)[20]).toBe(20);
    });
});
