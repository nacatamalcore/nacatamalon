import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { registerPhysicsProvider } from '../src/physics';
import { physics3dProvider } from '../src/physics/box3d/provider';
import { loadBox3D } from '../src/physics/box3d/load_box3d';
import { useCharacterBody3d } from '../src/physics/box3d/use_character_body_3d';
import { runHookUpdates } from '../src/game/loop/runHookUpdates';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { registerScript, clearScripts } from '../src/scripts';
import { createScene } from '../src/scene/create_scene';
import { usePhysicsWorld3d } from '../src/hooks/physics';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useTransform } from '../src/hooks/transform/use_transform';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TGameObject } from '../src/hooks/spawn/use_spawn';
import type { TCharacterBody3d } from '../src/physics/box3d/character_body';

/**
 * A walking character said in the scene (`character-body-3d`): its capsule kept where it is seen and
 * changed, made in the world with the scene, and handed to the behaviour that walks it.
 */

const FRAME = 1 / 60;
let warn: ReturnType<typeof spyOn> | null = null;

beforeEach(() => {
    registerPhysicsProvider(physics3dProvider);
});

afterEach(() => {
    registerPhysicsProvider(null);
    clearScripts();
    warn?.mockRestore();
    warn = null;
});

const run = async (root: TGameObject, frames: number, each?: () => void): Promise<void> => {
    await loadBox3D();
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (let i = 0; i < frames; i++) {
        each?.();
        runHookUpdates(root, FRAME);
    }
};

/** A floor whose top is at y = 0, and a player standing on it with a capsule 1.8 tall, its feet at its origin. */
const level = (script: boolean) => parseSceneDoc({
    format: SCENE_FORMAT,
    version: 1,
    name: 'Yard',
    assets: [],
    root: {
        id: 'root', name: 'Yard', transform: null,
        components: [{ type: 'physics-world-3d', id: 'world', gravity: { x: 0, y: -9.81, z: 0 } }],
        children: [
            {
                id: 'floor', name: 'Floor', transform: { x: 0, y: -0.5, z: 0, scaleX: 20, scaleZ: 20 },
                components: [{ type: 'physics-body-3d', id: 'floor-body', body: 'static', collider: { shape: 'box', size: [1, 1, 1] }, offset: [0, 0, 0] }],
                children: [],
            },
            {
                id: 'player', name: 'Player', transform: { x: 0, y: 2, z: 0 },
                components: [
                    ...(script ? [{ type: 'script', id: 'walk', ref: 'walk', props: {} }] : []),
                    { type: 'character-body-3d', id: 'body', collider: { shape: 'capsule', radius: 0.4, height: 1.8 }, offset: [0, 0.9, 0], layer: 2 },
                ],
                children: [],
            },
        ],
    },
}, '/scenes/yard.scene');

describe('a walking character said in the scene', () => {
    it('is read with its defaults, written back the same, and a shape that is no capsule is kept as it was', () => {
        const doc = level(false);
        const character = doc.root.children[1]!.components.find((c) => c.type === 'character-body-3d');
        expect(character).toEqual({
            type: 'character-body-3d', id: 'body', name: 'Character',
            collider: { shape: 'capsule', radius: 0.4, height: 1.8 }, offset: [0, 0.9, 0],
            slopeLimit: (50 * Math.PI) / 180, gravity: null, layer: 2, collidesWith: 0xffff,
        });

        // Opened with nothing simulating, as a tool opens it: the capsule is on the object all the same.
        registerPhysicsProvider(null);
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(doc));
        expect(root.children[1]!.character?.collider).toEqual({ shape: 'capsule', radius: 0.4, height: 1.8 });
        const again = serializeScene(root);
        expect(again.root.children[1]!.components.find((c) => c.type === 'character-body-3d')).toEqual(character);

        const box = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Odd', assets: [],
            root: { id: 'r', name: 'Odd', transform: null, children: [], components: [{ type: 'character-body-3d', id: 'c', collider: { shape: 'box', size: [1, 1, 1] } }] },
        }, '/scenes/odd.scene');
        expect(box.root.components.some((c) => c.type === 'character-body-3d')).toBe(false);
        expect(serializeScene(startTestScene(createTestGame().store, 'Odd', sceneFromDoc(box))).root.components)
            .toContainEqual(expect.objectContaining({ type: 'character-body-3d', collider: { shape: 'box', size: [1, 1, 1] } }));
    });

    it('stands in its world with no behaviour, and the behaviour that walks it gets that one', async () => {
        let walker: TCharacterBody3d | null = null;
        registerScript('walk', () => {
            walker = useCharacterBody3d();
        });
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(level(true)));
        const player = root.children[1]!;
        await run(root, 120, () => {
            if (walker !== null) walker.velocity.x = 2;
        });
        expect(walker).not.toBeNull();
        expect(walker!.isOnGround).toBe(true);
        // Its feet on the floor (the capsule is 0.9 above its origin), and it walked.
        expect(player.transform!.y).toBeCloseTo(0, 1);
        expect(player.transform!.x).toBeGreaterThan(1);
    });

    it('takes the scene\'s capsule over one passed in code, and says so once', async () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        let walker: TCharacterBody3d | null = null;
        registerScript('walk', () => {
            walker = useCharacterBody3d({ radius: 2, height: 10 });
        });
        const { store } = createTestGame();
        const root = startTestScene(store, 'Yard', sceneFromDoc(level(true)));
        await run(root, 120);
        expect(walker!.isOnGround).toBe(true);
        // Standing on its 1.8 capsule, not on one 10 tall.
        expect(root.children[1]!.transform!.y).toBeCloseTo(0, 1);
        const said = (warn.mock.calls as unknown[][]).filter((call) => String(call[0]).includes('is a character in its scene'));
        expect(said).toHaveLength(1);
    });

    it('said in code, is written on the object, so the scene saved has it', () => {
        const { store } = createTestGame();
        const root = startTestScene(store, 'Level', () => {
            usePhysicsWorld3d();
            useSpawn(function Player() {
                useTransform({ y: 1 });
                useCharacterBody3d({ radius: 0.35, height: 1.8, offset: [0, 0.9, 0], gravity: 0 });
            })();
            return createScene();
        });
        const doc = serializeScene(root);
        expect(doc.root.children[0]!.components).toContainEqual(expect.objectContaining({
            type: 'character-body-3d', collider: { shape: 'capsule', radius: 0.35, height: 1.8 }, offset: [0, 0.9, 0], gravity: 0,
        }));
    });
});
