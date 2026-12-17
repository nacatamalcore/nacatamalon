import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { getUiRect, useUi } from '../src/ui';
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
});
