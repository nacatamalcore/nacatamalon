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
import { spriteUvWindow } from '../src/render/shared/sprite_uv';
import { getSafeInsets } from '../src/ui';
import { forgetSafeInsets, measureSafeInsets } from '../src/DOM/safe_insets';
import { uiNoticesOf } from '../src/ui/ui_notices';
import { uiStyleStampOf } from '../src/ui/theme/style_ui';
import { createUiTheme } from '../src/ui';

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

        it('scrolls to where an absolute child reaches, not past it by the padding', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    box = getActiveBox()!;
                    useUi({ width: 100, height: 100, padding: 10, overflow: 'scroll' });
                    useSpawn(Block)({ style: { position: 'absolute', right: 0, bottom: 0 }, width: 10, height: 10, out: [] });
                })();
                return createScene();
            });
            frame(store);
            expect([box.ui!.contentWidth, box.ui!.contentHeight]).toEqual([100, 100]);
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

    describe('fit', () => {
        /** A box of a size (or its own), holding one picture of a size. */
        const fitted = (style: TUiStyle, width: number, height: number, anchor?: { x: number; y: number }) => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            let picture!: TSprite;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    box = getActiveBox()!;
                    useScreenSpace();
                    useUi(style);
                    picture = createSprite({ width, height, anchor });
                })();
                return createScene();
            });
            frame(store);
            return { store, box, picture };
        };

        it('stretches a picture to the room inside the padding with fill', () => {
            const { picture } = fitted({ width: 100, height: 50, padding: 5, fit: 'fill' }, 20, 20);
            expect(picture).toMatchObject({ width: 90, height: 40 });
            expect(picture.fitCrop).toBeUndefined();
            // In the middle of that room, by its anchor.
            expect(drawnAt(picture)).toMatchObject({ x: 50, y: 25 });
        });

        it('grows or shrinks a picture keeping its shape with contain, by whole steps when asked', () => {
            expect(fitted({ width: 100, height: 50, fit: 'contain' }, 20, 10).picture).toMatchObject({ width: 100, height: 50 });
            expect(fitted({ width: 100, height: 50, fit: 'contain' }, 20, 20).picture).toMatchObject({ width: 50, height: 50 });
            // 3.125 times is three times; 0.42 is a third.
            expect(fitted({ width: 100, height: 50, fit: 'contain', fitScale: 'whole' }, 16, 16).picture).toMatchObject({ width: 48, height: 48 });
            expect(fitted({ width: 100, height: 50, fit: 'contain', fitScale: 'whole' }, 120, 120).picture).toMatchObject({ width: 40, height: 40 });
            // Exactly twice stays twice, a hair under or not.
            expect(fitted({ width: 30, height: 30, fit: 'contain', fitScale: 'whole' }, 10, 10).picture).toMatchObject({ width: 30, height: 30 });
        });

        it('fills the room with cover, keeping the part its anchor holds', () => {
            const middle = fitted({ width: 100, height: 50, fit: 'cover' }, 20, 20).picture;
            expect(middle).toMatchObject({ width: 100, height: 50 });
            expect(middle.fitCrop).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 });
            const top = fitted({ width: 100, height: 50, fit: 'cover' }, 20, 20, { x: 0, y: 0 }).picture;
            expect(top.fitCrop).toEqual({ x: 0, y: 0, width: 1, height: 0.5 });
            expect(drawnAt(top)).toMatchObject({ x: 0, y: 0 });
            // Whole steps: 6.25 times is seven, 112 by 112, of which 100 by 50 are shown.
            const whole = fitted({ width: 100, height: 50, fit: 'cover', fitScale: 'whole' }, 16, 16).picture;
            expect(whole).toMatchObject({ width: 100, height: 50 });
            expect(whole.fitCrop!.width).toBeCloseTo(100 / 112);
            expect(whole.fitCrop!.height).toBeCloseTo(50 / 112);
            // A picture already its room's shape is not cut.
            expect(fitted({ width: 100, height: 50, fit: 'cover' }, 20, 10).picture.fitCrop).toBeUndefined();
        });

        it('keeps the same side of a mirrored picture when it cuts it', () => {
            const { store, picture } = fitted({ width: 100, height: 50, fit: 'cover' }, 20, 20, { x: 0, y: 0 });
            picture.flipY = true;
            frame(store);
            expect(picture.fitCrop).toEqual({ x: 0, y: 0.5, width: 1, height: 0.5 });
        });

        it('lays out by the picture as its author made it, and puts it back under none', () => {
            const { store, box, picture } = fitted({ padding: 2, fit: 'fill' }, 20, 10);
            expect(getUiRect(box)).toMatchObject({ width: 24, height: 14 });
            frame(store);
            frame(store);
            expect(getUiRect(box)).toMatchObject({ width: 24, height: 14 });
            // A size given by its author is its own again.
            picture.width = 30;
            frame(store);
            expect(getUiRect(box)).toMatchObject({ width: 34, height: 14 });
            expect(picture).toMatchObject({ width: 30, height: 10 });

            box.ui!.style = { ...box.ui!.style, width: 50, fit: 'contain' };
            frame(store);
            expect(picture).toMatchObject({ width: 30, height: 10 });
            box.ui!.style = { ...box.ui!.style, height: 40 };
            frame(store);
            expect(picture).toMatchObject({ width: 46, height: 46 / 3 });
            // Set back to the size it had by its author: its own reads the same, and it is fitted again.
            picture.width = 30;
            frame(store);
            expect(picture).toMatchObject({ width: 46, height: 46 / 3 });
            box.ui!.style = { ...box.ui!.style, fit: 'none' };
            frame(store);
            expect(picture).toMatchObject({ width: 30, height: 10 });
        });

        it('saves the size its author gave the picture, and reads fit from a document', () => {
            const doc = parseSceneDoc({
                format: SCENE_FORMAT, version: 1, name: 'Card', assets: [],
                root: {
                    id: 'r', name: 'Card', transform: null, children: [],
                    components: [
                        { type: 'ui', id: 'u', width: 64, height: 64, fit: 'cover', fitScale: 'whole' },
                        { type: 'sprite', id: 's', width: 16, height: 8 },
                    ],
                },
            }, '/scenes/card.scene');
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const root = startTestScene(store, 'Card', sceneFromDoc(doc));
            frame(store);
            expect((root.drawables[0] as TSprite)).toMatchObject({ width: 64, height: 64 });
            const saved = serializeScene(root).root.components;
            expect(saved.find((c) => c.type === 'ui')).toMatchObject({ fit: 'cover', fitScale: 'whole' });
            expect(saved.find((c) => c.type === 'sprite')).toMatchObject({ width: 16, height: 8 });
        });

        it('shows only the part cut, inside the frame of a sheet and mirrored', () => {
            const sprite = { uvOffset: { x: 0.5, y: 0 }, uvScale: { x: 0.5, y: 1 }, fitCrop: { x: 0.25, y: 0, width: 0.5, height: 1 } } as TSprite;
            expect(spriteUvWindow(sprite)).toEqual({ offsetX: 0.625, offsetY: 0, scaleX: 0.25, scaleY: 1 });
            expect(spriteUvWindow({ ...sprite, flipX: true } as TSprite)).toEqual({ offsetX: 0.875, offsetY: 0, scaleX: -0.25, scaleY: 1 });
        });
    });

    describe('safe area', () => {
        /** A canvas shown at a place of a page whose device covers it by these insets, in CSS pixels. */
        const pageCanvas = (rect: { left: number; top: number; width: number; height: number }, insets: [number, number, number, number]) => {
            const view = {
                innerWidth: 400,
                innerHeight: 800,
                document: {
                    body: { appendChild: () => {} },
                    createElement: () => ({ style: {}, setAttribute: () => {}, parentElement: {} }),
                },
                getComputedStyle: () => ({
                    paddingTop: `${insets[0]}px`, paddingRight: `${insets[1]}px`, paddingBottom: `${insets[2]}px`, paddingLeft: `${insets[3]}px`,
                }),
            };
            (view.document as unknown as { defaultView: unknown }).defaultView = view;
            return {
                view,
                canvas: {
                    width: rect.width / 2, height: rect.height / 2, ownerDocument: view.document,
                    getBoundingClientRect: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }),
                } as unknown as HTMLCanvasElement,
            };
        };

        it('measures where the device covers the game, in its pixels, only where it is shown', () => {
            // Shown at half: 20 CSS pixels of the notch under it are 10 of the game's.
            const under = pageCanvas({ left: 0, top: 20, width: 400, height: 760 }, [40, 0, 30, 0]);
            expect(measureSafeInsets(under.canvas)).toEqual({ top: 10, right: 0, bottom: 5, left: 0 });
            // Letterboxed clear of it: covered nowhere, nothing counted twice.
            const clearRect = { left: 0, top: 50, width: 400, height: 700 };
            const clear = pageCanvas(clearRect, [40, 0, 30, 0]);
            expect(measureSafeInsets(clear.canvas)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
            // Scrolled up under the notch, the page the same size: covered there.
            clearRect.top = 0;
            expect(measureSafeInsets(clear.canvas)).toEqual({ top: 20, right: 0, bottom: 0, left: 0 });
            // Rounded up to whole pixels of the game, and measured again once the page turns.
            const side = pageCanvas({ left: 0, top: 0, width: 400, height: 800 }, [0, 0, 0, 0]);
            expect(measureSafeInsets(side.canvas)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
            side.view.getComputedStyle = () => ({ paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '33px' });
            expect(measureSafeInsets(side.canvas).left).toBe(0);
            side.view.innerWidth = 800;
            expect(measureSafeInsets(side.canvas).left).toBe(17);
            forgetSafeInsets(side.canvas);
        });

        it('keeps a root clear of where a tool says the device covers it, and tells a script', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const blocks: TSprite[] = [];
            let hud!: TBox;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useScreenSpace();
                    hud = getActiveBox()!;
                    useUi({ width: '100%', height: '100%', padding: 4, safeArea: true, justifyContent: 'end', alignItems: 'end' });
                    useSpawn(Block)({ style: {}, width: 10, height: 10, out: blocks });
                })();
                return createScene();
            });
            frame(store);
            expect(drawnAt(blocks[0])).toMatchObject({ x: 306, y: 166 });
            expect(getSafeInsets(hud)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });

            store.setState('viewport', { safeInsets: { top: 0, right: 12, bottom: 6, left: 12 } });
            frame(store);
            expect(drawnAt(blocks[0])).toMatchObject({ x: 294, y: 160 });
            expect(getUiRect(hud)).toEqual({ x: 0, y: 0, width: 320, height: 180 });
            expect(getSafeInsets(hud)).toEqual({ top: 0, right: 12, bottom: 6, left: 12 });

            // Without safeArea it is the author's padding alone.
            hud.ui!.style = { ...hud.ui!.style, safeArea: false };
            frame(store);
            expect(drawnAt(blocks[0])).toMatchObject({ x: 306, y: 166 });
        });

        it('covers nowhere while a tool shows the game in a view of its own, unless it says where', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let box!: TBox;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    box = getActiveBox()!;
                    useUi();
                })();
                return createScene();
            });
            store.setState('viewport', { screenSize2d: { width: 320, height: 180 } });
            expect(getSafeInsets(box)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
        });
    });

    describe('notices', () => {
        it('notices what spills past a box, a size of nothing, and fields that do nothing where they are', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            const blocks: TSprite[] = [];
            let row!: TBox;
            let empty!: TBox;
            let inner!: TBox;
            let list!: TBox;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useUi({ gap: 2 });
                    useSpawn(() => {
                        row = getActiveBox()!;
                        useUi({ direction: 'row', width: 30, top: 4, alignContent: 'center', aspectRatio: 2, height: 10 });
                        useSpawn(Block)({ style: { shrink: 0 }, width: 20, height: 8, out: blocks });
                        useSpawn(Block)({ style: { shrink: 0 }, width: 20, height: 8, out: blocks });
                    })();
                    useSpawn(() => {
                        empty = getActiveBox()!;
                        useUi({ width: 0, height: 10, fit: 'cover' });
                        useSpawn(Block)({ style: {}, width: 4, height: 4, out: blocks });
                    })();
                    useSpawn(() => {
                        inner = getActiveBox()!;
                        useUi({ safeArea: true, fitScale: 'whole' });
                    })();
                    useSpawn(() => {
                        list = getActiveBox()!;
                        useUi({ height: 10, overflow: 'scroll' });
                        useSpawn(Block)({ style: {}, width: 4, height: 40, out: blocks });
                    })();
                })();
                return createScene();
            });
            frame(store);
            const rowSays = uiNoticesOf(row);
            expect(rowSays.some((line) => line.startsWith('What is in it reaches past its edges (40 × 10 in 30 × 10)'))).toBe(true);
            expect(rowSays.some((line) => line.includes('top place only a box whose position is absolute'))).toBe(true);
            expect(rowSays.some((line) => line.includes('alignContent'))).toBe(true);
            expect(rowSays.some((line) => line.includes('aspectRatio is not used'))).toBe(true);
            const emptySays = uiNoticesOf(empty);
            expect(emptySays.some((line) => line.startsWith('It was laid out 0 × 10'))).toBe(true);
            expect(emptySays.some((line) => line.startsWith('Its fit (cover) sizes its sprite, and it has none'))).toBe(true);
            const innerSays = uiNoticesOf(inner);
            expect(innerSays.some((line) => line.includes('inside another UI'))).toBe(true);
            expect(innerSays.some((line) => line.includes('fitScale counts only'))).toBe(true);
            // Holding more than it shows is what a list that scrolls is for.
            expect(uiNoticesOf(list)).toEqual([]);
            // Nothing to say of a box with no UI, or one laid out as meant.
            expect(uiNoticesOf(row.parent!.parent!)).toEqual([]);
            expect(uiNoticesOf(row.parent!)).toEqual([]);
        });

        it('notices its own picture spilling past it or moved off it, and not one fitted to it', () => {
            const { store } = createTestGame({}, createFakeCanvas(320, 180));
            let small!: TBox;
            let fitted!: TBox;
            let moved!: TBox;
            startTestScene(store, 'Level', () => {
                useSpawn(() => {
                    useUi({});
                    useSpawn(() => {
                        small = getActiveBox()!;
                        useUi({ width: 10, height: 10 });
                        createSprite({ width: 40, height: 40 });
                    })();
                    useSpawn(() => {
                        fitted = getActiveBox()!;
                        useUi({ width: 10, height: 10, fit: 'contain' });
                        createSprite({ width: 40, height: 40 });
                    })();
                    useSpawn(() => {
                        moved = getActiveBox()!;
                        useUi({ width: 10, height: 10 });
                        createSprite({ width: 5, height: 5, transform: { x: 100 } });
                    })();
                })();
                return createScene();
            });
            frame(store);
            expect(uiNoticesOf(small).some((line) => line.startsWith('What is in it reaches past its edges (40 × 40 in 10 × 10)'))).toBe(true);
            expect(uiNoticesOf(fitted)).toEqual([]);
            // Moved off it by its own offset: drawn past its edge.
            expect(uiNoticesOf(moved).some((line) => line.startsWith('What is in it reaches past its edges'))).toBe(true);
        });
    });
});

describe('what a still UI looks over each frame', () => {
    const one = (style: TUiStyle, theme = false) => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                box = getActiveBox()!;
                useUi(theme ? { ...style, theme: createUiTheme({ styles: { image: { padding: 3, gap: 2 } } }) } : style);
                createSprite({ width: 10, height: 10 });
            })();
            return createScene();
        });
        frame(store);
        return { store, box, rect: () => { frame(store); return getUiRect(box)!; } };
    };

    it('is laid out again for a key written, added, taken away or put back, and not for how it looks', () => {
        const { box, rect } = one({ width: 50 });
        const style = box.ui!.style as Record<string, unknown>;
        const stamp = uiStyleStampOf(box);
        style.opacity = 0.5;
        style.offsetX = 4;
        expect(rect().width).toBe(50);
        expect(uiStyleStampOf(box)).toBe(stamp!);
        style.width = 60;
        expect(rect().width).toBe(60);
        delete style.width;
        expect(rect().width).toBe(10);
        // The last of its keys: the ones before it are as they were.
        style.width = 70;
        expect(rect().width).toBe(70);
        delete style.width;
        expect(rect().width).toBe(10);
        style.minWidth = 30;
        expect(rect().width).toBe(30);
        style.minWidth = undefined;
        expect(rect().width).toBe(10);
        style.padding = [1, 2, 3, 4];
        expect(rect().width).toBe(16);
        // Changed in place: the same list, with another number in it.
        (style.padding as number[])[1] = 10;
        expect(rect().width).toBe(24);
    });

    it('follows its own style over its theme\'s, and back to it', () => {
        const { box, rect } = one({}, true);
        const style = box.ui!.style as Record<string, unknown>;
        expect(rect().width).toBe(16);
        style.padding = 1;
        expect(rect().width).toBe(12);
        style.padding = undefined;
        expect(rect().width).toBe(16);
        delete style.padding;
        expect(rect().width).toBe(16);
    });

    it('follows a style made by a class, whose keys are not its own', () => {
        class Wide { #wide = 40; get width(): number { return this.#wide; } widen(to: number): void { this.#wide = to; } }
        const style = new Wide();
        const { rect } = one(style as unknown as TUiStyle);
        expect(rect().width).toBe(40);
        style.widen(70);
        expect(rect().width).toBe(70);
    });

    it('follows a key its style does not list', () => {
        const style = Object.defineProperty({}, 'width', { value: 40, writable: true }) as TUiStyle;
        const { rect } = one(style);
        expect(rect().width).toBe(40);
        style.width = 70;
        expect(rect().width).toBe(70);
    });

    it('follows a whole style put in place of the one it had', () => {
        const { box, rect } = one({});
        expect(rect().width).toBe(10);
        const ui = box.ui as { style: TUiStyle };
        ui.style = Object.defineProperty({}, 'width', { value: 70, writable: true }) as TUiStyle;
        expect(rect().width).toBe(70);
        ui.style.width = 80;
        expect(rect().width).toBe(80);
    });

    it('draws a background that putting it on pixels brings in', () => {
        const { store } = createTestGame({ pixelSnap: 'game' }, createFakeCanvas(320, 180));
        startTestScene(store, 'Level', () => {
            useCamera2d().zoom = 10;
            useSpawn(() => {
                useTransform({ x: -10.4, y: 2, rotation: 0, scaleX: 1.02, scaleY: 1 });
                useUi({ width: 10, height: 10, background: '#ff0000' });
            })();
            return createScene();
        });
        const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
        fillFrameContext(store, ctx, 0);
        fillFrameContext(store, ctx, 0);
        expect(ctx.passes[0].drawables).toHaveLength(1);
    });

    it('draws the background of a row when it is scrolled to, and not before', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let list!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                list = getActiveBox()!;
                useUi({ width: 100, height: 40, overflow: 'scroll', scrollAxis: 'y', scrollbar: 'none' });
                for (let i = 0; i < 8; i++) useSpawn(() => { useUi({ height: 20, shrink: 0, background: '#ff0000' }); })();
            })();
            return createScene();
        });
        const drawn = (): number => {
            const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
            fillFrameContext(store, ctx, 0);
            return (ctx.passes[0].drawables ?? []).length;
        };
        drawn();
        // Two whole ones, and the one that touches the edge within the margin.
        expect(drawn()).toBe(3);
        (list.ui as { scrollY: number }).scrollY = 50;
        expect(drawn()).toBe(3);
        expect(list.children.map((row) => row.ui!.y)).toEqual([-50, -30, -10, 10, 30, 50, 70, 90]);
    });
});

describe('a UI moved into another and out again', () => {
    it('is laid out as it was before, not as big as it was inside', () => {
        const { store } = createTestGame();
        let panel!: TBox;
        let sign!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => { panel = getActiveBox()!; panel.screenSpace = true; useUi({ width: 60, height: 20 }); })();
            useSpawn(() => { sign = getActiveBox()!; sign.screenSpace = true; useUi({ width: '50%', height: 4 }); })();
            return createScene();
        });
        frame(store);
        const wide = sign.ui!.width;
        expect(wide).toBeGreaterThan(60);
        const level = sign.parent!;
        const move = (to: TBox): void => {
            const from = sign.parent!.children;
            from.splice(from.indexOf(sign), 1);
            to.children.push(sign);
            (sign as { parent: TBox | null }).parent = to;
        };
        move(panel);
        frame(store);
        expect(sign.ui!.width).toBe(30);
        move(level);
        frame(store);
        expect(sign.ui!.width).toBe(wide);
    });
});
