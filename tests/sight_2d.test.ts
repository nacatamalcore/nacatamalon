import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createText } from '../src/gameobjects/text/create_text';
import { createNineSlice } from '../src/gameobjects/nine_slice/create_nine_slice';
import { createMesh } from '../src/gameobjects/mesh/create_mesh';
import { createSpriteTexture } from '../src/gameobjects/sprite_texture/create_sprite_texture';
import { useCubeGeometry } from '../src/hooks/geometry/use_cube_geometry';
import { useCamera2d } from '../src/hooks/camera/use_camera_2d';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useTransform } from '../src/hooks/transform/use_transform';
import { useMask } from '../src/hooks/mask/use_mask';
import { useFilter } from '../src/hooks/filter/use_filter';
import { crt, outline } from '../src/post';
import { useUi } from '../src/ui';
import { createShapes } from '../src/gameobjects/shapes';
import { shapesReach } from '../src/gameobjects/shapes/shapes_reach';
import { traceShapes } from '../src/gameobjects/shapes/shapes_state';
import type { TShape, TShapes } from '../src/gameobjects/shapes/types/t_shapes';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { inSight } from '../src/game/loop/helper/collect_drawables';
import { textBlockSize } from '../src/gameobjects/text/expand_text';
import { sightOf } from '../src/render/shared/sight_2d';
import { createTestFont } from './helpers/test_font';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TFrameContext, TRenderPass } from '../src/render';
import type { TRuntimeStore } from '../src/store';
import type { TTexture } from '../src/loaders';

/**
 * A flat drawable wholly outside what its camera shows is left out of the frame: not sorted, not laid
 * out, not written for the card. The test canvas is 320 by 224.
 */

const at = (x: number, y: number, rotation = 0) => ({ x, y, rotation, scaleX: 1, scaleY: 1 });

const frame = (store: TRuntimeStore): TFrameContext => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx);
    return ctx;
};
const screenOf = (ctx: TFrameContext): TRenderPass => ctx.passes[ctx.passes.length - 1]!;

/** The widths of the sprites the screen draws, which is how each one is named here. */
const drawnWidths = (store: TRuntimeStore): number[] =>
    (screenOf(frame(store)).drawables ?? []).map((d) => (d.type === 'sprite' ? d.width ?? -1 : -1));

const scene = (body: () => void): TRuntimeStore => {
    const { store } = createTestGame();
    startTestScene(store, 'Level', () => {
        body();
        return createScene();
    });
    return store;
};

describe('what a 2D camera shows', () => {
    it('is the screen with no camera, one pixel more all round', () => {
        expect(sightOf(null, 320, 224)).toEqual({ minX: -1, minY: -1, maxX: 321, maxY: 225 });
    });

    it('is the world under the screen through a camera that moved and zoomed', () => {
        const camera = { transform: { x: 100, y: 40, rotation: 0 }, zoom: 2 };
        expect(sightOf(camera, 320, 224)).toEqual({ minX: 99.5, minY: 39.5, maxX: 260.5, maxY: 152.5 });
    });

    it('is the rectangle around it for a turned camera', () => {
        const sight = sightOf({ transform: { x: 0, y: 0, rotation: Math.PI / 2 }, zoom: 1 }, 320, 224);
        // A quarter turn: what spread across now spreads down, to the left of where the camera is.
        expect(sight.minX).toBeCloseTo(-225);
        expect(sight.maxX).toBeCloseTo(1);
        expect(sight.minY).toBeCloseTo(-1);
        expect(sight.maxY).toBeCloseTo(321);
    });
});

describe('a flat drawable outside what its camera shows', () => {
    it('is left out, and kept the moment a single pixel of it is in', () => {
        const store = scene(() => {
            createSprite({ width: 1, height: 10, transform: at(100, 100) });
            createSprite({ width: 2, height: 10, transform: at(-30, 100) });
            // 20 wide held by its middle at -9: its right edge is at 1, inside the pixel of margin.
            createSprite({ width: 20, height: 10, transform: at(-9, 100) });
            createSprite({ width: 4, height: 10, transform: at(400, 100) });
        });
        expect(drawnWidths(store)).toEqual([1, 20]);
    });

    it('is judged through its camera, as it moves', () => {
        let camera!: ReturnType<typeof useCamera2d>;
        const store = scene(() => {
            camera = useCamera2d();
            createSprite({ width: 1, height: 10, transform: at(100, 100) });
            createSprite({ width: 2, height: 10, transform: at(1000, 100) });
        });
        expect(drawnWidths(store)).toEqual([1]);
        camera.transform.x = 900;
        expect(drawnWidths(store)).toEqual([2]);
        // Zoomed out, it sees both.
        camera.transform.x = 0;
        camera.zoom = 0.25;
        expect(drawnWidths(store)).toEqual([1, 2]);
    });

    it('is placed as it is drawn: by its anchor, about its pivot, turned and grown', () => {
        const store = scene(() => {
            // A bar 200 long held by its left end, off the left edge: it reaches 50 into the screen.
            // The same bar turned half round reaches the other way, further out.
            createSprite({ width: 200, height: 4, anchor: { x: 0, y: 0.5 }, transform: at(-150, 100) });
            createSprite({ width: 201, height: 4, anchor: { x: 0, y: 0.5 }, transform: at(-150, 100, Math.PI) });
            // Grown five times, a small one off the edge reaches in.
            createSprite({ width: 10, height: 4, transform: { ...at(-20, 100), scaleX: 5, scaleY: 1 } });
            // Held by its middle, turned about its left end: a quarter turn swings it down off the bottom.
            createSprite({ width: 60, height: 4, pivot: { x: 0, y: 0.5 }, transform: at(100, 250, Math.PI / 2) });
        });
        expect(drawnWidths(store)).toEqual([200, 10]);
    });

    it('pinned to the screen, is judged by the screen however far the camera went', () => {
        const store = scene(() => {
            const camera = useCamera2d();
            camera.transform.x = 5000;
            useSpawn(function Hud() {
                useScreenSpace();
                createSprite({ width: 3, height: 3, transform: at(10, 10) });
                createSprite({ width: 5, height: 5, transform: at(-50, 10) });
            })();
        });
        expect(drawnWidths(store)).toEqual([3]);
    });

    it('far behind, is judged where its parallax draws it, not where it says it is', () => {
        const store = scene(() => {
            const camera = useCamera2d();
            camera.transform.x = 1000;
            // A far layer at a tenth of the camera: drawn 900 to the right of where it is.
            createSprite({ width: 7, height: 10, transform: at(200, 100), parallax: { x: 0.1, y: 0.1 } });
            createSprite({ width: 8, height: 10, transform: at(200, 100) });
        });
        expect(drawnWidths(store)).toEqual([7]);
    });

    it('as a text, is measured as it is laid out this frame, and as a panel by its size', () => {
        const font = createTestFont();
        const panel = { type: 'texture', key: 'panel', src: '/panel.png', width: 24, height: 24, status: 'ready', gpu: { resourceType: 'texture' } } as unknown as TTexture;
        let label!: ReturnType<typeof createText>;
        const store = scene(() => {
            label = createText({ text: 'A', font, transform: at(-40, 100) });
            createNineSlice({ texture: panel, slice: 8, width: 40, height: 20, transform: at(-30, 100) });
            createNineSlice({ texture: panel, slice: 8, width: 40, height: 20, transform: at(-15, 100) });
        });
        const kinds = () => (screenOf(frame(store)).drawables ?? []).length;
        // The far panel is out, the near one reaches in (nine pieces), the short text is out.
        expect(kinds()).toBe(9);
        // Longer this frame, it reaches in: its letters are drawn.
        label.text = 'AAAAAAAAAAAAAAAAAAAA';
        expect(kinds()).toBeGreaterThan(9);
    });

    it('as a text left out, still knows how big it is, for its hitbox and the pointer', () => {
        const font = createTestFont();
        let far!: ReturnType<typeof createText>;
        let near!: ReturnType<typeof createText>;
        const store = scene(() => {
            near = createText({ text: 'ABC', font, transform: at(10, 10) });
            far = createText({ text: 'ABC', font, transform: at(2000, 10) });
        });
        frame(store);
        expect(textBlockSize(far)).toEqual(textBlockSize(near));
        expect(textBlockSize(far).width).toBeGreaterThan(0);
        // Changed while out of sight: its size follows.
        far.text = 'ABCABC';
        frame(store);
        expect(textBlockSize(far).width).toBeGreaterThan(textBlockSize(near).width);
    });

    it('in a picture, is judged by the picture\'s own size', () => {
        let picture!: TTexture;
        const { store } = createTestGame();
        startTestScene(store, 'Level', () => {
            picture = createSpriteTexture({ width: 32, height: 32 }, () => {
                createSprite({ width: 1, height: 1, transform: at(16, 16) });
                createSprite({ width: 2, height: 2, transform: at(100, 16) });
            });
            return createScene();
        });
        const pass = frame(store).passes.find((p) => p.renderTarget === picture.gpu)!;
        expect((pass.drawables ?? []).map((d) => (d.type === 'sprite' ? d.width : -1))).toEqual([1]);
    });

    it('leaves alone what is not a sprite, a text or a panel', () => {
        const store = scene(() => {
            createMesh({ geometry: useCubeGeometry(), transform: { x: 5000 } });
        });
        expect((screenOf(frame(store)).drawables ?? []).map((d) => d.type)).toEqual(['mesh']);
    });

    it('is the same answer the frame gives, for a drawable asked on its own', () => {
        const sight = sightOf(null, 320, 224);
        const sprite = { type: 'sprite', width: 10, height: 10, transform: at(-20, 50), visible: true } as unknown as Parameters<typeof inSight>[0];
        expect(inSight(sprite, sight)).toBe(false);
        (sprite as { transform: { x: number } }).transform.x = 0;
        expect(inSight(sprite, sight)).toBe(true);
    });
});

describe('a flat drawable outside a mask\'s rectangle', () => {
    /** Sprites 1, 2, 3 wide in a box, at 10, 40 and 100 down, and what `mask` does to the box. */
    const masked = (mask: (box: ReturnType<ReturnType<typeof useSpawn>>) => void, rotation = 0): TRuntimeStore => scene(() => {
        mask(useSpawn(() => {
            useTransform(at(50, 0, rotation));
            [10, 40, 100].forEach((y, i) => createSprite({ width: i + 1, height: 10, transform: at(0, y) }));
        })());
    });
    const rect = { x: -20, y: 0, width: 40, height: 50 };

    it('is left out as one off the screen is, and kept when an edge is in', () => {
        expect(drawnWidths(masked((box) => useMask({ rect }).add(box)))).toEqual([1, 2]);
        // The second reaches from 35: one pixel in.
        expect(drawnWidths(masked((box) => useMask({ rect: { ...rect, height: 36 } }).add(box)))).toEqual([1, 2]);
    });

    it('is drawn while the mask is off, inverted, or a number in it is none', () => {
        expect(drawnWidths(masked((box) => useMask({ rect, enabled: false }).add(box)))).toEqual([1, 2, 3]);
        // The stencil's own writes are drawn too, 65536 wide and as big as the rectangle.
        expect(drawnWidths(masked((box) => useMask({ rect, invert: true }).add(box)))).toEqual(expect.arrayContaining([1, 2, 3]));
        expect(drawnWidths(masked((box) => useMask({ rect: { ...rect, height: NaN } }).add(box)))).toEqual(expect.arrayContaining([1, 2, 3]));
    });

    it('is judged by the rectangle as it is turned', () => {
        // An eighth of a turn: the rectangle round it reaches a little farther, never less.
        const widths = drawnWidths(masked((box) => useMask({ rect: { ...rect, x: -20, width: 400 } }).add(box), -Math.PI / 8));
        expect(widths).toEqual(expect.arrayContaining([1, 2]));
    });

    it('is kept under a filter, which paints its region whatever is seen in it', () => {
        const passes = (body: () => void): number => {
            const store = scene(() => {
                const box = useSpawn(body)();
                useFilter({ effects: [crt({ bezel: '#f00' })], rect: { x: 0, y: 0, width: 100, height: 100 } }).add(box);
            });
            return frame(store).passes.length;
        };
        const some = passes(() => { createSprite({ width: 4, height: 4, transform: at(50, 50) }); });
        expect(some).toBeGreaterThan(1);
        // A set of shapes off the screen, a UI's background off it, and a sprite its own mask hides.
        expect(passes(() => { createShapes({ shapes: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#f00' }], transform: at(500, 10) }); })).toBe(some);
        expect(passes(() => { useSpawn(() => { useTransform(at(500, 10)); useUi({ width: 10, height: 10, background: '#ff0000' }); })(); })).toBe(some);
        expect(passes(() => {
            const box = useSpawn(() => createSprite({ width: 4, height: 4, transform: at(50, 90) }))();
            useMask({ rect: { x: 0, y: 0, width: 100, height: 20 } }).add(box);
        })).toBe(some);
        // And under a mask above the filter: an outline reaches past its edge.
        const store = scene(() => {
            const outer = useSpawn(() => {
                const glowing = useSpawn(() => createSprite({ width: 7, height: 10, transform: at(50, 60) }))();
                useFilter({ effects: [outline()] }).add(glowing);
            })();
            useMask({ rect: { x: 0, y: 0, width: 100, height: 50 } }).add(outer);
        });
        expect(frame(store).passes.flatMap((pass) => (pass.drawables ?? []).map((d) => (d.type === 'sprite' ? d.width : -1)))).toContain(7);
    });

    it('is kept from far away while the edge, rounded to a pixel, may show it', () => {
        const store = scene(() => {
            useCamera2d().zoom = 0.05;
            const box = useSpawn(() => {
                createSprite({ width: 4, height: 100, transform: at(16.4, 100) });
                createSprite({ width: 5, height: 100, transform: at(80, 100) });
            })();
            useMask({ rect: { x: 0, y: 0, width: 12, height: 200 } }).add(box);
        });
        expect(drawnWidths(store)).toEqual([4]);
    });

    it('is still the shape of a mask, off the screen or not', () => {
        const store = scene(() => {
            const holder = useSpawn(() => createSprite({ width: 9, height: 9, transform: at(50, 200) }))();
            useMask({ rect }).add(holder);
            const seen = useSpawn(() => createSprite({ width: 5, height: 5, transform: at(50, 20) }))();
            useMask({ by: holder }).add(seen);
        });
        expect(drawnWidths(store)).toEqual(expect.arrayContaining([9, 5]));
    });
});

describe('a set of shapes outside what its camera shows', () => {
    it('is left out, unless how far it reaches is not known', () => {
        const store = scene(() => {
            createShapes({ shapes: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#fff' }], transform: at(10, 10) });
            createShapes({ shapes: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#fff' }], transform: at(-40, 10) });
            createShapes({ shapes: [{ type: 'polygon', points: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 0, y: 5 }], fill: '#fff' }], transform: at(-40, 10) });
        });
        expect(screenOf(frame(store)).drawables).toHaveLength(2);
    });

    it('reaches at least as far as its triangles', () => {
        const stroke = { width: 6, color: '#fff' } as const;
        const sets: TShape[][] = [
            [{ type: 'rect', x: 5, y: 5, width: 20, height: 10, fill: '#fff', radius: 4 }],
            [{ type: 'rect', x: 5, y: 5, width: -20, height: 10, stroke: { ...stroke, align: 'outside' } }],
            [{ type: 'circle', x: 5, y: 5, radius: 8, stroke: { ...stroke, align: 'outside' }, segments: 3 }],
            [{ type: 'circle', x: 5, y: 5, radius: 8, stroke, segments: 4 }, { type: 'rect', x: 40, y: 0, width: 4, height: 4, fill: '#fff' }],
            [{ type: 'ellipse', x: 5, y: 5, radiusX: 20, radiusY: 4, rotation: 0.7, fill: '#fff', stroke: { ...stroke, align: 'outside' }, segments: 3 }],
            [{ type: 'ellipse', x: 0, y: 0, radiusX: 30, radiusY: 10, stroke: { ...stroke, align: 'outside' }, segments: 4 }],
            [{ type: 'ellipse', x: 0, y: 0, radiusX: 4, radiusY: 400, rotation: 1.2, stroke: { ...stroke, width: 20, align: 'outside' }, segments: 4 }],
            [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, radius: 5, stroke: { ...stroke, align: 'outside' } }],
            [{ type: 'rect', x: 0, y: 0, width: 100, height: 100, fill: '#fff', stroke: { ...stroke, width: -40 } }],
            [{ type: 'ellipse', x: 5, y: 5, radiusX: 60, radiusY: 2, stroke: { ...stroke, align: 'outside' }, segments: 4 }],
        ];
        for (const shapes of sets) {
            const set = { type: 'shapes', shapes, transform: at(0, 0), tint: { r: 1, g: 1, b: 1, a: 1 } } as unknown as TShapes;
            const reach = { ...shapesReach(set)! };
            traceShapes(set, () => {}, (...corners) => {
                for (let i = 0; i < 6; i += 2) {
                    expect(corners[i]).toBeGreaterThanOrEqual(reach.x - 1e-6);
                    expect(corners[i]).toBeLessThanOrEqual(reach.x + reach.width + 1e-6);
                    expect(corners[i + 1]).toBeGreaterThanOrEqual(reach.y - 1e-6);
                    expect(corners[i + 1]).toBeLessThanOrEqual(reach.y + reach.height + 1e-6);
                }
            });
        }
    });
});
