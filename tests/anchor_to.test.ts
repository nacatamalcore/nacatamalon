import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useCamera2d } from '../src/hooks/camera/use_camera_2d';
import { useTransform } from '../src/hooks/transform/use_transform';
import { getActiveBox } from '../src/store/active_box';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { editorHandleOf, openHost } from '../src/game/handle/editor_handle_of';
import { localPositionFrom, worldPlacementOf } from '../src/box/world_placement_of';
import { worldPlacement3dOf } from '../src/box/world_placement_3d_of';
import { rectsOf } from '../src/hitbox/collision_between';
import { pickTargets } from '../src/input/pick_targets';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TFrameContext } from '../src/render/interface';
import type { TGameInstance } from '../src/game/types/t_game_instance';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import type { TBox } from '../src/box';

/**
 * `anchorTo`: a box pinned to the screen counts its placement from a point of the screen, so a score
 * in the top-right corner stays there on every width.
 */

const frame = (store: ReturnType<typeof createTestGame>['store']): TFrameContext => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, 0);
    return ctx;
};

/** Where a sprite was drawn: its placement in the frame, or its own when nothing above moved it. */
const drawnAt = (sprite: TSprite): { x: number; y: number } => sprite.worldTransform ?? sprite.transform;

/** A HUD pinned to the screen at `anchor`, a sprite in it, and a box under that with another. */
const hud = (store: ReturnType<typeof createTestGame>['store'], anchor: { x: number; y: number } | null, own = true) => {
    let score!: TSprite;
    let inner!: TSprite;
    let box!: TBox;
    startTestScene(store, 'Level', () => {
        useCamera2d({ transform: { x: 500, y: 300 } });
        useSpawn(() => {
            useScreenSpace();
            box = getActiveBox()!;
            box.anchorTo = anchor;
            if (own) useTransform({ x: -80, y: 16 });
            score = createSprite({ width: 8, height: 8, transform: own ? { x: 0, y: 0 } : { x: -80, y: 16 } });
            useSpawn(() => {
                // Pinned again below: still counted from its top box's point, not twice.
                useScreenSpace();
                getActiveBox()!.anchorTo = { x: 1, y: 1 };
                inner = createSprite({ width: 8, height: 8, transform: { x: 4, y: 2 } });
            })();
        })();
        return createScene();
    });
    return { score, inner, box };
};

describe('anchorTo', () => {
    it('counts a pinned box from its point of the screen, and what is under it follows', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        const { score, inner } = hud(store, { x: 1, y: 0 });
        frame(store);
        expect(drawnAt(score)).toMatchObject({ x: 320, y: 16 });
        expect(drawnAt(inner)).toMatchObject({ x: 324, y: 18 });
    });

    it('is touched where it is drawn', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        const { score } = hud(store, { x: 1, y: 0 });
        frame(store);
        expect(pickTargets(store, 320, 16)).toContain(score);
        expect(pickTargets(store, 20, 16)).not.toContain(score);
    });

    it('is in its place while its scene is built, before it is drawn', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        let during: { x: number; y: number } | null = null;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                getActiveBox()!.anchorTo = { x: 1, y: 0 };
                useTransform({ x: -80, y: 16 });
                // What a body made here reads, before the first frame.
                during = { ...worldPlacementOf(getActiveBox()!) };
            })();
            return createScene();
        });
        expect(during).toMatchObject({ x: 320, y: 16 });
    });

    it('follows the screen as it changes', () => {
        const canvas = createFakeCanvas(400, 200);
        const { store } = createTestGame({}, canvas);
        const { score } = hud(store, { x: 1, y: 0 });
        frame(store);
        (canvas as { width: number }).width = 600;
        frame(store);
        expect(drawnAt(score)).toMatchObject({ x: 520, y: 16 });
    });

    it('moves one with no placement of its own too', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        const { score } = hud(store, { x: 0.5, y: 1 }, false);
        frame(store);
        expect(drawnAt(score)).toMatchObject({ x: 120, y: 216 });
    });

    it('changes nothing without one, or at the top-left corner', () => {
        for (const anchor of [null, { x: 0, y: 0 }]) {
            const { store } = createTestGame({}, createFakeCanvas(400, 200));
            const { score } = hud(store, anchor);
            frame(store);
            expect(drawnAt(score)).toMatchObject({ x: -80, y: 16 });
        }
    });

    it('does nothing on a box in the world', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        let tree!: TSprite;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                getActiveBox()!.anchorTo = { x: 1, y: 1 };
                tree = createSprite({ width: 8, height: 8, transform: { x: 10, y: 10 } });
            })();
            return createScene();
        });
        frame(store);
        expect(drawnAt(tree)).toMatchObject({ x: 10, y: 10 });
    });

    it('leaves the placement as written, and says where it is with the point counted in', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        const { box, score } = hud(store, { x: 1, y: 0 });
        frame(store);
        expect(box.transform).toMatchObject({ x: -80, y: 16 });
        expect(worldPlacementOf(box)).toMatchObject({ x: 320, y: 16 });
        // Measured where it is drawn: a touch, a photo's region, a point on it.
        expect(rectsOf(score)[0]).toMatchObject({ cx: 320, cy: 16 });
        expect(localPositionFrom(box, { x: 330, y: 20 })).toEqual({ x: -70, y: 20 });
        expect(worldPlacement3dOf(box).position).toMatchObject({ x: 320, y: 16 });
    });

    it('counts from the screen a tool gives, for what is drawn and for where it is', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        const { score, box } = hud(store, { x: 1, y: 0 });
        store.setState('viewport', { screenSize2d: { width: 300, height: 200 } });
        frame(store);
        expect(drawnAt(score)).toMatchObject({ x: 220, y: 16 });
        expect(worldPlacementOf(box)).toMatchObject({ x: 220, y: 16 });
    });

    it('counts from the size an editor gives, and the screen again without it', async () => {
        const { store } = createTestGame({}, createFakeCanvas(1600, 900));
        const { score } = hud(store, { x: 1, y: 0 });
        const instance: TGameInstance = { destroy: () => {}, on: () => () => {} };
        openHost(instance).resolve(store);
        const handle = await editorHandleOf(instance);
        handle.setScreenSize2d({ width: 1280, height: 720 });
        expect(handle.getScreenSize2d()).toEqual({ width: 1280, height: 720 });
        frame(store);
        expect(drawnAt(score)).toMatchObject({ x: 1200, y: 16 });
        handle.setScreenSize2d({ width: 0, height: 720 });
        expect(handle.getScreenSize2d()).toBeNull();
        handle.setScreenSize2d(null);
        frame(store);
        expect(drawnAt(score)).toMatchObject({ x: 1520, y: 16 });
    });

    it('is kept in the scene document, clamped, and left out at the corner', () => {
        const doc = (anchorTo: unknown) => parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Level', assets: [],
            root: {
                id: 'root', name: 'Level', transform: null, components: [],
                children: [{ id: 'hud', name: 'Hud', transform: { x: -80, y: 16 }, components: [], children: [], screenSpace: true, anchorTo }],
            },
        }, 'scenes/level.scene');
        expect(doc({ x: 1, y: 0 }).root.children[0]!.anchorTo).toEqual({ x: 1, y: 0 });
        expect(doc({ x: 3, y: -1 }).root.children[0]!.anchorTo).toEqual({ x: 1, y: 0 });
        expect('anchorTo' in doc({ x: 0, y: 0 }).root.children[0]!).toBe(false);
        expect('anchorTo' in doc('top-right').root.children[0]!).toBe(false);

        const { store } = createTestGame({}, createFakeCanvas(400, 200));
        const scene = startTestScene(store, 'Level', () => {
            sceneFromDoc(doc({ x: 1, y: 0.5 }), 'scenes/level.scene')();
            return createScene();
        });
        const box = scene.children.find((child) => child.name === 'Hud')!;
        expect(box.anchorTo).toEqual({ x: 1, y: 0.5 });
        expect(serializeScene(scene).root.children[0]!.anchorTo).toEqual({ x: 1, y: 0.5 });
        box.anchorTo = { x: 0, y: 0 };
        expect('anchorTo' in serializeScene(scene).root.children[0]!).toBe(false);
    });
});
