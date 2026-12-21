import { describe, expect, it, spyOn } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createMesh } from '../src/gameobjects/mesh';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createShapes } from '../src/gameobjects/shapes';
import { createPolygon } from '../src/gameobjects/polygon';
import { useCubeGeometry } from '../src/hooks/geometry/use_cube_geometry';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useCamera3d, useCamera2d, useFilter, useMask, useParallax } from '../src/hooks';
import { glow } from '../src/post/builtin/glow';
import { getActiveBox } from '../src/store/active_box';
import { createMask } from '../src/mask/create_mask';
import { stopScene } from '../src/scene/stop_scene';
import { destroy } from '../src/destroy';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { pivotPlace } from '../src/render/shared/pivot_place';
import { followersOver, uiAway } from '../src/ui/follow/follow_frame';
import { parseUiFollow } from '../src/ui/follow/ui_follow';
import { worldToScreen } from '../src/camera/world_to_screen';
import { worldPlacementOf } from '../src/box/world_placement_of';
import { worldPlacement3dOf } from '../src/box/world_placement_3d_of';
import { uiDrawnAfter, uiFollowerAt, uiPointOn, uiShown } from '../src/ui/layout_ui';
import { stepUiFocus } from '../src/ui/focus';
import { uiNoticesOf } from '../src/ui/ui_notices';
import { getUiRect, useButton, useUi, useUiFollow } from '../src/ui';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TFrameContext } from '../src/render/interface';
import type { TBox } from '../src/box';
import type { TUiFollowHandle, TUiFollowOptions } from '../src/ui';
import type { TUiStyle } from '../src/ui/types/t_ui';

type TStore = ReturnType<typeof createTestGame>['store'];

const frame = (store: TStore, delta = 0): TFrameContext => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, delta);
    return ctx;
};

const at = (x: number, y: number, z: number) => ({ x, y, z, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 });

/** A cube of 2 with a bar of 40 by 6 inside, seen from z = 10. */
const world = (options: TUiFollowOptions = {}, style: TUiStyle = {}, more: () => void = () => {}) => {
    const { store } = createTestGame();
    let enemy!: TBox;
    let bar!: TBox;
    let handle!: TUiFollowHandle;
    const scene = startTestScene(store, 'Level', () => {
        useCamera3d({ projection: 'perspective', fov: 60, transform: { z: 10 } });
        useSpawn(() => {
            enemy = getActiveBox()!;
            enemy.name = 'Enemy';
            enemy.transform = at(0, 0, 0);
            createMesh({ geometry: useCubeGeometry({ width: 2, height: 2, depth: 2 }) });
            useSpawn(() => {
                bar = getActiveBox()!;
                bar.name = 'Bar';
                useUi({ width: 40, height: 6, ...style });
                createSprite({ tint: '#ff0000', width: 4, height: 4 });
                handle = useUiFollow(options);
            })();
        })();
        more();
        return createScene();
    }) as unknown as TBox;
    const size = store.get('screen').canvas;
    const onScreen = (x: number, y: number, z: number) => worldToScreen(scene.camera3d, size.width, size.height, { x, y, z });
    return { store, scene, enemy: () => enemy, bar: () => bar, handle: () => handle, onScreen, width: size.width, height: size.height };
};

describe('a UI that follows something in 3D', () => {
    it('sits over the top of the model it is in, in pixels, and goes with it the same frame', () => {
        const { store, enemy, bar, handle, onScreen } = world();
        frame(store);
        const first = onScreen(0, 1, 0);
        expect(getUiRect(bar())).toEqual({ x: expect.closeTo(first.x - 20, 3), y: expect.closeTo(first.y - 6, 3), width: 40, height: 6 });
        enemy().transform!.x = 3;
        enemy().transform!.y = -1;
        frame(store);
        const then = onScreen(3, 0, 0);
        expect(getUiRect(bar())!.x).toBeCloseTo(then.x - 20, 3);
        expect(getUiRect(bar())!.y).toBeCloseTo(then.y - 6, 3);
        expect(handle().shown).toBe(true);
        expect(handle().offScreen).toBe(false);
    });

    it('takes neither the turn nor the size of the model, and stays over its top', () => {
        const { store, enemy, bar, onScreen } = world({ above: 0.5 });
        enemy().transform = { ...at(1, 0, 0), rotation: Math.PI / 2, rotationY: 0.4, scaleX: 3, scaleY: 1, scaleZ: 1 };
        frame(store);
        const rect = getUiRect(bar())!;
        expect(rect.width).toBeCloseTo(40, 4);
        expect(rect.height).toBeCloseTo(6, 4);
        expect(worldPlacementOf(bar()).rotation).toBe(0);
        const pose = worldPlacement3dOf(bar());
        expect(pose.position.x).toBeCloseTo(rect.x, 3);
        expect(pose.scale).toEqual({ x: 1, y: 1, z: 1 });
        // Three wide and turned a quarter: three tall.
        expect(rect.y + 6).toBeCloseTo(onScreen(1, 3.5, 0).y, 1);
    });

    it('is drawn where it says, pinned to the screen', () => {
        const { store, enemy, bar } = world();
        enemy().transform = { ...at(2, 1, 0), rotation: 1, scaleX: 2 };
        const ctx = frame(store);
        const rect = getUiRect(bar())!;
        const drawn = ctx.passes[0]!.drawables!.find((one) => one.type === 'sprite') as { worldTransform: { x: number; y: number; scaleX: number; rotation: number } };
        expect(drawn.worldTransform.x).toBeCloseTo(rect.x + 20, 3);
        expect(drawn.worldTransform.y).toBeCloseTo(rect.y + 3, 3);
        expect(drawn.worldTransform.scaleX).toBe(1);
        expect(drawn.worldTransform.rotation).toBe(0);
    });

    it('goes to the middle, to the origin, or to a fixed point', () => {
        const { store, bar, handle, onScreen } = world({ at: 'center', anchor: { x: 0.5, y: 0.5 } });
        const middle = () => { const rect = getUiRect(bar())!; return { x: rect.x + 20, y: rect.y + 3 }; };
        frame(store);
        expect(middle().y).toBeCloseTo(onScreen(0, 0, 0).y, 3);
        handle().options.point = { x: -2, y: 1, z: 1 };
        frame(store);
        expect(middle().x).toBeCloseTo(onScreen(-2, 1, 1).x, 3);
        expect(middle().y).toBeCloseTo(onScreen(-2, 1, 1).y, 3);
    });

    it('is not drawn, touched nor focused behind the camera, and comes back', () => {
        const { store, enemy, bar, handle } = world();
        frame(store);
        expect(uiShown(bar())).toBe(true);
        enemy().transform!.z = 20;
        const ctx = frame(store);
        expect(handle().shown).toBe(false);
        expect(uiShown(bar())).toBe(false);
        expect(ctx.passes[0]!.drawables!.some((one) => one.type === 'sprite')).toBe(false);
        // What the game says of it stays as it said it.
        expect(bar().visible).toBe(true);
        enemy().transform!.z = 0;
        frame(store);
        expect(uiShown(bar())).toBe(true);
    });

    it('stays at the edge on the side it is, also behind, with its arrow', () => {
        let arrow!: TBox;
        const { store, enemy, bar, width, height, handle } = world({ edge: 'stay', edgeMargin: 10 });
        arrow = bar();
        enemy().transform!.x = 60;
        frame(store);
        let rect = getUiRect(bar())!;
        expect(rect.x + 40).toBeCloseTo(width - 10, 3);
        expect(handle().offScreen).toBe(true);
        expect(handle().shown).toBe(true);
        enemy().transform!.x = -5;
        enemy().transform!.z = 30;
        frame(store);
        rect = getUiRect(bar())!;
        expect(rect.x).toBeCloseTo(10, 3);
        // Right behind: at the bottom.
        enemy().transform!.x = 0;
        frame(store);
        rect = getUiRect(bar())!;
        expect(rect.y + 6).toBeLessThanOrEqual(height - 10 + 0.01);
        expect(arrow).toBe(bar());
    });

    it('gives its arrow back once its options name it no more, while it is hidden too', () => {
        const { store } = createTestGame();
        let arrow!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera3d({ projection: 'perspective', fov: 60, transform: { z: 10 } });
            useSpawn(() => { getActiveBox()!.name = 'Gate'; getActiveBox()!.transform = at(0, 0, 0); })();
            useSpawn(() => {
                useUi({ width: 20, height: 20 });
                handle = useUiFollow({ target: 'Gate', edge: 'stay', arrow: 'Arrow' });
                useSpawn(() => { arrow = getActiveBox()!; arrow.name = 'Arrow'; useUi({ width: 8, height: 8 }); createSprite({ width: 8, height: 8 }); })();
            })();
            return createScene();
        });
        frame(store);
        // On the screen, its arrow is put away.
        expect(uiAway(arrow)).toBe(true);
        handle.options.maxDistance = 1;
        handle.options.arrow = undefined;
        frame(store);
        expect(handle.shown).toBe(false);
        expect(uiAway(arrow)).toBe(false);
    });

    it('shows its arrow only off the screen, turned to what it points at', () => {
        const { store } = createTestGame();
        let arrow!: TBox;
        let target!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera3d({ projection: 'perspective', fov: 60, transform: { z: 10 } });
            useSpawn(() => { target = getActiveBox()!; target.name = 'Gate'; target.transform = at(0, 0, 0); })();
            useSpawn(() => {
                useUi({ width: 20, height: 20 });
                useUiFollow({ target: 'Gate', edge: 'stay', arrow: 'Arrow' });
                useSpawn(() => { arrow = getActiveBox()!; arrow.name = 'Arrow'; useUi({ width: 8, height: 8 }); createSprite({ width: 8, height: 8 }); })();
            })();
            return createScene();
        });
        frame(store);
        expect(uiShown(arrow)).toBe(false);
        target.transform!.x = -80;
        frame(store);
        expect(uiShown(arrow)).toBe(true);
        expect(Math.abs(worldPlacementOf(arrow).rotation)).toBeCloseTo(Math.PI, 3);
        target.transform!.x = 0;
        target.transform!.y = 80;
        frame(store);
        expect(worldPlacementOf(arrow).rotation).toBeCloseTo(-Math.PI / 2, 3);
    });

    it('fades and goes at its distance, from the camera or from another box', () => {
        const { store, enemy, bar, handle } = world({ maxDistance: 20, fadeFrom: 10 });
        frame(store);
        expect(handle().distance).toBeCloseTo(Math.hypot(10, 1), 1);
        enemy().transform!.z = -5;
        enemy().transform!.y = -1;
        const ctx = frame(store);
        const drawn = ctx.passes[0]!.drawables!.find((one) => one.type === 'sprite') as { tint: { a: number }; material?: { tint: { a: number } } };
        expect((drawn.material?.tint ?? drawn.tint).a).toBeCloseTo(0.5, 2);
        enemy().transform!.z = -30;
        frame(store);
        expect(uiShown(bar())).toBe(false);
        handle().options.distanceFrom = enemy();
        frame(store);
        expect(handle().distance).toBe(0);
        expect(uiShown(bar())).toBe(true);
    });

    it('gets smaller with distance when asked, held by the same point', () => {
        const { store, enemy, bar, onScreen } = world({ scaleWithDistance: { from: 10, min: 0.25 }, at: 'origin' });
        enemy().transform!.z = -10;
        frame(store);
        let rect = getUiRect(bar())!;
        expect(rect.width).toBeCloseTo(20, 3);
        const point = onScreen(0, 0, -10);
        expect(rect.x + rect.width / 2).toBeCloseTo(point.x, 3);
        expect(rect.y + rect.height).toBeCloseTo(point.y, 3);
        enemy().transform!.z = -500;
        frame(store);
        rect = getUiRect(bar())!;
        expect(rect.width).toBeCloseTo(10, 3);
    });

    it('hides behind walls only when asked, and not behind what it follows', () => {
        let wall!: TBox;
        const made = world({}, {}, () => {
            useSpawn(() => { wall = getActiveBox()!; wall.tags = ['wall']; wall.transform = at(0, 0, 5); createMesh({ geometry: useCubeGeometry({ width: 3, height: 3, depth: 3 }) }); })();
        });
        const { store, bar, handle } = made;
        frame(store);
        expect(uiShown(bar())).toBe(true);
        handle().options.hideBehindWalls = true;
        handle().options.at = 'center';
        for (let i = 0; i < 4; i++) frame(store, 0.1);
        expect(uiShown(bar())).toBe(false);
        handle().options.wallTag = 'fence';
        for (let i = 0; i < 4; i++) frame(store, 0.1);
        expect(uiShown(bar())).toBe(true);
        handle().options.wallTag = 'wall';
        for (let i = 0; i < 4; i++) frame(store, 0.1);
        expect(uiShown(bar())).toBe(false);
        wall.transform!.x = 50;
        for (let i = 0; i < 4; i++) frame(store, 0.1);
        expect(uiShown(bar())).toBe(true);
    });

    it('draws the nearest in front, over the world and under the rest of the UI', () => {
        const { store } = createTestGame();
        const bars: TBox[] = [];
        let menu!: TBox;
        const scene = startTestScene(store, 'Level', () => {
            useCamera3d({ projection: 'perspective', fov: 60, transform: { z: 10 } });
            const Enemy = useSpawn(({ z }: { z: number }) => {
                getActiveBox()!.transform = at(0, 0, z);
                createMesh({ geometry: useCubeGeometry({ width: 1, height: 1, depth: 1 }) });
                useSpawn(() => {
                    const box = getActiveBox()!;
                    box.name = `Bar ${z}`;
                    bars.push(box);
                    useUi({ width: 10, height: 10 });
                    createSprite({ width: 5, height: 5, name: `bar ${z}` } as never);
                    useUiFollow();
                })();
            });
            Enemy({ z: 4 });
            Enemy({ z: -4 });
            useSpawn(() => { menu = getActiveBox()!; menu.screenSpace = true; useUi({ width: 10, height: 10 }); createSprite({ width: 9, height: 9 }); })();
            Enemy({ z: 0 });
            return createScene();
        }) as unknown as TBox;
        const ctx = frame(store);
        const spriteOf = (box: TBox) => box.drawables[0];
        const order = ctx.passes[0]!.drawables!.filter((one) => one.type === 'sprite');
        const places = [bars[1]!, bars[2]!, bars[0]!, menu].map((box) => order.findIndex((one) => (one as unknown as { id: string }).id === spriteOf(box)!.id));
        expect(places).toEqual([...places].sort((a, b) => a - b));
        expect(places[0]).toBeGreaterThanOrEqual(0);
        // And a click goes to what is seen on top.
        expect(uiDrawnAfter(store, bars[0]!, bars[2]!)).toBe(true);
        expect(uiDrawnAfter(store, bars[1]!, bars[2]!)).toBe(false);
        expect(uiDrawnAfter(store, menu, bars[0]!)).toBe(true);
        expect(uiDrawnAfter(store, bars[0]!, menu)).toBe(false);
        expect(scene.children.length).toBe(4);
    });

    it('notices what would keep it from following', () => {
        const { store, bar, handle } = world({ arrow: 'Tip' });
        frame(store);
        expect(uiNoticesOf(bar()).join(' ')).toContain('edge');
        handle().options.edge = 'stay';
        expect(uiNoticesOf(bar()).join(' ')).toContain("'Tip'");
        handle().options.arrow = undefined;
        handle().options.target = 'Nobody';
        expect(uiNoticesOf(bar()).join(' ')).toContain("'Nobody'");
    });

    it('is shown by a tool that shows the models alone and what follows them, and not through another camera', () => {
        const { store, scene } = world();
        const drawn = () => frame(store).passes[0]!.drawables!.map((one) => one.type);
        store.setState('viewport', { layers: ['mesh'] });
        expect(drawn()).toEqual(['mesh']);
        store.setState('viewport', { layers: ['mesh', 'follow'] });
        expect(drawn()).toEqual(['mesh', 'sprite']);
        // Through a camera of the tool's it is placed for that one, so it is shown.
        store.setState('viewport', { camera3d: { ...scene.camera3d!, transform: { ...scene.camera3d!.transform, z: 20 } } });
        expect(drawn()).toEqual(['mesh', 'sprite']);
        // A capture through the scene's own meanwhile would have it over nothing.
        let passes: TFrameContext['passes'] = [];
        store.setState('viewport', { layers: null, preview: { canvas: {} as never, camera3d: scene.camera3d, camera2d: null, layers: null } });
        passes = frame(store).passes;
        const kinds = passes.map((pass) => pass.drawables?.map((one) => one.type));
        expect(kinds).toContainEqual(['mesh', 'sprite']);
        expect(kinds).toContainEqual(['mesh']);
    });

    it('is in a capture as big as the screen, and not in one of another size, where it would be over nothing', () => {
        const { store, width, height } = world();
        const captured = (wide: number, high: number) => {
            store.setState('capture', { request: { camera3d: null, camera2d: null, screen2d: null, layers: null, background: { r: 0, g: 0, b: 0, a: 1 }, hide: null, only: null, effects: false, target: {} as never, width: wide, height: high, settle: () => {} } });
            return frame(store).passes[0]!.drawables!.map((one) => one.type);
        };
        expect(captured(width, height)).toEqual(['mesh', 'sprite']);
        expect(captured(width * 2, height * 2)).toEqual(['mesh']);
    });

    it('is over its model through the camera of a tool, in a scene with none', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        const scene = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                getActiveBox()!.transform = at(0, 0, 0);
                createMesh({ geometry: useCubeGeometry({ width: 2, height: 2, depth: 2 }) });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        }) as unknown as TBox;
        const camera = world().scene.camera3d;
        expect(scene.camera3d).toBe(null);
        store.setState('viewport', { camera3d: camera });
        frame(store);
        const { width, height } = store.get('screen').canvas;
        const over = worldToScreen(camera, width, height, { x: 0, y: 1, z: 0 });
        const rect = getUiRect(bar)!;
        expect(Math.abs(rect.x + 5 - over.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(rect.y + 4 - over.y)).toBeLessThanOrEqual(1);
    });

    it('stops, and leaves the box as it was', () => {
        const { store, bar, handle } = world();
        frame(store);
        expect(bar().screenSpace).toBe(true);
        handle().stop();
        expect(bar().screenSpace).toBe(false);
        frame(store);
        expect(handle().shown).toBe(false);
        expect(getUiRect(bar())!.x).toBe(0);
    });

    it('says what is wrong once, and shows nothing until the box it names is there', () => {
        const warned = spyOn(console, 'warn').mockImplementation(() => {});
        const { store, enemy, bar, handle } = world({ target: 'Nobody' });
        frame(store);
        frame(store);
        expect(uiShown(bar())).toBe(false);
        expect(warned.mock.calls.filter((call) => String(call[0]).includes('Nobody')).length).toBe(1);
        enemy().name = 'Nobody';
        for (let i = 0; i < 20; i++) frame(store);
        expect(handle().shown).toBe(true);
        warned.mockRestore();
    });

    it('lets a button in it go when it is out of sight', () => {
        const { store } = createTestGame();
        let enemy!: TBox;
        let button!: ReturnType<typeof useButton>;
        startTestScene(store, 'Level', () => {
            useCamera3d({ projection: 'perspective', transform: { z: 10 } });
            useSpawn(() => {
                enemy = getActiveBox()!;
                enemy.transform = at(0, 0, 0);
                useSpawn(() => { useUi({ width: 20, height: 10 }); button = useButton(); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        button.focus();
        expect(button.focused).toBe(true);
        enemy.transform!.z = 30;
        frame(store);
        stepUiFocus(store, 0);
        expect(button.focused).toBe(false);
        // The same past an edge of the screen, once none of it is left on it.
        enemy.transform!.z = 0;
        frame(store);
        button.focus();
        expect(button.focused).toBe(true);
        enemy.transform!.x = 200;
        frame(store);
        stepUiFocus(store, 0);
        expect(button.focused).toBe(false);
    });

    it('is over a world with numbers of its own, and under a menu with a higher one', () => {
        const { store } = createTestGame();
        const sprites: Array<{ id: string }> = [];
        let bar!: TBox;
        let low!: TBox;
        let high!: TBox;
        let after!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            const pin = (zIndex: number) => useSpawn(() => {
                const box = getActiveBox()!;
                box.screenSpace = true;
                useUi({ width: 10, height: 10 });
                sprites.push(createSprite({ width: 9, height: 9, zIndex }));
                return box;
            })();
            high = pin(50);
            low = pin(0);
            useSpawn(() => {
                sprites.push(createSprite({ width: 20, height: 20, zIndex: 10, transform: { x: 50, y: 50 } }));
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); sprites.push(createSprite({ width: 5, height: 4 })); useUiFollow(); })();
            })();
            // After the world in the tree, and drawn under it by its number.
            after = pin(0);
            return createScene();
        });
        const drawn = frame(store).passes[0]!.drawables! as unknown as Array<{ id: string }>;
        const [top, under, hero, own] = sprites.map((sprite) => drawn.findIndex((one) => one.id === sprite.id));
        expect([under, hero, own, top]).toEqual([0, 2, 3, 4]);
        expect(uiDrawnAfter(store, high, bar)).toBe(true);
        expect(uiDrawnAfter(store, bar, low)).toBe(true);
        expect(uiDrawnAfter(store, after, bar)).toBe(false);
        expect(uiDrawnAfter(store, bar, after)).toBe(true);
    });

    it('is pressed outside the mask of what it is in, as it is drawn', () => {
        const { store } = createTestGame();
        let button!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                createSprite({ width: 20, height: 20, transform: { x: 50, y: 50 } });
                useMask({ rect: { x: 40, y: 45, width: 20, height: 20 } });
                useSpawn(() => { button = getActiveBox()!; useUi({ width: 10, height: 10 }); useButton(); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        const rect = getUiRect(button)!;
        expect(rect.y + rect.height).toBe(40);
        expect(uiPointOn(store, button, { screenX: rect.x + 5, screenY: rect.y + 5 } as never)).toBe(true);
    });
});

describe('a UI that follows something in 2D', () => {
    it('sits over a sprite through the camera, in pixels of the screen', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        let hero!: TBox;
        let camera!: ReturnType<typeof useCamera2d>;
        startTestScene(store, 'Level', () => {
            camera = useCamera2d({ zoom: 2, transform: { x: 100, y: 50 } });
            useSpawn(() => {
                hero = getActiveBox()!;
                hero.transform = at(160, 90, 0);
                createSprite({ width: 20, height: 30 });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 16, height: 4 }); useUiFollow({ above: 2 }); })();
            })();
            return createScene();
        });
        frame(store);
        // (160 - 100) * 2 across; its top is 15 over its middle and 2 more.
        expect(getUiRect(bar)).toEqual({ x: 120 - 8, y: (90 - 15 - 2 - 50) * 2 - 4, width: 16, height: 4 });
        camera.transform.x = 110;
        hero.transform!.rotation = Math.PI / 2;
        frame(store);
        expect(getUiRect(bar)!.x).toBeCloseTo(100 - 8, 3);
        expect(getUiRect(bar)!.y).toBeCloseTo((90 - 10 - 2 - 50) * 2 - 4, 3);
    });

    it('stays over a far layer where its parallax draws it', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        let hill!: ReturnType<typeof createSprite>;
        startTestScene(store, 'Level', () => {
            useCamera2d({ transform: { x: 100, y: 0 } });
            useSpawn(() => {
                useParallax({ x: 0.5, y: 1 });
                hill = createSprite({ width: 20, height: 30, transform: { x: 200, y: 80 } });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        expect(hill.worldTransform!.x - 100).toBe(150);
        expect(getUiRect(bar)).toEqual({ x: 145, y: 61, width: 10, height: 4 });
    });

    it('sits over shapes and polygons, as they are now', () => {
        const { store } = createTestGame();
        const bars: TBox[] = [];
        const rect = { type: 'rect' as const, x: 0, y: -40, width: 20, height: 40, fill: '#ffffff' };
        startTestScene(store, 'Level', () => {
            useCamera2d();
            const bar = () => useSpawn(() => { bars.push(getActiveBox()!); useUi({ width: 10, height: 4 }); useUiFollow(); })();
            useSpawn(() => { createShapes({ shapes: [rect], transform: { x: 100, y: 100 } }); bar(); })();
            useSpawn(() => { createPolygon({ points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 15, y: -20 }], transform: { x: 50, y: 60 } }); bar(); })();
            return createScene();
        });
        frame(store);
        expect(getUiRect(bars[0]!)).toEqual({ x: 105, y: 56, width: 10, height: 4 });
        expect(getUiRect(bars[1]!)).toEqual({ x: 60, y: 36, width: 10, height: 4 });
        rect.y = -50;
        frame(store);
        expect(getUiRect(bars[0]!)!.y).toBe(46);
    });

    it('sits over a picture as it is turned in its box', () => {
        const { store } = createTestGame();
        const bars: TBox[] = [];
        startTestScene(store, 'Level', () => {
            useCamera2d();
            const over = (pivot?: { x: number; y: number }) => useSpawn(() => {
                getActiveBox()!.transform = { x: 100, y: 100, rotation: 0, scaleX: 1, scaleY: 1 } as never;
                createSprite({ width: 100, height: 20, pivot, transform: { rotation: Math.PI / 2 } });
                useSpawn(() => { bars.push(getActiveBox()!); useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            over();
            // Turned about its left end, its right one goes down.
            over({ x: 0, y: 0.5 });
            return createScene();
        });
        frame(store);
        expect(getUiRect(bars[0]!)).toEqual({ x: 95, y: 46, width: 10, height: 4 });
        expect(getUiRect(bars[1]!)).toEqual({ x: 45, y: 96, width: 10, height: 4 });
    });

    it('sits over a loose picture that turns about a point of its own', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        let arm!: ReturnType<typeof createSprite>;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                arm = createSprite({ width: 100, height: 20, pivot: { x: 0, y: 0.5 }, transform: { x: 100, y: 100, rotation: Math.PI / 2 } });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        expect(getUiRect(bar)).toEqual({ x: 45, y: 96, width: 10, height: 4 });
        arm.transform.rotation = 0;
        frame(store);
        expect(getUiRect(bar)).toEqual({ x: 95, y: 86, width: 10, height: 4 });
        arm.transform.rotation = -Math.PI / 2;
        frame(store);
        expect(getUiRect(bar)!.x).toBeCloseTo(45);
        expect(getUiRect(bar)!.y).toBeCloseTo(-4);
        // Grown about that point too, which stays where it is at (100, 50).
        Object.assign(arm.transform, { x: 150, y: 50, rotation: Math.PI / 2, scaleX: 2 });
        frame(store);
        expect(getUiRect(bar)).toEqual({ x: 95, y: 46, width: 10, height: 4 });
    });

    it('is over a picture as the renderer turns it, wherever the turn, the size and the pivot are', () => {
        const turns = [0, Math.PI / 2, 0.7];
        const turned = (rotation: number, scaleX: number, x = 0, y = 0) => ({ x, y, rotation, scaleX, scaleY: 1.5 });
        for (const pivot of [undefined, { x: 0, y: 0.5 }, { x: 0.9, y: 0.1 }]) for (const a of turns) for (const b of turns) for (const inside of ['loose', 'beside', 'box', 'child']) for (const scaleX of [1, 2, -1]) {
            const { store } = createTestGame({ pixelSnap: 'off' });
            let bar!: TBox;
            let picture!: ReturnType<typeof createSprite>;
            let first: ReturnType<typeof createSprite> | null = null;
            startTestScene(store, 'Level', () => {
                useCamera2d();
                useSpawn(() => {
                    getActiveBox()!.transform = turned(a, 1.2, 150, 100) as never;
                    const draw = () => { picture = createSprite({ width: 30, height: 10, pivot, transform: turned(b, scaleX, 5, 3) }); };
                    const follow = () => useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
                    if (inside === 'box') { draw(); follow(); return; }
                    if (inside === 'beside') {
                        // The first picture of its box places it, and the other is measured as well.
                        useSpawn(() => { first = createSprite({ width: 4, height: 4, pivot, transform: turned(0.4, 2, -6, 7) }); draw(); follow(); })();
                        return;
                    }
                    if (inside === 'loose') { useSpawn(() => { draw(); follow(); })(); return; }
                    useSpawn(() => {
                        getActiveBox()!.transform = turned(0.3, 1) as never;
                        useSpawn(() => { getActiveBox()!.transform = turned(b, 1, 4, 2) as never; draw(); })();
                        follow();
                    })();
                })();
                return createScene();
            });
            frame(store);
            const anchor = { x: 0.5, y: 0.5 };
            const cornersOf = (one: ReturnType<typeof createSprite>, width: number, height: number) => {
                const place = pivotPlace(one.worldTransform ?? one.transform, one, anchor, width, height, { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 });
                const by = one.pivot ?? anchor;
                return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => {
                    const dx = (x! - by.x) * width * place.scaleX;
                    const dy = (y! - by.y) * height * place.scaleY;
                    return { x: place.x + dx * Math.cos(place.rotation) - dy * Math.sin(place.rotation), y: place.y + dx * Math.sin(place.rotation) + dy * Math.cos(place.rotation) };
                });
            };
            const corners = [...cornersOf(picture, 30, 10), ...(first === null ? [] : cornersOf(first, 4, 4))];
            const rect = getUiRect(bar)!;
            const said = `${inside} pivot ${JSON.stringify(pivot)} ${a} ${b} x${scaleX}`;
            const top = Math.min(...corners.map((corner) => corner.y));
            expect(rect.y + 4, said).toBeCloseTo(top, 2);
            expect(rect.x + 5, said).toBeCloseTo((Math.min(...corners.map((one) => one.x)) + Math.max(...corners.map((one) => one.x))) / 2, 2);
        }
    });

    it('is measured again when a picture goes to another box of what it follows', () => {
        const { store } = createTestGame();
        let bar!: TBox, low!: TBox, high!: TBox, hat!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                getActiveBox()!.transform = at(100, 100, 0);
                useSpawn(() => {
                    low = getActiveBox()!;
                    low.transform = at(0, 0, 0);
                    useSpawn(() => { hat = getActiveBox()!; hat.transform = at(0, 0, 0); createSprite({ width: 20, height: 20 }); })();
                })();
                useSpawn(() => { high = getActiveBox()!; high.transform = at(0, -50, 0); })();
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        expect(getUiRect(bar)!.y).toBe(86);
        low.children.splice(low.children.indexOf(hat), 1);
        high.children.push(hat);
        (hat as { parent: TBox | null }).parent = high;
        frame(store);
        expect(getUiRect(bar)!.y).toBe(36);
    });

    it('is over all a box with no place draws, and goes with the picture that places it', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        let body!: ReturnType<typeof createSprite>;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                body = createSprite({ width: 20, height: 20, transform: { x: 100, y: 100 } });
                createSprite({ width: 20, height: 100, transform: { x: 100, y: 80 } });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        expect(getUiRect(bar)).toEqual({ x: 95, y: 26, width: 10, height: 4 });
        body.transform.x = 140;
        frame(store);
        expect(getUiRect(bar)).toEqual({ x: 135, y: 26, width: 10, height: 4 });
    });

    it('is over the rectangle of another UI, as it is laid out now', () => {
        const { store } = createTestGame();
        let bar!: TBox, panel!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d({ transform: { x: 30, y: 0 } });
            useSpawn(() => {
                panel = getActiveBox()!;
                panel.name = 'Panel';
                panel.screenSpace = true;
                useUi({ width: 60, height: 20 });
                createSprite({ width: 4, height: 4 });
            })();
            useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow({ target: 'Panel' }); })();
            return createScene();
        });
        const over = () => {
            frame(store);
            frame(store);
            const under = getUiRect(panel)!;
            expect(getUiRect(bar)).toEqual({ x: under.x + under.width / 2 - 5, y: under.y - 4, width: 10, height: 4 });
            return under.height;
        };
        expect(over()).toBe(20);
        panel.ui!.style.height = 50;
        expect(over()).toBe(50);
    });

    it('is over another that follows something the same frame, whichever was made first, and goes out with it', () => {
        const { store } = createTestGame();
        let name!: TBox, bar!: TBox;
        let under!: ReturnType<typeof useUiFollow>;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { name = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow({ target: 'Bar' }); })();
            useSpawn(() => { bar = getActiveBox()!; bar.name = 'Bar'; useUi({ width: 30, height: 6 }); under = useUiFollow({ point: { x: 100, y: 80 } }); })();
            return createScene();
        });
        frame(store);
        frame(store);
        expect(getUiRect(name)).toEqual({ x: 95, y: 70, width: 10, height: 4 });
        under.options.point = { x: 200, y: 90 };
        frame(store);
        expect(getUiRect(name)).toEqual({ x: 195, y: 80, width: 10, height: 4 });
        under.options.maxDistance = 0;
        frame(store);
        expect(uiShown(bar)).toBe(false);
        expect(uiShown(name)).toBe(false);
        // Each over the other goes nowhere, and does not hang.
        under.options.maxDistance = undefined;
        under.options.point = undefined;
        under.options.target = name;
        expect(() => frame(store)).not.toThrow();
    });

    it('is placed over one made in the same frame, from the first', () => {
        const { store } = createTestGame();
        let name!: TBox;
        let make!: () => void;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            const makeName = useSpawn(() => { name = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow({ target: 'Bar' }); });
            const makeBar = useSpawn(() => { getActiveBox()!.name = 'Bar'; useUi({ width: 30, height: 6 }); useUiFollow({ point: { x: 100, y: 80 } }); });
            make = () => { makeName(); makeBar(); };
            return createScene();
        });
        frame(store);
        make();
        frame(store);
        expect(getUiRect(name)).toEqual({ x: 95, y: 70, width: 10, height: 4 });
    });

    it('goes out with one a wall hides', () => {
        let name!: TBox;
        const { store, bar } = world({ hideBehindWalls: true }, {}, () => {
            useSpawn(() => {
                getActiveBox()!.transform = at(0, 1, 5);
                createMesh({ geometry: useCubeGeometry({ width: 4, height: 4, depth: 1 }) });
            })();
            useSpawn(() => { name = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow({ target: 'Bar' }); })();
        });
        for (let i = 0; i < 3; i++) {
            frame(store, 0.1);
            expect(uiShown(bar())).toBe(false);
            expect(uiShown(name)).toBe(false);
        }
    });

    it('follows a box of another scene through the camera of that one, while it runs', () => {
        const { store, scene, enemy, onScreen } = world();
        let mark!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Hud', () => {
            useSpawn(() => { mark = getActiveBox()!; useUi({ width: 10, height: 4 }); createSprite({ width: 2, height: 2 }); handle = useUiFollow({ target: enemy() }); })();
            return createScene();
        });
        const drawn = () => frame(store).passes[0]!.drawables!.filter((one) => one.type === 'sprite').length;
        expect(drawn()).toBe(2);
        const over = onScreen(0, 1, 0);
        expect(getUiRect(mark)!.x).toBeCloseTo(over.x - 5, 3);
        expect(getUiRect(mark)!.y).toBeCloseTo(over.y - 4, 3);
        // Waiting to be shown, what it follows is not seen yet.
        scene.held = true;
        expect(drawn()).toBe(0);
        scene.held = false;
        expect(drawn()).toBe(2);
        expect(stopScene(store, scene)).toBe(true);
        expect(drawn()).toBe(0);
        expect(handle.shown).toBe(false);
        expect(uiShown(mark)).toBe(false);
    });

    it('looks again for what it follows by name once that is in a scene that stopped', () => {
        const { store } = createTestGame();
        let enemy!: TBox;
        let spare!: TBox;
        let sign!: TBox;
        let handle!: TUiFollowHandle;
        const level = startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { enemy = getActiveBox()!; createSprite({ width: 4, height: 4, transform: { x: 100, y: 100 } }); }, 'Enemy')();
            useSpawn(() => { spare = getActiveBox()!; createSprite({ width: 4, height: 4, transform: { x: 60, y: 60 } }); }, 'Spare')();
            useSpawn(() => { sign = getActiveBox()!; useUi({ width: 10, height: 4 }); handle = useUiFollow({ target: 'Enemy' }); })();
            return createScene();
        }) as unknown as TBox;
        const other = startTestScene(store, 'Other', () => { useCamera2d(); return createScene(); }) as unknown as TBox;
        frame(store);
        expect(handle.shown).toBe(true);
        const was = getUiRect(sign)!;
        // Moved into the other scene, which then stops; another takes its name here.
        level.children.splice(level.children.indexOf(enemy), 1);
        other.children.push(enemy);
        (enemy as { parent: TBox | null }).parent = other;
        expect(stopScene(store, other)).toBe(true);
        spare.name = 'Enemy';
        for (let i = 0; i < 40; i++) frame(store);
        expect(handle.shown).toBe(true);
        expect(getUiRect(sign)!.x).toBeCloseTo(was.x - 40, 3);
        expect(getUiRect(sign)!.y).toBeCloseTo(was.y - 40, 3);
    });

    it('is drawn by how near it is when it is inside another, too', () => {
        const { store } = createTestGame();
        const sign = (name: string, z: number, inside: () => void = () => {}) => useSpawn(() => {
            useUi({ width: 10, height: 4 });
            createSprite({ width: 4, height: 4 });
            getActiveBox()!.name = name;
            useUiFollow({ point: { x: 0, y: 0, z } });
            inside();
        })();
        startTestScene(store, 'Level', () => {
            useCamera3d({ projection: 'perspective', fov: 60, transform: { z: 10 } });
            sign('Middle', -10, () => useSpawn(() => { sign('Near', 0); })());
            sign('Far', -20);
            return createScene();
        });
        frame(store);
        const { boxes, from, to } = followersOver(store.get('world').scenes[0]!)!;
        expect(boxes.slice(from, to).map((box) => box.name)).toEqual(['Far', 'Middle', 'Near']);
    });

    it('is off the screen though a hidden piece of it would be on it', () => {
        const { store } = createTestGame();
        const { width } = store.get('screen').canvas;
        let piece!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                useUi({ width: 10, height: 10 });
                useSpawn(() => { piece = getActiveBox()!; useUi({ position: 'absolute', left: -40, top: 0, width: 10, height: 10 }); })();
                handle = useUiFollow({ point: { x: width + 20, y: 60 } });
            })();
            return createScene();
        });
        frame(store);
        expect(handle.shown).toBe(true);
        piece.visible = false;
        frame(store);
        expect(handle.shown).toBe(false);
    });

    it('is on the screen while anything it draws past its rectangle is', () => {
        const { store } = createTestGame();
        const { width } = store.get('screen').canvas;
        let handle!: TUiFollowHandle;
        let ribbon!: ReturnType<typeof createSprite>;
        let mark!: ReturnType<typeof createShapes>;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                useUi({ width: 10, height: 10 });
                useSpawn(() => {
                    ribbon = createSprite({ width: 10, height: 10, transform: { x: -40 } });
                    mark = createShapes({ shapes: [{ type: 'circle', x: -40, y: 0, radius: 4, fill: '#ffffff' }] });
                    mark.visible = false;
                })();
                handle = useUiFollow({ point: { x: width + 20, y: 60 } });
            })();
            return createScene();
        });
        const drawn = (type: string) => frame(store).passes[0]!.drawables!.some((one) => one.type === type);
        expect(drawn('sprite')).toBe(true);
        expect(handle.shown).toBe(true);
        ribbon.visible = false;
        mark.visible = true;
        frame(store);
        expect(handle.shown).toBe(true);
        mark.visible = false;
        frame(store);
        expect(handle.shown).toBe(false);
        // As far off as the rest of it: gone as well.
        ribbon.visible = true;
        handle.options.point = { x: width + 60, y: 60 };
        frame(store);
        expect(handle.shown).toBe(false);
    });

    it('is on the screen by the tip of a line, and not by what its own edge cuts', () => {
        const { store } = createTestGame();
        const { width } = store.get('screen').canvas;
        let tip!: TUiFollowHandle;
        let cut!: TUiFollowHandle;
        let panel!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                useUi({ width: 10, height: 10 });
                useSpawn(() => {
                    createShapes({ shapes: [{ type: 'line', points: [{ x: 20, y: -10 }, { x: 0, y: 0 }, { x: 20, y: 10 }], stroke: { width: 10, color: '#ffffff' } }] });
                })();
                tip = useUiFollow({ point: { x: width + 12, y: 60 } });
            })();
            useSpawn(() => {
                panel = getActiveBox()!;
                useUi({ width: 10, height: 10, overflow: 'clip' });
                useSpawn(() => { useUi({ position: 'absolute', left: -40, top: 0, width: 10, height: 10 }); createSprite({ width: 10, height: 10 }); })();
                cut = useUiFollow({ point: { x: width + 20, y: 60 } });
            })();
            return createScene();
        });
        frame(store);
        expect(tip.shown).toBe(true);
        expect(cut.shown).toBe(false);
        panel.ui!.style.overflow = 'visible';
        frame(store);
        expect(cut.shown).toBe(true);
        tip.options.point = { x: width + 24, y: 60 };
        frame(store);
        expect(tip.shown).toBe(false);
    });

    it('is not shown while a mask of its own leaves nothing of it', () => {
        const { store, bar, handle } = world();
        const mask = createMask({ rect: { x: 1000, y: 0, width: 20, height: 10 } });
        mask.add(bar());
        frame(store);
        expect(handle().shown).toBe(false);
        mask.rect!.x = 0;
        frame(store);
        expect(handle().shown).toBe(true);
        // The other way round: all of it covered, then part of it.
        Object.assign(mask, { invert: true, rect: { x: -5, y: -5, width: 60, height: 20 } });
        frame(store);
        expect(handle().shown).toBe(false);
        mask.rect!.x = 10;
        frame(store);
        expect(handle().shown).toBe(true);
    });

    it('is on the screen while its glow is', () => {
        const { store } = createTestGame();
        const { width } = store.get('screen').canvas;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                const box = getActiveBox()!;
                useUi({ width: 10, height: 10 });
                createShapes({ shapes: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#ffffff' }] });
                useFilter({ effects: [glow({ radius: 20 })] }).add(box);
                handle = useUiFollow({ point: { x: width + 15, y: 60 } });
            })();
            return createScene();
        });
        frame(store);
        expect(handle.shown).toBe(true);
        handle.options.point = { x: width + 80, y: 60 };
        frame(store);
        expect(handle.shown).toBe(false);
    });

    it('is not shown while its own box, or one it is in, is hidden', () => {
        const { store, enemy, bar, handle } = world({ point: { x: 0, y: 0, z: 0 } });
        frame(store);
        expect(handle().shown).toBe(true);
        for (const box of [bar(), enemy()]) {
            box.visible = false;
            frame(store);
            expect(handle().shown).toBe(false);
            box.visible = true;
            frame(store);
            expect(handle().shown).toBe(true);
        }
    });

    it('is an ordinary box of a UI it is moved into, though it was out of sight', () => {
        const { store } = createTestGame();
        let panel!: TBox, sign!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { panel = getActiveBox()!; useUi({ width: 60, height: 20 }); })();
            useSpawn(() => { sign = getActiveBox()!; useUi({ width: '50%', height: 4 }); useUiFollow({ target: 'Nobody' }); })();
            return createScene();
        });
        frame(store);
        expect(uiShown(sign)).toBe(false);
        const wide = sign.ui!.width;
        expect(wide).toBeGreaterThan(60);
        expect(sign.screenSpace).toBe(true);
        const level = sign.parent!;
        const { children } = level;
        children.splice(children.indexOf(sign), 1);
        panel.children.push(sign);
        (sign as { parent: TBox | null }).parent = panel;
        frame(store);
        expect(uiShown(sign)).toBe(true);
        expect(sign.ui!.width).toBe(30);
        // In the world, as the UI it is in, and through its camera.
        expect(sign.screenSpace).toBe(false);
        // Out of it again, it follows as before.
        panel.children.pop();
        children.push(sign);
        (sign as { parent: TBox | null }).parent = level;
        frame(store);
        expect(sign.screenSpace).toBe(true);
        expect(sign.ui!.width).toBe(wide);
        expect(uiShown(sign)).toBe(false);
    });

    it('is not told to a tool while its scene waits, nor once it stopped following', () => {
        const { store, scene, bar, handle } = world();
        frame(store);
        const { x, y } = getUiRect(bar())!;
        expect(uiFollowerAt(store, x + 20, y + 3)).toBe(bar());
        scene.held = true;
        frame(store);
        expect(uiFollowerAt(store, x + 20, y + 3)).toBe(null);
        scene.held = false;
        frame(store);
        expect(uiFollowerAt(store, x + 20, y + 3)).toBe(bar());
        handle().stop();
        expect(uiFollowerAt(store, x + 20, y + 3)).toBe(null);
        frame(store);
        const now = getUiRect(bar())!;
        expect(uiFollowerAt(store, now.x + 20, now.y + 3)).toBe(null);
    });

    it('keeps a distance of zero when it is written down', () => {
        expect(parseUiFollow({ maxDistance: 0 })).toEqual({ maxDistance: 0 });
    });

    it('is measured again when the half of a picture that was missing comes', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        const texture = { width: 0, height: 0 };
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                createSprite({ texture: texture as never, width: 20, transform: { x: 100, y: 100 } });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        texture.width = 20;
        texture.height = 40;
        frame(store);
        expect(getUiRect(bar)!.y).toBe(76);
    });

    it('tells a tool which of its boxes is seen at a point: on top, and not cut away', () => {
        const { store } = createTestGame();
        const boxes: TBox[] = [];
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                useUi({ width: 40, height: 20, overflow: 'clip' });
                useUiFollow({ point: { x: 100, y: 100 } });
                const piece = (left: number, zIndex: number) => useSpawn(() => {
                    boxes.push(getActiveBox()!);
                    useUi({ position: 'absolute', left, top: 0, width: 10, height: 10 });
                    createSprite({ width: 10, height: 10, zIndex });
                })();
                piece(0, 10);
                piece(0, 0);
                piece(60, 0);
            })();
            return createScene();
        });
        frame(store);
        frame(store);
        expect(uiFollowerAt(store, 85, 85)).toBe(boxes[0]!);
        expect(uiFollowerAt(store, 145, 85)).toBe(null);
        // Where none of them draws, the one that lays them out.
        expect(uiFollowerAt(store, 110, 95)).toBe(boxes[0]!.parent);
    });

    it('stays inside the edge at the size it is drawn, and bobs there', () => {
        const { store } = createTestGame();
        let box!: TBox;
        const width = store.get('screen').canvas.width;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { box = getActiveBox()!; useUi({ width: 20, height: 10, scale: 2 }); useUiFollow({ point: { x: 5000, y: 100 }, edge: 'stay' }); })();
            return createScene();
        });
        frame(store);
        const rect = getUiRect(box)!;
        expect(rect.width).toBe(40);
        expect(rect.x + rect.width).toBe(width - 8);
        box.ui!.style.offsetY = 3;
        frame(store);
        expect(getUiRect(box)!.y).toBe(rect.y + 3);
    });

    it('is out of sight when its own style moves it off the screen', () => {
        const { store } = createTestGame();
        let box!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { box = getActiveBox()!; useUi({ width: 20, height: 10 }); handle = useUiFollow({ point: { x: 100, y: 100 } }); })();
            return createScene();
        });
        frame(store);
        expect(handle.shown).toBe(true);
        box.ui!.style.offsetX = 2000;
        frame(store);
        expect(handle.shown).toBe(false);
    });

    it('is shown when what it is drawn moved by brings it back on the screen', () => {
        const { store } = createTestGame();
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { useUi({ width: 20, height: 10, offsetX: -2000 }); handle = useUiFollow({ point: { x: 2050, y: 100 } }); })();
            return createScene();
        });
        frame(store);
        expect(handle.offScreen).toBe(true);
        expect(handle.shown).toBe(true);
    });

    it('follows a sprite placed by itself, with no placement on its box', () => {
        const { store } = createTestGame();
        let bar!: TBox;
        let hero!: ReturnType<typeof createSprite>;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => {
                hero = createSprite({ width: 20, height: 30, transform: { x: 60, y: 80 } });
                useSpawn(() => { bar = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow(); })();
            })();
            return createScene();
        });
        frame(store);
        expect(getUiRect(bar)).toEqual({ x: 55, y: 61, width: 10, height: 4 });
        hero.transform.x = 70;
        frame(store);
        expect(getUiRect(bar)!.x).toBe(65);
    });

    it('keeps nothing alive of what was drawn once no UI follows anything', async () => {
        const { store } = createTestGame();
        let sign!: TBox;
        let chunk!: TBox;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { chunk = getActiveBox()!; createSprite({ width: 4, height: 4 }); })();
            useSpawn(() => { sign = getActiveBox()!; useUi({ width: 10, height: 4 }); useUiFollow({ point: { x: 20, y: 20 } }); })();
            return createScene();
        });
        // The whole loop: what is destroyed goes at its next step.
        // It asks for the next frame: this steps them itself.
        (globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame ??= () => 0;
        const ctx = createFrameContext();
        let now = 0;
        const step = (): void => { const prev = now; now += 16; tick(store, ctx, now, prev); };
        step();
        expect(followersOver(store.get('world').scenes[0]!)).not.toBeNull();
        const refs = [new WeakRef(sign), new WeakRef(chunk)];
        destroy(sign);
        destroy(chunk);
        sign = undefined as unknown as TBox;
        chunk = undefined as unknown as TBox;
        step();
        step();
        // As in the focus test: what is only left on the stack goes in a few collections, what is held never.
        const scrub = (n: number): number => (n === 0 ? 0 : scrub(n - 1) + 1);
        const alive = (): number => refs.filter((ref) => ref.deref() !== undefined).length;
        for (let i = 0; i < 40 && (i === 0 || alive() > 0); i++) {
            scrub(5000 + i * 50);
            Bun.gc(true);
            await Bun.sleep(0);
        }
        expect(alive()).toBe(0);
    });

    it('keeps nothing alive of what it followed once stopped, though its box lives on', async () => {
        const { store } = createTestGame();
        let hud!: TBox;
        let enemy!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { enemy = getActiveBox()!; createSprite({ width: 4, height: 4, transform: { x: 100, y: 100 } }); })();
            useSpawn(() => { hud = getActiveBox()!; useUi({ width: 10, height: 4 }); handle = useUiFollow({ target: enemy }); })();
            return createScene();
        });
        (globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame ??= () => 0;
        const ctx = createFrameContext();
        let now = 0;
        const step = (): void => { const prev = now; now += 16; tick(store, ctx, now, prev); };
        step();
        expect(handle.shown).toBe(true);
        handle.stop();
        expect(handle.shown).toBe(false);
        // Its options are the game's own, the box given in them too: let go with the handle.
        handle = undefined as unknown as TUiFollowHandle;
        const ref = new WeakRef(enemy);
        destroy(enemy);
        enemy = undefined as unknown as TBox;
        step();
        step();
        const scrub = (n: number): number => (n === 0 ? 0 : scrub(n - 1) + 1);
        for (let i = 0; i < 40 && (i === 0 || ref.deref() !== undefined); i++) {
            scrub(5000 + i * 50);
            Bun.gc(true);
            await Bun.sleep(0);
        }
        expect(ref.deref()).toBeUndefined();
        expect(hud.destroyed).toBe(false);
    });

    it('lets go of what it found by name once destroyed, hidden as it then is', async () => {
        const { store } = createTestGame();
        let enemy!: TBox;
        let arrow!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { enemy = getActiveBox()!; createSprite({ width: 4, height: 4, transform: { x: 100, y: 100 } }); }, 'Enemy')();
            useSpawn(() => { arrow = getActiveBox()!; useUi({ width: 4, height: 4 }); }, 'Tip')();
            useSpawn(() => { useUi({ width: 10, height: 4 }); handle = useUiFollow({ target: 'Enemy', arrow: 'Tip', edge: 'stay' }); })();
            return createScene();
        });
        frame(store);
        expect(handle.shown).toBe(true);
        const refs = [new WeakRef(enemy), new WeakRef(arrow)];
        destroy(enemy);
        destroy(arrow);
        enemy = undefined as unknown as TBox;
        arrow = undefined as unknown as TBox;
        (globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame ??= () => 0;
        const ctx = createFrameContext();
        tick(store, ctx, 16, 0);
        tick(store, ctx, 32, 16);
        const scrub = (n: number): number => (n === 0 ? 0 : scrub(n - 1) + 1);
        const alive = (): number => refs.filter((ref) => ref.deref() !== undefined).length;
        for (let i = 0; i < 40 && (i === 0 || alive() > 0); i++) {
            scrub(5000 + i * 50);
            Bun.gc(true);
            await Bun.sleep(0);
        }
        expect(alive()).toBe(0);
        expect(handle.shown).toBe(false);
    });

    it('lets go of a box found by name once its options look for it no more', async () => {
        const { store } = createTestGame();
        let enemy!: TBox;
        let handle!: TUiFollowHandle;
        startTestScene(store, 'Level', () => {
            useCamera2d();
            useSpawn(() => { enemy = getActiveBox()!; createSprite({ width: 4, height: 4, transform: { x: 100, y: 100 } }); }, 'Enemy')();
            useSpawn(() => { useUi({ width: 10, height: 4 }); handle = useUiFollow({ target: 'Enemy' }); })();
            return createScene();
        });
        frame(store);
        expect(handle.shown).toBe(true);
        const options = handle.options as TUiFollowOptions & { target?: string };
        delete options.target;
        (options as { point?: { x: number; y: number } }).point = { x: 50, y: 50 };
        frame(store);
        const ref = new WeakRef(enemy);
        destroy(enemy);
        enemy = undefined as unknown as TBox;
        (globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame ??= () => 0;
        const ctx = createFrameContext();
        tick(store, ctx, 16, 0);
        tick(store, ctx, 32, 16);
        const scrub = (n: number): number => (n === 0 ? 0 : scrub(n - 1) + 1);
        for (let i = 0; i < 40 && (i === 0 || ref.deref() !== undefined); i++) {
            scrub(5000 + i * 50);
            Bun.gc(true);
            await Bun.sleep(0);
        }
        expect(ref.deref()).toBeUndefined();
        expect(handle.shown).toBe(true);
    });
});

describe('the follow component', () => {
    const doc = () => parseSceneDoc({
        format: SCENE_FORMAT, name: 'Level',
        root: {
            id: 'root', name: 'Level', transform: null, components: [{ type: 'camera-3d', id: 'c', projection: 'perspective' }],
            children: [{
                id: 'enemy', name: 'Enemy', transform: { x: 0, y: 0, z: 0 }, components: [],
                children: [{
                    id: 'bar', name: 'Bar', transform: null,
                    components: [{ type: 'ui', id: 'u', width: 40, height: 6 }, { type: 'follow', id: 'f', target: 'enemy', above: 0.5, edge: 'stay', arrow: 'tip', junk: 1, at: 'nowhere', maxDistance: -3 }],
                    children: [{ id: 'tip', name: 'Tip', transform: null, components: [{ type: 'ui', id: 't' }], children: [] }],
                }],
            }],
        },
    }, 'level.scene');

    it('is read, built and written as it was, the box not written as pinned', () => {
        const { store } = createTestGame();
        const read = doc();
        const bar = read.root.children[0]!.children[0]!;
        expect(bar.components[1]).toEqual({ type: 'follow', id: 'f', target: 'enemy', above: 0.5, edge: 'stay', arrow: 'tip' });
        const scene = startTestScene(store, 'Level', sceneFromDoc(read)) as unknown as TBox;
        frame(store);
        const box = scene.children[0]!.children[0]!;
        expect(box.screenSpace).toBe(true);
        const written = serializeScene(scene as never).root.children[0]!.children[0]!;
        expect(written.components.find((one) => one.type === 'follow')).toEqual({ type: 'follow', id: 'f', target: 'enemy', above: 0.5, edge: 'stay', arrow: 'tip' });
        expect('screenSpace' in written).toBe(false);
    });
});
