import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createText } from '../src/gameobjects/text';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { watchReports } from '../src/events/reports';
import { clearGameStores, createGameStore } from '../src/game_store';
import { useButton, useProgress, useSelector, useSlider, useUi, useUiBind } from '../src/ui';
import { uiControlOf, uiControlPartsOf, uiSelectorIndex } from '../src/ui/controls/controls';
import { attachUiBind } from '../src/ui/bind/ui_bind';
import { destroy } from '../src/destroy';
import { rootOf } from '../src/box/root_of';
import { previewMotion, endMotionPreview } from '../src/motion/preview_motion';
import { MOTION_FORMAT, MOTION_VERSION } from '../src/motion';
import type { TMotionDoc } from '../src/motion';
import { parseProgressOptions, parseSelectorOptions, parseSliderOptions } from '../src/ui/controls/parse_controls';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TBox } from '../src/box';
import type { TShapePolygon, TShapeRect } from '../src/gameobjects/shapes/types/t_shapes';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TButtonHandle, TProgressHandle, TSelectorHandle, TSliderHandle } from '../src/ui';

(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

afterEach(() => {
    clearGameStores();
});

/** A screen with whatever `body` makes in a column, run a frame at a time with keys and a pointer. */
const game = (body: () => void) => {
    const canvas = createFakeCanvas(320, 180);
    const { store } = createTestGame({}, canvas);
    startTestScene(store, 'Menu', () => {
        useSpawn(() => {
            useScreenSpace();
            useUi({ padding: 10, gap: 4 });
            body();
        }, 'Root')();
        return createScene();
    });
    const ctx = createFrameContext();
    let now = 0;
    const frame = (): void => {
        const prev = now;
        now += 1000 / 60;
        tick(store, ctx, now, prev);
    };
    const key = (name: string, type: 'keydown' | 'keyup' = 'keydown'): void => {
        globalThis.dispatchEvent(Object.assign(new Event(type), { key: name }));
    };
    const tap = (name: string): void => {
        key(name);
        frame();
        key(name, 'keyup');
        frame();
    };
    const point = (type: string, x: number, y: number): void => {
        canvas.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse' }));
    };
    frame();
    return { store, frame, tap, point };
};

const piecesOf = (box: TBox): TShapeRect[] => uiControlPartsOf(box).flatMap((shapes) => shapes.shapes as TShapeRect[]);

describe('ui controls', () => {
    it('fills a progress bar as much as its value is of its max, inside its padding, any way', () => {
        let bar!: TProgressHandle;
        const { frame } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10, padding: 1, fill: '#ff0000' });
                bar = useProgress({ value: 25, max: 100 });
            })();
        });
        expect(bar.ratio).toBe(0.25);
        expect(piecesOf(bar.box)[0]).toMatchObject({ x: 1, y: 1, width: 24.5, height: 8, visible: true, fill: { r: 1, g: 0, b: 0, a: 1 } });
        bar.options.direction = 'rtl';
        frame();
        expect(piecesOf(bar.box)[0]).toMatchObject({ x: 74.5, width: 24.5 });
        bar.options.direction = 'up';
        bar.options.value = 50;
        frame();
        expect(piecesOf(bar.box)[0]).toMatchObject({ x: 1, y: 5, width: 98, height: 4 });
        bar.options.value = 0;
        frame();
        expect(piecesOf(bar.box)[0]!.visible).toBe(false);
    });

    it('fills a round bar as a slice or a ring of the circle that fits, either way round', () => {
        let bar!: TProgressHandle;
        const { frame } = game(() => {
            useSpawn(() => {
                useUi({ width: 30, height: 20, padding: 0, fill: '#00ff00' });
                bar = useProgress({ value: 1, max: 4, direction: 'clockwise' });
            })();
        });
        const slice = () => uiControlPartsOf(bar.box)[0]!.shapes[2] as TShapePolygon;
        // A quarter, clockwise from the top: the circle of radius 10 in the middle, to its middle.
        expect(piecesOf(bar.box)[0]!.visible).toBe(false);
        let points = slice().points;
        expect(slice().visible).toBe(true);
        expect(points[0]!.x).toBeCloseTo(15);
        expect(points[0]!.y).toBeCloseTo(0);
        expect(points.at(-2)!.x).toBeCloseTo(25);
        expect(points.at(-2)!.y).toBeCloseTo(10);
        expect(points.at(-1)).toEqual({ x: 15, y: 10 });
        // The other way round, from the left: a quarter up to the top, as a half gauge fills.
        bar.options.direction = 'counterclockwise';
        bar.options.startAngle = 90;
        frame();
        points = slice().points;
        expect(points[0]!.x).toBeCloseTo(25);
        expect(points.at(-2)!.x).toBeCloseTo(15);
        expect(points.at(-2)!.y).toBeCloseTo(0);
        // Half of a half gauge, a ring 3 thick: the half circle as large as fits, radius 15 in a room
        // 30 wide and 20 tall, its middle low in it; its inner edge going back.
        bar.options.direction = 'clockwise';
        bar.options.startAngle = -90;
        bar.options.sweep = 180;
        bar.options.value = 2;
        bar.options.thickness = 3;
        frame();
        points = slice().points;
        expect(points[0]!.x).toBeCloseTo(0);
        expect(points[0]!.y).toBeCloseTo(17.5);
        expect(points.at(-1)!.x).toBeCloseTo(3);
        expect(points.at(-1)!.y).toBeCloseTo(17.5);
        const top = points.find((p) => Math.abs(p.y - 2.5) < 1e-9)!;
        expect(top.x).toBeCloseTo(15);
        // Full, the whole circle; empty, nothing; and a straight bar again hides it.
        bar.options.sweep = 360;
        bar.options.value = 4;
        frame();
        expect(slice().visible).toBe(true);
        bar.options.value = 0;
        frame();
        expect(slice().visible).toBe(false);
        bar.options.value = 4;
        bar.options.direction = 'ltr';
        frame();
        expect(slice().visible).toBe(false);
        expect(piecesOf(bar.box)[0]!.visible).toBe(true);
        // A start of any size is an angle once round: drawn, and from the same place as 90.
        bar.options.direction = 'clockwise';
        bar.options.startAngle = 2 ** 60;
        bar.options.thickness = 0;
        frame();
        const far = slice().points[0]!;
        bar.options.startAngle = (2 ** 60) % 360;
        frame();
        expect(slice().points[0]!.x).toBeCloseTo(far.x);
        expect(slice().points[0]!.y).toBeCloseTo(far.y);
    });

    it('follows a store bound to its value and max', () => {
        const player = createGameStore({ key: 'player', state: { hp: 30, maxHp: 60 } });
        let bar!: TProgressHandle;
        const { frame } = game(() => {
            useSpawn(() => {
                useUi({ width: 60, height: 4 });
                bar = useProgress();
                useUiBind({ store: 'player', field: 'hp', to: 'value' });
                useUiBind({ store: 'player', field: 'maxHp', to: 'max' });
            })();
        });
        expect(bar.ratio).toBe(0.5);
        player.set((state) => { state.hp = 15; });
        frame();
        expect(bar.ratio).toBe(0.25);
    });

    it('moves a slider with left and right while it has the focus, and up and down still move the focus', () => {
        const settings = createGameStore({ key: 'settings', state: { volume: 0.5 } });
        let slider!: TSliderHandle;
        let below!: TButtonHandle;
        const heard: number[] = [];
        const { frame, tap } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                slider = useSlider({ min: 0, max: 1, step: 0.1 });
                useUiBind({ store: 'settings', field: 'volume', to: 'value' });
            }, 'Volume')();
            useSpawn(() => {
                useUi({ width: 20, height: 10 });
                below = useButton();
            }, 'Back')();
        });
        frame();
        expect(slider.value).toBe(0.5);
        slider.onChange((value) => heard.push(value));
        const reports: unknown[] = [];
        watchReports(slider.box, (name, payload) => { if (name === 'change') reports.push(payload); });
        // The first press shows the focus on the first button, the slider.
        tap('ArrowDown');
        tap('ArrowRight');
        expect(slider.value).toBeCloseTo(0.6);
        expect(settings.get().volume).toBeCloseTo(0.6);
        tap('ArrowLeft');
        tap('ArrowLeft');
        expect(slider.value).toBeCloseTo(0.4);
        expect(heard.length).toBe(3);
        expect(reports.length).toBe(3);
        expect(reports[0]).toEqual({ value: expect.closeTo(0.6) });
        // The field changed by the game moves it, and is not written back.
        settings.set((state) => { state.volume = 1; });
        frame();
        expect(slider.value).toBe(1);
        expect(heard.length).toBe(3);
        tap('ArrowDown');
        expect(below.focused).toBe(true);
        tap('ArrowRight');
        expect(slider.value).toBe(1);
    });

    it('drags a slider to where the pointer is along it', () => {
        let slider!: TSliderHandle;
        const { frame, point } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                slider = useSlider({ min: 0, max: 10, step: 1 });
            })();
        });
        // The slider is at 10, 10 on a screen as big as the page.
        point('pointerdown', 10 + 30, 15);
        frame();
        expect(slider.value).toBe(3);
        point('pointermove', 10 + 72, 15);
        frame();
        expect(slider.value).toBe(7);
        point('pointerup', 10 + 72, 15);
        frame();
        point('pointermove', 10 + 10, 15);
        frame();
        expect(slider.value).toBe(7);
    });

    it('moves a slider only for a press on it, and not while a binding disables it', () => {
        const settings = createGameStore({ key: 'settings', state: { locked: true } });
        let first!: TSliderHandle;
        let second!: TSliderHandle;
        const { frame, point } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                first = useSlider({ value: 0.5 });
            })();
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                second = useSlider({ value: 0.5 });
                useUiBind({ store: 'settings', field: 'locked', to: 'disabled' });
            })();
        });
        // Far from both: neither moves.
        point('pointerdown', 300, 150);
        frame();
        point('pointerup', 300, 150);
        frame();
        expect(first.value).toBe(0.5);
        expect(second.value).toBe(0.5);
        // On the first (at 10, 10): only it moves.
        point('pointerdown', 10 + 86, 15);
        frame();
        point('pointerup', 10 + 86, 15);
        frame();
        expect(first.value).toBe(0.9);
        expect(second.value).toBe(0.5);
        // On the second (at 10, 24), disabled by its binding: it stays, frame after frame.
        frame();
        point('pointerdown', 10 + 86, 29);
        frame();
        point('pointerup', 10 + 86, 29);
        frame();
        expect(second.value).toBe(0.5);
        settings.set((state) => { state.locked = false; });
        frame();
        point('pointerdown', 10 + 86, 29);
        frame();
        point('pointerup', 10 + 86, 29);
        frame();
        expect(second.value).toBe(0.9);
    });

    it('leaves its knob where it is when it is pressed on, and ends a drag when disabled', () => {
        let slider!: TSliderHandle;
        const { frame, point } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 20 });
                slider = useSlider({ value: 0 });
            })();
        });
        // Its knob, 20 wide, is in its first 20 pixels: its middle at 10.
        point('pointerdown', 10 + 10, 20);
        frame();
        expect(slider.value).toBe(0);
        slider.options.disabled = true;
        frame();
        slider.options.disabled = false;
        frame();
        point('pointermove', 10 + 55, 20);
        frame();
        expect(slider.value).toBe(0);
        point('pointerup', 10 + 55, 20);
        frame();
    });

    it('lets go of the pointer for a slider of a scene whose body failed', () => {
        const canvas = createFakeCanvas(320, 180);
        const { store } = createTestGame({}, canvas);
        const pointer = store.get('input').pointer;
        const on = spyOn(pointer, 'on');
        const offs: Array<ReturnType<typeof mock>> = [];
        // Every listening handed out is told to stop: none keeps the abandoned tree.
        on.mockImplementation((() => {
            const off = mock(() => {});
            offs.push(off);
            return off;
        }) as typeof pointer.on);
        try {
            expect(() => startTestScene(store, 'Broken', () => {
                useSpawn(() => {
                    useScreenSpace();
                    useUi({ width: 100, height: 10 });
                    useSlider();
                })();
                throw new Error('broken');
            })).toThrow('broken');
            expect(offs.length).toBeGreaterThan(0);
            for (const off of offs) expect(off).toHaveBeenCalled();
        } finally {
            on.mockRestore();
        }
    });

    it('keeps where its knob was taken while it drags, and steps from where it is shown', () => {
        let slider!: TSliderHandle;
        const { frame, point, tap } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 20 });
                slider = useSlider({ value: 0.5 });
            })();
        });
        // Its knob, 20 wide, from 40 to 60: taken 5 left of its middle, it stays.
        point('pointerdown', 10 + 45, 20);
        frame();
        expect(slider.value).toBe(0.5);
        // Moved 8 right: its middle 8 right, a tenth of its 80 of room.
        point('pointermove', 10 + 53, 20);
        frame();
        expect(slider.value).toBeCloseTo(0.6, 5);
        point('pointerup', 10 + 53, 20);
        frame();
        // A max lowered under its value: a step left goes from the max.
        slider.options.step = 0.1;
        slider.options.value = 0.8;
        slider.options.max = 0.5;
        tap('ArrowDown');
        tap('ArrowLeft');
        expect(slider.value).toBeCloseTo(0.4, 5);
    });

    it('lets go of what its fill and background hold on the card when its box goes', () => {
        let slider!: TSliderHandle;
        const { store, frame } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10, background: '#222222' });
                slider = useSlider({ value: 0.5 });
            })();
        });
        frame();
        const renderer = store.get('screen').renderer;
        const gone = spyOn(renderer, 'destroyBuffer');
        try {
            destroy(slider.box);
            frame();
            frame();
            // The background's corners and the fill and knob's.
            expect(gone.mock.calls.length).toBeGreaterThanOrEqual(2);
        } finally {
            gone.mockRestore();
        }
    });

    it('is moved by a motion on a number it was not given', () => {
        let bar!: TProgressHandle;
        const { store } = game(() => {
            useSpawn(() => {
                getActiveBox()!.id = 'hp';
                useUi({ width: 100, height: 10 });
                bar = useProgress();
            })();
        });
        const doc = {
            format: MOTION_FORMAT, version: MOTION_VERSION, kind: 'motion', name: 'fill', duration: 1, loop: false,
            tracks: [{ box: 'hp', component: uiControlOf(bar.box)!.id, path: 'value', keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }],
            events: [],
        } as unknown as TMotionDoc;
        expect(previewMotion(store, doc, 0.5).problems).toEqual([]);
        expect(bar.options.value).toBe(0.5);
        endMotionPreview(store);
        expect('value' in bar.options).toBe(false);
    });

    it('writes a control down as it is: its given button\'s disabled, its wrapped choice', () => {
        let slider!: TSliderHandle;
        let selector!: TSelectorHandle;
        game(() => {
            useSpawn(() => {
                getActiveBox()!.name = 'Volume';
                useUi({ width: 100, height: 10 });
                slider = useSlider({ disabled: true });
                useButton({ disabled: false });
            })();
            useSpawn(() => {
                getActiveBox()!.name = 'Level';
                useUi();
                createText({ text: '' });
                selector = useSelector({ choices: ['A', 'B', 'C'], index: -1 });
            })();
        });
        expect(selector.value).toBe('C');
        const written = serializeScene(rootOf(slider.box));
        const find = (node: typeof written.root, name: string): typeof written.root | undefined =>
            node.name === name ? node : node.children.map((child) => find(child, name)).find((found) => found !== undefined);
        const volume = find(written.root, 'Volume')!.components;
        expect(volume.find((component) => component.type === 'slider')).not.toMatchObject({ disabled: true });
        expect(volume.find((component) => component.type === 'button')).not.toMatchObject({ disabled: true });
        expect(find(written.root, 'Level')!.components.find((component) => component.type === 'selector')).toMatchObject({ index: 2 });
    });

    it('takes the number of a binding made again, even the same as the last', () => {
        createGameStore({ key: 'a', state: { value: 0.5 } });
        createGameStore({ key: 'b', state: { value: 0.5 } });
        let slider!: TSliderHandle;
        let stop!: () => void;
        const { store, frame } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                slider = useSlider();
                stop = useUiBind({ store: 'a', field: 'value', to: 'value' });
            })();
        });
        frame();
        expect(slider.value).toBe(0.5);
        stop();
        slider.value = 0.8;
        frame();
        attachUiBind(store, slider.box, { store: 'b', field: 'value', to: 'value' });
        frame();
        expect(slider.value).toBe(0.5);
    });

    it('goes from the choice it shows when its index is past its choices', () => {
        let selector!: TSelectorHandle;
        const { tap } = game(() => {
            useSpawn(() => {
                useUi();
                createText({ text: '' });
                selector = useSelector({ choices: ['A', 'B', 'C'], index: 5, wrap: false });
            })();
        });
        expect(selector.value).toBe('C');
        tap('ArrowDown');
        tap('ArrowLeft');
        expect(selector.value).toBe('B');
    });

    it('writes down a button given to a control as a button', () => {
        let slider!: TSliderHandle;
        game(() => {
            useSpawn(() => {
                getActiveBox()!.name = 'Volume';
                useUi({ width: 100, height: 10 });
                slider = useSlider();
                useButton({ disabled: true, focusRingSize: 3 });
            })();
        });
        const written = serializeScene(rootOf(slider.box));
        const find = (node: typeof written.root): typeof written.root | undefined =>
            node.name === 'Volume' ? node : node.children.map(find).find((found) => found !== undefined);
        expect(find(written.root)!.components).toContainEqual(expect.objectContaining({ type: 'button', disabled: true, focusRingSize: 3 }));
    });

    it('leaves a knob as wide as its slider where it is', () => {
        let slider!: TSliderHandle;
        const { frame, point } = game(() => {
            useSpawn(() => {
                useUi({ width: 10, height: 20 });
                slider = useSlider({ value: 0.8 });
            })();
        });
        point('pointerdown', 10 + 5, 20);
        frame();
        point('pointerup', 10 + 5, 20);
        frame();
        expect(slider.value).toBe(0.8);
    });

    it('writes a control down with its own button as the control', () => {
        let slider!: TSliderHandle;
        game(() => {
            useSpawn(() => {
                getActiveBox()!.name = 'Volume';
                useUi({ width: 100, height: 10 });
                slider = useSlider({ disabled: true });
            })();
        });
        const written = serializeScene(rootOf(slider.box));
        const find = (node: typeof written.root): typeof written.root | undefined =>
            node.name === 'Volume' ? node : node.children.map(find).find((found) => found !== undefined);
        const types = find(written.root)!.components.map((component) => component.type);
        expect(types).toContain('slider');
        expect(types).not.toContain('button');
    });

    it('writes down a control off by a binding since stopped as off, and one never off without it', () => {
        createGameStore({ key: 'lock', state: { on: true } });
        let slider!: TSliderHandle;
        let quiet!: TSliderHandle;
        let stop!: () => void;
        const { frame } = game(() => {
            useSpawn(() => {
                getActiveBox()!.name = 'Volume';
                useUi({ width: 100, height: 10 });
                slider = useSlider({ disabled: false });
                stop = useUiBind({ store: 'lock', field: 'on', to: 'disabled' });
            })();
            useSpawn(() => {
                getActiveBox()!.name = 'Quiet';
                useUi({ width: 100, height: 10 });
                quiet = useSlider();
            })();
        });
        frame();
        stop();
        frame();
        const written = serializeScene(rootOf(slider.box));
        const find = (node: typeof written.root, name: string): typeof written.root | undefined =>
            node.name === name ? node : node.children.map((child) => find(child, name)).find((found) => found !== undefined);
        const of = (name: string) => find(written.root, name)!.components.find((component) => component.type === 'slider') as Record<string, unknown>;
        expect(of('Volume').disabled).toBe(true);
        expect('disabled' in of('Quiet')).toBe(false);
        expect(quiet.options.disabled).toBeUndefined();
    });

    it('tells every listener of a change, and the report, when one of them throws', () => {
        let slider!: TSliderHandle;
        let selector!: TSelectorHandle;
        const { tap } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                slider = useSlider({ value: 0.5, step: 0.1 });
            })();
            useSpawn(() => {
                useUi({ width: 100, height: 10 });
                createText({ text: '' });
                selector = useSelector({ choices: ['A', 'B', 'C'] });
            })();
        });
        const heard: string[] = [];
        const reports: string[] = [];
        const error = spyOn(console, 'error').mockImplementation(() => {});
        try {
            for (const control of [slider, selector]) {
                (control.onChange as (listener: () => void) => void)(() => {
                    throw new Error('broken');
                });
                (control.onChange as (listener: () => void) => void)(() => heard.push(control === slider ? 'slider' : 'selector'));
                watchReports(control.box, (name) => { if (name === 'change') reports.push(control === slider ? 'slider' : 'selector'); });
            }
            tap('ArrowDown');
            tap('ArrowRight');
            tap('ArrowDown');
            tap('ArrowRight');
        } finally {
            error.mockRestore();
        }
        expect(slider.value).toBeCloseTo(0.6);
        expect(selector.index).toBe(1);
        expect(heard).toEqual(['slider', 'selector']);
        expect(reports).toEqual(['slider', 'selector']);
    });

    it('drags a turned slider along itself', () => {
        let slider!: TSliderHandle;
        const { frame, point } = game(() => {
            useSpawn(() => {
                useUi({ width: 100, height: 10, rotation: Math.PI });
                slider = useSlider({ min: 0, max: 10, step: 1 });
            })();
        });
        // Turned half round its middle (at 60, 15): its start is on the right, so 70 on the screen is 30
        // along it, past its knob.
        point('pointerdown', 10 + 70, 15);
        frame();
        point('pointerup', 10 + 70, 15);
        frame();
        expect(slider.value).toBe(3);
    });

    it('writes a selector\'s words again when its options change in code', () => {
        let selector!: TSelectorHandle;
        let words!: TText;
        const { frame } = game(() => {
            useSpawn(() => {
                useUi();
                words = createText({ text: '' });
                selector = useSelector({ choices: ['Easy', 'Hard'], arrows: false });
            })();
        });
        expect(words.text).toBe('Easy');
        selector.options.index = 1;
        frame();
        expect(words.text).toBe('Hard');
        selector.options.arrows = true;
        frame();
        expect(words.text).toBe('◀ Hard ▶');
        selector.options.choices = ['Calm', 'Wild'];
        frame();
        expect(words.text).toBe('◀ Wild ▶');
    });

    it('goes through a selector\'s choices with left, right and a press', () => {
        let selector!: TSelectorHandle;
        let words!: TText;
        const { tap } = game(() => {
            useSpawn(() => {
                useUi();
                words = createText({ text: '' });
                selector = useSelector({ choices: ['Easy', 'Normal', 'Hard'], index: 1 });
            })();
        });
        expect(words.text).toBe('◀ Normal ▶');
        tap('ArrowDown');
        tap('ArrowRight');
        expect(selector.value).toBe('Hard');
        tap('ArrowRight');
        expect(selector.index).toBe(0);
        tap('Enter');
        expect(words.text).toBe('◀ Normal ▶');
        selector.options.wrap = false;
        tap('ArrowLeft');
        tap('ArrowLeft');
        expect(selector.index).toBe(0);
    });

    it('writes a selector\'s choice on a text made after it, and keeps the words of a scene only shown', () => {
        let words!: TText;
        game(() => {
            useSpawn(() => {
                useUi();
                useSelector({ choices: ['Easy', 'Hard'] });
                words = createText({ text: 'placeholder' });
            })();
        });
        expect(words.text).toBe('◀ Easy ▶');
        // A scene laid out by a tool: its words are the document's, frame after frame.
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Menu', assets: [],
            root: {
                id: 'root', name: 'Menu', transform: null, components: [],
                children: [{
                    id: 'd', name: 'Difficulty', transform: null,
                    components: [{ type: 'ui', id: 'u' }, { type: 'text', id: 't', text: 'Authored label', font: 'nacatamalon:arcade' }, { type: 'selector', id: 's', choices: ['Easy', 'Hard'] }],
                    children: [],
                }],
            },
        }, 'scenes/menu.scene');
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const root = startTestScene(store, 'Menu', sceneFromDoc(doc, 'scenes/menu.scene', { scripts: 'attach' }));
        const ctx = createFrameContext();
        tick(store, ctx, 1000 / 60, 0);
        tick(store, ctx, 2000 / 60, 1000 / 60);
        const box = root.children.find((child) => child.name === 'Difficulty')!;
        expect((box.drawables.find((drawable) => drawable.type === 'text') as TText).text).toBe('Authored label');
    });

    it('reads and writes controls in a scene document', () => {
        expect(parseProgressOptions({ value: '3', max: 10, direction: 'up', other: 1 })).toEqual({ value: 3, max: 10, direction: 'up' });
        expect(parseProgressOptions({ direction: 'clockwise', startAngle: '-90', sweep: 180, thickness: 'thick' }))
            .toEqual({ direction: 'clockwise', startAngle: -90, sweep: 180 });
        expect(parseSliderOptions({ min: 0, max: 1, step: -1, direction: 'sideways' })).toEqual({ min: 0, max: 1, step: 0 });
        expect(parseSelectorOptions({ choices: 'Easy, Normal ,Hard', index: 1.4, arrows: false })).toEqual({ choices: ['Easy', 'Normal', 'Hard'], index: 1, arrows: false });
        // A list is kept as it is, an empty choice too: the index written with it still points at the same one.
        expect(parseSelectorOptions({ choices: ['Off', '', 'On'], index: 2 })).toEqual({ choices: ['Off', '', 'On'], index: 2 });
        // Counted from the end, as at run time.
        const fromEnd = parseSelectorOptions({ choices: ['Easy', 'Normal', 'Hard'], index: -1 });
        expect(fromEnd.index).toBe(-1);
        expect(uiSelectorIndex(fromEnd)).toBe(2);
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Menu', assets: [],
            root: {
                id: 'root', name: 'Menu', transform: null, components: [],
                children: [{
                    id: 'v', name: 'Volume', transform: null,
                    components: [{ type: 'ui', id: 'u' }, { type: 'slider', id: 's', max: 10, step: 1 }, { type: 'progress', id: 'p' }],
                    children: [],
                }],
            },
        }, 'scenes/menu.scene');
        expect(doc.root.children[0]!.components).toEqual([{ type: 'ui', id: 'u' }, { type: 'slider', id: 's', max: 10, step: 1 }]);
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const root = startTestScene(store, 'Menu', () => {
            sceneFromDoc(doc, 'scenes/menu.scene')();
            return createScene();
        });
        const written = serializeScene(root);
        const find = (node: typeof written.root): typeof written.root | undefined =>
            node.name === 'Volume' ? node : node.children.map(find).find((found) => found !== undefined);
        expect(find(written.root)!.components).toContainEqual({ type: 'slider', id: 's', max: 10, step: 1 });
    });
});
