import { describe, expect, it } from 'bun:test';
import { stopScene } from '../src/scene/stop_scene';
import { createScene } from '../src/scene/create_scene';
import { createMesh } from '../src/gameobjects/mesh';
import { createMeshInstances } from '../src/gameobjects/mesh/create_mesh_instances';
import { createParticles, particleCount } from '../src/gameobjects/particles';
import { createMaterial } from '../src/gameobjects/material/create_material';
import { freeGeometryBuffers } from '../src/geometry/free_geometry';
import { destroy, flushDestroyed } from '../src/destroy';
import { withActiveBox, withActiveGame } from '../src/store';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createSpriteTexture, resizeSpriteTexture } from '../src/gameobjects/sprite_texture';
import { listen } from '../src/events/listen';
import { usePointer } from '../src/hooks/input/use_pointer';
import { useCubeGeometry, usePlaneGeometry, useSphereGeometry } from '../src/hooks';
import { createCamera3d } from '../src/camera/create_camera_3d';
import { useCamera3d } from '../src/hooks/camera/use_camera_3d';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useTransform } from '../src/hooks/transform/use_transform';
import { getActiveBox } from '../src/store/active_box';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { castRay } from '../src/camera/cast_ray';
import { uiMoveOf } from '../src/ui/ui_flip';
import { uiPictureOf } from '../src/ui/focus';
import { stepUiLists } from '../src/ui/list/ui_list';
import { pictureBoxOf } from '../src/box/view_of';
import { focusUi, getUiRect, useButton, useFocusScope, useSlider, useUi, useUiFocus, useUiList } from '../src/ui';
import { createGameStore } from '../src/game_store';
import { copyObject, parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TBox } from '../src/box';
import type { TButtonHandle, TSliderHandle } from '../src/ui';
import type { TPointerInfo } from '../src/input/types/t_pointer';
import type { TSpriteTextureOptions } from '../src/gameobjects/sprite_texture/types';
import type { TTexture } from '../src/loaders';

/**
 * A UI on a picture shown by a model: laid out by the picture, and pressed where it is seen.
 */

(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

const WIDTH = 320;
const HEIGHT = 180;
/** Screen pixels a unit takes 3 away from a camera with a `fov` of 60. */
const PER_UNIT = HEIGHT / (2 * 3 * Math.tan(Math.PI / 6));
/** Where a pixel of the 160 by 120 picture is seen, on a panel of 1.6 by 1.2 in the middle. */
const seenAt = (px: number, py: number): [number, number] => [WIDTH / 2 + (px - 80) * 0.01 * PER_UNIT, HEIGHT / 2 + (py - 60) * 0.01 * PER_UNIT];

const newGame = (body: () => void) => {
    const canvas = createFakeCanvas(WIDTH, HEIGHT);
    const { store, renderer } = createTestGame({}, canvas);
    const root = startTestScene(store, 'Level', () => {
        useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 100, transform: { z: 3 } });
        body();
        return createScene();
    });
    const ctx = createFrameContext();
    let now = 0;
    const frame = (seconds = 1 / 60): void => {
        const prev = now;
        now += seconds * 1000;
        tick(store, ctx, now, prev);
    };
    const send = (type: string, x: number, y: number, extra: object = {}): void => {
        canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', ...extra }));
    };
    const click = ([x, y]: [number, number]): void => {
        send('pointermove', x, y);
        send('pointerdown', x, y);
        send('pointerup', x, y);
        frame();
    };
    const tap = (key: string): void => {
        globalThis.dispatchEvent(Object.assign(new Event('keydown'), { key }));
        frame();
        globalThis.dispatchEvent(Object.assign(new Event('keyup'), { key }));
        frame();
    };
    frame();
    return { store, renderer, canvas, root, frame, send, click, tap };
};

/** The model that shows a picture: a panel facing the camera, the right way up. */
const showOnPanel = (texture: TTexture, z = 0): void => {
    createMesh({ geometry: usePlaneGeometry({ width: 1.6, depth: 1.2 }), texture, transform: { z, rotationX: Math.PI / 2 } });
};

const SIZE = { width: 160, height: 120 };

/** A panel with one button of 40 by 20 at (20, 30) of its picture. */
const panel = (options: Partial<TSpriteTextureOptions> = {}, z = 0, name = 'Go') => {
    const presses: string[] = [];
    const out: { button?: TButtonHandle } = {};
    const texture = createSpriteTexture({ ...SIZE, pointer: true, ...options }, function Screen() {
        useSpawn(function Go() {
            useTransform({ x: 20, y: 30 });
            useUi({ width: 40, height: 20 });
            out.button = useButton();
            out.button.onPress((press) => presses.push(`${name} ${press.by}`));
        }, name)();
    });
    showOnPanel(texture, z);
    return { presses, out, texture };
};

describe('a UI on a picture', () => {
    it('takes 100% and its anchor from the picture, on its own object, under a moved one, or pinned', () => {
        const seen: Record<string, TBox> = {};
        const g = newGame(() => {
            useSpawn(() => {
                useTransform({ x: 500, y: 40, z: -2 });
                createSpriteTexture(SIZE, () => {
                    useUi({ width: '100%', height: '100%' });
                    seen.own = getActiveBox()!;
                    useSpawn(() => {
                        useUi({ height: '50%' });
                        seen.child = getActiveBox()!;
                    })();
                });
                createSpriteTexture(SIZE, () => {
                    useSpawn(() => {
                        useScreenSpace();
                        getActiveBox()!.anchorTo = { x: 1, y: 1 };
                        useUi({ width: 30, height: 10 });
                        seen.pinned = getActiveBox()!;
                    })();
                });
            })();
        });
        expect(getUiRect(seen.own!)).toMatchObject({ x: 0, y: 0, width: 160, height: 120 });
        expect(getUiRect(seen.child!)).toMatchObject({ x: 0, y: 0, width: 160, height: 60 });
        expect(getUiRect(seen.pinned!)).toMatchObject({ x: 130, y: 110, width: 30, height: 10 });
        g.frame();
    });

    it('is laid out again when the picture changes size', () => {
        let box!: TBox;
        let texture!: TTexture;
        const g = newGame(() => {
            texture = createSpriteTexture(SIZE, () => {
                useUi({ width: '100%', height: '100%' });
                box = getActiveBox()!;
            });
        });
        resizeSpriteTexture(texture, 80, 40);
        g.frame();
        expect(getUiRect(box)).toMatchObject({ width: 80, height: 40 });
    });

    it('is moved by no scroll of what the picture sits in (layoutTransition)', () => {
        let list!: TBox;
        let root!: TBox;
        let texture!: ReturnType<typeof createSpriteTexture>;
        const g = newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 100, height: 50, overflow: 'scroll' });
                list = getActiveBox()!;
                useSpawn(() => useUi({ width: 100, height: 400 }))();
                texture = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    root = getActiveBox()!;
                    useUi({ width: '100%', height: '100%', layoutTransition: 1 });
                });
                showOnPanel(texture);
            })();
        });
        list.ui!.scrollY = 60;
        g.frame();
        resizeSpriteTexture(texture, 200, 100);
        g.frame();
        expect(uiMoveOf(root)).toMatchObject({ offX: 0, offY: 0 });
    });

    it('is a UI of its own inside a box of the HUD: it takes no room there', () => {
        let hud!: TBox;
        let screen!: TBox;
        newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ padding: 5 });
                hud = getActiveBox()!;
                createSpriteTexture(SIZE, () => {
                    useUi({ width: '100%', height: '100%' });
                    screen = getActiveBox()!;
                });
            })();
        });
        expect(getUiRect(hud)).toMatchObject({ width: 10, height: 10 });
        expect(getUiRect(screen)).toMatchObject({ x: 0, y: 0, width: 160, height: 120 });
    });
});

describe('pressing a UI on a model', () => {
    it('presses the button where it is seen, and nowhere else', () => {
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => { p = panel(); });
        g.click(seenAt(22, 32));
        g.click(seenAt(58, 48));
        expect(p.presses).toEqual(['Go pointer', 'Go pointer']);
        g.click(seenAt(18, 32));
        g.click(seenAt(62, 48));
        g.click(seenAt(40, 52));
        // Where the button would be if the picture were the screen.
        g.click([40, 40]);
        expect(p.presses).toHaveLength(2);
    });

    it('is not pressed without pointer: true, not even where its pixels are on the screen', () => {
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => { p = panel({ pointer: false }); });
        g.click(seenAt(40, 40));
        g.click([40, 40]);
        expect(p.presses).toEqual([]);
    });

    it('hovers it, and stops when the pointer leaves the model', () => {
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => { p = panel(); });
        g.send('pointermove', ...seenAt(40, 40), { buttons: 0 });
        g.frame();
        expect(p.out.button!.hovered).toBe(true);
        g.send('pointermove', 5, 5, { buttons: 0 });
        g.frame();
        expect(p.out.button!.hovered).toBe(false);
    });

    it('is not covered by a model another camera leaves out (cullingCamera)', () => {
        let made!: ReturnType<typeof panel>;
        let eye!: ReturnType<typeof createCamera3d>;
        const g = newGame(() => {
            made = panel();
            createMesh({ geometry: usePlaneGeometry({ width: 1.62, depth: 1.22 }), transform: { z: 0.5, rotationX: Math.PI / 2 } });
            // Between the two, looking the same way: the one in front is behind it.
            eye = createCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 100, transform: { z: 0.3 } });
        });
        g.click(seenAt(40, 40));
        expect(made.presses).toEqual([]);
        g.root.camera3d!.cullingCamera = eye;
        g.click(seenAt(40, 40));
        expect(made.presses).toEqual(['Go pointer']);
    });

    it('is the solid one drawn first of two in one place, as it is seen', () => {
        const made: Array<ReturnType<typeof panel>> = [];
        const g = newGame(() => {
            made.push(panel({}, 0, 'First'), panel({}, 0, 'Second'));
        });
        g.click(seenAt(40, 40));
        expect(made.map((one) => one.presses.length)).toEqual([1, 0]);
    });

    it('is not covered by a model whose shape was let go of', () => {
        let front!: ReturnType<typeof usePlaneGeometry>;
        let made!: ReturnType<typeof panel>;
        const g = newGame(() => {
            made = panel();
            front = usePlaneGeometry({ width: 1.61, depth: 1.21 });
            createMesh({ geometry: front, transform: { z: 0.5, rotationX: Math.PI / 2 } });
        });
        g.click(seenAt(40, 40));
        expect(made.presses).toEqual([]);
        freeGeometryBuffers(g.store.get('screen').renderer, front);
        g.click(seenAt(40, 40));
        expect(made.presses).toEqual(['Go pointer']);
    });

    it('is covered by the nearest model, unless it carries the tag the picture lets through', () => {
        const presses: string[][] = [];
        for (const [tag, through] of [[null, undefined], ['glass', undefined], ['glass', 'glass'], ['wall', 'glass']] as const) {
            let p!: ReturnType<typeof panel>;
            const g = newGame(() => {
                p = panel(through === undefined ? {} : { pointerThrough: through });
                useSpawn(() => {
                    if (tag !== null) getActiveBox()!.tags = [tag];
                    createMesh({ geometry: useCubeGeometry({ width: 4, height: 4, depth: 0.1 }), transform: { z: 1 } });
                })();
            });
            g.click(seenAt(40, 40));
            presses.push(p.presses);
        }
        expect(presses).toEqual([[], [], ['Go pointer'], []]);
    });

    it('is pressed only from as near as the picture says', () => {
        const count = (pointerDistance: number): number => {
            let p!: ReturnType<typeof panel>;
            const g = newGame(() => { p = panel({ pointerDistance }); });
            g.click(seenAt(40, 40));
            return p.presses.length;
        };
        expect([count(2.9), count(3.2)]).toEqual([0, 1]);
    });

    it('leaves a press to the HUD over it: its button, and a panel that only draws', () => {
        let p!: ReturnType<typeof panel>;
        let hud = 0;
        const [x, y] = seenAt(40, 40);
        const g = newGame(() => {
            p = panel();
            useSpawn(() => {
                useScreenSpace();
                useTransform({ x: x - 5, y: y - 5 });
                useUi({ width: 10, height: 10 });
                useButton().onPress(() => { hud++; });
            })();
            useSpawn(() => {
                useScreenSpace();
                useTransform({ x: x + 6, y: y - 5 });
                useUi({ width: 4, height: 10 });
                createSprite({ width: 4, height: 10, anchor: { x: 0, y: 0 }, zIndex: 10 });
            })();
        });
        g.click([x, y]);
        expect([hud, p.presses.length]).toEqual([1, 0]);
        g.click([x + 8, y]);
        expect([hud, p.presses.length]).toEqual([1, 0]);
        // Clear of both, still on the button.
        g.click([x - 8, y]);
        expect([hud, p.presses.length]).toEqual([1, 1]);
    });

    it('is pressed under a sprite that is no UI and hears nothing: a crosshair', () => {
        let p!: ReturnType<typeof panel>;
        const [x, y] = seenAt(40, 40);
        const g = newGame(() => {
            p = panel();
            useSpawn(() => {
                useScreenSpace();
                createSprite({ width: 9, height: 9, transform: { x, y }, zIndex: 10 });
            })();
        });
        g.click([x, y]);
        expect(p.presses).toHaveLength(1);
    });

    it('goes on with a slider once the pointer is off the model, and does not press a button from there', () => {
        let slider!: TSliderHandle;
        const g = newGame(() => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useSpawn(() => {
                    useTransform({ x: 30, y: 50 });
                    useUi({ width: 100, height: 10 });
                    slider = useSlider({ min: 0, max: 90, value: 0 });
                })();
            }));
        });
        g.send('pointerdown', ...seenAt(35, 55));
        g.frame();
        g.send('pointermove', ...seenAt(80, 55));
        g.frame();
        expect(slider.value).toBeCloseTo(45, 0);
        // Above the panel, off it: only across counts.
        g.send('pointermove', ...seenAt(62, -40));
        g.frame();
        expect(slider.value).toBeCloseTo(27, 0);
        // Past its right edge: at its end, not round to the start.
        g.send('pointermove', ...seenAt(200, 55));
        g.frame();
        expect(slider.value).toBe(90);
        g.send('pointerup', ...seenAt(200, 55));
        g.frame();
        g.send('pointermove', ...seenAt(40, 55));
        g.frame();
        expect(slider.value).toBe(90);
    });

    it('is pressed on a curved model, where its picture is', () => {
        let p!: ReturnType<typeof panel>;
        let texture!: TTexture;
        const g = newGame(() => {
            p = panel({}, 50);
            texture = p.texture;
            createMesh({ geometry: useSphereGeometry({ radius: 1 }), texture, transform: { rotationY: Math.PI } });
        });
        const camera = g.root.camera3d!;
        // Every point of the sphere tells its place on the picture; the button is pressed on those in it.
        let pressed = 0;
        let expected = 0;
        for (let sy = 30; sy < 150; sy += 9) {
            for (let sx = 100; sx < 220; sx += 9) {
                const direction = { x: (sx - 160) / PER_UNIT, y: (90 - sy) / PER_UNIT, z: -3 };
                const hit = castRay({ origin: { x: 0, y: 0, z: camera.transform.z }, direction }, g.root)[0];
                if (hit?.uv == null) continue;
                const at = { x: hit.uv.x * 160, y: hit.uv.y * 120 };
                const inside = at.x > 20.5 && at.x < 59.5 && at.y > 30.5 && at.y < 49.5;
                const near = at.x > 19.5 && at.x < 60.5 && at.y > 29.5 && at.y < 50.5;
                if (inside !== near) continue;
                const before = p.presses.length;
                g.click([sx, sy]);
                if (inside) expected++;
                if (p.presses.length > before) pressed++;
                expect(p.presses.length > before).toBe(inside);
            }
        }
        expect(expected).toBeGreaterThan(3);
        expect(pressed).toBe(expected);
    });

    it('goes on from where it was last on a curved model once off it, without a jump', () => {
        let pointer!: ReturnType<typeof usePointer>;
        const g = newGame(() => {
            const texture = createSpriteTexture({ ...SIZE, pointer: true }, () => { pointer = usePointer(); });
            createMesh({ geometry: useSphereGeometry({ radius: 1 }), texture, transform: { rotationY: Math.PI } });
        });
        // Down the middle of the sphere to its lower edge, a pixel at a time.
        g.send('pointermove', 160, 90);
        g.send('pointerdown', 160, 90);
        g.frame();
        const places: number[] = [];
        const on: boolean[] = [];
        for (let y = 91; y < 165; y++) {
            g.send('pointermove', 160, y);
            g.frame();
            places.push(pointer.position()!.screenY);
            on.push(castRay({ origin: { x: 0, y: 0, z: 3 }, direction: { x: 0, y: (90 - y) / PER_UNIT, z: -3 } }, g.root).length > 0);
        }
        const left = on.indexOf(false);
        expect(left).toBeGreaterThan(10);
        // The step that leaves it is no bigger than those that stay on the triangle it started on.
        const step = Math.abs(places[left]! - places[left - 1]!);
        expect(step).toBeLessThan(2);
        expect(Math.abs(places[left + 1]! - places[left]!)).toBeLessThan(2);
    });

    it('is the instance drawn last of two see-through ones in one place, and the first of two solid', () => {
        for (const [transparent, expected] of [[true, 20], [false, 80]] as const) {
            let pointer!: ReturnType<typeof usePointer>;
            const g = newGame(() => {
                const texture = createSpriteTexture({ ...SIZE, pointer: true }, () => { pointer = usePointer(); });
                const both = createMeshInstances({ geometry: usePlaneGeometry({ width: 1.6, depth: 1.2 }), capacity: 2, material: createMaterial({ shader: 'mesh3d', texture, transparent }) });
                both.set(0, { rotationX: Math.PI / 2 });
                both.set(1, { x: 0.6, rotationX: Math.PI / 2 });
            });
            g.send('pointermove', ...seenAt(80, 60));
            g.frame();
            expect(pointer.position()!.screenX).toBeCloseTo(expected, 1);
        }
    });

    it('is found by pick, unless something over it takes the pointer', () => {
        let pointer!: ReturnType<typeof usePointer>;
        let inside!: ReturnType<typeof usePointer>;
        let cover!: TBox;
        let sprite!: ReturnType<typeof createSprite>;
        const g = newGame(() => {
            pointer = usePointer();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                inside = usePointer();
                sprite = createSprite({ width: 40, height: 40, transform: { x: 40, y: 40 } });
            }));
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: WIDTH, height: HEIGHT, background: '#ffffff' } as never);
                cover = getActiveBox()!;
                cover.visible = false;
            })();
        });
        expect(pointer.pick(...seenAt(40, 40))).toEqual([sprite]);
        expect(pointer.pick(...seenAt(100, 100))).toEqual([]);
        expect(inside.pick(40, 40)).toEqual([sprite]);
        cover.visible = true;
        g.frame();
        expect(pointer.pick(...seenAt(40, 40))).not.toContain(sprite);
    });

    it('tells what listens in the picture where it is on it, and only when it is', () => {
        const heard: Array<[string, number, number]> = [];
        const clicks: TPointerInfo[] = [];
        const g = newGame(() => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                usePointer().onDown((info) => heard.push(['down', Math.round(info.screenX), Math.round(info.worldY)]));
                listen(createSprite({ width: 20, height: 20, transform: { x: 100, y: 80 } }), { onClick: (info) => clicks.push(info) });
            }));
        });
        g.click(seenAt(100, 80));
        g.click([4, 4]);
        expect(heard).toEqual([['down', 100, 80]]);
        expect(clicks).toHaveLength(1);
        expect(clicks[0]!.hits).toHaveLength(1);
    });

    it('turns the wheel in a list of the picture', () => {
        let list!: TBox;
        const g = newGame(() => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useSpawn(() => {
                    useUi({ width: 100, height: 50, overflow: 'scroll' });
                    list = getActiveBox()!;
                    useSpawn(() => useUi({ width: 100, height: 400 }))();
                })();
            }));
        });
        g.send('wheel', 4, 4, { deltaX: 0, deltaY: 30, deltaMode: 0 });
        g.frame();
        expect(list.ui!.scrollY).toBe(0);
        g.send('wheel', ...seenAt(50, 25), { deltaX: 0, deltaY: 30, deltaMode: 0 });
        g.frame();
        expect(list.ui!.scrollY).toBeGreaterThan(0);
    });

    it('leaves the page its scroll where the wheel is off the model, for what listens in it', () => {
        let turned = 0;
        const g = newGame(() => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => { usePointer().onWheel(() => { turned++; }); }));
        });
        const wheel = (x: number, y: number): boolean => {
            const event = Object.assign(new Event('wheel', { cancelable: true }), { clientX: x, clientY: y, deltaX: 0, deltaY: 30, deltaMode: 0 });
            g.canvas.dispatchEvent(event);
            g.frame();
            return event.defaultPrevented;
        };
        expect([wheel(4, 4), turned]).toEqual([false, 0]);
        expect([wheel(...seenAt(50, 25)), turned]).toEqual([true, 1]);
        // Pressed on it and dragged off: the wheel is not what is held.
        g.send('pointerdown', ...seenAt(50, 25));
        g.send('pointermove', 4, 4);
        g.frame();
        expect([wheel(4, 4), turned]).toEqual([false, 1]);
    });

    it('is aimed from the middle of the screen while the mouse is captured', () => {
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => {
            // The button's middle in the middle of the screen.
            useSpawn(() => {
                useTransform({ x: 0.4, y: -0.2 });
                p = panel();
            })();
        });
        const page = { pointerLockElement: g.canvas };
        const before = (globalThis as { document?: unknown }).document;
        Object.defineProperty(g.canvas, 'ownerDocument', { value: page, configurable: true });
        (globalThis as { document?: unknown }).document = page;
        try {
            g.click([5, 5]);
            expect(p.presses).toEqual(['Go pointer']);
        } finally {
            (globalThis as { document?: unknown }).document = before;
        }
        page.pointerLockElement = null as never;
        g.click([5, 5]);
        expect(p.presses).toHaveLength(1);
    });

    it('presses a screen seen on a screen', () => {
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => {
            const outer = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 100, transform: { z: 3 } });
                p = panel();
            });
            showOnPanel(outer);
        });
        const inner = 120 / (2 * 3 * Math.tan(Math.PI / 6));
        g.click(seenAt(80 + (40 - 80) * 0.01 * inner, 60 + (40 - 60) * 0.01 * inner));
        expect(p.presses).toHaveLength(1);
    });

    it('goes on in a screen seen on a curved screen from where the pointer is on that one', () => {
        let outer!: ReturnType<typeof usePointer>;
        let inner!: ReturnType<typeof usePointer>;
        const g = newGame(() => {
            const texture = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                outer = usePointer();
                useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 100, transform: { z: 3 } });
                showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => { inner = usePointer(); }));
            });
            createMesh({ geometry: useSphereGeometry({ radius: 1 }), texture, transform: { rotationY: Math.PI / 2 } });
        });
        const unit = 120 / (2 * 3 * Math.tan(Math.PI / 6));
        g.send('pointermove', 160, 90);
        g.send('pointerdown', 160, 90);
        g.frame();
        expect(inner.position()).not.toBeNull();
        let off = 0;
        for (let y = 92; y < 150; y += 2) {
            g.send('pointermove', 160, y);
            g.frame();
            const at = inner.position()!.screenY;
            if (at > 120) off++;
            expect(at).toBeCloseTo(60 + (outer.position()!.screenY - 60) / unit / 0.01, 3);
        }
        expect(off).toBeGreaterThan(3);
    });

    it('leaves a press on a screen to what the outer one draws over it', () => {
        let p!: ReturnType<typeof panel>;
        let over = 0;
        let cover!: { visible?: boolean };
        const inner = 120 / (2 * 3 * Math.tan(Math.PI / 6));
        const at = { x: 80 + (40 - 80) * 0.01 * inner, y: 60 + (40 - 60) * 0.01 * inner };
        const g = newGame(() => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 100, transform: { z: 3 } });
                p = panel();
                useSpawn(() => {
                    useScreenSpace();
                    const sprite = createSprite({ width: 20, height: 20, transform: { x: at.x, y: at.y }, zIndex: 10 });
                    cover = sprite;
                    listen(sprite, { onPointerDown: () => { over++; } });
                })();
            }));
        });
        g.click(seenAt(at.x, at.y));
        expect([over, p.presses.length]).toEqual([1, 0]);
        cover.visible = false;
        g.click(seenAt(at.x, at.y));
        expect([over, p.presses.length]).toEqual([1, 1]);
    });

    it('is pressed where a picture stretched straight across the screen shows it', () => {
        // A panel leaning away: its picture swims, and its middle is not where the true one's is.
        const seen = (affine: boolean): { x: number; y: number } => {
            let at = { x: NaN, y: NaN };
            const g = newGame(() => {
                const texture = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    usePointer().onDown((info) => { at = { x: info.screenX, y: info.screenY }; });
                });
                createMesh({
                    geometry: usePlaneGeometry({ width: 1.6, depth: 1.2 }),
                    material: createMaterial({ shader: 'mesh3d', texture, affine }),
                    transform: { rotationX: Math.PI / 2, rotationY: 1 },
                });
            });
            g.click([WIDTH / 2 - 15, HEIGHT / 2 - 10]);
            return at;
        };
        const straight = seen(true);
        const held = seen(false);
        expect(Number.isFinite(straight.x) && Number.isFinite(held.x)).toBe(true);
        expect(Math.hypot(straight.x - held.x, straight.y - held.y)).toBeGreaterThan(1);
    });

    it('takes the wheel for itself alone, whatever the HUD has where the captured mouse was', () => {
        const lists: TBox[] = [];
        const list = (): void => {
            useUi({ width: 160, height: 120, overflow: 'scroll' });
            lists.push(getActiveBox()!);
            useSpawn(() => useUi({ width: 160, height: 900 }))();
        };
        const g = newGame(() => {
            useSpawn(() => { useScreenSpace(); list(); })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => { useSpawn(list)(); }));
        });
        const page = { pointerLockElement: g.canvas };
        const before = (globalThis as { document?: unknown }).document;
        Object.defineProperty(g.canvas, 'ownerDocument', { value: page, configurable: true });
        (globalThis as { document?: unknown }).document = page;
        try {
            g.send('wheel', 5, 5, { deltaX: 0, deltaY: 30, deltaMode: 0 });
            g.frame();
        } finally {
            (globalThis as { document?: unknown }).document = before;
        }
        expect(lists[0]!.ui!.scrollY).toBe(0);
        expect(lists[1]!.ui!.scrollY).toBeGreaterThan(0);
    });

    it('is cut and scrolled by nothing the picture sits in', () => {
        let button!: TButtonHandle;
        let hud!: TBox;
        let texture!: TTexture;
        let presses = 0;
        const g = newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useTransform({ x: 300, y: 170 });
                useUi({ width: 10, height: 8, overflow: 'scroll' });
                hud = getActiveBox()!;
                useSpawn(() => useUi({ width: 10, height: 400 }))();
                texture = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    useSpawn(() => {
                        useTransform({ x: 20, y: 30 });
                        useUi({ width: 40, height: 20 });
                        button = useButton();
                        button.onPress(() => { presses++; });
                    })();
                });
            })();
            showOnPanel(texture);
        });
        g.click(seenAt(40, 40));
        expect(presses).toBe(1);
        focusUi(button.box);
        for (let i = 0; i < 20; i++) g.frame();
        expect(button.focused).toBe(true);
        expect(hud.ui!.scrollY).toBe(0);
    });

    it('leaves a press to a flat sprite a rule waits a click on', () => {
        let p!: ReturnType<typeof panel>;
        let icon!: TBox;
        const [x, y] = seenAt(40, 40);
        const g = newGame(() => {
            p = panel();
            useSpawn(() => {
                useScreenSpace();
                icon = getActiveBox()!;
                createSprite({ width: 9, height: 9, transform: { x, y }, zIndex: 10 });
            })();
        });
        let told = 0;
        g.store.get('input').pointer.claimClicks(icon, { matches: (box) => box === icon, click: () => { told++; } });
        g.click([x, y]);
        expect([told, p.presses.length]).toEqual([1, 0]);
        icon.visible = false;
        g.click([x, y]);
        expect([told, p.presses.length]).toEqual([1, 1]);
    });

    it('tells the release of a press whose model went meanwhile', () => {
        const heard: string[] = [];
        let mesh!: ReturnType<typeof createMesh>;
        const g = newGame(() => {
            const texture = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                const pointer = usePointer();
                pointer.onDown((info) => heard.push(`down ${Math.round(info.screenX)}`));
                pointer.onUp((info) => heard.push(`up ${Math.round(info.screenX)}`));
            });
            mesh = createMesh({ geometry: usePlaneGeometry({ width: 1.6, depth: 1.2 }), texture, transform: { rotationX: Math.PI / 2 } });
        });
        const [x, y] = seenAt(40, 40);
        g.send('pointermove', x, y);
        g.send('pointerdown', x, y);
        g.frame();
        mesh.visible = false;
        g.frame();
        g.send('pointerup', x, y);
        g.frame();
        expect(heard).toEqual(['down 40', 'up 40']);
    });

    it('drags what is in it by turning the camera, with the mouse captured', () => {
        const heard: string[] = [];
        let camera!: ReturnType<typeof useCamera3d>;
        const canvas = createFakeCanvas(WIDTH, HEIGHT);
        const { store } = createTestGame({}, canvas);
        startTestScene(store, 'Level', () => {
            camera = useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 100, transform: { z: 3 } });
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                listen(createSprite({ width: 40, height: 40, transform: { x: 80, y: 60 } }), {
                    onDragStart: () => { heard.push('start'); },
                    onDrag: (info) => { if (info.deltaX > 10) heard.push('far'); },
                });
            }));
            return createScene();
        });
        const page = { pointerLockElement: canvas };
        const before = (globalThis as { document?: unknown }).document;
        Object.defineProperty(canvas, 'ownerDocument', { value: page, configurable: true });
        (globalThis as { document?: unknown }).document = page;
        const ctx = createFrameContext();
        let now = 0;
        const frame = (): void => { tick(store, ctx, now += 16, now - 16); };
        const send = (type: string): void => { canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 5, clientY: 5, movementX: 4, movementY: 0, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse' })); };
        try {
            frame();
            send('pointermove');
            send('pointerdown');
            frame();
            expect(heard).toEqual([]);
            camera.transform.rotationY = -0.1;
            frame();
            send('pointermove');
            frame();
            expect(heard).toEqual(['start', 'far']);
        } finally {
            (globalThis as { document?: unknown }).document = before;
        }
    });

    it('keeps the place of each finger: read off the model, and let go once it is gone', () => {
        const ups: string[] = [];
        let pointer!: ReturnType<typeof usePointer>;
        let mesh!: ReturnType<typeof createMesh>;
        const g = newGame(() => {
            const texture = createSpriteTexture({ ...SIZE, pointer: true }, () => {
                pointer = usePointer();
                pointer.onUp((info) => ups.push(`${info.pointerId} ${Math.round(info.screenX)}`));
            });
            mesh = createMesh({ geometry: usePlaneGeometry({ width: 1.6, depth: 1.2 }), texture, transform: { rotationX: Math.PI / 2 } });
        });
        const touch = (type: string, id: number, px: number, py: number): void => {
            g.send(type, ...seenAt(px, py), { pointerId: id, pointerType: 'touch' });
            g.frame();
        };
        touch('pointerdown', 8, 120, 60);
        touch('pointerdown', 7, 40, 40);
        touch('pointermove', 7, -20, 40);
        expect(Math.round(pointer.position()!.screenX)).toBe(-20);
        touch('pointermove', 7, 30, 40);
        mesh.visible = false;
        g.frame();
        touch('pointerup', 8, 120, 60);
        touch('pointerup', 7, 30, 40);
        expect(ups).toEqual(['8 120', '7 30']);
    });

    it('starts its world where its own object says, and is pressed there', () => {
        let presses = 0;
        const g = newGame(() => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useTransform({ x: 50 });
                useSpawn(() => {
                    useUi({ width: 40, height: 20 });
                    useButton().onPress(() => { presses++; });
                })();
            }));
        });
        g.click(seenAt(20, 10));
        expect(presses).toBe(0);
        g.click(seenAt(70, 10));
        expect(presses).toBe(1);
    });
});

describe('the focus on a picture', () => {
    it('goes in when the game says, stays in it, and tells back', () => {
        const names = ['A', 'B'];
        const buttons: Record<string, TButtonHandle> = {};
        let back = 0;
        const g = newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ gap: 100 });
                for (const name of ['HudTop', 'HudBottom']) useSpawn(() => { useUi({ width: 20, height: 10 }); buttons[name] = useButton(); }, name)();
            })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useUi({ gap: 10, padding: 20 });
                useFocusScope().onBack(() => { back++; });
                for (const name of names) useSpawn(() => { useUi({ width: 40, height: 10 }); buttons[name] = useButton(); }, name)();
            }));
        });
        const focused = (): string | undefined => Object.keys(buttons).find((name) => buttons[name]!.focused);
        g.tap('ArrowDown');
        expect(focused()).toBe('HudTop');
        // Between the two of the HUD on the screen's own numbers, and passed over.
        g.tap('ArrowDown');
        expect(focused()).toBe('HudBottom');
        expect(focusUi(buttons.A!.box)).toBe(true);
        g.frame();
        g.tap('ArrowDown');
        expect(focused()).toBe('B');
        g.tap('ArrowDown');
        expect(focused()).toBe('B');
        g.tap('Escape');
        expect(back).toBe(1);
    });

    it('keeps a window over the rest of a picture to that picture', () => {
        const buttons: Record<string, TButtonHandle> = {};
        const pressed: string[] = [];
        let window!: TBox;
        const button = (name: string, y: number): void => {
            useSpawn(() => {
                useTransform({ x: 20, y });
                useUi({ width: 40, height: 20 });
                buttons[name] = useButton();
                buttons[name]!.onPress(() => pressed.push(name));
            }, name)();
        };
        const g = newGame(() => {
            useSpawn(() => { useScreenSpace(); button('Hud', 0); })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                button('Under', 80);
                useSpawn(() => {
                    useUi({ width: 100, height: 60 });
                    useFocusScope({ modal: true });
                    window = getActiveBox()!;
                    button('Inside', 30);
                })();
            }));
        });
        g.frame();
        const focused = (): string | undefined => Object.keys(buttons).find((name) => buttons[name]!.focused);
        // Neither takes the focus by itself nor keeps the HUD from it.
        expect(focused()).toBeUndefined();
        g.click([30, 10]);
        g.click(seenAt(40, 90));
        expect(pressed).toEqual(['Hud']);
        g.click(seenAt(40, 40));
        expect(pressed).toEqual(['Hud', 'Inside']);
        expect(focusUi(buttons.Under!.box)).toBe(false);
        // Gone, the focus stays on the screen the player is on.
        window.visible = false;
        g.frame();
        g.frame();
        expect(focused()).toBe('Under');
        // The same gone into from the HUD: never pulled back out.
        window.visible = true;
        buttons.Hud!.focus();
        g.frame();
        focusUi(buttons.Inside!.box);
        g.frame();
        window.visible = false;
        g.frame();
        g.frame();
        expect(focused()).toBe('Under');
        buttons.Hud!.focus();
        // One that comes while the focus is in the picture takes it, and gives it back.
        expect(focusUi(buttons.Under!.box)).toBe(true);
        window.visible = true;
        g.frame();
        g.frame();
        expect(focused()).toBe('Inside');
        window.visible = false;
        g.frame();
        g.frame();
        expect(focused()).toBe('Under');
    });

    it('stays in the picture when the button with it can no longer have it, until the game leaves', () => {
        const buttons: Record<string, TButtonHandle> = {};
        let back = 0;
        let focus!: ReturnType<typeof useUiFocus>;
        const button = (name: string): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); buttons[name] = useButton(); }, name)(); };
        const g = newGame(() => {
            focus = useUiFocus();
            useSpawn(() => { useScreenSpace(); button('Hud'); })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useUi({ gap: 10, padding: 20 });
                useFocusScope().onBack(() => { back++; });
                button('A');
                button('B');
            }));
        });
        const focused = (): string | undefined => Object.keys(buttons).find((name) => buttons[name]!.focused);
        focusUi(buttons.A!.box);
        g.frame();
        buttons.A!.disabled = true;
        g.frame();
        expect(focused()).toBeUndefined();
        g.tap('ArrowDown');
        expect(focused()).toBe('B');
        // Nothing left to press there: still in it, and "back" still tells.
        buttons.B!.disabled = true;
        g.frame();
        g.tap('ArrowDown');
        expect(focused()).toBeUndefined();
        g.tap('Escape');
        expect(back).toBe(1);
        focus.blur();
        g.tap('ArrowDown');
        expect(focused()).toBe('Hud');
    });

    it('takes the input while its window is up, with nothing in it to have the focus', () => {
        let only!: TButtonHandle;
        let focus!: ReturnType<typeof useUiFocus>;
        const g = newGame(() => {
            focus = useUiFocus();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useSpawn(() => {
                    useUi({ width: 100, height: 60 });
                    useFocusScope({ modal: true });
                    useSpawn(() => { useUi({ width: 40, height: 10 }); only = useButton(); })();
                })();
            }));
        });
        g.frame();
        // The player is not in it: it takes nothing.
        expect(focus.takingInput).toBe(false);
        focusUi(only.box);
        g.frame();
        only.disabled = true;
        g.frame();
        expect([focus.focused, focus.takingInput]).toEqual([null, true]);
        focus.blur();
        g.frame();
        expect(focus.takingInput).toBe(false);
    });

    it('is not gone into by the name a group of the HUD starts on', () => {
        const at: Record<string, TButtonHandle> = {};
        let scope!: ReturnType<typeof useFocusScope>;
        const g = newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ gap: 4, padding: 20 });
                scope = useFocusScope({ defaultFocus: 'Play' });
                showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    useSpawn(() => { useUi({ width: 40, height: 10 }); at.inside = useButton(); }, 'Play')();
                }));
                useSpawn(() => { useUi({ width: 40, height: 10 }); at.other = useButton(); }, 'Other')();
            })();
        });
        g.tap('ArrowDown');
        expect([at.inside!.focused, at.other!.focused]).toEqual([false, true]);
        scope.focusFirst();
        expect([at.inside!.focused, at.other!.focused]).toEqual([false, true]);
    });

    it('stays out of it once the game left, whatever window goes then', () => {
        let window!: TBox;
        const at: Record<string, TButtonHandle> = {};
        let focus!: ReturnType<typeof useUiFocus>;
        const g = newGame(() => {
            focus = useUiFocus();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useSpawn(() => { useUi({ width: 40, height: 10 }); at.under = useButton(); })();
                useSpawn(() => {
                    useUi({ width: 100, height: 60 });
                    useFocusScope({ modal: true });
                    window = getActiveBox()!;
                    window.visible = false;
                    useSpawn(() => { useUi({ width: 40, height: 10 }); at.inside = useButton(); })();
                })();
            }));
        });
        focusUi(at.under!.box);
        window.visible = true;
        g.frame();
        g.frame();
        expect(at.inside!.focused).toBe(true);
        focus.blur();
        window.visible = false;
        g.frame();
        g.frame();
        expect(focus.focused).toBeNull();
    });

    it('forgets the picture of a scene that stopped', () => {
        let button!: TButtonHandle;
        const g = newGame(() => {
            useSpawn(() => { useScreenSpace(); useSpawn(() => { useUi({ width: 40, height: 10 }); useButton(); })(); })();
        });
        const level = startTestScene(g.store, 'Room', () => {
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useSpawn(() => { useUi({ width: 40, height: 10 }); button = useButton(); })();
            }));
            return createScene();
        });
        g.frame();
        withActiveGame(g.store, () => focusUi(button.box));
        g.frame();
        expect(uiPictureOf(g.store)).toBe(pictureBoxOf(button.box));
        stopScene(g.store, level);
        g.frame();
        expect(uiPictureOf(g.store)).toBeNull();
    });

    it('is not left by the keys, with its buttons off for a while or one named as another of the HUD', () => {
        const at: Record<string, TButtonHandle> = {};
        const button = (key: string, name: string, options = {}): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); at[key] = useButton(options); }, name)(); };
        const g = newGame(() => {
            useSpawn(() => { useScreenSpace(); button('hud', 'Next'); })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useUi({ gap: 10 });
                button('first', 'First', { right: 'Next' });
                button('next', 'Next');
            }));
        });
        focusUi(at.first!.box);
        at.next!.disabled = true;
        g.frame();
        g.tap('ArrowRight');
        expect([at.first!.focused, at.hud!.focused]).toEqual([true, false]);
        at.first!.disabled = true;
        g.frame();
        g.tap('ArrowDown');
        expect(at.hud!.focused).toBe(false);
        at.next!.disabled = false;
        g.tap('ArrowDown');
        expect(at.next!.focused).toBe(true);
        // None left in it at all: nothing holds the keys there.
        destroy(at.first!.box as never);
        destroy(at.next!.box as never);
        g.frame();
        g.tap('ArrowDown');
        expect(at.hud!.focused).toBe(true);
    });

    it('goes by no group of what the picture sits in', () => {
        let closed = 0;
        let button!: TButtonHandle;
        const g = newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useUi({});
                useFocusScope().onBack(() => { closed++; });
                showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    useSpawn(() => { useUi({ width: 40, height: 10 }); button = useButton(); })();
                }));
            })();
        });
        focusUi(button.box);
        g.frame();
        g.tap('Escape');
        expect([closed, button.focused]).toEqual([0, true]);
    });

    it('is no place of a grid it sits in, for the arrows', () => {
        const at: Record<string, TButtonHandle> = {};
        const button = (name: string): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); at[name] = useButton(); }, name)(); };
        const g = newGame(() => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ columns: 2, gap: 4 } as never);
                button('A');
                showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => { useUi({ width: '100%', height: '100%' }); }));
                button('B');
                button('C');
                button('D');
            })();
        });
        at.C!.focus();
        g.tap('ArrowDown');
        expect([at.C!.focused, at.D!.focused]).toEqual([true, false]);
    });

    it('stays on the HUD once the player pressed there, whatever becomes of that button', () => {
        let window!: TBox;
        const at: Record<string, TButtonHandle> = {};
        const button = (name: string): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); at[name] = useButton(); }, name)(); };
        let focus!: ReturnType<typeof useUiFocus>;
        const g = newGame(() => {
            focus = useUiFocus();
            useSpawn(() => { useScreenSpace(); button('hud'); })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                button('under');
                useSpawn(() => {
                    useUi({ width: 100, height: 60 });
                    useFocusScope({ modal: true });
                    window = getActiveBox()!;
                    window.visible = false;
                    button('inside');
                })();
            }));
        });
        focusUi(at.under!.box);
        window.visible = true;
        g.frame();
        g.frame();
        expect(at.inside!.focused).toBe(true);
        g.click([10, 5]);
        expect(at.hud!.focused).toBe(true);
        at.hud!.disabled = true;
        g.frame();
        window.visible = false;
        g.frame();
        g.frame();
        expect(focus.focused).toBeNull();
    });

    it('is not taken back in by a window that had no button yet when the player left', () => {
        for (const how of ['disabled', 'destroyed']) {
            let window!: TBox;
            const at: Record<string, TButtonHandle> = {};
            const button = (name: string): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); at[name] = useButton({ disabled: name === 'inside' }); }, name)(); };
            let focus!: ReturnType<typeof useUiFocus>;
            const g = newGame(() => {
                focus = useUiFocus();
                useSpawn(() => { useScreenSpace(); button('hud'); })();
                showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    button('under');
                    useSpawn(() => {
                        useUi({ width: 100, height: 60 });
                        useFocusScope({ modal: true });
                        window = getActiveBox()!;
                        window.visible = false;
                        button('inside');
                    })();
                }));
            });
            focusUi(at.under!.box);
            window.visible = true;
            g.frame();
            g.click([10, 5]);
            expect(at.hud!.focused).toBe(true);
            if (how === 'disabled') at.hud!.disabled = true;
            else destroy(at.hud!.box);
            g.frame();
            at.inside!.disabled = false;
            g.frame();
            g.frame();
            expect(focus.focused).toBeNull();
        }
    });

    it('goes from a row that went to another of its own screen, never into the machine of one', () => {
        const at: Record<string, TButtonHandle> = {};
        const button = (name: string): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); at[name] = useButton(); }, name)(); };
        const rows = createGameStore({ key: 'machines', state: { items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] } });
        let focus!: ReturnType<typeof useUiFocus>;
        const g = newGame(() => {
            focus = useUiFocus();
            useSpawn(() => {
                useScreenSpace();
                useUi();
                useUiList<{ id: string }>({ store: 'machines', field: 'items', key: 'id' }, (row) => {
                    const { id } = row.item;
                    useUi({ width: 40, height: 10 });
                    if (id === 'a' || id === 'c') button(`hud-${id}`);
                    if (id !== 'a') showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => button(`in-${id}`)));
                });
            })();
        });
        g.frame();
        focusUi(at['hud-a']!.box);
        rows.set((s) => { s.items = s.items.filter(({ id }) => id !== 'a'); });
        g.frame();
        g.frame();
        expect(focus.focused).toBe(at['hud-c']!.box);
        // And from a machine that went, into no other machine.
        focusUi(at['in-b']!.box);
        expect(focus.focused).toBe(at['in-b']!.box);
        rows.set((s) => { s.items = s.items.filter(({ id }) => id !== 'b'); });
        g.frame();
        g.frame();
        expect(focus.focused).toBeNull();
    });

    it('is not taken back in by a row still to be laid out when the player left', () => {
        const at: Record<string, TButtonHandle> = {};
        const rows = createGameStore({ key: 'late-rows', state: { items: [{ id: 'a' }] } });
        let focus!: ReturnType<typeof useUiFocus>;
        const g = newGame(() => {
            focus = useUiFocus();
            useSpawn(() => { useScreenSpace(); useUi({ width: 40, height: 10 }); at.hud = useButton(); })();
            showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                useUi();
                useUiList<{ id: string }>({ store: 'late-rows', field: 'items', key: 'id' }, (row) => {
                    useUi({ width: 40, height: 10 });
                    at[row.item.id] = useButton();
                });
            }));
        });
        g.frame();
        focusUi(at.a!.box);
        rows.set((s) => { s.items = [{ id: 'b' }]; });
        // The row in its place is made, and not laid out: the player goes to the HUD, whose button goes.
        withActiveGame(g.store, () => stepUiLists(g.store));
        expect(focus.focused).toBeNull();
        focusUi(at.hud!.box);
        destroy(at.hud!.box);
        g.frame();
        g.frame();
        expect(focus.focused).toBeNull();
    });

    it('is gone into once its button has its place, when the game asks before, and not once the player left', () => {
        for (const leaves of [false, true]) {
            const at: Record<string, TButtonHandle> = {};
            const button = (name: string): void => { useSpawn(() => { useUi({ width: 40, height: 10 }); at[name] = useButton(); }, name)(); };
            let part!: TBox;
            const g = newGame(() => {
                useSpawn(() => { useScreenSpace(); button('hud'); })();
                showOnPanel(createSpriteTexture({ ...SIZE, pointer: true }, () => {
                    useUi();
                    useSpawn(() => {
                        useUi();
                        part = getActiveBox()!;
                        button('in');
                    })();
                    part.visible = false;
                }));
            });
            g.frame();
            part.visible = true;
            if (at.in!.box.ui!.laid) throw new Error('laid out while hidden: the test says nothing');
            focusUi(at.in!.box);
            if (leaves) g.click([10, 5]);
            g.frame();
            g.frame();
            expect([at.in!.focused, at.hud!.focused]).toEqual([!leaves, leaves]);
        }
    });

    it('is left when the game says', () => {
        let focus!: ReturnType<typeof useUiFocus>;
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => {
            focus = useUiFocus();
            p = panel();
        });
        focusUi(p.out.button!.box);
        g.frame();
        expect(focus.focused).toBe(p.out.button!.box);
        focus.blur();
        g.tap('Enter');
        expect(focus.focused).toBeNull();
        expect(p.presses).toEqual([]);
    });
});

describe('a picture drawn a few times a second', () => {
    it('is drawn on its turn, with all the time that went by, and keeps its picture between', () => {
        let texture!: TTexture;
        const g = newGame(() => {
            texture = createSpriteTexture({ ...SIZE, fps: 10 }, () => { createSprite({ width: 4, height: 4 }); });
        });
        const drawn = (): number => g.renderer.frames.at(-1)!.passes.filter((pass) => pass.renderTarget === texture.gpu).length;
        expect(drawn()).toBe(1);
        let times = 0;
        for (let i = 0; i < 60; i++) {
            g.frame();
            times += drawn();
        }
        expect(times).toBe(10);
        resizeSpriteTexture(texture, 50, 50);
        g.frame();
        expect(drawn()).toBe(1);
    });

    it('counts no time its scene was paused, and keeps what went by before', () => {
        let texture!: TTexture;
        let fall!: ReturnType<typeof createParticles>;
        const g = newGame(() => {
            texture = createSpriteTexture({ ...SIZE, fps: 1 }, () => {
                fall = createParticles({ effect: { kind: 'particles-2d', max: 1000, life: 100, emission: { rate: 100 } } });
            });
        });
        const drawn = (): boolean => g.renderer.frames.at(-1)!.passes.some((pass) => pass.renderTarget === texture.gpu);
        // A hundred a second, and none dies: how long it has run.
        const age = (): number => particleCount(fall) / 100;
        const next = (): void => { for (let i = 0; i < 40; i++) { g.frame(0.05); if (drawn()) return; } };
        next();
        const before = age();
        for (let i = 0; i < 5; i++) g.frame(0.05);
        g.root.paused = true;
        for (let i = 0; i < 60; i++) g.frame(0.05);
        g.root.paused = false;
        g.frame(0.05);
        next();
        // A second at most went by for it, and three more while it was paused.
        expect(age() - before).toBeLessThan(1.6);
        expect(age() - before).toBeGreaterThan(0.25);
    });

    it('clears one in it hidden between its turns', () => {
        let inner!: TTexture;
        let box!: TBox;
        const g = newGame(() => {
            createSpriteTexture({ ...SIZE, fps: 1 }, () => {
                inner = createSpriteTexture(SIZE, () => {
                    box = getActiveBox()!;
                    createSprite({ width: 4, height: 4 });
                });
            });
        });
        g.frame();
        const pass = () => g.renderer.frames.at(-1)!.passes.find((each) => each.renderTarget === inner.gpu);
        expect(pass()?.drawables).toHaveLength(1);
        box.visible = false;
        g.frame();
        expect(pass()?.drawables).toHaveLength(0);
    });

    it('is pressed between its turns too', () => {
        let p!: ReturnType<typeof panel>;
        const g = newGame(() => { p = panel({ fps: 1 }); });
        g.frame();
        g.click(seenAt(40, 40));
        expect(p.presses).toHaveLength(1);
    });
});

describe('what a picture is asked for', () => {
    it('refuses what cannot be', () => {
        const making = (options: Partial<TSpriteTextureOptions>) => () => newGame(() => { createSpriteTexture({ ...SIZE, ...options }); });
        expect(making({ pointer: true, sees: 'world' })).toThrow('viewToWorld');
        expect(making({ fps: 0 })).toThrow('fps');
        expect(making({ pointerDistance: -1 })).toThrow('pointerDistance');
        expect(making({ pointerThrough: '' })).toThrow('pointerThrough');
    });

    it('goes through a scene document and back', () => {
        const picture = { type: 'sprite-texture', id: 's', key: 'atm', width: 160, height: 120, background: { r: 0, g: 0, b: 0, a: 1 }, pointer: true, pointerThrough: 'glass', pointerDistance: 4, fps: 10 };
        const doc = parseSceneDoc({ format: SCENE_FORMAT, version: 1, name: 'Room', root: { id: 'root', name: 'Room', transform: null, components: [], children: [{ id: 'screen', name: 'Screen', transform: null, components: [picture], children: [] }] } }, 'room.scene');
        const { store } = createTestGame({}, createFakeCanvas(WIDTH, HEIGHT));
        const root = startTestScene(store, 'Room', sceneFromDoc(doc));
        expect(root.children[0]!.spriteTexture).toMatchObject({ pointer: true, pointerThrough: 'glass', pointerDistance: 4, fps: 10 });
        expect(serializeScene(root).root.children[0]!.components[0]).toEqual(picture as never);
    });

    it('is made from a document a tool is halfway through writing', () => {
        const picture = { type: 'sprite-texture', id: 's', key: 'atm', width: 160, height: 120, background: { r: 0, g: 0, b: 0, a: 1 }, sees: 'world', pointer: true, pointerThrough: '', pointerDistance: 0, fps: 0 };
        const doc = { format: SCENE_FORMAT, version: 1, name: 'Room', assets: [], root: { id: 'root', name: 'Room', transform: null, components: [], children: [{ id: 'screen', name: 'Screen', transform: null, components: [picture], children: [] }] } };
        const { store } = createTestGame({}, createFakeCanvas(WIDTH, HEIGHT));
        const root = startTestScene(store, 'Room', sceneFromDoc(doc as never));
        expect(root.children[0]!.spriteTexture).toMatchObject({ pointer: false, pointerThrough: null, pointerDistance: null, fps: null });
    });

    it('gives a copy made as the game runs a picture of its own, and the screen that shows it', () => {
        const at = (x: number) => ({ x, y: 0, z: 0, rotation: 0, scaleX: 1, scaleY: 1, scaleZ: 1, rotationX: 0, rotationY: 0 });
        const machine = {
            id: 'machine', name: 'Machine', transform: at(0),
            components: [{ type: 'sprite', id: 'shows', texture: 'atm', width: 8, height: 8 }],
            children: [{ id: 'screen', name: 'Screen', transform: null, children: [], components: [{ type: 'sprite-texture', id: 's', key: 'atm', width: 160, height: 120, background: { r: 0, g: 0, b: 0, a: 1 }, pointer: true }] }],
        };
        const doc = parseSceneDoc({ format: SCENE_FORMAT, version: 1, name: 'Room', assets: [], root: { id: 'root', name: 'Room', transform: null, components: [], children: [machine] } }, 'room.scene');
        const { store } = createTestGame({}, createFakeCanvas(WIDTH, HEIGHT));
        const root = startTestScene(store, 'Room', sceneFromDoc(doc));
        const copy = (): TBox => withActiveGame(store, () => withActiveBox(store, root, () => useSpawn(copyObject)(root.children[0]! as never) as unknown as TBox));
        const keyOf = (box: TBox): string => box.children[0]!.spriteTexture!.texture.key;
        const shownBy = (box: TBox): string | undefined => (box.drawables[0] as unknown as { texture?: TTexture }).texture?.key;
        copy();
        copy();
        expect(root.children.map(keyOf)).toEqual(['atm', 'atm-2', 'atm-3']);
        expect(root.children.map(shownBy)).toEqual(['atm', 'atm-2', 'atm-3']);
        // A name let go of is used again.
        destroy(root.children[1]! as never);
        flushDestroyed(store);
        copy();
        expect(root.children.map(keyOf)).toEqual(['atm', 'atm-3', 'atm-2']);
        // And those of a scene that stopped.
        stopScene(store, root);
        const again = startTestScene(store, 'Again', sceneFromDoc(doc));
        withActiveGame(store, () => withActiveBox(store, again, () => useSpawn(copyObject)(again.children[0]! as never)));
        expect(again.children.map(keyOf)).toEqual(['atm', 'atm-2']);
    });

    it('gives each of a scene spawned twice a picture of its own', () => {
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, name: 'Machine', assets: [], root: {
                id: 'root', name: 'Machine', transform: null,
                components: [{ type: 'sprite', id: 'shows', texture: 'spawned', width: 8, height: 8 }],
                children: [{ id: 'screen', name: 'Screen', transform: null, children: [], components: [{ type: 'sprite-texture', id: 's', key: 'spawned', width: 160, height: 120, background: { r: 0, g: 0, b: 0, a: 1 }, pointer: true }] }],
            },
        }, 'machine.scene');
        const g = newGame(() => {
            const spawn = useSpawn(sceneFromDoc(doc));
            spawn();
            spawn();
        });
        const pictures = g.root.children.map((box) => box.children[0]!.spriteTexture!.texture.key);
        expect(pictures).toEqual(['spawned', 'spawned-2']);
        // The document is left as it was, for the next.
        expect(JSON.stringify(doc)).not.toContain('spawned-2');
    });
});

describe('two scenes on the screen, with no picture', () => {
    it('move the focus between them, and scroll the list on top alone', () => {
        const canvas = createFakeCanvas(WIDTH, HEIGHT);
        const { store } = createTestGame({}, canvas);
        const buttons: TButtonHandle[] = [];
        const lists: TBox[] = [];
        const hud = (y: number) => () => {
            useSpawn(() => {
                useScreenSpace();
                useTransform({ x: 0, y });
                useUi({ width: 40, height: 20 });
                buttons.push(useButton());
            })();
            useSpawn(() => {
                useScreenSpace();
                useTransform({ x: 100, y: 0 });
                useUi({ width: 100, height: 100, overflow: 'scroll' });
                lists.push(getActiveBox()!);
                useSpawn(() => useUi({ width: 100, height: 900 }))();
            })();
            return createScene();
        };
        startTestScene(store, 'Low', hud(0));
        startTestScene(store, 'High', hud(40));
        const ctx = createFrameContext();
        let now = 0;
        const frame = (): void => { tick(store, ctx, now += 16, now - 16); };
        frame();
        focusUi(buttons[0]!.box);
        frame();
        globalThis.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowDown' }));
        frame();
        globalThis.dispatchEvent(Object.assign(new Event('keyup'), { key: 'ArrowDown' }));
        expect(buttons[1]!.focused).toBe(true);
        canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { clientX: 150, clientY: 50, deltaX: 0, deltaY: 30, deltaMode: 0 }));
        frame();
        expect(lists[0]!.ui!.scrollY).toBe(0);
        expect(lists[1]!.ui!.scrollY).toBeGreaterThan(0);
    });
});
