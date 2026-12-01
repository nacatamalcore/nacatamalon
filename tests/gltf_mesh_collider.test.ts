import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { registerPhysicsProvider } from '../src/physics';
import { physics3dProvider } from '../src/physics/box3d/provider';
import { loadBox3D } from '../src/physics/box3d/load_box3d';
import { runHookUpdates } from '../src/game/loop/runHookUpdates';
import { parseSceneDoc, sceneFromDoc, SCENE_FORMAT } from '../src/scene/document';
import { createTestGame, startTestScene } from './helpers/test_game';
import { asGltf, serveGltf, TEST_QUAD } from './helpers/test_gltf';
import type { TGameObject } from '../src/hooks/spawn/use_spawn';

/**
 * A level made in a modelling program, as solid ground: a collider that takes its shape from the
 * whole model file, every piece of it, once the file is here.
 */

const FRAME = 1 / 60;
let served: { restore: () => void } | null = null;
let warn: ReturnType<typeof spyOn> | null = null;
beforeEach(() => {
    registerPhysicsProvider(physics3dProvider);
});
afterEach(() => {
    served?.restore();
    served = null;
    warn?.mockRestore();
    warn = null;
    registerPhysicsProvider(null);
});

/**
 * Two floor tiles in two materials, side by side, flat on the ground: the left from x = -2 to 0,
 * the right from 0 to 2, both from z = -1 to 1. A quad lies in XY, so each is turned flat.
 */
const serveFloor = (): void => {
    const flat: [number, number, number, number] = [0.7071068, 0, 0, -0.7071068];
    const { json, bin } = asGltf({
        nodes: [
            { name: 'Left', translation: [-1, 0, 0], rotation: flat, scale: [2, 2, 1], primitives: [{ ...TEST_QUAD, material: 0 }] },
            { name: 'Right', translation: [1, 0, 0], rotation: flat, scale: [2, 2, 1], primitives: [{ ...TEST_QUAD, material: 1 }] },
        ],
        materials: [{ baseColorFactor: [1, 0, 0, 1] }, { baseColorFactor: [0, 0, 1, 1] }],
    });
    served = serveGltf({ '/models/floor.gltf': json, '/models/model.bin': bin });
};

/** The floor from the file as a static mesh collider, and a ball dropped over each tile. */
const level = () => parseSceneDoc({
    format: SCENE_FORMAT,
    version: 1,
    name: 'Yard',
    assets: [
        { type: 'geometry', key: 'floor', source: { kind: 'gltf', src: '/models/floor.gltf' } },
        { type: 'geometry', key: 'ball', source: { kind: 'uvSphere', radius: 0.25, segments: 8, rings: 6 } },
    ],
    root: {
        id: 'root', name: 'Yard', transform: null,
        components: [{ type: 'physics-world-3d', id: 'world', gravity: { x: 0, y: -9.81, z: 0 } }],
        children: [
            {
                id: 'floor', name: 'Floor', transform: { x: 0, y: 0, z: 0 },
                components: [
                    { type: 'mesh', id: 'floor-mesh', geometry: 'floor', material: {} },
                    { type: 'physics-body-3d', id: 'floor-body', body: 'static', collider: { shape: 'mesh', geometry: 'floor' }, offset: [0, 0, 0] },
                ],
                children: [],
            },
            ...[-1, 1].map((x) => ({
                id: `ball${x}`, name: `Ball ${x}`, transform: { x, y: 2, z: 0 },
                components: [
                    { type: 'physics-body-3d', id: `ball-body${x}`, body: 'dynamic', collider: { shape: 'sphere', radius: 0.25 }, offset: [0, 0, 0] },
                ],
                children: [],
            })),
        ],
    },
}, '/scenes/yard.scene');

const run = async (root: TGameObject, frames: number): Promise<void> => {
    await loadBox3D();
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < frames; i++) runHookUpdates(root, FRAME);
};

describe('a level from a model file as solid ground', () => {
    it('stops what falls on any of its pieces, not only the first', async () => {
        serveFloor();
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(level()));
        await run(root, 240);
        const [, left, right] = root.children;
        expect(left!.transform!.y).toBeCloseTo(0.25, 1);
        expect(right!.transform!.y).toBeCloseTo(0.25, 1);
        // And nothing said it was missing: the model's key is a shape like any other.
        expect((warn!.mock.calls as unknown[][]).some((call) => String(call[0]).includes('has not loaded'))).toBe(false);
    });
});
