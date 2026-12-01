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
 * A capsule laid along X or Z (a bus, a barrel on its side) rather than standing on Y: collided with
 * along its axis, drawn so, and written down as it was read.
 */

const FRAME = 1 / 60;
beforeEach(() => {
    registerPhysicsProvider(physics3dProvider);
});
afterEach(() => {
    registerPhysicsProvider(null);
});

/**
 * A static capsule 4 long and 0.5 round on the ground, along `axis`, and a ball dropped 1.5 out
 * along X: over a capsule lying along X it lands on it; beside one standing, or lying along Z, it
 * falls past to the floor.
 */
const yard = (axis?: 'x' | 'y' | 'z', scale = 1) => parseSceneDoc({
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
                id: 'pipe', name: 'Pipe', transform: { x: 0, y: 0.5, z: 0, scaleX: scale, scaleY: scale, scaleZ: scale },
                components: [{
                    type: 'physics-body-3d', id: 'pipe-body', body: 'static',
                    collider: { shape: 'capsule', radius: 0.5 / scale, height: 4 / scale, ...(axis !== undefined ? { axis } : {}) },
                    offset: [0, 0, 0],
                }],
                children: [],
            },
            {
                id: 'ball', name: 'Ball', transform: { x: 1.5, y: 3, z: 0 },
                components: [{ type: 'physics-body-3d', id: 'ball-body', body: 'dynamic', collider: { shape: 'sphere', radius: 0.25 }, offset: [0, 0, 0] }],
                children: [],
            },
        ],
    },
}, '/scenes/yard.scene');

const run = async (root: TGameObject, frames: number): Promise<void> => {
    await loadBox3D();
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < frames; i++) runHookUpdates(root, FRAME);
};

const landed = async (axis?: 'x' | 'y' | 'z', scale = 1): Promise<number> => {
    const { store } = createTestGame();
    const root = startTestScene(store, 'Yard', sceneFromDoc(yard(axis, scale)));
    await run(root, 240);
    return root.children[2]!.transform!.y;
};

describe('a capsule along an axis', () => {
    it('lying along X, what falls on it rests on it', async () => {
        // On its top, 1 up, and the ball's radius more.
        expect(await landed('x')).toBeCloseTo(1.25, 1);
    });

    it('standing (the default) or lying along Z, it is not there', async () => {
        expect(await landed()).toBeCloseTo(0.25, 1);
        expect(await landed('y')).toBeCloseTo(0.25, 1);
        expect(await landed('z')).toBeCloseTo(0.25, 1);
    });

    it('grows with its object along its axis', async () => {
        // The same capsule, its numbers halved and its object twice as big.
        expect(await landed('x', 2)).toBeCloseTo(1.25, 1);
    });

    it('is written down as it was read, and a standing one as it always was', () => {
        const pipeOf = (axis?: 'x' | 'y' | 'z') => {
            const doc = serializeScene(startTestScene(createTestGame().store, 'Yard', sceneFromDoc(yard(axis))));
            const pipe = doc.root.children.find((box) => box.name === 'Pipe')!;
            return pipe.components.find((c) => c.type === 'physics-body-3d') as { collider: unknown };
        };
        expect(pipeOf('x').collider).toEqual({ shape: 'capsule', radius: 0.5, height: 4, axis: 'x' });
        expect(pipeOf().collider).toEqual({ shape: 'capsule', radius: 0.5, height: 4 });
        // Anything else stands on Y.
        const raw = JSON.parse(JSON.stringify(yard('x')));
        raw.root.children[1].components[0].collider.axis = 'w';
        const read = parseSceneDoc(raw, '/scenes/odd.scene');
        expect(read.root.children[1]!.components[0]).toMatchObject({ collider: { shape: 'capsule', radius: 0.5, height: 4 } });
        expect((read.root.children[1]!.components[0] as { collider: { axis?: string } }).collider.axis).toBeUndefined();
    });

    it('is drawn by the debug mode along its axis', async () => {
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(yard('x')));
        await run(root, 1);
        createGameHandle(store).setDebugEnabled(true);
        updateDebug(store);
        const lines = root.drawables.find((d) => isDebugDrawable(d) && d.type === 'lines') as TLines;
        const { local, count } = linesStateOf(lines);
        const xs: number[] = [];
        for (let i = 0; i < count; i++) {
            const at = i * RENDER.LINE_VERTEX_FLOATS;
            // The pipe's lines: the only ones about y = 0.5 within its round.
            if (Math.abs(local[at + 1]! - 0.5) <= 0.5 + 1e-4 && Math.abs(local[at + 2]!) <= 0.5 + 1e-4 && Math.abs(local[at]!) <= 2) xs.push(local[at]!);
        }
        // Its sides run from one round end's middle to the other's: 1.5 each way along X.
        expect(Math.max(...xs)).toBeCloseTo(1.5, 4);
        expect(Math.min(...xs)).toBeCloseTo(-1.5, 4);
    });
});
