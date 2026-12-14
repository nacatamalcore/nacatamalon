import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createText } from '../src/gameobjects/text';
import { createNineSlice } from '../src/gameobjects/nine_slice';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useTransform } from '../src/hooks/transform/use_transform';
import { getActiveBox } from '../src/store/active_box';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { DEFAULT_FONT_KEY } from '../src/gameobjects/text/default_font';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { pickTargets } from '../src/input/pick_targets';
import { useUi, getUiRect, scrollUiTo, scrollUiToShow } from '../src/ui';
import { createShapes } from '../src/gameobjects/shapes';
import type { TShapes, TShapeRect } from '../src/gameobjects/shapes/types/t_shapes';
import { textWrapOf } from '../src/gameobjects/text/text_wrap';
import { layoutOfText } from '../src/layout/measure_text';
import { localPositionFrom, worldPlacementOf } from '../src/box';
import { boundsOf } from '../src/layout/size_of';
import { useReady } from '../src/hooks';
import { withActiveBox, withActiveGame } from '../src/store';
import { setScenePaused } from '../src/scene/pause_scene';
import { createMask } from '../src/mask/create_mask';
import { destroy } from '../src/destroy';
import { useCamera2d } from '../src/hooks/camera/use_camera_2d';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TFrameContext } from '../src/render/interface';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TNineSlice } from '../src/gameobjects/nine_slice/types/t_nine_slice';
import type { TBox } from '../src/box';
import type { TUiStyle } from '../src/ui';
import type { TTexture } from '../src/loaders';

const panelTexture = (): TTexture => ({
    type: 'texture', key: 'panel', src: '/panel.png', width: 24, height: 24, status: 'ready', gpu: { resourceType: 'texture' },
} as unknown as TTexture);

type TStore = ReturnType<typeof createTestGame>['store'];

const frame = (store: TStore): void => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, 0);
};

const drawnAt = (sprite: { worldTransform?: { x: number; y: number }; transform: { x: number; y: number } }): { x: number; y: number } =>
    sprite.worldTransform ?? sprite.transform;

/** A box with `ui` and a sprite of a size, made in a body. */
const Block = ({ style, width, height, out }: { style: TUiStyle; width: number; height: number; out: TSprite[] }) => {
    useUi(style);
    out.push(createSprite({ width, height, anchor: { x: 0, y: 0 } }));
};

describe('ui layout in a game', () => {
    it('lays out a HUD across the whole screen, and again when the screen changes', () => {
        const canvas = createFakeCanvas(320, 180);
        const { store } = createTestGame({}, canvas);
        const blocks: TSprite[] = [];
        let hud!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                hud = getActiveBox()!;
                useUi({ width: '100%', height: '100%', direction: 'row', justifyContent: 'space-between', alignItems: 'start', padding: 8 });
                useSpawn(Block)({ style: {}, width: 24, height: 8, out: blocks });
                useSpawn(Block)({ style: {}, width: 40, height: 8, out: blocks });
            })();
            return createScene();
        });
        frame(store);
        expect(drawnAt(blocks[0])).toMatchObject({ x: 8, y: 8 });
        expect(drawnAt(blocks[1])).toMatchObject({ x: 272, y: 8 });
        expect(getUiRect(hud)).toEqual({ x: 0, y: 0, width: 320, height: 180 });

        // A wider screen: the score follows the right edge.
        store.setState('viewport', { screenSize2d: { width: 400, height: 180 } });
        frame(store);
        expect(drawnAt(blocks[1])).toMatchObject({ x: 352, y: 8 });
    });

    it('keeps the transform as an extra on top of the layout', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const blocks: TSprite[] = [];
        let second!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ gap: 4 });
                useSpawn(Block)({ style: {}, width: 10, height: 10, out: blocks });
                useSpawn(() => {
                    second = getActiveBox()!;
                    useTransform({ x: 3, y: 0, scaleX: 2, scaleY: 2 });
                    useUi();
                    blocks.push(createSprite({ width: 10, height: 10, anchor: { x: 0, y: 0 } }));
                })();
            })();
            return createScene();
        });
        frame(store);
        expect(drawnAt(blocks[1])).toMatchObject({ x: 3, y: 14 });
        // Never written: the layout's corner is its own.
        expect(second.transform).toMatchObject({ x: 3, y: 0 });
        expect(getUiRect(second)).toEqual({ x: 3, y: 14, width: 20, height: 20 });
    });

    it('keeps a whole-screen root pinned by its middle at the corner of an odd screen', () => {
        const { store } = createTestGame({}, createFakeCanvas(321, 181));
        let root!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                root = getActiveBox()!;
                useScreenSpace();
                root.anchorTo = { x: 0.5, y: 0.5 };
                useUi({ width: '100%', height: '100%' });
            })();
            return createScene();
        });
        frame(store);
        const rect = getUiRect(root)!;
        expect([rect.x, rect.y, rect.width, rect.height]).toEqual([0, 0, 321, 181]);
    });

    it('centres a fixed root on the screen by its anchorTo', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                box = getActiveBox()!;
                box.anchorTo = { x: 0.5, y: 0.5 };
                useUi({ width: 120, height: 60 });
            })();
            return createScene();
        });
        frame(store);
        expect(getUiRect(box)).toEqual({ x: 100, y: 60, width: 120, height: 60 });
    });

    it('stretches a nine-slice to the box, places a text inside the padding, and is touched there', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let panel!: TNineSlice;
        let label!: TText;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 100, padding: 6 });
                panel = createNineSlice({ texture: panelTexture(), width: 1, height: 1, slice: 2 });
                label = createText({ text: 'HELLO' });
            })();
            return createScene();
        });
        frame(store);
        expect(panel.width).toBe(100);
        expect(panel.height).toBeGreaterThan(12);
        // Middle anchor, so its middle is the box's.
        expect(drawnAt(panel)).toMatchObject({ x: 50, y: panel.height / 2 });
        expect(drawnAt(label)).toMatchObject({ x: 6, y: 6 });
        expect(pickTargets(store, 90, 3)).toContain(panel);
    });

    it('wraps a long text at the room it is given', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let label!: TText;
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 60 });
                useSpawn(() => {
                    box = getActiveBox()!;
                    useUi();
                    label = createText({ text: 'ONE TWO THREE FOUR FIVE SIX' });
                })();
            })();
            return createScene();
        });
        frame(store);
        expect(textWrapOf(label)).toBeLessThanOrEqual(60);
        expect(box.ui!.height).toBeGreaterThan(8);
    });

    it('lays out again when a text changes, and not when nothing does', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let label!: TText;
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                box = getActiveBox()!;
                useUi({ direction: 'row' });
                label = createText({ text: 'A' });
            })();
            return createScene();
        });
        frame(store);
        const narrow = box.ui!.width;
        const before = box.ui!.padding;
        frame(store);
        // Nothing changed: the same record, not a new layout.
        expect(box.ui!.padding).toBe(before);
        label.text = 'AAAAAAAA';
        frame(store);
        expect(box.ui!.width).toBeGreaterThan(narrow);
    });

    it('gives a hidden child no room, and a child without ui keeps its place', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const blocks: TSprite[] = [];
        let hidden!: TBox;
        let free!: TSprite;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ direction: 'row' });
                useSpawn(() => {
                    hidden = getActiveBox()!;
                    useUi();
                    blocks.push(createSprite({ width: 10, height: 10, anchor: { x: 0, y: 0 } }));
                })();
                useSpawn(Block)({ style: {}, width: 10, height: 10, out: blocks });
                useSpawn(() => {
                    useTransform({ x: 50, y: 50 });
                    free = createSprite({ width: 4, height: 4 });
                })();
            })();
            return createScene();
        });
        frame(store);
        expect(drawnAt(blocks[1])).toMatchObject({ x: 10 });
        hidden.visible = false;
        frame(store);
        expect(drawnAt(blocks[1])).toMatchObject({ x: 0 });
        expect(drawnAt(free)).toMatchObject({ x: 50, y: 50 });
    });

    it('reads and writes a ui component in a scene document', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Hud', assets: [],
            root: {
                id: 'root', name: 'Hud', transform: null, components: [],
                children: [{
                    id: 'menu', name: 'Menu', transform: null, screenSpace: true,
                    components: [{ type: 'ui', id: 'ui-1', width: '100%', direction: 'row', gap: 4, padding: [2, 6], justifyContent: 'nope' }],
                    children: [],
                }],
            },
        }, 'scenes/hud.scene');
        const menu = doc.root.children[0];
        expect(menu.components[0]).toEqual({ type: 'ui', id: 'ui-1', width: '100%', direction: 'row', gap: 4, padding: [2, 6] });
        const root = startTestScene(store, 'Hud', () => {
            sceneFromDoc(doc, 'scenes/hud.scene')();
            return createScene();
        });
        frame(store);
        const live = root.children.find((child) => child.name === 'Menu')!;
        expect(live.ui?.width).toBe(320);
        const back = serializeScene(root);
        expect(back.root.children[0].components).toContainEqual({ type: 'ui', id: 'ui-1', width: '100%', direction: 'row', gap: 4, padding: [2, 6] });
    });

    it('never writes the width it wraps a text at into the scene document, a shared style or a save', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Hud', assets: [],
            root: {
                id: 'root', name: 'Hud', transform: null, components: [],
                children: [{
                    id: 'menu', name: 'Menu', transform: null, screenSpace: true,
                    components: [{ type: 'ui', id: 'ui-1', width: '50%' }],
                    children: [{
                        id: 'label', name: 'Label', transform: null,
                        components: [{ type: 'ui', id: 'ui-2' }, { type: 'text', id: 't-1', text: 'A LONG LINE OF WORDS THAT WRAPS', font: DEFAULT_FONT_KEY, style: { fontSize: 8 } }],
                        children: [],
                    }],
                }],
            },
        }, 'scenes/hud.scene');
        const root = startTestScene(store, 'Hud', () => {
            sceneFromDoc(doc, 'scenes/hud.scene')();
            return createScene();
        });
        frame(store);
        const label = root.children[0].children[0].drawables[0] as TText;
        expect(textWrapOf(label)).toBe(160);
        const written = doc.root.children[0].children[0].components[1] as { style: Record<string, unknown> };
        expect(written.style).toEqual({ fontSize: 8 });
        const back = serializeScene(root);
        const saved = back.root.children[0].children[0].components.find((c) => c.type === 'text') as { style: Record<string, unknown> };
        expect(saved.style.maxWidth).toBeUndefined();
    });

    it('keeps the author\'s style theirs: a narrower maxWidth wins, a frozen one is read, a shared one followed', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const shared = { fontSize: 8 } as { fontSize: number; maxWidth?: number };
        let a!: TText;
        let b!: TText;
        let holder!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                holder = getActiveBox()!;
                useScreenSpace();
                useUi({ width: 60 });
                useSpawn(() => {
                    useUi();
                    a = createText({ text: 'ONE TWO THREE FOUR FIVE SIX', style: shared });
                })();
                useSpawn(() => {
                    useUi();
                    b = createText({ text: 'SEVEN', style: shared });
                })();
            })();
            return createScene();
        });
        frame(store);
        expect(a.style).toBe(shared);
        expect(shared.maxWidth).toBeUndefined();
        shared.maxWidth = 20;
        frame(store);
        expect(textWrapOf(a)).toBe(20);
        shared.fontSize = 16;
        frame(store);
        expect(b.style.fontSize).toBe(16);
        Object.freeze(shared);
        holder.ui!.style = { width: 100 };
        expect(() => frame(store)).not.toThrow();
    });

    it('stretches a nine-slice added later, and saves the size its author gave it', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let holder!: TBox;
        const root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                holder = getActiveBox()!;
                useScreenSpace();
                useUi({ width: 100, height: 40 });
            })();
            return createScene();
        });
        frame(store);
        let panel!: TNineSlice;
        withActiveGame(store, () => withActiveBox(store, holder, () => {
            panel = createNineSlice({ texture: panelTexture(), width: 33, height: 17, slice: 2 });
        }));
        frame(store);
        expect([panel.width, panel.height]).toEqual([100, 40]);
        const saved = serializeScene(root).root.children[0].components.find((c) => c.type === 'nine-slice') as { width: number; height: number };
        expect([saved.width, saved.height]).toEqual([33, 17]);
    });

    it('gives back the position its transform needs, the layout\'s corner taken away', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let child!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ padding: 12 });
                useSpawn(() => {
                    child = getActiveBox()!;
                    useTransform({ x: 3, y: 4 });
                    useUi({ width: 10, height: 10 });
                })();
            })();
            return createScene();
        });
        frame(store);
        const world = worldPlacementOf(child);
        expect([world.x, world.y]).toEqual([15, 16]);
        expect(localPositionFrom(child, world)).toEqual({ x: 3, y: 4 });
    });

    it('keeps a short text as wide as its words, and a style its author swaps in is theirs', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let label!: TText;
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ alignItems: 'start' });
                useSpawn(() => {
                    box = getActiveBox()!;
                    useUi({ maxWidth: 100 });
                    label = createText({ text: 'A', style: { maxWidth: 0 } });
                })();
            })();
            return createScene();
        });
        frame(store);
        expect(box.ui!.width).toBe(8);
        const shared = Object.freeze({ fontSize: 8 });
        label.style = shared;
        expect(() => frame(store)).not.toThrow();
        expect(shared).toEqual({ fontSize: 8 });
        expect(label.style).toBe(shared);
    });

    it('lets go of the UI of a scene whose body failed', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let lost!: TBox;
        expect(() => startTestScene(store, 'Broken', () => {
            useSpawn(() => {
                lost = getActiveBox()!;
                useScreenSpace();
                useUi();
            })();
            throw new Error('broken');
        })).toThrow('broken');
        lost.ui!.style = { width: 50 };
        frame(store);
        expect(lost.ui!.laid).toBe(false);
    });

    it('wraps a scaled text where it was counted', () => {
        const { store } = createTestGame({ pixelSnap: 'off' }, createFakeCanvas(320, 180));
        let label!: TText;
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 100, alignItems: 'start' });
                useSpawn(() => {
                    box = getActiveBox()!;
                    useUi();
                    label = createText({ text: 'AB CDE', transform: { scaleX: 0.7, scaleY: 0.7 } });
                })();
            })();
            return createScene();
        });
        frame(store);
        const natural = layoutOfText({ ...label, style: { ...label.style, maxWidth: undefined } }).width;
        expect(textWrapOf(label)!).toBeGreaterThanOrEqual(natural);
        expect(layoutOfText(label).lines.length).toBe(1);
        expect(box.ui!.laid).toBe(true);
    });

    it('measures a picture where the layout put it, and a mirrored box from its left', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let sprite!: TSprite;
        let mirrored!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 100, height: 40 });
                sprite = createSprite({ width: 16, height: 16 });
            })();
            useSpawn(() => {
                mirrored = getActiveBox()!;
                useScreenSpace();
                useTransform({ x: 100, scaleX: -1 });
                useUi({ width: 40, height: 10 });
            })();
            return createScene();
        });
        frame(store);
        expect(boundsOf(sprite)).toEqual({ x: 42, y: 12, width: 16, height: 16 });
        expect(getUiRect(mirrored)).toEqual({ x: 60, y: 0, width: 40, height: 10 });
    });

    it('never runs what a failed scene set aside, nor builds UI under it', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let ran = false;
        expect(() => startTestScene(store, 'Broken', () => {
            useReady(() => {
                ran = true;
            });
            throw new Error('broken');
        })).toThrow('broken');
        startTestScene(store, 'Level', () => createScene());
        expect(ran).toBe(false);
    });

    it('keeps one ui component of a box a document gives two', () => {
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Hud', assets: [],
            root: {
                id: 'root', name: 'Hud', transform: null, children: [],
                components: [{ type: 'ui', id: 'one', width: 20 }, { type: 'ui', id: 'two', width: 60 }],
            },
        }, 'scenes/hud.scene');
        expect(doc.root.components).toEqual([{ type: 'ui', id: 'one', width: 20 }]);
    });

    it('builds nothing more with a maker a failed scene kept', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let spawn!: () => unknown;
        expect(() => startTestScene(store, 'Broken', () => {
            spawn = useSpawn(() => {
                useUi();
            });
            throw new Error('broken');
        })).toThrow('broken');
        let made: unknown = null;
        try {
            made = spawn();
        } catch {
            made = null;
        }
        expect((made as { ui?: unknown } | null)?.ui ?? null).toBeNull();
    });

    it('stretches a flat background (a rectangle of shapes) to the box, and saves it as drawn', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let shapes!: TShapes;
        const root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 100, padding: [2, 6] });
                shapes = createShapes({ shapes: [
                    { type: 'rect', x: 0, y: 0, width: 16, height: 16, fill: '#343a5a', stroke: { width: 1, color: '#8c95c4', align: 'inside' } },
                    { type: 'circle', x: 4, y: 4, radius: 2, fill: '#ffffff' },
                ] });
                createText({ text: 'PLAY', anchor: { x: 0.5, y: 0.5 } });
            })();
            return createScene();
        });
        frame(store);
        const [rect, dot] = shapes.shapes as [TShapeRect, { x: number; y: number }];
        expect([rect.x, rect.y, rect.width, rect.height]).toEqual([0, 0, 100, 12]);
        expect([dot.x, dot.y]).toEqual([4, 4]);
        const saved = serializeScene(root).root.children[0].components.find((c) => c.type === 'shapes') as { shapes: Array<{ width: number; height: number }> };
        expect([saved.shapes[0].width, saved.shapes[0].height]).toEqual([16, 16]);
    });

    describe('overflow', () => {
        /** A screen-pinned column of a fixed height holding `count` rows 16 tall. */
        const list = (store: TStore, count: number, style: TUiStyle) => {
            let box!: TBox;
            const rows: TSprite[] = [];
            const root = startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    box = getActiveBox()!;
                    useUi({ width: 100, height: 40, ...style });
                    for (let i = 0; i < count; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                })();
                return createScene();
            });
            const add = () => withActiveGame(store, () => withActiveBox(store, box, () => useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows })));
            return { box: () => box, rows, root, add };
        };

        it('cuts what does not fit at the edges of a box that clips, with a mask of its own', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box } = list(store, 5, { overflow: 'clip' });
            frame(store);
            expect(box().mask?.rect).toEqual({ x: 0, y: 0, width: 100, height: 40 });
            expect(box().ui!.contentHeight).toBe(80);
            box().ui!.style.overflow = 'visible';
            frame(store);
            expect(box().mask).toBeNull();
        });

        it('moves what a box that scrolls holds, kept within it', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box, rows } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            expect(drawnAt(rows[2]).y).toBe(32);
            box().ui!.scrollY = 20;
            frame(store);
            expect(drawnAt(rows[2]).y).toBe(12);
            expect(getUiRect(box().children[2])!.y).toBe(12);
            box().ui!.scrollY = 999;
            frame(store);
            expect(box().ui!.scrollY).toBe(40);
            expect(drawnAt(rows[4]).y).toBe(24);
        });

        it('follows its end while left there, and stays where it is put', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box, add } = list(store, 3, { overflow: 'scroll', followEnd: true });
            frame(store);
            expect(box().ui!.scrollY).toBe(8);
            add();
            frame(store);
            expect(box().ui!.scrollY).toBe(24);
            box().ui!.scrollY = 0;
            frame(store);
            add();
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
            box().ui!.scrollY = 40;
            frame(store);
            add();
            frame(store);
            expect(box().ui!.scrollY).toBe(56);
        });

        it('scrolls by the wheel over it and by a drag that starts on it', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const pointer = store.get('input').pointer;
            // Over another place, nothing moves.
            canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 10, deltaMode: 0, clientX: 200, clientY: 10 }));
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
            canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 10, deltaMode: 0, clientX: 50, clientY: 10 }));
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
            const fire = (type: string, clientX: number, clientY: number) =>
                canvas.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, button: 0, pointerId: 1 }));
            fire('pointerdown', 50, 30);
            fire('pointermove', 50, 28);
            pointer.dispatch(store);
            frame(store);
            // Not yet a drag: a press that hardly moves is still a press.
            expect(box().ui!.scrollY).toBe(10);
            fire('pointermove', 50, 10);
            fire('pointerup', 50, 10);
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(30);
        });

        it('leaves the mask its overflow gave it out of the scene written down', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { root } = list(store, 5, { overflow: 'clip' });
            frame(store);
            const written = JSON.stringify(serializeScene(root));
            expect(written).not.toContain('"mask"');
            expect(written).toContain('"overflow":"clip"');
        });

        it('starts again from the top, following its end, when it stops scrolling and scrolls again', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box, rows, add } = list(store, 5, { overflow: 'scroll', followEnd: true });
            frame(store);
            box().ui!.scrollY = 0;
            frame(store);
            box().ui!.style.overflow = 'visible';
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
            expect(drawnAt(rows[4]).y).toBe(64);
            box().ui!.style.overflow = 'scroll';
            frame(store);
            add();
            frame(store);
            expect(box().ui!.scrollY).toBe(56);
        });

        const wheel = (canvas: ReturnType<typeof createFakeCanvas>, clientX: number, clientY: number, deltaY: number) => {
            const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY, deltaMode: 0, clientX, clientY });
            canvas.dispatchEvent(event);
            return event;
        };
        const press = (canvas: ReturnType<typeof createFakeCanvas>) => (type: string, clientX: number, clientY: number) =>
            canvas.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1 }));

        it('keeps the page scrolling under the game while nothing has anything to scroll', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { add } = list(store, 2, { overflow: 'scroll' });
            frame(store);
            expect(wheel(canvas, 50, 10, 10).defaultPrevented).toBe(false);
            add();
            frame(store);
            expect(wheel(canvas, 50, 10, 10).defaultPrevented).toBe(true);
            // Off the list, the page scrolls.
            expect(wheel(canvas, 200, 10, 10).defaultPrevented).toBe(false);
        });

        it('hears a wheel turned between frames over a list a panel of another scene uncovered', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const panels: TBox[] = [];
            const rows: TSprite[] = [];
            for (const name of ['Level', 'Hud']) {
                startTestScene(store, name, () => {
                    useSpawn(() => {
                        useScreenSpace();
                        panels.push(getActiveBox()!);
                        useUi({ width: 100, height: 40, overflow: 'scroll' });
                        for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                    return createScene();
                });
            }
            frame(store);
            // The one over it shrinks, outside a frame: where it was, the one under it is seen.
            panels[1]!.ui!.style.width = 40;
            expect(wheel(canvas, 70, 10, 4).defaultPrevented).toBe(true);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(panels[0]!.ui!.scrollY).toBe(4);
            expect(panels[1]!.ui!.scrollY).toBe(0);
        });

        it('hears a wheel turned between frames over rows added since the last one', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box, add } = list(store, 2, { overflow: 'scroll' });
            frame(store);
            // Added outside a frame (something that loaded): the turn is still the list's.
            add();
            expect(wheel(canvas, 50, 10, 4).defaultPrevented).toBe(true);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(4);
        });

        it('does not scroll while hidden, nor where a box it is in cuts it away', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            let outer!: TBox;
            let inner!: TBox;
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useUi({ width: 100, height: 40, overflow: 'clip' });
                    useSpawn(() => {
                        inner = getActiveBox()!;
                        useUi({ width: 100, height: 80, overflow: 'scroll', shrink: 0 });
                        for (let i = 0; i < 8; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                })();
                return createScene();
            });
            frame(store);
            const pointer = store.get('input').pointer;
            // Below the box that clips: the part of the list there is cut away.
            wheel(canvas, 50, 60, 10);
            pointer.dispatch(store);
            frame(store);
            expect(inner.ui!.scrollY).toBe(0);
            wheel(canvas, 50, 10, 10);
            pointer.dispatch(store);
            frame(store);
            expect(inner.ui!.scrollY).toBe(10);
            outer.visible = false;
            frame(store);
            wheel(canvas, 50, 10, 10);
            pointer.dispatch(store);
            frame(store);
            expect(inner.ui!.scrollY).toBe(10);
        });

        it('lets go of a drag whose release it never heard', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box, root } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const pointer = store.get('input').pointer;
            const fire = press(canvas);
            fire('pointerdown', 50, 30);
            fire('pointermove', 50, 20);
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
            setScenePaused(store, root, true);
            fire('pointerup', 50, 20);
            pointer.dispatch(store);
            frame(store);
            setScenePaused(store, root, false);
            fire('pointermove', 50, 0);
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
        });

        it('takes no click from a press that became a drag', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const pointer = store.get('input').pointer;
            const row = box().children[1];
            let clicks = 0;
            pointer.claimClicks(row, { matches: (each) => each === row, click: () => { clicks += 1; } });
            const fire = press(canvas);
            fire('pointerdown', 50, 20);
            fire('pointerup', 50, 20);
            pointer.dispatch(store);
            frame(store);
            expect(clicks).toBe(1);
            fire('pointerdown', 50, 20);
            fire('pointermove', 50, 12);
            fire('pointerup', 50, 12);
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(8);
            expect(clicks).toBe(1);
        });

        it('leaves the wheel to the page while its scene is paused, and drags only with the main button', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box, root } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            setScenePaused(store, root, true);
            expect(wheel(canvas, 50, 10, 10).defaultPrevented).toBe(false);
            setScenePaused(store, root, false);
            expect(wheel(canvas, 50, 10, 10).defaultPrevented).toBe(true);
            const pointer = store.get('input').pointer;
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
            const fire = (type: string, clientY: number) =>
                canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 50, clientY, button: 2, buttons: type === 'pointerup' ? 0 : 2, pointerId: 1 }));
            fire('pointerdown', 30);
            fire('pointermove', 10);
            fire('pointerup', 10);
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
        });

        it('clips again once the mask its author put on it is taken off', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box } = list(store, 5, { overflow: 'clip' });
            frame(store);
            const clip = box().mask!;
            const own = createMask({ rect: { x: 0, y: 0, width: 10, height: 10 } });
            const warned: string[] = [];
            const warn = console.warn;
            console.warn = (message: string) => { warned.push(message); };
            try {
                own.add(box());
            } finally {
                console.warn = warn;
            }
            // Not one of two of the author's: the clip just gives way.
            expect(warned.filter((each) => each.includes('already had a mask'))).toEqual([]);
            frame(store);
            expect(box().mask).toBe(own);
            own.remove(box());
            frame(store);
            expect(box().mask).not.toBeNull();
            expect(box().mask).not.toBe(own);
            expect(box().mask!.rect).toEqual({ x: 0, y: 0, width: 100, height: 40 });
            expect(clip).not.toBe(own);
        });

        it('lets a picture that can be dragged be dragged, not the list it is in', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box, rows } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const pointer = store.get('input').pointer;
            let dragged = 0;
            pointer.listenSprite(rows[1], box(), { onDrag: () => { dragged += 1; } });
            const fire = press(canvas);
            fire('pointerdown', 50, 20);
            fire('pointermove', 50, 10);
            fire('pointermove', 50, 0);
            fire('pointerup', 50, 0);
            pointer.dispatch(store);
            frame(store);
            expect(dragged).toBeGreaterThan(0);
            expect(box().ui!.scrollY).toBe(0);
            // Off the picture, the list is dragged.
            fire('pointerdown', 50, 36);
            fire('pointermove', 50, 26);
            fire('pointerup', 50, 26);
            pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
        });

        it('scrolls the way the finger goes on a box turned upside down', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            let box!: TBox;
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    box = getActiveBox()!;
                    useTransform({ x: 0, y: 100, scaleX: 1, scaleY: -1 });
                    useUi({ width: 100, height: 40, overflow: 'scroll' });
                    for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                })();
                return createScene();
            });
            frame(store);
            const rect = getUiRect(box)!;
            expect(rect.y).toBe(60);
            const pointer = store.get('input').pointer;
            const fire = press(canvas);
            // Upside down, the list's top is at the bottom: pulling down on the screen shows more of it.
            fire('pointerdown', 50, 70);
            fire('pointermove', 50, 90);
            fire('pointerup', 50, 90);
            pointer.dispatch(store);
            frame(store);
            expect(box.ui!.scrollY).toBe(20);
        });

        it('scrolls through its own long text, from its top, as a page does', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            let label!: TText;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    box = getActiveBox()!;
                    useUi({ width: 60, height: 20, padding: 2, overflow: 'scroll' });
                    label = createText({ text: 'ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN', anchor: { x: 0.5, y: 0.5 } });
                })();
                return createScene();
            });
            frame(store);
            const ui = box.ui!;
            const tall = layoutOfText({ ...label, style: { ...label.style, maxWidth: textWrapOf(label) } }).height;
            expect(tall).toBeGreaterThan(16);
            expect(ui.contentHeight).toBe(2 + tall + 2);
            // Centred in a room as tall as it is: its top at the padding, not above it.
            const top = boundsOf(label)!;
            expect(top.y).toBeCloseTo(2, 5);
            ui.scrollY = 10;
            frame(store);
            expect(boundsOf(label)!.y).toBeCloseTo(-8, 5);
            ui.scrollY = 999;
            frame(store);
            expect(ui.scrollY).toBe(ui.contentHeight - 20);
        });

        it('reaches all of its own picture, moved or mirrored, by scrolling', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            let picture!: TSprite;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    box = getActiveBox()!;
                    useTransform({ x: 0, y: 0 });
                    useUi({ width: 60, height: 20, padding: 2, overflow: 'scroll' });
                    picture = createSprite({ width: 10, height: 40, anchor: { x: 0, y: 0 } });
                })();
                return createScene();
            });
            frame(store);
            expect(box.ui!.contentHeight).toBe(44);
            // Moved down 10: 10 more to scroll through.
            picture.transform.y = 10;
            frame(store);
            expect(box.ui!.contentHeight).toBe(54);
            box.ui!.scrollY = 999;
            frame(store);
            expect(boundsOf(picture)!.y + 40).toBeCloseTo(18, 5);
            // Upside down, it reaches up from its anchor: moved to start at the padding.
            picture.transform.y = 0;
            picture.transform.scaleY = -1;
            box.ui!.scrollY = 0;
            frame(store);
            expect(box.ui!.contentHeight).toBe(44);
            expect(boundsOf(picture)!.y).toBeCloseTo(2, 5);
            // Mirrored about a pivot at its foot: it reaches down from there.
            picture.pivot = { x: 0, y: 1 };
            frame(store);
            expect(box.ui!.contentHeight).toBeCloseTo(2 + 80 + 2, 5);
            // In a box drawn at half its height, the pivot is 40 away on the screen: 80 in the box.
            box.transform!.scaleY = 0.5;
            frame(store);
            expect(box.ui!.contentHeight).toBeCloseTo(2 + 120 + 2, 5);
            box.transform!.scaleY = 1;
            // Lying on its side, turned about its corner: as tall as it was wide.
            picture.pivot = undefined;
            picture.transform.scaleY = 1;
            picture.transform.rotation = Math.PI / 2;
            frame(store);
            expect(box.ui!.contentHeight).toBe(20);
            // It reaches 40 left of its corner: moved right so that, turned, it covers 2 to 42.
            // (`boundsOf` gives it unturned, from that corner.)
            expect(boundsOf(picture)!.x).toBeCloseTo(42, 5);
            expect(box.ui!.contentWidth).toBeCloseTo(60, 5);
        });

        it('reaches its own pictures where they are drawn, under boxes grown unevenly and turned', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            let outer!: TBox;
            let picture!: TSprite;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useTransform({ x: 100, y: 50 });
                    useSpawn(() => {
                        box = getActiveBox()!;
                        useTransform({ x: 0, y: 0, scaleY: 0.5 });
                        useUi({ width: 60, height: 20, padding: 2, overflow: 'scroll' });
                        picture = createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 } });
                        picture.transform.rotation = Math.PI / 2;
                    })();
                })();
                return createScene();
            });
            frame(store);
            // Turned upright in a box drawn at half its height: 40 tall on the screen, 80 in the box.
            expect(box.ui!.contentHeight).toBeCloseTo(2 + 80 + 2, 5);
            // A pivot at its foot, in a turned box under one grown across by half.
            picture.transform.rotation = 0;
            picture.width = 10;
            picture.height = 40;
            picture.pivot = { x: 0, y: 1 };
            outer.transform!.scaleX = 0.5;
            box.transform!.scaleY = 1;
            box.transform!.rotation = Math.PI / 2;
            box.ui!.style.width = 20;
            box.ui!.style.height = 60;
            frame(store);
            expect(box.ui!.contentWidth).toBeCloseTo(94, 5);
        });

        it('answers the wheel where a turned box is drawn, and lays out again when a box above it is grown', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            let box!: TBox;
            let outer!: TBox;
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useSpawn(() => {
                        box = getActiveBox()!;
                        useTransform({ x: 100, y: 50, rotation: Math.PI / 2 });
                        useUi({ width: 60, height: 20, overflow: 'scroll' });
                        for (let i = 0; i < 6; i++) useSpawn(Block)({ style: {}, width: 60, height: 16, out: rows });
                    })();
                })();
                return createScene();
            });
            frame(store);
            const pointer = store.get('input').pointer;
            // Turned a quarter: it runs down from (100, 50), 20 to its left.
            expect(wheel(canvas, 120, 55, 10).defaultPrevented).toBe(false);
            expect(wheel(canvas, 95, 80, 10).defaultPrevented).toBe(true);
            pointer.dispatch(store);
            frame(store);
            expect(box.ui!.scrollY).toBe(10);
            // Its length runs to the screen's left: a drag to the right pulls it on.
            const fire = press(canvas);
            fire('pointerdown', 85, 80);
            fire('pointermove', 95, 80);
            fire('pointerup', 95, 80);
            pointer.dispatch(store);
            frame(store);
            expect(box.ui!.scrollY).toBeCloseTo(20, 5);
        });

        it('measures its own pictures again when the growth moves to a box above that had no placement', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            let outer!: TBox;
            let picture!: TSprite;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useSpawn(() => {
                        box = getActiveBox()!;
                        useTransform({ x: 0, y: 0, scaleY: 0.5 });
                        useUi({ width: 60, height: 20, padding: 2, overflow: 'scroll' });
                        picture = createSprite({ width: 10, height: 40, anchor: { x: 0, y: 0 } });
                        picture.pivot = { x: 0, y: 1 };
                        picture.transform.scaleY = -1;
                    })();
                })();
                return createScene();
            });
            frame(store);
            const before = box.ui!.contentHeight;
            box.transform!.scaleY = 1;
            withActiveGame(store, () => withActiveBox(store, outer, () => useTransform({ x: 0, y: 0, scaleY: 0.5 })));
            frame(store);
            // As if it had been laid out afresh.
            const after = box.ui!.contentHeight;
            expect(after).not.toBe(before);
            expect(after).toBeCloseTo(2 + 80 + 2, 5);
        });

        it('scrolls only the box drawn on top where two overlap', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const panels: TBox[] = [];
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                for (let p = 0; p < 2; p++) {
                    useSpawn(() => {
                        useScreenSpace();
                        panels.push(getActiveBox()!);
                        useUi({ width: 100, height: 40, overflow: 'scroll' });
                        for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                }
                return createScene();
            });
            frame(store);
            const pointer = store.get('input').pointer;
            wheel(canvas, 50, 10, 10);
            pointer.dispatch(store);
            frame(store);
            expect(panels[0]!.ui!.scrollY).toBe(0);
            expect(panels[1]!.ui!.scrollY).toBe(10);
        });

        it('hears a box that scrolls where it is seen outside one it is in whose clip is turned off', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            let outer!: TBox;
            let inner!: TBox;
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useUi({ width: 100, height: 20, overflow: 'clip' });
                    useSpawn(() => {
                        inner = getActiveBox()!;
                        useUi({ width: 100, height: 40, shrink: 0, overflow: 'scroll' });
                        for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                })();
                return createScene();
            });
            frame(store);
            const pointer = store.get('input').pointer;
            // Below the outer box: cut away, so not heard.
            wheel(canvas, 50, 30, 10);
            pointer.dispatch(store);
            frame(store);
            expect(inner.ui!.scrollY).toBe(0);
            outer.mask!.enabled = false;
            wheel(canvas, 50, 30, 10);
            pointer.dispatch(store);
            frame(store);
            expect(inner.ui!.scrollY).toBe(10);
        });

        it('lets a box destroyed over another, not cleaned up yet, take nothing from it', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const panels: TBox[] = [];
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                for (let p = 0; p < 2; p++) {
                    useSpawn(() => {
                        useScreenSpace();
                        panels.push(getActiveBox()!);
                        useUi({ width: 100, height: 40, overflow: 'scroll' });
                        for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                }
                return createScene();
            });
            frame(store);
            destroy(panels[1]!);
            // Where the destroyed one's bar was drawn: the bar of the one under it now.
            const fire = press(canvas);
            fire('pointerdown', 99, 5);
            fire('pointermove', 99, 15);
            fire('pointerup', 99, 15);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(panels[0]!.ui!.scrollY).toBeGreaterThan(0);
        });

        it('gives each box the turns made over it, two in one frame', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const panels: TBox[] = [];
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    useUi({ direction: 'row', gap: 10 });
                    for (let p = 0; p < 2; p++) {
                        useSpawn(() => {
                            panels.push(getActiveBox()!);
                            useUi({ width: 100, height: 40, overflow: 'scroll' });
                            for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                        })();
                    }
                })();
                return createScene();
            });
            frame(store);
            wheel(canvas, 50, 10, 10);
            wheel(canvas, 160, 10, 10);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(panels.map((each) => each.ui!.scrollY)).toEqual([10, 10]);
        });

        it('keeps the first finger dragging when a second one presses', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const fire = (type: string, pointerId: number, clientY: number) =>
                canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 50, clientY, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId, pointerType: 'touch' }));
            fire('pointerdown', 1, 30);
            fire('pointermove', 1, 20);
            fire('pointerdown', 2, 35);
            fire('pointerup', 2, 35);
            fire('pointermove', 1, 10);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(20);
        });

        it('leaves the gesture to the box underneath when the one on top is in a paused scene', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const panels: TBox[] = [];
            const rows: TSprite[] = [];
            const panel = () => {
                useSpawn(() => {
                    useScreenSpace();
                    panels.push(getActiveBox()!);
                    useUi({ width: 100, height: 40, overflow: 'scroll' });
                    for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                })();
                return createScene();
            };
            startTestScene(store, 'Under', panel);
            const top = startTestScene(store, 'Over', panel);
            frame(store);
            setScenePaused(store, top, true);
            const pointer = store.get('input').pointer;
            wheel(canvas, 50, 10, 10);
            pointer.dispatch(store);
            frame(store);
            expect(panels[0]!.ui!.scrollY).toBe(10);
            expect(panels[1]!.ui!.scrollY).toBe(0);
        });

        it('follows its end again when what it holds shrinks under it', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box, add } = list(store, 4, { overflow: 'scroll', followEnd: true });
            frame(store);
            box().ui!.scrollY = 20;
            frame(store);
            expect(box().ui!.scrollY).toBe(20);
            // Two rows go: it is held at the new end, and follows from there.
            box().children[3]!.visible = false;
            box().children[2]!.visible = false;
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
            add();
            add();
            frame(store);
            expect(box().ui!.scrollY).toBe(24);
        });

        it('does not take a wheel where its author\'s mask hides it', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            createMask({ rect: { x: 0, y: 0, width: 10, height: 40 } }).add(box());
            frame(store);
            expect(wheel(canvas, 50, 10, 10).defaultPrevented).toBe(false);
            expect(wheel(canvas, 5, 10, 10).defaultPrevented).toBe(true);
        });

        it('stops dragging when the main button is let go, even with another still held', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const fire = (type: string, clientY: number, button: number, buttons: number) =>
                canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 50, clientY, button, buttons, pointerId: 1, pointerType: 'mouse' }));
            fire('pointerdown', 30, 0, 1);
            fire('pointermove', 20, -1, 1);
            // The right one pressed too, then the main one let go: both come as moves.
            fire('pointermove', 20, 2, 3);
            fire('pointermove', 20, 0, 2);
            fire('pointermove', 10, -1, 2);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(10);
        });

        it('scrolls only along its scrollAxis, and across by the wheel turned down when that is its only way', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll', scrollAxis: 'x' });
            frame(store);
            box().ui!.scrollY = 30;
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
            box().ui!.style.direction = 'row';
            for (const row of box().children) if (row.ui !== null) row.ui.style.shrink = 0;
            frame(store);
            expect(box().ui!.contentWidth).toBe(500);
            wheel(canvas, 50, 10, 10);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollX).toBe(10);
            expect(box().ui!.scrollY).toBe(0);
        });

        it('draws a scroll bar down its edge while there is something to scroll, left out of a saved scene', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box, root } = list(store, 5, { overflow: 'scroll', scrollbarSize: 4, scrollbarColor: '#ff0000', scrollbarTrack: '#000000' });
            frame(store);
            const holder = box().children[box().children.length - 1]!;
            expect(holder.name).toBe('ScrollBar');
            const [track, , thumb] = (holder.drawables[0] as TShapes).shapes as TShapeRect[];
            expect(track).toMatchObject({ x: 96, y: 0, width: 4, height: 40, visible: true, fill: '#000000' });
            // As long, of the track, as the box is of what it holds: 40 of 80.
            expect(thumb).toMatchObject({ x: 96, y: 0, width: 4, height: 20, visible: true, fill: '#ff0000' });
            box().ui!.scrollY = 40;
            frame(store);
            expect(thumb!.y).toBe(20);
            expect(JSON.stringify(serializeScene(root))).not.toContain('ScrollBar');
            // Nothing left to scroll: hidden, as 'auto' says.
            for (const row of box().children.slice(1, 4)) row.visible = false;
            frame(store);
            expect(thumb!.visible).toBe(false);
            box().ui!.style.scrollbar = 'none';
            for (const row of box().children) row.visible = true;
            frame(store);
            expect(thumb!.visible).toBe(false);
        });

        it('scrolls by its bar: the part dragged along it, and a page by a press on its track', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll', scrollbarSize: 4 });
            frame(store);
            const fire = press(canvas);
            // The part dragged is 20 of a 40 track: 20 to travel for 40 to scroll.
            fire('pointerdown', 98, 5);
            fire('pointermove', 98, 15);
            fire('pointerup', 98, 15);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(20);
            box().ui!.scrollY = 0;
            frame(store);
            fire('pointerdown', 98, 35);
            fire('pointerup', 98, 35);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(box().ui!.scrollY).toBe(40);
        });

        it('scrolls to a place at once or over a time, and to show a box inside it', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const step = (delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
            scrollUiTo(box(), { y: 30 });
            frame(store);
            expect(box().ui!.scrollY).toBe(30);
            scrollUiTo(box(), { y: 0 }, { duration: 1 });
            step(0.5);
            // Eased out: past half way at half the time.
            expect(box().ui!.scrollY).toBeGreaterThan(0);
            expect(box().ui!.scrollY).toBeLessThan(15);
            step(0.5);
            expect(box().ui!.scrollY).toBe(0);
            // The last row: brought up just enough to be seen whole.
            expect(scrollUiToShow(box().children[4]!)).toBe(box());
            frame(store);
            expect(box().ui!.scrollY).toBe(40);
            // Already seen: left where it is.
            scrollUiToShow(box().children[3]!);
            frame(store);
            expect(box().ui!.scrollY).toBe(40);
            scrollUiToShow(box().children[0]!);
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
            // Twice before a frame: the second as from where it is drawn, not from the first.
            scrollUiToShow(box().children[4]!);
            scrollUiToShow(box().children[0]!);
            frame(store);
            expect(box().ui!.scrollY).toBe(0);
        });

        it('takes a press on its bar as its own: no click on the row under it', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll', scrollbarSize: 4 });
            frame(store);
            const pointer = store.get('input').pointer;
            const row = box().children[0]!;
            let clicks = 0;
            pointer.claimClicks(row, { matches: (each) => each === row, click: () => { clicks += 1; } });
            const fire = press(canvas);
            fire('pointerdown', 98, 5);
            fire('pointerup', 98, 5);
            pointer.dispatch(store);
            frame(store);
            expect(clicks).toBe(0);
            fire('pointerdown', 50, 5);
            fire('pointerup', 50, 5);
            pointer.dispatch(store);
            frame(store);
            expect(clicks).toBe(1);
            // A second finger tapping the bar while the first drags it: still the bar's.
            const finger = (type: string, pointerId: number, clientY: number) =>
                canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 98, clientY, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId, pointerType: 'touch' }));
            finger('pointerdown', 3, 5);
            finger('pointermove', 3, 8);
            finger('pointerdown', 4, 6);
            finger('pointerup', 4, 6);
            finger('pointerup', 3, 8);
            pointer.dispatch(store);
            frame(store);
            expect(clicks).toBe(1);
        });

        it('takes a press on a bar shown always as its own, with nothing to scroll', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 2, { overflow: 'scroll', scrollbar: 'always', scrollbarSize: 4 });
            frame(store);
            const pointer = store.get('input').pointer;
            const row = box().children[0]!;
            let clicks = 0;
            pointer.claimClicks(row, { matches: (each) => each === row, click: () => { clicks += 1; } });
            const fire = press(canvas);
            fire('pointerdown', 98, 5);
            fire('pointerup', 98, 5);
            pointer.dispatch(store);
            frame(store);
            expect(clicks).toBe(0);
            fire('pointerdown', 50, 5);
            fire('pointerup', 50, 5);
            pointer.dispatch(store);
            frame(store);
            expect(clicks).toBe(1);
        });

        it('lets a hand on it stop a scroll on its way', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const step = (delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
            box().ui!.scrollY = 30;
            frame(store);
            const fire = press(canvas);
            fire('pointerdown', 50, 30);
            fire('pointermove', 50, 25);
            store.get('input').pointer.dispatch(store);
            step(0.1);
            // Sent somewhere while a finger drags it: the finger, moving on, wins.
            scrollUiTo(box(), { y: 0 }, { duration: 1 });
            step(0.1);
            fire('pointermove', 50, 20);
            store.get('input').pointer.dispatch(store);
            step(1);
            fire('pointerup', 50, 20);
            store.get('input').pointer.dispatch(store);
            step(1);
            expect(box().ui!.scrollY).toBe(40);
        });

        it('keeps a bar shown always, with nothing to scroll, its own box\'s: no drag of the one it is in, no press taken from one over it', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            let outer!: TBox;
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useUi({ width: 100, height: 40, overflow: 'scroll' });
                    useSpawn(() => {
                        useUi({ width: 100, height: 30, shrink: 0, overflow: 'scroll', scrollbar: 'always', scrollbarSize: 4 });
                        useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                    for (let i = 0; i < 3; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                })();
                return createScene();
            });
            frame(store);
            const fire = press(canvas);
            // On the bar inside, clear of the outer one's: dragging it scrolls neither.
            fire('pointerdown', 97, 25);
            fire('pointermove', 97, 5);
            fire('pointerup', 97, 5);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(outer.ui!.scrollY).toBe(0);

            // An empty panel's bar behind a list that scrolls: a press there is the list's.
            const secondCanvas = createFakeCanvas(320, 180);
            const second = createTestGame({}, secondCanvas);
            const panels: TBox[] = [];
            startTestScene(second.store, 'Level', () => {
                for (let p = 0; p < 2; p++) {
                    useSpawn(() => {
                        useScreenSpace();
                        panels.push(getActiveBox()!);
                        useUi(p === 0
                            ? { width: 100, height: 40, overflow: 'scroll', scrollbar: 'always', scrollbarSize: 4 }
                            : { width: 100, height: 40, overflow: 'scroll' });
                        for (let i = 0; i < (p === 0 ? 1 : 5); i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                }
                return createScene();
            });
            frame(second.store);
            const pointer = second.store.get('input').pointer;
            const row = panels[1]!.children[0]!;
            let clicks = 0;
            pointer.claimClicks(row, { matches: (each) => each === row, click: () => { clicks += 1; } });
            const tap = press(secondCanvas);
            tap('pointerdown', 97, 5);
            tap('pointerup', 97, 5);
            pointer.dispatch(second.store);
            frame(second.store);
            expect(clicks).toBe(1);
        });

        it('lets its bar be dragged over a box inside it that scrolls too', () => {
            const canvas = createFakeCanvas(320, 180);
            const { store } = createTestGame({}, canvas);
            let outer!: TBox;
            let inner!: TBox;
            const rows: TSprite[] = [];
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    outer = getActiveBox()!;
                    useUi({ width: 100, height: 40, overflow: 'scroll', scrollbarSize: 4 });
                    useSpawn(() => {
                        inner = getActiveBox()!;
                        useUi({ width: 100, height: 60, shrink: 0, overflow: 'scroll' });
                        for (let i = 0; i < 6; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                    useSpawn(Block)({ style: {}, width: 100, height: 20, out: rows });
                })();
                return createScene();
            });
            frame(store);
            const fire = press(canvas);
            fire('pointerdown', 98, 5);
            fire('pointermove', 98, 15);
            fire('pointerup', 98, 15);
            store.get('input').pointer.dispatch(store);
            frame(store);
            expect(inner.ui!.scrollY).toBe(0);
            expect(outer.ui!.scrollY).toBeGreaterThan(0);
        });

        it('shows a box where it is drawn, moved by its own placement', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const { box } = list(store, 5, { overflow: 'scroll' });
            frame(store);
            const row = box().children[0]!;
            withActiveGame(store, () => withActiveBox(store, row, () => useTransform({ x: 0, y: 60 })));
            frame(store);
            scrollUiToShow(row);
            frame(store);
            // Drawn from 60 to 76: scrolled so its bottom is at the box's 40.
            expect(box().ui!.scrollY).toBe(36);
        });

        describe('how it feels', () => {
            const step = (store: TStore, delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
            /** A drag up the list by `by` pixels in three moves, a frame between each. */
            const fling = (store: TStore, canvas: ReturnType<typeof createFakeCanvas>, by: number) => {
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                for (let i = 1; i <= 3; i++) {
                    fire('pointermove', 50, 35 - (by * i) / 3);
                    pointer.dispatch(store);
                    step(store, 1 / 60);
                }
                fire('pointerup', 50, 35 - by);
                pointer.dispatch(store);
            };

            it('slides on after a drag lets it go, slowing down until it stops', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                fling(store, canvas, 30);
                const let_go = box().ui!.scrollY;
                expect(let_go).toBe(30);
                // The first frame after it measures the last stretch; it slides from the next.
                step(store, 1 / 60);
                step(store, 1 / 60);
                const after = box().ui!.scrollY;
                expect(after).toBeGreaterThan(let_go);
                for (let i = 0; i < 300; i++) step(store, 1 / 60);
                const stopped = box().ui!.scrollY;
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(stopped);
                expect(stopped).toBeGreaterThan(after);
                // Never past its end.
                expect(stopped).toBeLessThanOrEqual(box().ui!.contentHeight - box().ui!.height);
                // Caught by a finger: stops where it is.
                fling(store, canvas, 0);
            });

            it('stops where a drag lets it go without inertia, and slides less with a lower deceleration', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll', scrollInertia: false });
                frame(store);
                fling(store, canvas, 30);
                for (let i = 0; i < 60; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(30);

                const slow = createFakeCanvas(320, 180);
                const second = createTestGame({}, slow);
                const other = list(second.store, 12, { overflow: 'scroll', scrollDeceleration: 0.01 });
                frame(second.store);
                fling(second.store, slow, 30);
                for (let i = 0; i < 300; i++) step(second.store, 1 / 60);
                const third = createFakeCanvas(320, 180);
                const usual = createTestGame({}, third);
                const plain = list(usual.store, 12, { overflow: 'scroll' });
                frame(usual.store);
                fling(usual.store, third, 30);
                for (let i = 0; i < 300; i++) step(usual.store, 1 / 60);
                expect(other.box().ui!.scrollY).toBeGreaterThan(30);
                expect(other.box().ui!.scrollY).toBeLessThan(plain.box().ui!.scrollY);
            });

            it('holds the slide still while its scene is paused', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box, root } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                fling(store, canvas, 30);
                setScenePaused(store, root, true);
                for (let i = 0; i < 30; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(30);
                setScenePaused(store, root, false);
                step(store, 1 / 60);
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBeGreaterThan(30);
            });

            it('is dragged past an end, holding back, and springs back when let go, while it bounces', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 5, { overflow: 'scroll', scrollBounce: true });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 5);
                fire('pointermove', 50, 25);
                pointer.dispatch(store);
                frame(store);
                // Its scroll stays in range; what it holds is drawn past the top, less than dragged.
                expect(box().ui!.scrollY).toBe(0);
                const first = box().children[0]!.ui!.y;
                expect(first).toBeGreaterThan(0);
                expect(first).toBeLessThan(20);
                fire('pointerup', 50, 25);
                pointer.dispatch(store);
                for (let i = 0; i < 60; i++) step(store, 1 / 60);
                expect(box().children[0]!.ui!.y).toBe(0);
                expect(box().ui!.scrollY).toBe(0);
                // A slide into its end goes past it and comes back.
                fling(store, canvas, 30);
                let farthest = 0;
                for (let i = 0; i < 120; i++) {
                    step(store, 1 / 60);
                    farthest = Math.max(farthest, -box().children[0]!.ui!.y);
                }
                expect(box().ui!.scrollY).toBe(40);
                expect(farthest).toBeGreaterThan(40);
                expect(box().children[0]!.ui!.y).toBe(-40);
            });

            it('stops at its ends without bouncing', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 5, { overflow: 'scroll' });
                frame(store);
                const fire = press(canvas);
                fire('pointerdown', 50, 5);
                fire('pointermove', 50, 25);
                store.get('input').pointer.dispatch(store);
                frame(store);
                expect(box().children[0]!.ui!.y).toBe(0);
            });

            it('slides after a flick let go before a frame passed, and stops at once with no deceleration', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 25);
                fire('pointerup', 50, 25);
                pointer.dispatch(store);
                step(store, 1 / 60);
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBeGreaterThan(10);

                const still = createFakeCanvas(320, 180);
                const second = createTestGame({}, still);
                const other = list(second.store, 12, { overflow: 'scroll', scrollDeceleration: 0 });
                frame(second.store);
                fling(second.store, still, 30);
                for (let i = 0; i < 10; i++) step(second.store, 1 / 60);
                expect(other.box().ui!.scrollY).toBe(30);
            });

            it('stops sliding when its track is pressed', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll', scrollbarSize: 4 });
                frame(store);
                fling(store, canvas, 30);
                step(store, 1 / 60);
                step(store, 1 / 60);
                const fire = press(canvas);
                // Below the part dragged: a page down, and no more slide.
                fire('pointerdown', 98, 38);
                fire('pointerup', 98, 38);
                store.get('input').pointer.dispatch(store);
                step(store, 1 / 60);
                const paged = box().ui!.scrollY;
                for (let i = 0; i < 30; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(paged);
            });

            it('forgets how far past an end it was when it stops scrolling', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 5, { overflow: 'scroll', scrollBounce: true });
                frame(store);
                const fire = press(canvas);
                fire('pointerdown', 50, 5);
                fire('pointermove', 50, 25);
                store.get('input').pointer.dispatch(store);
                frame(store);
                expect(box().children[0]!.ui!.y).toBeGreaterThan(0);
                fire('pointerup', 50, 25);
                store.get('input').pointer.dispatch(store);
                box().ui!.style.overflow = 'visible';
                frame(store);
                box().ui!.style.overflow = 'scroll';
                frame(store);
                step(store, 1 / 60);
                expect(box().children[0]!.ui!.y).toBe(0);
            });

            it('measures its own picture where it is, laid out again while past an end', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                let box!: TBox;
                startTestScene(store, 'Level', () => {
                    useSpawn(() => {
                        useScreenSpace();
                        box = getActiveBox()!;
                        useUi({ width: 100, height: 40, overflow: 'scroll', scrollBounce: true });
                        createSprite({ width: 100, height: 80, anchor: { x: 0, y: 0 } });
                    })();
                    return createScene();
                });
                frame(store);
                expect(box.ui!.contentHeight).toBe(80);
                const fire = press(canvas);
                fire('pointerdown', 50, 5);
                fire('pointermove', 50, 25);
                store.get('input').pointer.dispatch(store);
                frame(store);
                // Laid out again with it drawn past the top.
                box.ui!.style.gap = 1;
                frame(store);
                expect(box.ui!.contentHeight).toBe(80);
                fire('pointerup', 50, 25);
                store.get('input').pointer.dispatch(store);
                for (let i = 0; i < 60; i++) step(store, 1 / 60);
                expect(box.ui!.contentHeight).toBe(80);
            });

            it('gives back the room of bars no longer needed, when what it holds shrinks to fit', () => {
                const { store } = createTestGame({}, createFakeCanvas(320, 180));
                let box!: TBox;
                const rows: TSprite[] = [];
                startTestScene(store, 'Level', () => {
                    useSpawn(() => {
                        useScreenSpace();
                        box = getActiveBox()!;
                        useUi({ width: 100, height: 40, overflow: 'scroll', scrollbarSize: 4, scrollbarSpace: 'auto' });
                        // As wide as it: with room kept for the bar down, too wide, so the bar across comes too.
                        for (let i = 0; i < 3; i++) useSpawn(Block)({ style: { width: 100 }, width: 100, height: 20, out: rows });
                    })();
                    return createScene();
                });
                frame(store);
                expect(box.ui!.padding).toMatchObject({ right: 4, bottom: 4 });
                box.children[2]!.visible = false;
                frame(store);
                expect(box.ui!.padding).toMatchObject({ right: 0, bottom: 0 });
                expect(box.ui!.contentHeight).toBe(40);
            });

            it('stops sliding where the game puts it, and where the wheel takes over from a drag just let go', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                fling(store, canvas, 30);
                step(store, 1 / 60);
                step(store, 1 / 60);
                box().ui!.scrollY = 10;
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(10);

                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 25);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointerup', 50, 25);
                wheel(canvas, 50, 20, 5);
                pointer.dispatch(store);
                for (let i = 0; i < 30; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(25);
            });

            it('measures a drag from where it started, not from where the last frame was', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                step(store, 1 / 60);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                wheel(canvas, 50, 20, 100);
                fire('pointerdown', 50, 20);
                fire('pointermove', 50, 30);
                pointer.dispatch(store);
                expect(box().ui!.scrollY).toBe(90);
                step(store, 1 / 60);
                fire('pointerup', 50, 30);
                pointer.dispatch(store);
                for (let i = 0; i < 120; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBeLessThanOrEqual(90);
            });

            it('shows a box from where it is drawn, past an end', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 5, { overflow: 'scroll', scrollBounce: true });
                frame(store);
                box().ui!.scrollY = 40;
                frame(store);
                const fire = press(canvas);
                fire('pointerdown', 50, 35);
                fire('pointermove', 50, 15);
                store.get('input').pointer.dispatch(store);
                frame(store);
                expect(box().children[0]!.ui!.y).toBeLessThan(-40);
                // The third row, 32 to 48: shown from its top.
                scrollUiToShow(box().children[2]!);
                frame(store);
                expect(box().ui!.scrollY).toBe(32);
            });

            it('keeps its scroll when laid out again with room for its bars', () => {
                const { store } = createTestGame({}, createFakeCanvas(320, 180));
                let box!: TBox;
                const rows: TSprite[] = [];
                startTestScene(store, 'Level', () => {
                    useSpawn(() => {
                        useScreenSpace();
                        box = getActiveBox()!;
                        useUi({ width: 100, height: 40, overflow: 'scroll', scrollbarSize: 4, scrollbarSpace: 'auto' });
                        for (let i = 0; i < 3; i++) useSpawn(Block)({ style: { width: 100 }, width: 100, height: 20, out: rows });
                    })();
                    return createScene();
                });
                frame(store);
                box.ui!.scrollY = 24;
                frame(store);
                expect(box.ui!.scrollY).toBe(24);
                // Laid out again, the same.
                box.ui!.style.gap = 0;
                frame(store);
                expect(box.ui!.scrollY).toBe(24);
            });

            it('stays where the game puts it as a drag is let go, or with the layout changed while it slides', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box, add } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                fling(store, canvas, 30);
                box().ui!.scrollY = 100;
                for (let i = 0; i < 30; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(100);
                box().ui!.scrollY = 0;
                frame(store);
                fling(store, canvas, 30);
                step(store, 1 / 60);
                step(store, 1 / 60);
                box().ui!.scrollY = 10;
                add();
                frame(store);
                for (let i = 0; i < 30; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(10);
            });

            it('starts at its end following it, with room for its bar while shown', () => {
                const { store } = createTestGame({}, createFakeCanvas(320, 180));
                const { box } = list(store, 5, { overflow: 'scroll', followEnd: true, scrollbarSpace: 'auto' });
                frame(store);
                expect(box().ui!.scrollY).toBe(40);
            });

            it('moves what it holds where a drag let go of it between frames', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll', scrollInertia: false });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 15);
                fire('pointerup', 50, 15);
                pointer.dispatch(store);
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(20);
                expect(box().children[0]!.ui!.y).toBe(-20);
            });

            it('takes a wheel turned while a finger holds it as no speed of the finger, and springs on under it', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 15);
                pointer.dispatch(store);
                for (let i = 0; i < 90; i++) step(store, 1 / 60);
                wheel(canvas, 50, 20, 40);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointerup', 50, 15);
                pointer.dispatch(store);
                for (let i = 0; i < 30; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBeCloseTo(60, 0);

                const bouncy = createFakeCanvas(320, 180);
                const second = createTestGame({}, bouncy);
                const other = list(second.store, 5, { overflow: 'scroll', scrollBounce: true });
                frame(second.store);
                const tap = press(bouncy);
                tap('pointerdown', 50, 5);
                tap('pointermove', 50, 25);
                tap('pointerup', 50, 25);
                second.store.get('input').pointer.dispatch(second.store);
                step(second.store, 1 / 60);
                const past = other.box().children[0]!.ui!.y;
                expect(past).toBeGreaterThan(0);
                // Turned in, toward its rows: the rows come by the turn, not all the way back at once.
                wheel(bouncy, 50, 20, 2);
                second.store.get('input').pointer.dispatch(second.store);
                frame(second.store);
                expect(other.box().children[0]!.ui!.y).toBeGreaterThan(0);
            });

            it('goes on from its end when a wheel turned past it while a finger holds it', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll' });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 15);
                pointer.dispatch(store);
                step(store, 1 / 60);
                wheel(canvas, 50, 20, 1000);
                pointer.dispatch(store);
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(152);
                fire('pointermove', 50, 20);
                pointer.dispatch(store);
                step(store, 1 / 60);
                expect(box().ui!.scrollY).toBe(147);
                fire('pointerup', 50, 20);
                pointer.dispatch(store);
                for (let i = 0; i < 60; i++) step(store, 1 / 60);
                // Back a little, the way the finger last went: not all the way to the top.
                expect(box().ui!.scrollY).toBeGreaterThan(100);
            });

            it('goes on from where a wheel put it while a finger holds it past an end', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll', scrollInertia: false });
                frame(store);
                const pointer = store.get('input').pointer;
                const finger = (type: string, clientY: number) =>
                    canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 50, clientY, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'touch' }));
                finger('pointerdown', 35);
                pointer.dispatch(store);
                // Far up, as far past its end as 48 more than it holds: kept at its end, 152.
                finger('pointermove', 35 - 100);
                pointer.dispatch(store);
                finger('pointermove', 35 - 200);
                pointer.dispatch(store);
                expect(box().ui!.scrollY).toBe(152);
                wheel(canvas, 50, 20, -40);
                pointer.dispatch(store);
                expect(box().ui!.scrollY).toBe(112);
                finger('pointermove', 35 - 195);
                pointer.dispatch(store);
                expect(box().ui!.scrollY).toBe(107);
            });

            it('stays where a wheel put it while a finger holds it past an end, as the finger holds still', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll', scrollBounce: true });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 5);
                fire('pointermove', 50, 25);
                pointer.dispatch(store);
                frame(store);
                expect(box().children[0]!.ui!.y).toBeGreaterThan(0);
                wheel(canvas, 50, 20, 40);
                pointer.dispatch(store);
                frame(store);
                const before = box().children[0]!.ui!.y;
                fire('pointermove', 50, 25);
                pointer.dispatch(store);
                frame(store);
                expect(box().children[0]!.ui!.y).toBeCloseTo(before, 6);
            });

            it('slides after a wheel turned it back from past an end only as fast as the finger went', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 12, { overflow: 'scroll', scrollBounce: true });
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 5);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 25);
                pointer.dispatch(store);
                for (let i = 0; i < 90; i++) step(store, 1 / 60);
                wheel(canvas, 50, 20, 40);
                pointer.dispatch(store);
                step(store, 1 / 60);
                const held = box().ui!.scrollY;
                fire('pointerup', 50, 25);
                pointer.dispatch(store);
                for (let i = 0; i < 60; i++) step(store, 1 / 60);
                expect(box().ui!.scrollY).toBeCloseTo(held, 0);
            });

            it('slides down after a flick when the game puts it somewhere across only', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 0, { overflow: 'scroll' });
                for (let i = 0; i < 12; i++) {
                    withActiveGame(store, () => withActiveBox(store, box(), () => useSpawn(Block)({ style: { width: 200 }, width: 200, height: 16, out: [] })));
                }
                frame(store);
                const fire = press(canvas);
                const pointer = store.get('input').pointer;
                fire('pointerdown', 50, 35);
                pointer.dispatch(store);
                step(store, 1 / 60);
                fire('pointermove', 50, 15);
                fire('pointerup', 50, 15);
                pointer.dispatch(store);
                box().ui!.scrollX = 5;
                for (let i = 0; i < 60; i++) step(store, 1 / 60);
                expect(box().ui!.scrollX).toBe(5);
                expect(box().ui!.scrollY).toBeGreaterThan(20);
            });

            it('springs on under a wheel turned past an end, laid out again with room for its bar', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 5, { overflow: 'scroll', scrollBounce: true, scrollbarSpace: 'auto' });
                frame(store);
                const tap = press(canvas);
                tap('pointerdown', 50, 5);
                tap('pointermove', 50, 25);
                tap('pointerup', 50, 25);
                store.get('input').pointer.dispatch(store);
                step(store, 1 / 60);
                wheel(canvas, 50, 20, 2);
                store.get('input').pointer.dispatch(store);
                box().ui!.style.gap = 0;
                frame(store);
                expect(box().children[0]!.ui!.y).toBeGreaterThan(0);
            });

            it('scrolls as far as its wheel speed says for a turn', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box } = list(store, 5, { overflow: 'scroll', scrollWheelSpeed: 0.5 });
                frame(store);
                wheel(canvas, 50, 10, 10);
                store.get('input').pointer.dispatch(store);
                frame(store);
                expect(box().ui!.scrollY).toBe(5);
            });

            it('keeps room for its bar always, while it is shown, or none', () => {
                const room = (count: number, style: TUiStyle) => {
                    const { store } = createTestGame({}, createFakeCanvas(320, 180));
                    const { box } = list(store, count, { overflow: 'scroll', scrollbarSize: 4, alignItems: 'stretch', ...style });
                    frame(store);
                    return { padding: box().ui!.padding.right, width: box().children[0]!.ui!.width, box };
                };
                expect(room(5, {})).toMatchObject({ padding: 0, width: 100 });
                expect(room(2, { scrollbarSpace: 'keep' })).toMatchObject({ padding: 4, width: 96 });
                expect(room(2, { scrollbarSpace: 'auto' })).toMatchObject({ padding: 0, width: 100 });
                expect(room(5, { scrollbarSpace: 'auto' })).toMatchObject({ padding: 4, width: 96 });
                expect(room(2, { scrollbarSpace: 'auto', scrollbar: 'always' })).toMatchObject({ padding: 4, width: 96 });
                expect(room(5, { scrollbarSpace: 'keep', scrollbar: 'none' })).toMatchObject({ padding: 0, width: 100 });
                // Across only: room at the bottom, none at the right.
                const across = room(5, { scrollbarSpace: 'keep', scrollAxis: 'x' });
                expect(across.padding).toBe(0);
                expect(across.box().ui!.padding.bottom).toBe(4);
            });

            it('takes room for its bar when rows come, and gives it back when they go', () => {
                const { store } = createTestGame({}, createFakeCanvas(320, 180));
                const { box, add } = list(store, 2, { overflow: 'scroll', scrollbarSize: 4, scrollbarSpace: 'auto', alignItems: 'stretch' });
                frame(store);
                expect(box().children[0]!.ui!.width).toBe(100);
                add();
                frame(store);
                expect(box().children[0]!.ui!.width).toBe(96);
                box().children[2]!.visible = false;
                frame(store);
                expect(box().children[0]!.ui!.width).toBe(100);
            });

            it('scrolls along it and drags a picture across it, with pictureDrag across', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                const { box, rows } = list(store, 5, { overflow: 'scroll', scrollAxis: 'y', pictureDrag: 'across', scrollInertia: false });
                frame(store);
                const pointer = store.get('input').pointer;
                let dragged = 0;
                let clicks = 0;
                pointer.listenSprite(rows[1], box(), { onDrag: () => { dragged += 1; }, onClick: () => { clicks += 1; } });
                const fire = press(canvas);
                // Along the list: it scrolls, the picture stays.
                fire('pointerdown', 50, 20);
                fire('pointermove', 52, 10);
                fire('pointermove', 52, 5);
                fire('pointerup', 52, 5);
                pointer.dispatch(store);
                frame(store);
                expect(dragged).toBe(0);
                expect(clicks).toBe(0);
                expect(box().ui!.scrollY).toBe(15);
                // Across it: the picture is dragged, the list stays.
                box().ui!.scrollY = 0;
                frame(store);
                fire('pointerdown', 50, 20);
                fire('pointermove', 60, 21);
                fire('pointermove', 70, 21);
                fire('pointerup', 70, 21);
                pointer.dispatch(store);
                frame(store);
                expect(dragged).toBeGreaterThan(0);
                expect(box().ui!.scrollY).toBe(0);
            });

            it('tells along from across as the list is seen, however much it is grown one way', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                let box!: TBox;
                const rows: TSprite[] = [];
                startTestScene(store, 'Level', () => {
                    useSpawn(() => {
                        useScreenSpace();
                        useTransform({ x: 0, y: 0, scaleX: 3, scaleY: 1 });
                        box = getActiveBox()!;
                        useUi({ width: 100, height: 40, overflow: 'scroll', scrollAxis: 'y', pictureDrag: 'across', scrollInertia: false });
                        for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                    return createScene();
                });
                frame(store);
                const pointer = store.get('input').pointer;
                let dragged = 0;
                pointer.listenSprite(rows[1]!, box, { onDrag: () => { dragged += 1; } });
                const fire = press(canvas);
                // 10 across and 5 down on the screen: across, though only 3.3 across in the list's own space.
                fire('pointerdown', 150, 20);
                fire('pointermove', 160, 25);
                fire('pointerup', 160, 25);
                pointer.dispatch(store);
                frame(store);
                expect(dragged).toBeGreaterThan(0);
                expect(box.ui!.scrollY).toBe(0);
            });

            it('turns the wheel along its own axes in the world, under a camera turned a quarter', () => {
                const canvas = createFakeCanvas(320, 180);
                const { store } = createTestGame({}, canvas);
                let box!: TBox;
                const rows: TSprite[] = [];
                startTestScene(store, 'Level', () => {
                    useCamera2d({ transform: { x: 150, y: 0, rotation: Math.PI / 2 } });
                    useSpawn(() => {
                        box = getActiveBox()!;
                        useUi({ width: 100, height: 40, overflow: 'scroll' });
                        for (let i = 0; i < 5; i++) useSpawn(Block)({ style: {}, width: 100, height: 16, out: rows });
                    })();
                    return createScene();
                });
                frame(store);
                // World (50, 20), the middle of the list, is (20, 100) on the screen.
                expect(wheel(canvas, 20, 100, 10).defaultPrevented).toBe(true);
                store.get('input').pointer.dispatch(store);
                frame(store);
                expect(box.ui!.scrollY).toBe(10);
            });
        });

        it('reads and writes overflow and followEnd in a scene document', () => {
            const doc = parseSceneDoc({
                format: SCENE_FORMAT, version: 1, name: 'Log', assets: [],
                root: { id: 'r', name: 'Log', transform: null, components: [{ type: 'ui', id: 'u', overflow: 'scroll', followEnd: true, height: 40 }], children: [] },
            }, '/scenes/log.scene');
            expect(doc.root.components[0]).toMatchObject({ overflow: 'scroll', followEnd: true });
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const root = startTestScene(store, 'Log', sceneFromDoc(doc));
            expect(serializeScene(root).root.components.find((c) => c.type === 'ui')).toMatchObject({ overflow: 'scroll', followEnd: true });
        });
    });
});
