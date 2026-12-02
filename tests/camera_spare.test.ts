import { describe, expect, it } from 'bun:test';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { createScene } from '../src/scene/create_scene';
import { registerScene } from '../src/scene/register_scene';
import { startScene } from '../src/scene/start_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useTransform } from '../src/hooks/transform/use_transform';
import { useCamera2d } from '../src/hooks/camera/use_camera_2d';
import { useCamera3d } from '../src/hooks/camera/use_camera_3d';
import { useCameraFollow } from '../src/hooks/camera/use_camera_follow';
import { useParallax } from '../src/hooks/camera/use_parallax';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import type { TFrameContext } from '../src/render/interface';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import { cameraAsDrawn } from '../src/camera/camera_as_drawn';
import { noteSpares, spareShift } from '../src/camera/spare';
import { worldToScreen } from '../src/camera/world_to_screen';
import { screenToRay } from '../src/camera/screen_to_ray';
import { applyView2d } from '../src/render/shared/apply_view_2d';
import { parseSceneDoc, serializeScene, sceneFromDoc, SCENE_FORMAT } from '../src/scene/document';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TCamera2d } from '../src/camera/types/t_camera_2d';
import type { TCamera3d } from '../src/camera/types/t_camera_3d';
import type { TTransform3d } from '../src/gameobjects/types/t_transform_3d';

/**
 * A camera's `spare`: a screen of another shape than the game's own shows the world it has over it
 * shared out on both sides as the camera says, so what was laid out in the middle stays there. The
 * game is 320 × 224, shown here on a screen 400 wide (80 more) and one 240 wide (80 fewer).
 */

(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

const OWN = { width: 320, height: 224 };

/** A game 320 × 224 on a screen `width` wide, a scene with a 2D camera made by `camera`. */
const game = (width: number, options: Parameters<typeof useCamera2d>[0]) => {
    const { store } = createTestGame({}, createFakeCanvas(width, OWN.height));
    let camera!: TCamera2d;
    startTestScene(store, 'Level', () => {
        camera = useCamera2d(options);
        return createScene();
    });
    noteSpares(store);
    return { store, camera };
};

/** A game 320 × 224 (keep as given) on a screen `width` × `height`, with a 3D camera. */
const game3d = (width: number, height: number, keep: 'height' | 'width', options: Parameters<typeof useCamera3d>[0]) => {
    const { store } = createTestGame({ keep }, createFakeCanvas(width, height));
    let camera!: TCamera3d;
    startTestScene(store, 'Level', () => {
        camera = useCamera3d(options);
        return createScene();
    });
    noteSpares(store);
    return camera;
};

describe('a 2D camera shares out the extra world', () => {
    it('by its spare: none at 0, half each side at 0.5, all to the left at 1, and back on a narrower screen', () => {
        const base = { type: 'camera-2d', id: 'c', transform: { x: 0, y: 0, rotation: 0 }, zoom: 1 } as TCamera2d;
        expect(spareShift({ ...base, spare: 0 }, { width: 400, height: 224 }, OWN)).toEqual({ x: 0, y: 0 });
        expect(spareShift({ ...base, spare: 0.5 }, { width: 400, height: 224 }, OWN)).toEqual({ x: 40, y: 0 });
        expect(spareShift({ ...base, spare: 1 }, { width: 400, height: 224 }, OWN)).toEqual({ x: 80, y: 0 });
        expect(spareShift({ ...base, spare: 0.5 }, { width: 240, height: 224 }, OWN)).toEqual({ x: -40, y: 0 });
        // In the world's pixels: at a zoom of 2 the 80 more of the screen are 40 of the world.
        expect(spareShift({ ...base, spare: 0.5, zoom: 2 }, { width: 400, height: 224 }, OWN)).toEqual({ x: 20, y: 0 });
        // Out of range is held in it, and nonsense is none.
        expect(spareShift({ ...base, spare: 7 }, { width: 400, height: 224 }, OWN)).toEqual({ x: 80, y: 0 });
        expect(spareShift({ ...base, spare: Number.NaN }, { width: 400, height: 224 }, OWN)).toEqual({ x: 0, y: 0 });
    });

    it('keeps the middle of the game\'s own screen in the middle of every screen, drawn and touched alike', () => {
        for (const width of [240, 320, 400, 512]) {
            const { camera } = game(width, { spare: 0.5, transform: { x: 100, y: 50 } });
            const drawn = cameraAsDrawn(camera, 'off')!;
            // The middle of the game's own screen is the world's (260, 162): on the middle of this one.
            const middle = applyView2d(drawn, { x: 100 + OWN.width / 2, y: 50 + OWN.height / 2 });
            expect(middle.x).toBeCloseTo(width / 2, 9);
            expect(middle.y).toBeCloseTo(OWN.height / 2, 9);
            // The transform stays as written.
            expect(camera.transform.x).toBe(100);
        }
    });

    it('is drawn on whole pixels under pixelSnap, from the shifted place', () => {
        const { camera } = game(401, { spare: 0.5, transform: { x: 100, y: 0 } });
        expect(cameraAsDrawn(camera, 'game')!.transform.x).toBe(Math.round(100 - 40.5));
    });

    it('changes nothing by default, nor on the game\'s own screen', () => {
        const { camera } = game(400, { transform: { x: 100, y: 0 } });
        expect(cameraAsDrawn(camera, 'off')).toBe(camera);
        const own = game(320, { spare: 0.5, transform: { x: 100, y: 0 } });
        expect(cameraAsDrawn(own.camera, 'off')!.transform.x).toBe(100);
    });

    it('keeps what it follows in the middle of every screen, from a transform that does not depend on it', () => {
        for (const width of [240, 400]) {
            const { store } = createTestGame({}, createFakeCanvas(width, OWN.height));
            const ctx = createFrameContext();
            let camera!: TCamera2d;
            let hero!: TTransform3d;
            registerScene(store, 'Level', () => {
                camera = useCamera2d({ spare: 0.5 });
                const object = useSpawn(function Hero() {
                    hero = useTransform({ x: 1000, y: 500 });
                    createSprite({ width: 8, height: 8, tint: { r: 1, g: 1, b: 1, a: 1 } });
                })();
                useCameraFollow(object);
                return createScene();
            });
            startScene(store, 'Level');
            let now = 0;
            for (let i = 0; i < 3; i++) {
                const prev = now;
                now += 1000 / 60;
                tick(store, ctx, now, prev);
            }
            // The game's own width counted: what a script writes by hand, `hero.x - width / 2`.
            expect(camera.transform.x).toBeCloseTo(hero.x - OWN.width / 2, 6);
            const seen = applyView2d(cameraAsDrawn(camera, 'off')!, { x: hero.x, y: hero.y });
            expect(seen.x).toBeCloseTo(width / 2, 6);
        }
    });

    it('is written in the scene document and read back, and left out at 0', () => {
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Level', assets: [],
            root: { id: 'root', name: 'Level', transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, children: [], components: [{ type: 'camera-2d', id: 'view', transform: { x: 4, y: 5, rotation: 0 }, zoom: 1, spare: 0.5 }] },
        }, 'level.scene');
        const component = doc.root.components.find((c) => c.type === 'camera-2d') as { spare?: number };
        expect(component.spare).toBe(0.5);
        const { store } = createTestGame();
        const root = startTestScene(store, 'Level', sceneFromDoc(doc));
        expect(root.camera2d?.spare).toBe(0.5);
        const again = serializeScene(root).root.components.find((c) => c.type === 'camera-2d') as { spare?: number };
        expect(again.spare).toBe(0.5);
        root.camera2d!.spare = 0;
        expect('spare' in serializeScene(root).root.components.find((c) => c.type === 'camera-2d')!).toBe(false);
    });
});

describe('a 3D camera on a screen of another shape', () => {

    it('orthographic, shares the extra width out by its spare, the pointer\'s rays alike', () => {
        const camera = game3d(400, 224, 'height', { projection: 'orthographic', spare: 0.5, transform: { x: 0, y: 0, z: 10 } });
        // The middle of the game's own screen, (160, 112) from its corner, on the middle of this one.
        const middle = worldToScreen(camera, 400, 224, { x: 160, y: 224 - 112, z: 0 });
        expect(middle.x).toBeCloseTo(200, 3);
        const ray = screenToRay(camera, 400, 224, 200, 112);
        expect(ray.origin.x).toBeCloseTo(160, 3);
        // Without a spare, from the left as ever.
        const plain = game3d(400, 224, 'height', { projection: 'orthographic', transform: { x: 0, y: 0, z: 10 } });
        expect(worldToScreen(plain, 400, 224, { x: 160, y: 112, z: 0 }).x).toBeCloseTo(160, 3);
    });

    it('in perspective keeps how wide it sees when the game keeps its width, and the height when it keeps that', () => {
        const ahead = { projection: 'perspective' as const, fov: 60, transform: { x: 0, y: 0, z: 10 } };
        // A point at the right edge of the game's own screen: tan(30°) × 10 × 320/224 across.
        const edge = Math.tan(Math.PI / 6) * 10 * (320 / 224);
        const own = game3d(320, 224, 'width', ahead);
        expect(worldToScreen(own, 320, 224, { x: edge, y: 0, z: 0 }).x).toBeCloseTo(320, 3);
        // On a taller screen, 320 × 448, still at its right edge: it sees as wide, and more above.
        const tall = game3d(320, 448, 'width', ahead);
        expect(worldToScreen(tall, 320, 448, { x: edge, y: 0, z: 0 }).x).toBeCloseTo(320, 3);
        // With the height kept, the taller screen sees less across: the same point falls outside it.
        const kept = game3d(320, 448, 'height', ahead);
        expect(worldToScreen(kept, 320, 448, { x: edge, y: 0, z: 0 }).x).toBeGreaterThan(320);
    });
});

describe('what the reviews found', () => {
    it('a layer moving wholly with the camera (parallax 1) is drawn where a sprite is', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, OWN.height));
        let layer!: TSprite;
        startTestScene(store, 'Level', () => {
            useCamera2d({ spare: 0.5, transform: { x: 100, y: 0 } });
            useSpawn(() => {
                useParallax({ x: 1, y: 1 });
                layer = createSprite({ width: 8, height: 8, transform: { x: 200, y: 50, rotation: 0, scaleX: 1, scaleY: 1 } });
            })();
            return createScene();
        });
        const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
        fillFrameContext(store, ctx, 0);
        // As a sprite at (200, 50) with no parallax: where it is in the world.
        expect((layer.worldTransform ?? layer.transform).x).toBeCloseTo(200, 9);
    });

    it('a picture borrowing the camera is drawn into its own size, with no spare', () => {
        const { camera } = game(400, { spare: 0.5, transform: { x: 100, y: 0 } });
        expect(cameraAsDrawn(camera, 'off', null)).toBe(camera);
        expect(cameraAsDrawn(camera, 'off')!.transform.x).toBe(60);
        // A pass of another size, a capture 320 wide: none either, it is the game's own.
        expect(cameraAsDrawn(camera, 'off', { width: 320, height: 224 })).toBe(camera);
    });

    it('a zoom changed in an update counts at once, not at the next frame', () => {
        const { camera } = game(400, { spare: 0.5, transform: { x: 100, y: 0 } });
        camera.zoom = 2;
        expect(cameraAsDrawn(camera, 'off')!.transform.x).toBe(80);
    });

    it('following on whole pixels puts the picture on whole pixels on a screen an odd pixel wider', () => {
        const { store } = createTestGame({}, createFakeCanvas(321, OWN.height));
        const ctx = createFrameContext();
        let camera!: TCamera2d;
        registerScene(store, 'Level', () => {
            camera = useCamera2d({ spare: 0.5 });
            const object = useSpawn(function Hero() {
                useTransform({ x: 1000.3, y: 500 });
                createSprite({ width: 8, height: 8, tint: { r: 1, g: 1, b: 1, a: 1 } });
            })();
            useCameraFollow(object, { round: true });
            return createScene();
        });
        startScene(store, 'Level');
        tick(store, ctx, 1000 / 60, 0);
        const drawn = cameraAsDrawn(camera, 'off')!.transform.x;
        expect(drawn).toBe(Math.round(drawn));
    });

    it('an orthographic 3D camera keeps its spare in a scene document', () => {
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Level', assets: [],
            root: { id: 'root', name: 'Level', transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, children: [], components: [{ type: 'camera-3d', id: 'eye', projection: 'orthographic', transform: { x: 0, y: 0, z: 10 }, fov: 60, near: 0.1, far: 1000, zoom: 1, spare: 0.5 }] },
        }, 'level.scene');
        const { store } = createTestGame();
        const root = startTestScene(store, 'Level', sceneFromDoc(doc));
        expect(root.camera3d?.spare).toBe(0.5);
        const again = serializeScene(root).root.components.find((c) => c.type === 'camera-3d') as { spare?: number };
        expect(again.spare).toBe(0.5);
    });

    it('a layer that stays on the screen (parallax 0) keeps its place on the game\'s own screen', () => {
        const { store } = createTestGame({}, createFakeCanvas(400, OWN.height));
        let layer!: TSprite;
        startTestScene(store, 'Level', () => {
            useCamera2d({ spare: 0.5, transform: { x: 100, y: 0 } });
            useSpawn(() => {
                useParallax({ x: 0, y: 0 });
                // The middle of the game's own screen.
                layer = createSprite({ width: 8, height: 8, transform: { x: 160, y: 112, rotation: 0, scaleX: 1, scaleY: 1 } });
            })();
            return createScene();
        });
        const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
        fillFrameContext(store, ctx, 0);
        const drawn = cameraAsDrawn(store.get('world').scenes[0]!.camera2d, 'off')!;
        const onScreen = applyView2d(drawn, layer.worldTransform ?? layer.transform);
        // In the middle of the screen, 400 wide.
        expect(onScreen.x).toBeCloseTo(200, 9);
    });

    it('drawn at two sizes in one frame, each keeps its own place', () => {
        const { camera } = game(400, { spare: 0.5, transform: { x: 100, y: 0 } });
        const screen = cameraAsDrawn(camera, 'game', { width: 400, height: 224 })!;
        const preview = cameraAsDrawn(camera, 'game', { width: 360, height: 224 })!;
        expect(screen).not.toBe(preview);
        expect(screen.transform.x).toBe(60);
        expect(preview.transform.x).toBe(80);
    });

    it('an orthographic 3D camera shares out the extra of the size it draws into, its zoom as it is now', () => {
        const camera = game3d(400, 224, 'height', { projection: 'orthographic', spare: 0.5, transform: { x: 0, y: 0, z: 10 } });
        // Drawn 320 wide (a capture of the game's own size): nothing to share.
        expect(worldToScreen(camera, 320, 224, { x: 160, y: 112, z: 0 }).x).toBeCloseTo(160, 3);
    });

    it('a camera turned a quarter shares the screen\'s width out along the world\'s height', () => {
        const { camera } = game(400, { spare: 0.5, transform: { x: 100, y: 50, rotation: Math.PI / 2 } });
        const drawn = cameraAsDrawn(camera, 'off')!;
        // The middle of the game's own screen still on the middle of this one.
        const middle = { x: 100 - OWN.height / 2, y: 50 + OWN.width / 2 };
        const seen = applyView2d(drawn, middle);
        expect(seen.x).toBeCloseTo(200, 6);
        expect(seen.y).toBeCloseTo(OWN.height / 2, 6);
    });

    it('a capture and a preview of two other sizes in one frame each keep their own place', () => {
        const { camera } = game(400, { spare: 0.5, transform: { x: 100, y: 0 } });
        const capture = cameraAsDrawn(camera, 'game', { width: 360, height: 224 })!;
        const preview = cameraAsDrawn(camera, 'game', { width: 380, height: 224 })!;
        expect(capture).not.toBe(preview);
        expect(capture.transform.x).toBe(80);
        expect(preview.transform.x).toBe(70);
    });
});
