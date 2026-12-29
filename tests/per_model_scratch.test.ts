import { describe, expect, test } from 'bun:test';
import { MAX_LIGHTS } from '../src/light/types/t_light';
import { pickMeshLights } from '../src/render/shared/pick_mesh_lights';
import { occlusionWrap, occlusionWrapOf, TEXTURE_WRAPS, textureWrapOf, wrapKey, wrapKeyOf } from '../src/render/shared/texture_wrap';
import { computeModelMatrix } from '../src/render/shared/compute_mvp_3d';
import * as mat from '../src/math/mat4';

/**
 * What is worked out for every model of every frame without making memory, against the plain way of
 * working it out.
 */

const random = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const placed = (x: number) => computeModelMatrix({ x, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 });
const lamp = (x: number, intensity = 1, range = 10) => ({ type: 'point', color: { r: 1, g: 1, b: 1, a: 1 }, intensity, range, transform: { x, y: 0, z: 0 } }) as any;

describe('the lights of a model', () => {
    test('with too many, are those that reach it most, the earlier of two alike, in the scene\'s order', () => {
        const r = random(7);
        for (let round = 0; round < 300; round++) {
            // Few distances, so many are alike.
            const lights = Array.from({ length: Math.floor(r() * 33) }, () => lamp(Math.floor(r() * 6) * 2, 1 + Math.floor(r() * 2)));
            const reach = lights.map((light, index) => ({ index, score: light.intensity * (1 - light.transform.x / 10) })).filter(({ score }) => score > 0);
            const kept = reach.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, MAX_LIGHTS).map(({ index }) => index).sort((a, b) => a - b);
            const given = [...pickMeshLights(lights, placed(0), null)];
            const places = given.flatMap((packed) => [0, 1, 2, 3].map((k) => Math.floor(packed / 64 ** k) % 64)).filter((at) => at > 0).map((at) => at - 1);
            expect(places).toEqual(kept);
        }
    });

    test('are none of the model picked for before', () => {
        expect([...pickMeshLights(Array.from({ length: 40 }, () => lamp(1)), placed(0), null)][1]).toBeGreaterThan(0);
        expect([...pickMeshLights([lamp(1)], placed(0), null)]).toEqual([1, 0]);
        expect([...pickMeshLights([lamp(1)], placed(50), null)]).toEqual([0, 0]);
    });
});

test('the name of a way of reading a picture is the one it always had', () => {
    const wraps = [undefined, ...TEXTURE_WRAPS, ...TEXTURE_WRAPS.flatMap((u) => TEXTURE_WRAPS.map((v) => ({ u, v })))];
    for (let twice = 0; twice < 2; twice++) for (const filter of ['nearest', 'linear'] as const) for (const wrap of wraps) {
        const { u, v } = textureWrapOf({ wrap });
        expect(wrapKeyOf(filter, wrap)).toBe(wrapKey(filter, u, v));
        for (const own of wraps) {
            const material = { wrap, occlusion: { texture: {} as any, wrap: own } };
            const shut = occlusionWrapOf(material);
            expect(wrapKeyOf(filter, occlusionWrap(material))).toBe(wrapKey(filter, shut.u, shut.v));
        }
    }
});

test('a model pressed flat still faces somewhere', () => {
    for (const [scaleX, scaleY, scaleZ] of [[1, 0, 1], [1e-9, 1, 1], [0, 0, 0]] as const) {
        const m = mat.normalMatrix(computeModelMatrix({ x: 0, y: 0, z: 0, rotation: 0.3, rotationX: 0.2, rotationY: 1, scaleX, scaleY, scaleZ }));
        expect([...m].every(Number.isFinite)).toBe(true);
    }
});
