import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { getUiRect, scrollUiTo, useUi } from '../src/ui';
import { uiMovesOf } from '../src/ui/ui_flip';
import { createUiTheme, useUiTheme } from '../src/ui/theme/ui_theme';
import { destroy } from '../src/destroy/destroy';
import { parseUiStyle } from '../src/ui/parse_ui_style';
import { localPositionFrom, worldPlacementOf } from '../src/box';
import { ownerOfDrawable } from '../src/box/drawable_owner';
import { createTestGame, createFakeCanvas, startTestScene } from './helpers/test_game';
import type { TFrameContext, TRenderPass } from '../src/render/interface';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import type { TBox } from '../src/box';
import type { TUi, TUiStyle } from '../src/ui';

type TStore = ReturnType<typeof createTestGame>['store'];

const frame = (store: TStore): TRenderPass => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, 0);
    return ctx.passes[0];
};

/** What a sprite is drawn as this frame: itself, or the copy a tone draws in its place. */
const drawnOf = (pass: TRenderPass, sprite: TSprite): TSprite | undefined =>
    (pass.drawables ?? []).find((drawable) => drawable === sprite || (drawable.type === 'sprite' && drawable.width === sprite.width && drawable.height === sprite.height)) as TSprite | undefined;

/**
 * A row of three blocks 20×10 on the screen, the middle one given `style`, and a block inside the
 * middle one.
 */
const row = (style: TUiStyle) => {
    const { store } = createTestGame({}, createFakeCanvas(200, 100));
    const sprites: TSprite[] = [];
    const boxes: TBox[] = [];
    const uis: TUi[] = [];
    const Block = ({ own, width, inner }: { own: TUiStyle; width: number; inner?: boolean }) => {
        uis.push(useUi({ width, height: 10, ...own }));
        boxes.push(getActiveBox()!);
        sprites.push(createSprite({ width, height: 10, anchor: { x: 0, y: 0 } }));
        if (inner === true) {
            useSpawn(Block)({ own: {}, width: 4 });
        }
    };
    startTestScene(store, 'Level', () => {
        useSpawn(() => {
            useScreenSpace();
            useUi({ direction: 'row' });
            useSpawn(Block)({ own: {}, width: 20 });
            useSpawn(Block)({ own: style, width: 30, inner: true });
            useSpawn(Block)({ own: {}, width: 40 });
        })();
        return createScene();
    });
    return { store, sprites, boxes, uis };
};

describe('ui presentation', () => {
    it('grows a box about its middle without moving the others', () => {
        const { store, sprites, boxes } = row({ scale: 2 });
        frame(store);
        // The middle block: 30×10 at x 20, grown about (35, 5).
        expect(worldPlacementOf(boxes[1])).toMatchObject({ x: 5, y: -5, scaleX: 2, scaleY: 2 });
        expect(getUiRect(boxes[1])).toEqual({ x: 5, y: -5, width: 60, height: 20 });
        // Its neighbours stay where the layout put them.
        expect(sprites[0].worldTransform).toMatchObject({ x: 0, y: 0 });
        expect(sprites[3].worldTransform).toMatchObject({ x: 50, y: 0 });
        // What is inside it grows with it.
        expect(sprites[2].worldTransform).toMatchObject({ x: 5, y: -5, scaleX: 2 });
    });

    it('moves, turns and grows about its pivot, and changing it lays nothing out again', () => {
        const { store, boxes, uis } = row({});
        frame(store);
        const laidX = uis[2].x;
        uis[1].style.offsetX = 7;
        uis[1].style.offsetY = -3;
        frame(store);
        expect(worldPlacementOf(boxes[1])).toMatchObject({ x: 27, y: -3 });
        expect(uis[1].x).toBe(20);
        expect(uis[2].x).toBe(laidX);
        uis[1].style.offsetX = 0;
        uis[1].style.offsetY = 0;
        uis[1].style.pivot = { x: 0, y: 0 };
        uis[1].style.rotation = Math.PI / 2;
        frame(store);
        const turned = worldPlacementOf(boxes[1]);
        expect(turned.x).toBeCloseTo(20);
        expect(turned.y).toBeCloseTo(0);
        expect(turned.rotation).toBeCloseTo(Math.PI / 2);
    });

    it('takes a point in the world back to a placement through its presentation', () => {
        for (const style of [{ offsetX: 10 }, { offsetX: 4, offsetY: -3, scale: 2, rotation: 0.5 }] as TUiStyle[]) {
            const { store, boxes } = row(style);
            frame(store);
            const box = boxes[1]!;
            const world = worldPlacementOf(box);
            // Its own place now, read back from where it is in the world.
            const local = localPositionFrom(box, { x: world.x, y: world.y });
            expect(local.x).toBeCloseTo(box.transform?.x ?? 0, 6);
            expect(local.y).toBeCloseTo(box.transform?.y ?? 0, 6);
            // And put where it is asked to be.
            const there = localPositionFrom(box, { x: world.x + 7, y: world.y - 2 });
            box.transform = { x: there.x, y: there.y, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 };
            frame(store);
            expect(worldPlacementOf(box).x).toBeCloseTo(world.x + 7, 6);
            expect(worldPlacementOf(box).y).toBeCloseTo(world.y - 2, 6);
        }
    });

    it('multiplies the colour of a box and all in it, and keeps the drawings own tint', () => {
        const { store, sprites, uis } = row({ opacity: 0.5, tint: '#ff0000' });
        const pass = frame(store);
        const middle = drawnOf(pass, sprites[1])!;
        expect(middle).not.toBe(sprites[1]);
        expect(middle.tint).toEqual({ r: 1, g: 0, b: 0, a: 0.5 });
        expect(sprites[1].tint).toEqual({ r: 1, g: 1, b: 1, a: 1 });
        // Belongs where the drawing does.
        expect(ownerOfDrawable(middle)?.box).toBe(ownerOfDrawable(sprites[1])?.box);
        // The block inside it, with an opacity of its own on top.
        uis[2].style.opacity = 0.5;
        const again = frame(store);
        expect(drawnOf(again, sprites[2])!.tint.a).toBeCloseTo(0.25);
        // Its neighbours are drawn as they are.
        expect(drawnOf(again, sprites[0])).toBe(sprites[0]);
        // A tint changed in place on the drawing shows through.
        sprites[1].tint.g = 0.5;
        expect(drawnOf(frame(store), sprites[1])!.tint).toEqual({ r: 1, g: 0, b: 0, a: 0.5 });
        sprites[1].tint.r = 0.5;
        expect(drawnOf(frame(store), sprites[1])!.tint.r).toBe(0.5);
    });

    it('draws nothing under an opacity of none, and all of it again at one', () => {
        const { store, sprites, uis } = row({ opacity: 0 });
        const pass = frame(store);
        expect(drawnOf(pass, sprites[1])).toBeUndefined();
        expect(drawnOf(pass, sprites[2])).toBeUndefined();
        expect(drawnOf(pass, sprites[0])).toBe(sprites[0]);
        uis[1].style.opacity = 1;
        const shown = frame(store);
        expect(drawnOf(shown, sprites[1])).toBe(sprites[1]);
        expect(drawnOf(shown, sprites[2])).toBe(sprites[2]);
    });

    it('reads a presentation from a scene document', () => {
        expect(parseUiStyle({ offsetX: '4', offsetY: -2, scale: 1.5, rotation: 0.25, opacity: 2, tint: '#00ff00', pivot: '0 1' })).toEqual({
            offsetX: 4, offsetY: -2, scale: 1.5, rotation: 0.25, opacity: 1, tint: '#00ff00', pivot: { x: 0, y: 1 },
        });
        expect(parseUiStyle({ pivot: { x: 1, y: 0.5 } }).pivot).toEqual({ x: 1, y: 0.5 });
        expect(parseUiStyle({ pivot: 'middle', opacity: 'x' })).toEqual({});
    });
    it('goes to where a new layout puts it over its layoutTransition, from where it was seen', () => {
        const { store, boxes, uis } = row({ layoutTransition: 0.4 });
        const step = (delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
        step(0);
        expect(worldPlacementOf(boxes[1]).x).toBe(20);
        // The block before it grows: laid out at 40 at once, drawn where it was.
        uis[0].style.width = 40;
        step(0);
        expect(uis[1].x).toBe(40);
        expect(worldPlacementOf(boxes[1]).x).toBeCloseTo(20);
        // What is inside it goes with it, and the one after, with no transition, is there at once.
        expect(worldPlacementOf(boxes[2]).x).toBeCloseTo(20);
        expect(worldPlacementOf(boxes[3]).x).toBe(70);
        // Halfway in time, three quarters of the way along its curve (easeOutQuad).
        step(0.2);
        expect(worldPlacementOf(boxes[1]).x).toBeCloseTo(35);
        // Sent back halfway: from where it is seen, not from where it was laid.
        uis[0].style.width = 20;
        step(0);
        expect(uis[1].x).toBe(20);
        expect(worldPlacementOf(boxes[1]).x).toBeCloseTo(35);
        step(0.4);
        expect(worldPlacementOf(boxes[1]).x).toBe(20);
        // Without one it is there the moment it is laid out.
        uis[1].style.layoutTransition = 0;
        uis[0].style.width = 30;
        step(0.016);
        expect(worldPlacementOf(boxes[1]).x).toBe(30);
    });

    it('reads its layoutTransition and layoutEasing from a document', () => {
        expect(parseUiStyle({ layoutTransition: '0.3', layoutEasing: 'linear' })).toMatchObject({ layoutTransition: 0.3, layoutEasing: 'linear' });
        const odd = parseUiStyle({ layoutTransition: -1, layoutEasing: 'wobbly' });
        expect(odd.layoutTransition).toBe(0);
        expect(odd.layoutEasing).toBeUndefined();
    });
    it('goes from where it is seen inside a list that scrolls, and lets go when its transition is taken away or it goes', () => {
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        let list!: TBox;
        let spacer!: TUi;
        let item!: TBox;
        let itemUi!: TUi;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 50, height: 50, overflow: 'scroll' });
                list = getActiveBox()!;
                useSpawn(() => {
                    spacer = useUi({ width: 50, height: 100 });
                })();
                useSpawn(() => {
                    itemUi = useUi({ width: 50, height: 10, layoutTransition: 1, layoutEasing: 'linear' });
                    item = getActiveBox()!;
                })();
            })();
            return createScene();
        });
        const step = (delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
        step(0);
        expect(worldPlacementOf(item).y).toBe(100);
        // Scrolled: it is seen at once 50 higher, never on its way.
        scrollUiTo(list, { y: 50 });
        step(0);
        expect(worldPlacementOf(item).y).toBe(50);
        // The one before it grows by 10: it goes from where it is seen, 50, to 60.
        spacer.style.height = 110;
        step(0);
        expect(worldPlacementOf(item).y).toBeCloseTo(50);
        step(0.5);
        expect(worldPlacementOf(item).y).toBeCloseTo(55);
        expect(uiMovesOf(store)).toBe(1);
        // Its transition taken away on its way: there at once.
        itemUi.style.layoutTransition = 0;
        step(0.016);
        expect(worldPlacementOf(item).y).toBeCloseTo(60);
        expect(uiMovesOf(store)).toBe(0);
        // On its way when the whole UI goes: nothing is kept of it.
        itemUi.style.layoutTransition = 1;
        step(0);
        spacer.style.height = 120;
        step(0);
        expect(uiMovesOf(store)).toBe(1);
        // Gone with all of its UI, the game's last: let go all the same.
        destroy(list, { immediate: true });
        step(0);
        expect(uiMovesOf(store)).toBe(0);
    });
    it('goes over time from its next move once its transition is given, and as its theme says halfway', () => {
        // Given while it stands still: the next move goes from where it stood.
        {
            const { store, boxes, uis } = row({});
            const step = (delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
            step(0);
            uis[1].style.layoutTransition = 1;
            uis[1].style.layoutEasing = 'linear';
            step(0);
            uis[0].style.width = 40;
            step(0);
            expect(uis[1].x).toBe(40);
            expect(worldPlacementOf(boxes[1]).x).toBeCloseTo(20);
        }
        // Given by its theme, and taken away halfway by another theme: there at once.
        {
            const slow = createUiTheme({ styles: { mover: { layoutTransition: 1, layoutEasing: 'linear' } } });
            const still = createUiTheme({ styles: { mover: {} } });
            const quick = createUiTheme({ styles: { mover: { layoutTransition: 0.25, layoutEasing: 'linear' } } });
            const { store } = createTestGame({}, createFakeCanvas(200, 100));
            let first!: TUi;
            let item!: TBox;
            let theme!: ReturnType<typeof useUiTheme>;
            startTestScene(store, 'Level', () => {
                theme = useUiTheme();
                theme.set(slow);
                useSpawn(() => {
                    useScreenSpace();
                    useUi({ direction: 'row' });
                    useSpawn(() => {
                        first = useUi({ width: 20, height: 10 });
                    })();
                    useSpawn(() => {
                        useUi({ width: 20, height: 10, style: 'mover' });
                        item = getActiveBox()!;
                    })();
                })();
                return createScene();
            });
            const step = (delta: number) => fillFrameContext(store, { passes: [{}], time: 0, progress: 0, phase: 0 }, delta);
            step(0);
            first.style.width = 40;
            step(0);
            step(0.5);
            expect(worldPlacementOf(item).x).toBeCloseTo(30);
            // Made quicker halfway: past its end already, there at once.
            theme.set(quick);
            step(0.016);
            expect(worldPlacementOf(item).x).toBeCloseTo(40);
            // Taken away on the next move: there at once.
            first.style.width = 20;
            step(0);
            theme.set(still);
            step(0.016);
            expect(worldPlacementOf(item).x).toBeCloseTo(20);
        }
    });
});
