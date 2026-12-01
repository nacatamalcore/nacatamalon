import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { registerPhysicsProvider } from '../src/physics';
import { physics3dProvider } from '../src/physics/box3d/provider';
import { loadBox3D } from '../src/physics/box3d/load_box3d';
import { runHookUpdates } from '../src/game/loop/runHookUpdates';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createTestGame, startTestScene } from './helpers/test_game';
import { updateDebug, isDebugDrawable } from '../src/debug/draw_debug';
import { createGameHandle } from '../src/game/handle/create_game_handle';
import { linesStateOf } from '../src/gameobjects/lines/lines_state';
import { RENDER } from '../src/CONST';
import type { TGameObject } from '../src/hooks/spawn/use_spawn';
import type { TLines } from '../src/gameobjects/lines/types/t_lines';

/**
 * A shape turned inside its object (`rotation`), as editors let a collision shape be turned apart
 * from what it is on: collided with turned, drawn so, and written down as it was read.
 */

const FRAME = 1 / 60;
beforeEach(() => {
    registerPhysicsProvider(physics3dProvider);
});
afterEach(() => {
    registerPhysicsProvider(null);
});

type TTurn = [number, number, number] | undefined;

/**
 * A static bar 4 long along X and 0.5 thick, its top 1 up, turned by `turn` inside its object, and a
 * ball dropped at (`x`, `z`). `onChild` puts the bar on a collision shape under a body of no shape.
 */
const yard = (turn: TTurn, x: number, z: number, onChild = false) => {
    const bar = { shape: 'box', size: [4, 0.5, 0.5] };
    const turned = turn !== undefined ? { rotation: turn } : {};
    return parseSceneDoc({
        format: SCENE_FORMAT,
        version: 1,
        name: 'Yard',
        assets: [],
        root: {
            id: 'root', name: 'Yard', transform: null,
            components: [{ type: 'physics-world-3d', id: 'world', gravity: { x: 0, y: -9.81, z: 0 } }],
            children: [
                {
                    id: 'floor', name: 'Floor', transform: { x: 0, y: -0.5, z: 0 },
                    components: [{ type: 'physics-body-3d', id: 'floor-body', body: 'static', collider: { shape: 'box', size: [20, 1, 20] }, offset: [0, 0, 0] }],
                    children: [],
                },
                {
                    id: 'bar', name: 'Bar', transform: { x: 0, y: 0.75, z: 0 },
                    components: onChild
                        ? [{ type: 'physics-body-3d', id: 'bar-body', body: 'static', collider: null, offset: [0, 0, 0] }]
                        : [{ type: 'physics-body-3d', id: 'bar-body', body: 'static', collider: bar, offset: [0, 0, 0], ...turned }],
                    children: onChild
                        ? [{ id: 'piece', name: 'Piece', transform: { x: 0, y: 0, z: 0 }, components: [{ type: 'collision-shape-3d', id: 'piece-shape', collider: bar, offset: [0, 0, 0], ...turned }], children: [] }]
                        : [],
                },
                {
                    id: 'ball', name: 'Ball', transform: { x, y: 3, z },
                    components: [{ type: 'physics-body-3d', id: 'ball-body', body: 'dynamic', collider: { shape: 'sphere', radius: 0.25 }, offset: [0, 0, 0] }],
                    children: [],
                },
            ],
        },
    }, '/scenes/yard.scene');
};

const run = async (root: TGameObject, frames: number): Promise<void> => {
    await loadBox3D();
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < frames; i++) runHookUpdates(root, FRAME);
};

const landed = async (turn: TTurn, x: number, z: number, onChild = false): Promise<number> => {
    const { store } = createTestGame();
    const root = startTestScene(store, 'Yard', sceneFromDoc(yard(turn, x, z, onChild)));
    await run(root, 240);
    return root.children[2]!.transform!.y;
};

/** A quarter turn about Y: the bar along Z instead of X. */
const QUARTER: TTurn = [0, Math.PI / 2, 0];

describe('a shape turned inside its object', () => {
    it('collides turned: a bar along X turned a quarter is along Z', async () => {
        // Unturned, along X: a ball 1.5 out on X rests on it (its top at 1, the ball's radius more).
        expect(await landed(undefined, 1.5, 0)).toBeCloseTo(1.25, 1);
        // Turned onto Z: that ball falls past it to the floor, and one 1.5 out on Z rests on it.
        expect(await landed(QUARTER, 1.5, 0)).toBeCloseTo(0.25, 1);
        expect(await landed(QUARTER, 0, 1.5)).toBeCloseTo(1.25, 1);
    });

    it('a collision shape turns the same, over its own object\'s turn', async () => {
        expect(await landed(QUARTER, 1.5, 0, true)).toBeCloseTo(0.25, 1);
        expect(await landed(QUARTER, 0, 1.5, true)).toBeCloseTo(1.25, 1);
    });

    it('is written down as it was read, and an unturned one as it always was', () => {
        const barOf = (turn: TTurn) => {
            const doc = serializeScene(startTestScene(createTestGame().store, 'Yard', sceneFromDoc(yard(turn, 0, 0))));
            return doc.root.children.find((box) => box.name === 'Bar')!.components[0] as { rotation?: unknown };
        };
        expect(barOf(QUARTER).rotation).toEqual(QUARTER);
        expect(barOf(undefined).rotation).toBeUndefined();
        expect(barOf([0, 0, 0]).rotation).toBeUndefined();
    });

    it('is drawn by the debug mode turned', async () => {
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(yard(QUARTER, 5, 5)));
        await run(root, 1);
        createGameHandle(store).setDebugEnabled(true);
        updateDebug(store);
        const lines = root.drawables.find((d) => isDebugDrawable(d) && d.type === 'lines') as TLines;
        const { local, count } = linesStateOf(lines);
        const bar: number[][] = [];
        for (let i = 0; i < count; i++) {
            const at = i * RENDER.LINE_VERTEX_FLOATS;
            const p = [local[at]!, local[at + 1]!, local[at + 2]!];
            // The bar's corners: between 0.5 and 1 up, near the middle.
            if (p[1]! > 0.49 && p[1]! < 1.01 && Math.abs(p[0]!) < 2.1 && Math.abs(p[2]!) < 2.1) bar.push(p);
        }
        // Along Z now: 2 each way on Z, a quarter of a unit on X.
        expect(Math.max(...bar.map((p) => p[2]!))).toBeCloseTo(2, 4);
        expect(Math.max(...bar.map((p) => p[0]!))).toBeCloseTo(0.25, 4);
    });
});
