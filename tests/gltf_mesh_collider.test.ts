import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { registerPhysicsProvider } from '../src/physics';
import { physics3dProvider } from '../src/physics/box3d/provider';
import { loadBox3D } from '../src/physics/box3d/load_box3d';
import { runHookUpdates } from '../src/game/loop/runHookUpdates';
import { parseSceneDoc, sceneFromDoc, SCENE_FORMAT } from '../src/scene/document';
import { createTestGame, startTestScene } from './helpers/test_game';
import { asGltf, serveGltf, TEST_QUAD } from './helpers/test_gltf';
import type { TGameObject } from '../src/hooks/spawn/use_spawn';
import { updateDebug, isDebugDrawable } from '../src/debug/draw_debug';
import { createGameHandle } from '../src/game/handle/create_game_handle';
import { linesStateOf } from '../src/gameobjects/lines/lines_state';
import { RENDER } from '../src/CONST';
import type { TLines } from '../src/gameobjects/lines/types/t_lines';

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

    it('is drawn by the debug mode as the triangles of every piece, once the file is here', async () => {
        serveFloor();
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(level()));
        await run(root, 2);
        createGameHandle(store).setDebugEnabled(true);
        updateDebug(store);
        const lines = root.drawables.find((d) => isDebugDrawable(d) && d.type === 'lines') as TLines;
        const { local, count } = linesStateOf(lines);
        const points: number[][] = [];
        for (let i = 0; i < count; i++) points.push([...local.slice(i * RENDER.LINE_VERTEX_FLOATS, i * RENDER.LINE_VERTEX_FLOATS + 3)]);
        // The two tiles together, as the file places them: from x = -1 to 3 and z = -2 to 0 (the
        // balls' rings reach 1.25 at most, and no further back than a quarter).
        const xs = points.map(([x]) => x!);
        const zs = points.map(([, , z]) => z!);
        expect(Math.max(...xs)).toBeCloseTo(3, 5);
        expect(Math.min(...zs)).toBeCloseTo(-2, 5);
        // Its triangles, on the ground where they collide: each tile its four sides and the
        // diagonal between its two triangles, and no box about them.
        const floor: number[][][] = [];
        for (let i = 0; i + 1 < points.length; i += 2) {
            if (Math.abs(points[i]![1]!) < 1e-5 && Math.abs(points[i + 1]![1]!) < 1e-5) floor.push([points[i]!, points[i + 1]!]);
        }
        expect(floor.length).toBe(10);
        const diagonals = floor.filter(([a, b]) => Math.abs(a![0]! - b![0]!) > 1e-5 && Math.abs(a![2]! - b![2]!) > 1e-5);
        expect(diagonals.length).toBe(2);
        // Drawn again the next frame from what was kept: the level has not moved.
        updateDebug(store);
        expect(linesStateOf(lines).count).toBe(count);
    });
});
