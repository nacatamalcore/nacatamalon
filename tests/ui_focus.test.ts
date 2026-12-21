import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { useActions } from '../src/hooks/input/use_actions';
import { usePointer } from '../src/hooks/input/use_pointer';
import { useUpdate } from '../src/hooks';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createShapes } from '../src/gameobjects/shapes';
import { listen } from '../src/events/listen';
import { useDropZone } from '../src/hooks/input/use_drop_zone';
import { stopScene } from '../src/scene/stop_scene';
import { setScenePaused } from '../src/scene';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useCamera2d } from '../src/hooks/camera/use_camera_2d';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { watchReports } from '../src/events/reports';
import { useUi, useButton, useFocusScope, useUiFocus, focusUi, getUiRect } from '../src/ui';
import type { TUiFocusHandle } from '../src/ui';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TBox } from '../src/box';
import type { TButtonHandle, TButtonOptions, TFocusScopeHandle, TFocusScopeOptions, TUiStyle } from '../src/ui';
import type { TRuntimeStore } from '../src/store';
import type { TGameConfig } from '../src/game/types/t_game_config';
import { relinkIds } from '../src/scene/document/relink_ids';
import { destroy, flushDestroyed } from '../src/destroy';
import type { TBoxNode } from '../src/scene/document';

// The loop asks for the next frame: the test steps them itself.
(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

type TButtons = Record<string, TButtonHandle>;

/** A button of 40 by 10, named. */
const Button = ({ name, out, options = {} }: { name: string; out: TButtons; options?: TButtonOptions }) => {
    useUi();
    createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 } });
    out[name] = useButton(options);
};

/** A group of buttons, laid out by `style`. */
const Group = ({ names, out, style = {}, scope, scopes, options = {} }: {
    names: string[]; out: TButtons; style?: TUiStyle; scope?: TFocusScopeOptions; scopes?: Record<string, TFocusScopeHandle>; options?: Record<string, TButtonOptions>;
}) => {
    useUi({ gap: 2, ...style });
    if (scope !== undefined) scopes![getActiveBox()!.name] = useFocusScope(scope);
    for (const name of names) useSpawn(Button, name)({ name, out, options: options[name] });
};

const game = (body: (out: TButtons, scopes: Record<string, TFocusScopeHandle>) => void, config: Partial<TGameConfig> = {}, outside?: () => void) => {
    const canvas = createFakeCanvas(320, 180);
    const { store } = createTestGame(config, canvas);
    const out: TButtons = {};
    const scopes: Record<string, TFocusScopeHandle> = {};
    let root!: TBox;
    let ui!: TUiFocusHandle;
    startTestScene(store, 'Menu', () => {
        ui = useUiFocus();
        useSpawn(() => {
            useScreenSpace();
            root = getActiveBox()!;
            useUi({ padding: 10, gap: 6 });
            body(out, scopes);
        }, 'Root')();
        outside?.();
        return createScene();
    });
    const ctx = createFrameContext();
    let now = 0;
    const frame = (seconds = 1 / 60): void => {
        const prev = now;
        now += seconds * 1000;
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
    const point = (type: string, x: number, y: number, pointerType = 'mouse', button = 0): void => {
        canvas.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1, pointerId: 1, pointerType }));
    };
    const focused = (): string | null => Object.entries(out).find(([, handle]) => handle.focused)?.[0] ?? null;
    frame();
    return { store, canvas, out, scopes, ui: () => ui, root: () => root, frame, key, tap, point, focused };
};

const ringOf = (button: TButtonHandle): { visible: boolean } | null => {
    const holder = button.box.children.find((child) => child.name === 'FocusRing');
    if (holder === undefined) return null;
    const shapes = holder.drawables[0] as unknown as { shapes: Array<{ visible: boolean }> };
    return { visible: shapes.shapes.some((side) => side.visible) };
};

describe('ui focus', () => {
    it('has nothing focused until a key moves it, then goes from the first button down and up', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out }));
        expect(g.focused()).toBe(null);
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        expect(ringOf(g.out.A!)?.visible).toBe(true);
        g.tap('ArrowDown');
        expect(g.focused()).toBe('B');
        expect(ringOf(g.out.A!)?.visible).toBe(false);
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        // No wrap: it stays on the last.
        expect(g.focused()).toBe('C');
        g.tap('ArrowUp');
        expect(g.focused()).toBe('B');
    });

    it('goes down a grid into a last row left half empty, not past it, and back up', () => {
        const g = game((out) => {
            useSpawn(Group, 'Grid')({ names: ['A', 'B', 'C', 'D', 'E'], out, style: { columns: 3, width: 150 } });
            useSpawn(Group, 'Under')({ names: ['Close'], out, style: { width: 150, alignItems: 'end' } });
        });
        focusUi(g.out.C!.box);
        g.frame();
        g.tap('ArrowDown');
        if (g.focused() === 'C') g.tap('ArrowDown');
        expect(g.focused()).toBe('E');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('Close');
        g.tap('ArrowUp');
        expect(g.focused()).toBe('C');
    });

    it('draws the focus frame inside a button that clips what it holds', () => {
        const out: TButtons = {};
        const g = game(() => {
            useSpawn(() => {
                useUi({ overflow: 'clip' });
                createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 } });
                out.A = useButton({ focusRingSize: 2 });
            }, 'A')();
        });
        g.tap('ArrowDown');
        expect(out.A!.focused).toBe(true);
        const holder = out.A!.box.children.find((child) => child.name === 'FocusRing')!;
        const sides = (holder.drawables[0] as unknown as { shapes: Array<{ visible: boolean; x: number; y: number; width: number; height: number }> }).shapes;
        expect(sides.every((side) => side.visible)).toBe(true);
        for (const side of sides) {
            expect(side.x).toBeGreaterThanOrEqual(0);
            expect(side.y).toBeGreaterThanOrEqual(0);
            expect(side.x + side.width).toBeLessThanOrEqual(40);
            expect(side.y + side.height).toBeLessThanOrEqual(10);
        }
    });

    it('fits the focus frame to a button made wider on the frame it is drawn wider', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        g.tap('ArrowDown');
        const holder = g.out.A!.box.children.find((child) => child.name === 'FocusRing')!;
        const sides = (holder.drawables[0] as unknown as { shapes: Array<{ width: number }> }).shapes;
        expect(sides[0]!.width).toBe(42);
        g.out.A!.box.ui!.style.width = 100;
        g.frame();
        expect(getUiRect(g.out.A!.box)!.width).toBe(100);
        expect(sides[0]!.width).toBe(102);
    });

    it('says the focus is shown on a button the keys brought it to, and not on one a click focused', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        g.tap('ArrowDown');
        expect(g.out.A!.focusShown).toBe(true);
        expect(g.out.B!.focusShown).toBe(false);
        const b = getUiRect(g.out.B!.box)!;
        g.point('pointerdown', b.x + 5, b.y + 5);
        g.frame();
        g.point('pointerup', b.x + 5, b.y + 5);
        g.frame();
        expect(g.out.B!.focused).toBe(true);
        expect(g.out.B!.focusShown).toBe(false);
        expect(g.out.A!.focusShown).toBe(false);
        // The keys show it where it is.
        g.tap('ArrowDown');
        expect(g.out.B!.focusShown).toBe(true);
    });

    it('moves the focus frame in the picture of an update that focused another button', () => {
        let go = false;
        const g = game((out) => {
            useSpawn(Group, 'List')({ names: ['A', 'B'], out });
            useUpdate(() => {
                if (go) {
                    go = false;
                    focusUi(out.B!.box);
                }
            });
        });
        g.tap('ArrowDown');
        expect(ringOf(g.out.A!)?.visible).toBe(true);
        go = true;
        g.frame();
        expect(g.out.B!.focusShown).toBe(true);
        expect(ringOf(g.out.A!)?.visible).toBe(false);
        expect(ringOf(g.out.B!)?.visible).toBe(true);
    });

    it('moves the focus by where the buttons are seen, through a camera turned round', () => {
        const out: TButtons = {};
        const g = game(() => {}, {}, () => {
            useCamera2d({ transform: { x: 0, y: 0, rotation: Math.PI } });
            // A menu in the world, not on the screen: seen upside down, A is under B.
            useSpawn(Group, 'World')({ names: ['A', 'B'], out });
        });
        g.tap('ArrowDown');
        // The first one seen at the top.
        expect(out.B!.focused).toBe(true);
        g.tap('ArrowDown');
        expect(out.A!.focused).toBe(true);
        g.tap('ArrowUp');
        expect(out.B!.focused).toBe(true);
    });

    it('moves the focus by where a turned button is seen', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        // Turned round its corner: B is drawn to the left of A, not under it.
        g.out.B!.box.transform = { x: 0, y: 0, z: 0, rotation: Math.PI, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 };
        g.frame();
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        g.tap('ArrowLeft');
        expect(g.focused()).toBe('B');
    });

    it('is not pressed by a click on its own scroll bar', () => {
        const out: TButtons = {};
        const pressed: string[] = [];
        const g = game(() => {
            useSpawn(() => {
                useUi({ width: 40, height: 20, overflow: 'scroll', scrollbar: 'always', scrollbarSize: 4 });
                // What it holds, taller than it: it scrolls.
                useSpawn(() => {
                    useUi();
                    createSprite({ width: 40, height: 60, anchor: { x: 0, y: 0 } });
                }, 'Inside')();
                out.A = useButton();
            }, 'A')();
        });
        out.A!.onPress(() => pressed.push('A'));
        const a = getUiRect(out.A!.box)!;
        g.point('pointerdown', a.x + 38, a.y + 15);
        g.frame();
        g.point('pointerup', a.x + 38, a.y + 15);
        g.frame();
        expect(pressed).toEqual([]);
        // Off its bar, it is pressed.
        g.point('pointerdown', a.x + 5, a.y + 5);
        g.frame();
        g.point('pointerup', a.x + 5, a.y + 5);
        g.frame();
        expect(pressed).toEqual(['A']);
    });

    it('presses a button under the focus frame of the one next to it', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out, style: { gap: 0 }, options: { B: { focusRingSize: 4 } } }));
        const pressed: string[] = [];
        g.out.A!.onPress(() => pressed.push('A'));
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        expect(ringOf(g.out.B!)?.visible).toBe(true);
        const a = getUiRect(g.out.A!.box)!;
        // Under B's frame, drawn over A and reaching 4 pixels into it.
        g.point('pointerdown', a.x + 20, a.y + a.height - 2);
        g.frame();
        g.point('pointerup', a.x + 20, a.y + a.height - 2);
        g.frame();
        expect(pressed).toEqual(['A']);
    });

    it('presses the focused button with accept, and turns a toggle on and off', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'Sound'], out, options: { Sound: { toggle: true } } }));
        const pressed: string[] = [];
        const reports: string[] = [];
        watchReports(g.root(), (name, payload) => reports.push(`${name}:${JSON.stringify(payload ?? null)}`));
        g.out.A!.onPress((press) => pressed.push(`A ${press.by}`));
        g.tap('ArrowDown');
        g.tap('Enter');
        expect(pressed).toEqual(['A action']);
        g.tap('ArrowDown');
        g.tap(' ');
        expect(g.out.Sound!.selected).toBe(true);
        g.tap('Enter');
        expect(g.out.Sound!.selected).toBe(false);
        expect(reports).toContain('press:{"by":"action","selected":true}');
        expect(reports).toContain('toggle:{"selected":true}');
        expect(reports).toContain('toggle:{"selected":false}');
        expect(reports).toContain('focus:null');
        expect(reports).toContain('blur:null');
    });

    it('is held while accept is held', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        g.tap('ArrowDown');
        g.key('Enter');
        g.frame();
        expect(g.out.A!.pressed).toBe(true);
        g.key('Enter', 'keyup');
        g.frame();
        expect(g.out.A!.pressed).toBe(false);
    });

    it('is pressed by a click on it, focused without showing it', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        const pressed: string[] = [];
        g.out.B!.onPress((press) => pressed.push(press.by));
        // B is at 10, 22.
        g.point('pointerdown', 20, 25);
        g.frame();
        expect(g.focused()).toBe('B');
        expect(g.out.B!.pressed).toBe(true);
        expect(ringOf(g.out.B!)?.visible ?? false).toBe(false);
        g.point('pointerup', 20, 25);
        g.frame();
        expect(pressed).toEqual(['pointer']);
        // A release off it is no press.
        g.point('pointerdown', 20, 25);
        g.point('pointermove', 200, 100);
        g.point('pointerup', 200, 100);
        g.frame();
        expect(pressed).toEqual(['pointer']);
        // The keys show the focus where it is before moving it.
        g.tap('ArrowUp');
        expect(g.focused()).toBe('B');
        expect(ringOf(g.out.B!)?.visible).toBe(true);
        g.tap('ArrowUp');
        expect(g.focused()).toBe('A');
    });

    it('goes across a grid by where the buttons are, and to a named one over the nearest', () => {
        const g = game((out) => {
            useSpawn(Group, 'Top')({ names: ['A', 'B'], out, style: { direction: 'row' }, options: { B: { down: 'C' } } });
            useSpawn(Group, 'Bottom')({ names: ['C', 'D'], out, style: { direction: 'row' } });
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        g.tap('ArrowRight');
        expect(g.focused()).toBe('B');
        g.tap('ArrowDown');
        // Named: C, though D is straight under it.
        expect(g.focused()).toBe('C');
        g.tap('ArrowRight');
        expect(g.focused()).toBe('D');
        g.tap('ArrowUp');
        expect(g.focused()).toBe('B');
        g.tap('ArrowLeft');
        expect(g.focused()).toBe('A');
    });

    it('goes down from a wide button to the first of a row under it, as one reads', () => {
        const g = game((out) => {
            useSpawn(Group, 'Top')({ names: ['Wide'], out, style: { width: 120, alignItems: 'stretch' } });
            useSpawn(Group, 'Row')({ names: ['L', 'R'], out, style: { direction: 'row' } });
        });
        g.out.R!.box.ui!.style.width = 60;
        g.frame();
        g.tap('ArrowDown');
        expect(g.focused()).toBe('Wide');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('L');
    });

    it('passes over a disabled button, and one that takes no focus', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C', 'D'], out, options: { B: { disabled: true }, C: { focusable: false } } }));
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('D');
        // Disabled: a click does nothing either.
        const pressed: string[] = [];
        g.out.B!.onPress(() => pressed.push('B'));
        g.point('pointerdown', 20, 25);
        g.point('pointerup', 20, 25);
        g.frame();
        expect(pressed).toEqual([]);
    });

    it('keeps the focus to its group, and goes round with wrap', () => {
        const g = game((out, scopes) => {
            useSpawn(Group, 'Side')({ names: ['A', 'B'], out, scope: { wrap: true }, scopes });
            useSpawn(Group, 'Main')({ names: ['C'], out });
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('B');
        // C is below, but outside the group: round to A.
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        g.tap('ArrowUp');
        expect(g.focused()).toBe('B');
    });

    it('starts on the default of a group', () => {
        const g = game((out, scopes) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out, scope: { defaultFocus: 'B' }, scopes }));
        g.tap('ArrowDown');
        expect(g.focused()).toBe('B');
    });

    it('repeats a held direction', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C', 'D', 'E'], out }));
        g.tap('ArrowDown');
        g.key('ArrowDown');
        g.frame();
        expect(g.focused()).toBe('B');
        // Held past the delay: on by one every tenth of a second.
        const hold = (seconds: number): void => {
            for (let left = seconds; left > 1e-9; left -= 0.05) g.frame(Math.min(0.05, left));
        };
        hold(0.35);
        expect(g.focused()).toBe('B');
        hold(0.06);
        expect(g.focused()).toBe('C');
        hold(0.1);
        expect(g.focused()).toBe('D');
        g.key('ArrowDown', 'keyup');
        hold(0.5);
        expect(g.focused()).toBe('D');
    });

    it('a window over the rest takes the focus and the pointer, tells back, and gives the focus back when it goes', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A', 'B'], out });
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Settings')({ names: ['X', 'Y'], out, scope: { modal: true, defaultFocus: 'Y' }, scopes });
            }, 'Window')();
        });
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('B');
        window.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('Y');
        expect(g.ui().takingInput).toBe(true);
        // Nothing outside it: the keys stay in it, a click below it does nothing.
        g.tap('ArrowUp');
        expect(g.focused()).toBe('X');
        g.tap('ArrowUp');
        expect(g.focused()).toBe('X');
        const pressed: string[] = [];
        g.out.A!.onPress(() => pressed.push('A'));
        g.point('pointerdown', 20, 13);
        g.point('pointerup', 20, 13);
        g.frame();
        expect(pressed).toEqual([]);
        expect(focusUi(g.out.A!.box)).toBe(false);
        // Back: told to it, which closes it.
        g.scopes.Settings!.onBack(() => { window.visible = false; });
        g.tap('Escape');
        g.frame();
        expect(g.focused()).toBe('B');
        g.point('pointerdown', 20, 13);
        g.point('pointerup', 20, 13);
        g.frame();
        expect(pressed).toEqual(['A']);
    });

    it('a window that comes takes the focus, shown only to a player on the keys, and the back that closed it is the UI\'s that frame', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['Resume', 'Quit'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        });
        // Opened by a click: focused, not shown.
        g.point('pointerdown', 200, 150);
        g.point('pointerup', 200, 150);
        g.frame();
        window.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('Resume');
        expect(ringOf(g.out.Resume!)?.visible ?? false).toBe(false);
        // Closed by back, and the game asks on that frame.
        const asked: boolean[] = [];
        g.scopes.Pause!.onBack(() => { window.visible = false; asked.push(g.ui().takingInput); });
        g.key('Escape');
        g.frame();
        expect(window.visible).toBe(false);
        expect(g.ui().takingInput).toBe(true);
        g.key('Escape', 'keyup');
        g.frame();
        expect(g.ui().takingInput).toBe(false);
        // Opened after the keys: shown.
        window.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('Resume');
        expect(ringOf(g.out.Resume!)?.visible).toBe(true);
    });

    it('is focused from code, and says when the UI has the player', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        expect(g.ui().takingInput).toBe(false);
        expect(focusUi(g.out.B!.box)).toBe(true);
        g.frame();
        expect(g.focused()).toBe('B');
        expect(ringOf(g.out.B!)?.visible).toBe(true);
        expect(g.ui().takingInput).toBe(true);
        expect(g.ui().focused).toBe(g.out.B!.box);
    });

    it('scrolls a list to show the one the focus comes to while the game is paused', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C', 'D', 'E', 'F'], out, style: { height: 30, overflow: 'scroll' } }));
        const list = g.out.A!.box.parent!;
        g.store.setState('loop', { pausedBy: ['menu'] });
        g.tap('ArrowDown');
        for (let i = 0; i < 4; i++) g.tap('ArrowDown');
        expect(g.focused()).toBe('E');
        for (let i = 0; i < 20; i++) g.frame();
        expect(list.ui!.scrollY).toBeGreaterThan(0);
    });

    it('loses the focus when hidden, and scrolls a list to show the one it comes to', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C', 'D', 'E', 'F'], out, style: { height: 30, overflow: 'scroll' } }));
        const list = g.out.A!.box.parent!;
        g.tap('ArrowDown');
        for (let i = 0; i < 4; i++) g.tap('ArrowDown');
        expect(g.focused()).toBe('E');
        for (let i = 0; i < 20; i++) g.frame();
        expect(list.ui!.scrollY).toBeGreaterThan(0);
        g.out.E!.box.visible = false;
        g.frame();
        expect(g.focused()).toBe(null);
    });
});

const frameOf = (store: TRuntimeStore): void => tick(store, createFrameContext(), 16, 0);

describe('ui focus in a scene document', () => {
    it('reads a button and a group from a file, and writes them back as they are', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Menu', assets: [],
            root: {
                id: 'root', name: 'Menu', transform: null, components: [],
                children: [{
                    id: 'panel', name: 'Panel', transform: null, screenSpace: true,
                    components: [{ type: 'ui', id: 'ui-1' }, { type: 'focus-scope', id: 'fs-1', modal: true, wrap: 'yes', defaultFocus: 'Play' }],
                    children: [{
                        id: 'play', name: 'Play', transform: null,
                        components: [
                            { type: 'ui', id: 'ui-2', width: 40, height: 10 },
                            { type: 'button', id: 'b-1', toggle: true, down: 'Quit', focusRing: 'square', focusRingSize: -2 },
                            { type: 'button', id: 'b-2' },
                        ],
                    }],
                }],
            },
        }, 'scenes/menu.scene');
        const panel = doc.root.children[0]!;
        expect(panel.components[1]).toEqual({ type: 'focus-scope', id: 'fs-1', modal: true, defaultFocus: 'Play' });
        const play = panel.children[0]!;
        // A second button is left out, and so is what means nothing.
        expect(play.components.filter((component) => component.type === 'button')).toEqual([{ type: 'button', id: 'b-1', toggle: true, down: 'Quit', focusRingSize: 0 }]);
        const root = startTestScene(store, 'Menu', () => {
            sceneFromDoc(doc, 'scenes/menu.scene')();
            return createScene();
        });
        const live = root.children.find((child) => child.name === 'Panel')!.children.find((child) => child.name === 'Play')!;
        // A working button, its frame drawn.
        expect(focusUi(live)).toBe(true);
        frameOf(store);
        const back = serializeScene(root);
        const written = back.root.children[0]!;
        expect(written.components).toContainEqual({ type: 'focus-scope', id: 'fs-1', modal: true, defaultFocus: 'Play' });
        expect(written.children[0]!.components).toContainEqual({ type: 'button', id: 'b-1', toggle: true, down: 'Quit', focusRingSize: 0 });
        // The frame the engine draws is never written down.
        expect(JSON.stringify(back)).not.toContain('FocusRing');
    });
});

describe('ui focus, what it must not do', () => {
    it('leaves the keys to the game while no button can take them', () => {
        let menu!: TBox;
        const g = game((out) => {
            useSpawn(() => {
                menu = getActiveBox()!;
                useSpawn(Group, 'List')({ names: ['A'], out });
            }, 'Hidden')();
        });
        menu.visible = false;
        g.frame();
        g.key('ArrowDown');
        g.frame();
        expect(g.ui().takingInput).toBe(false);
        g.key('ArrowDown', 'keyup');
        g.key('Enter');
        g.frame();
        expect(g.ui().takingInput).toBe(false);
    });

    it('lets go of the input when its last button goes', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        g.tap('ArrowDown');
        g.key('Enter');
        g.frame();
        expect(g.ui().takingInput).toBe(true);
        // Its scene stopped: everything in it goes at once.
        stopScene(g.store, 'Menu');
        g.frame();
        g.frame();
        expect(g.ui().takingInput).toBe(false);
        expect(g.ui().focused).toBe(null);
    });

    it('is not pressed by the right button, nor by a press the system took back', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        const pressed: string[] = [];
        g.out.A!.onPress(() => pressed.push('A'));
        g.point('pointerdown', 20, 13, 'mouse', 2);
        g.point('pointerup', 20, 13, 'mouse', 2);
        g.frame();
        g.point('pointerdown', 20, 13);
        g.point('pointercancel', 20, 13);
        g.frame();
        expect(pressed).toEqual([]);
        g.point('pointerdown', 20, 13);
        g.point('pointerup', 20, 13);
        g.frame();
        expect(pressed).toEqual(['A']);
    });

    it('focuses a window that shows inside a layout once its buttons are laid out', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                window = getActiveBox()!;
                useUi();
                window.visible = false;
                useSpawn(Group, 'Settings')({ names: ['X', 'Y'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        window.visible = true;
        for (let i = 0; i < 3; i++) g.frame();
        expect(g.focused()).toBe('X');
    });

    it('gives the focus to the window left when the one over it closes and where it was can no longer take it', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['L1', 'L2'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        g.tap('ArrowDown');
        lower.visible = true;
        g.frame();
        g.frame();
        g.tap('ArrowDown');
        expect(g.focused()).toBe('L2');
        upper.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('U');
        g.out.L2!.disabled = true;
        upper.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('L1');
    });

    it('repeats as fast with a step slower than the screen', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], out }), { step: 30 });
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        const at = g.focused();
        g.key('ArrowDown');
        g.frame();
        // 0.4 s, then a tenth each: by 0.65 s held, three more.
        for (let i = 0; i < 39; i++) g.frame();
        g.key('ArrowDown', 'keyup');
        g.frame();
        const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
        expect(names.indexOf(g.focused()!) - names.indexOf(at!)).toBeGreaterThanOrEqual(3);
    });

    it('is not hovered once the mouse leaves the game, nor when it moved away under a mouse held still', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        g.point('pointermove', 20, 13);
        g.frame();
        expect(g.out.A!.hovered).toBe(true);
        g.canvas.dispatchEvent(Object.assign(new Event('pointerleave'), { clientX: 400, clientY: 13, pointerId: 1, pointerType: 'mouse' }));
        g.frame();
        expect(g.out.A!.hovered).toBe(false);
        g.point('pointermove', 20, 13);
        g.frame();
        expect(g.out.A!.hovered).toBe(true);
        g.out.A!.box.visible = false;
        g.frame();
        g.frame();
        // B came up under the mouse.
        expect(g.out.B!.hovered).toBe(true);
    });

    it('ends a drag of something a window comes over', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start'), onDrag: () => log.push('drag'), onDragEnd: () => log.push('end') });
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 215, 120);
        g.frame();
        expect(log).toContain('start');
        log.length = 0;
        window.visible = true;
        g.frame();
        g.frame();
        // Ended where it was; moving and letting go after that drag nothing.
        g.point('pointermove', 230, 120);
        g.frame();
        g.point('pointerup', 230, 120);
        g.frame();
        expect(log).toEqual(['end']);
    });

    it('ends a drag of something a window a pointer listener opens covers, on that same move', () => {
        let window!: TBox;
        let open = false;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start'), onDrag: () => log.push('drag'), onDragEnd: () => log.push('end') });
        });
        g.store.get('input').pointer.on('move', g.root(), () => {
            if (open) window.visible = true;
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 215, 120);
        g.frame();
        expect(log).toContain('start');
        log.length = 0;
        open = true;
        g.point('pointermove', 225, 120);
        g.frame();
        expect(log).toEqual(['end']);
        g.point('pointerup', 225, 120);
        g.frame();
    });

    it('ends a drag whose start opens a window over it, with no drag after', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({
                width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 },
                onDragStart: () => { log.push('start'); window.visible = true; },
                onDrag: () => log.push('drag'),
                onDragEnd: () => log.push('end'),
            });
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 215, 120);
        g.frame();
        g.point('pointermove', 225, 120);
        g.point('pointerup', 225, 120);
        g.frame();
        expect(log).toEqual(['start', 'end']);
    });

    it('tells a sprite no click and no move once a callback of the same event opened a window over it', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({
                width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 },
                onPointerUp: () => { log.push('up'); window.visible = true; },
                onClick: () => log.push('click'),
            });
            createSprite({
                width: 40, height: 40, transform: { x: 100, y: 120, rotation: 0, scaleX: 1, scaleY: 1 },
                onDragStart: () => { log.push('start'); window.visible = true; },
                onPointerMove: () => log.push('move'),
                onPointerOut: () => log.push('out'),
            });
        });
        g.point('pointerdown', 200, 120);
        g.point('pointerup', 200, 120);
        g.frame();
        expect(log).toEqual(['up']);
        window.visible = false;
        g.frame();
        g.frame();
        log.length = 0;
        g.point('pointermove', 100, 120);
        g.frame();
        g.point('pointerdown', 100, 120);
        g.frame();
        g.point('pointermove', 115, 120);
        g.frame();
        expect(log).toEqual(['start', 'out']);
        g.point('pointerup', 115, 120);
        g.frame();
    });

    it('tells a sprite\'s later listeners nothing once an earlier one opened a window over it', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            const sprite = createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 } });
            listen(sprite, { onPointerUp: () => { log.push('first'); window.visible = true; } });
            listen(sprite, { onPointerUp: () => log.push('second') });
        });
        g.point('pointerdown', 200, 120);
        g.point('pointerup', 200, 120);
        g.frame();
        expect(log).toEqual(['first']);
    });

    it('tells a drop zone the drag left it when a window over it ends the drag', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            const zone = createSprite({ width: 60, height: 60, transform: { x: 100, y: 120, rotation: 0, scaleX: 1, scaleY: 1 } });
            useDropZone(zone, { onEnter: () => log.push('enter'), onLeave: () => log.push('leave'), onDrop: () => log.push('drop') });
            createSprite({ width: 20, height: 20, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start'), onDragEnd: () => log.push('end') });
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 150, 120);
        g.frame();
        g.point('pointermove', 100, 120);
        g.frame();
        expect(log).toEqual(['start', 'enter']);
        window.visible = true;
        g.frame();
        g.frame();
        g.point('pointerup', 100, 120);
        g.frame();
        expect(log).toEqual(['start', 'enter', 'leave', 'end']);
    });

    it('passes a press on to what is inside a window a listener of that press made a window over the rest', () => {
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                useUi();
                scopes.Win = useFocusScope({});
                useSpawn(() => {
                    useUi();
                    createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 }, onPointerDown: () => log.push('inside') });
                }, 'Inside')();
                useSpawn(Button, 'R')({ name: 'R', out });
            }, 'Win')();
        }, {}, () => {
            // Outside the window and drawn over it.
            useSpawn(() => {
                useScreenSpace();
                createSprite({ width: 40, height: 20, anchor: { x: 0, y: 0 }, transform: { x: 20, y: 5, rotation: 0, scaleX: 1, scaleY: 1 }, onPointerDown: () => log.push('outside') });
            }, 'Over')();
        });
        g.frame();
        g.store.get('input').pointer.on('down', g.root(), () => { g.scopes.Win!.options.modal = true; });
        const r = getUiRect(g.scopes.Win!.box.children[0]!)!;
        g.point('pointerdown', r.x + 15, r.y + 5);
        g.frame();
        g.point('pointerup', r.x + 15, r.y + 5);
        g.frame();
        expect(log).toEqual(['inside']);
    });

    it('presses a button of a window an earlier listener of the press made, under a picture outside it', () => {
        const log: string[] = [];
        let win!: TFocusScopeHandle;
        const g = game((out) => {
            // Told of the press before the button is.
            usePointer().onDown(() => { win.options.modal = true; });
            useSpawn(() => {
                useUi();
                win = useFocusScope({});
                useSpawn(Button, 'R')({ name: 'R', out });
            }, 'Win')();
        }, {}, () => {
            useSpawn(() => {
                useScreenSpace();
                createSprite({ width: 40, height: 20, anchor: { x: 0, y: 0 }, transform: { x: 20, y: 5, rotation: 0, scaleX: 1, scaleY: 1 } });
            }, 'Over')();
        });
        g.out.R!.onPress(() => log.push('press'));
        g.frame();
        const r = getUiRect(g.out.R!.box)!;
        g.point('pointerdown', r.x + 15, r.y + 5);
        g.frame();
        g.point('pointerup', r.x + 15, r.y + 5);
        g.frame();
        expect(log).toEqual(['press']);
    });

    it('is no longer hovered behind a window an accept opened', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A', 'B'], out });
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['X'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        });
        const b = getUiRect(g.out.B!.box)!;
        g.point('pointermove', b.x + 5, b.y + 5);
        g.frame();
        expect(g.out.B!.hovered).toBe(true);
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        g.out.A!.onPress(() => { window.visible = true; });
        g.key('Enter');
        g.frame();
        g.key('Enter', 'keyup');
        expect(window.visible).toBe(true);
        expect(g.out.B!.hovered).toBe(false);
    });

    it('ends a drag whose drag opened a window over it, with no listener after told', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            const sprite = createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 } });
            listen(sprite, { onDrag: () => { log.push('first'); window.visible = true; }, onDragEnd: () => log.push('end') });
            listen(sprite, { onDrag: () => log.push('second') });
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 215, 120);
        g.frame();
        expect(log).toEqual(['first', 'end']);
        expect(g.store.get('input').pointer.isDragging(1)).toBe(false);
        g.point('pointerup', 215, 120);
        g.frame();
    });

    it('ends a finger\'s drag a window comes over as that finger', () => {
        let window!: TBox;
        const seen: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragEnd: (info) => seen.push(`${info.pointerId} ${info.pointerType}`) });
        });
        const finger = (type: string, x: number, y: number): void => {
            g.canvas.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 7, pointerType: 'touch' }));
        };
        finger('pointerdown', 200, 120);
        g.frame();
        finger('pointermove', 230, 120);
        g.frame();
        window.visible = true;
        g.frame();
        g.frame();
        expect(seen).toEqual(['7 touch']);
        finger('pointerup', 230, 120);
        g.frame();
    });

    it('does not enter a drop zone the one left covered with a window', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            const a = createSprite({ width: 40, height: 40, transform: { x: 150, y: 120, rotation: 0, scaleX: 1, scaleY: 1 } });
            useDropZone(a, { onEnter: () => log.push('enter a'), onLeave: () => { log.push('leave a'); window.visible = true; } });
            const b = createSprite({ width: 40, height: 40, transform: { x: 100, y: 120, rotation: 0, scaleX: 1, scaleY: 1 } });
            useDropZone(b, { onEnter: () => log.push('enter b'), onLeave: () => log.push('leave b') });
            createSprite({ width: 10, height: 10, transform: { x: 220, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start') });
        });
        g.point('pointerdown', 220, 120);
        g.frame();
        g.point('pointermove', 150, 120);
        g.frame();
        g.point('pointermove', 100, 120);
        g.frame();
        expect(log).toEqual(['enter a', 'start', 'leave a']);
        g.point('pointerup', 100, 120);
        g.frame();
    });

    it('does not enter a drop zone with a thing the one left covered with the zone\'s window', () => {
        let win!: TFocusScopeHandle;
        const log: string[] = [];
        const g = game(() => {
            useSpawn(() => {
                useUi();
                win = useFocusScope({});
                createSprite({ width: 40, height: 40, anchor: { x: 0, y: 0 } });
                useDropZone(getActiveBox()!, { onEnter: () => log.push('enter b'), onLeave: () => log.push('leave b') });
            }, 'BWindow')();
        }, {}, () => {
            const a = createSprite({ width: 40, height: 40, transform: { x: 150, y: 120, rotation: 0, scaleX: 1, scaleY: 1 } });
            useDropZone(a, { onEnter: () => log.push('enter a'), onLeave: () => { log.push('leave a'); win.options.modal = true; } });
            createSprite({ width: 10, height: 10, transform: { x: 220, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start') });
        });
        g.point('pointerdown', 220, 120);
        g.frame();
        g.point('pointermove', 150, 120);
        g.frame();
        g.point('pointermove', 30, 30);
        g.frame();
        expect(log).toEqual(['enter a', 'start', 'leave a']);
        g.point('pointerup', 30, 30);
        g.frame();
    });

    it('does not drop on a zone a thing its end covered with the zone\'s window', () => {
        let win!: TFocusScopeHandle;
        const log: string[] = [];
        const g = game(() => {
            useSpawn(() => {
                useUi();
                win = useFocusScope({});
                createSprite({ width: 40, height: 40, anchor: { x: 0, y: 0 } });
                useDropZone(getActiveBox()!, { onEnter: () => log.push('enter'), onLeave: () => log.push('leave'), onDrop: () => log.push('drop') });
            }, 'Window')();
        }, {}, () => {
            createSprite({ width: 10, height: 10, transform: { x: 220, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start'), onDragEnd: () => { log.push('end'); win.options.modal = true; } });
        });
        g.point('pointerdown', 220, 120);
        g.frame();
        g.point('pointermove', 30, 30);
        g.frame();
        g.point('pointerup', 30, 30);
        g.frame();
        expect(log).toEqual(['enter', 'start', 'end', 'leave']);
    });

    it('presses a button of a window inside a list under the list\'s bar, which the window keeps from the pointer', () => {
        const pressed: string[] = [];
        const g = game((out) => {
            useSpawn(() => {
                useUi({ width: 45, height: 40, overflow: 'scroll', scrollbar: 'always', scrollbarSize: 10 });
                useSpawn(() => {
                    useUi();
                    useFocusScope({ modal: true });
                    useSpawn(Button, 'W')({ name: 'W', out });
                }, 'Window')();
            }, 'Scroller')();
        });
        g.out.W!.onPress(() => pressed.push('W'));
        const w = getUiRect(g.out.W!.box)!;
        g.point('pointerdown', w.x + 38, w.y + 5);
        g.frame();
        g.point('pointerup', w.x + 38, w.y + 5);
        g.frame();
        expect(pressed).toEqual(['W']);
    });

    it('ends in the same frame a drag whose move over it opened a window over it', () => {
        let window!: TBox;
        let open = false;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({
                width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 },
                onPointerMove: () => { if (open) window.visible = true; },
                onDragStart: () => log.push('start'),
                onDragEnd: () => log.push('end'),
            });
        });
        g.point('pointermove', 200, 120);
        g.frame();
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 212, 120);
        g.frame();
        expect(log).toEqual(['start']);
        open = true;
        g.point('pointermove', 214, 120);
        g.frame();
        expect(log).toEqual(['start', 'end']);
        expect(g.store.get('input').pointer.isDragging(1)).toBe(false);
        g.point('pointerup', 214, 120);
        g.frame();
    });

    it('does not click what a window ended the drag of, let go over it after the window went', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onDragStart: () => log.push('start'), onClick: () => log.push('click') });
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        g.point('pointermove', 212, 120);
        g.frame();
        window.visible = true;
        g.frame();
        g.frame();
        window.visible = false;
        g.frame();
        g.frame();
        g.point('pointerup', 212, 120);
        g.frame();
        expect(log).toEqual(['start']);
    });

    it('does not click what a window came over while it was held, let go over it after the window went', () => {
        let window!: TBox;
        const log: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            createSprite({ width: 40, height: 40, transform: { x: 200, y: 120, rotation: 0, scaleX: 1, scaleY: 1 }, onClick: () => log.push('click') });
        });
        g.point('pointerdown', 200, 120);
        g.frame();
        window.visible = true;
        g.frame();
        g.frame();
        window.visible = false;
        g.frame();
        g.frame();
        g.point('pointerup', 200, 120);
        g.frame();
        expect(log).toEqual([]);
        // A press after it clicks as ever.
        g.point('pointerdown', 200, 120);
        g.point('pointerup', 200, 120);
        g.frame();
        expect(log).toEqual(['click']);
    });

    it('is written down and never pressed in a scene laid out by a tool', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Menu', assets: [],
            root: {
                id: 'root', name: 'Menu', transform: null, components: [],
                children: [{ id: 'play', name: 'Play', transform: null, screenSpace: true, components: [{ type: 'ui', id: 'u', width: 40, height: 10 }, { type: 'button', id: 'b', toggle: true }] }],
            },
        }, 'scenes/menu.scene');
        const root = startTestScene(store, 'Menu', () => {
            sceneFromDoc(doc, 'scenes/menu.scene', { scripts: 'attach' })();
            return createScene();
        });
        const play = root.children.find((child) => child.name === 'Play')!;
        expect(focusUi(play)).toBe(false);
        globalThis.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
        frameOf(store);
        globalThis.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Enter' }));
        expect(serializeScene(root).root.children[0]!.components).toContainEqual({ type: 'button', id: 'b', toggle: true });
    });

    it('names a copy\'s own buttons when a copy renews the ids', () => {
        const node = {
            id: 'menu', name: 'Menu', transform: null, children: [],
            components: [{ type: 'focus-scope', id: 's', defaultFocus: 'old-b' }, { type: 'button', id: 'b', down: 'old-c', up: 'Named' }],
        } as unknown as TBoxNode;
        relinkIds(node, new Map([['old-b', 'new-b'], ['old-c', 'new-c']]));
        expect(node.components).toEqual([
            { type: 'focus-scope', id: 's', defaultFocus: 'new-b' },
            { type: 'button', id: 'b', down: 'new-c', up: 'Named' },
        ] as never);
    });

    it('goes on when a listener throws, and a key pressed once presses once', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        let pressed = 0;
        g.out.A!.onPress(() => {
            pressed++;
            throw new Error('boom');
        });
        const error = console.error;
        console.error = () => {};
        try {
            g.tap('ArrowDown');
            g.tap('Enter');
            g.frame();
            g.frame();
        } finally {
            console.error = error;
        }
        expect(pressed).toBe(1);
    });

    it('gives the focus back where it was before both windows when they close together', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['L'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        g.tap('ArrowDown');
        lower.visible = true;
        g.frame();
        g.frame();
        upper.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('U');
        lower.visible = false;
        upper.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
    });

    it('starts a group on its own button of that name', () => {
        const g = game((out, scopes) => {
            useSpawn(Group, 'One')({ names: ['A'], out, scope: {}, scopes });
            // Made first: found first by a search of the whole game.
            useSpawn(Button, 'Same')({ name: 'First', out });
            useSpawn(() => {
                useUi({ gap: 2 });
                scopes.Two = useFocusScope({ defaultFocus: 'Same' });
                useSpawn(Button, 'Same')({ name: 'Second', out });
            }, 'Two')();
        });
        g.scopes.Two!.focusFirst();
        g.frame();
        expect(g.focused()).toBe('Second');
    });

    it('is not pressed when the main button is let go while another is held', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        const pressed: string[] = [];
        g.out.A!.onPress(() => pressed.push('A'));
        const fire = (type: string, button: number, buttons: number) =>
            g.canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 20, clientY: 13, button, buttons, pointerId: 1, pointerType: 'mouse' }));
        fire('pointerdown', 0, 1);
        g.frame();
        fire('pointermove', 2, 3);
        g.frame();
        fire('pointermove', 0, 2);
        g.frame();
        fire('pointerup', 2, 0);
        g.frame();
        expect(pressed).toEqual([]);
    });

    it('is not hovered by a finger', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        g.point('pointermove', 20, 13, 'touch');
        g.frame();
        expect(g.out.A!.hovered).toBe(false);
    });

    it('lets go of the buttons of a scene whose build failed', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const pointer = store.get('input').pointer;
        const on = pointer.on.bind(pointer);
        let live = 0;
        pointer.on = ((...args: Parameters<typeof pointer.on>) => {
            live++;
            const off = on(...args);
            return () => { live--; off(); };
        }) as typeof pointer.on;
        expect(() => startTestScene(store, 'Broken', () => {
            useSpawn(() => {
                useUi();
                useButton();
            })();
            throw new Error('boom');
        })).toThrow();
        expect(live).toBe(0);
    });

    it('keeps the key the UI took even when the press stops its scene', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        g.out.A!.onPress(() => { stopScene(g.store, 'Menu'); });
        g.tap('ArrowDown');
        g.key('Enter');
        g.frame();
        expect(g.ui().takingInput).toBe(true);
        g.key('Enter', 'keyup');
    });

    it('lets a window\'s button take a click under a button outside it drawn after', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
            }, 'Window')();
            // Laid out where R is, after it.
            useSpawn(() => {
                useScreenSpace();
                useSpawn(Group, 'Over')({ names: ['O'], out });
            }, 'Over')();
        });
        const pressed: string[] = [];
        g.out.R!.onPress(() => pressed.push('R'));
        g.frame();
        const r = getUiRect(g.out.R!.box)!;
        const o = getUiRect(g.out.O!.box)!;
        expect(o.x < r.x + r.width && r.x < o.x + o.width && o.y < r.y + r.height && r.y < o.y + o.height).toBe(true);
        g.point('pointerdown', r.x + 2, r.y + 2);
        g.point('pointerup', r.x + 2, r.y + 2);
        g.frame();
        expect(pressed).toEqual(['R']);
        void window;
    });

    it('keeps the key the UI took when the first focus stops its scene', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A'], out }));
        g.out.A!.onFocus(() => { stopScene(g.store, 'Menu'); });
        g.key('ArrowDown');
        g.frame();
        expect(g.ui().takingInput).toBe(true);
        g.key('ArrowDown', 'keyup');
    });

    it('does not press a button its focus disabled on the same frame', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        const pressed: string[] = [];
        g.out.B!.onFocus(() => { g.out.B!.disabled = true; });
        g.out.B!.onPress(() => pressed.push('B'));
        g.tap('ArrowDown');
        g.key('ArrowDown');
        g.key('Enter');
        g.frame();
        expect(pressed).toEqual([]);
    });

    it('lets nothing the window sits in answer a click on its background', () => {
        let clicks = 0;
        const g = game((out, scopes) => {
            // The box the window sits in listens as a whole.
            listen(getActiveBox()!, { onPointerDown: () => { clicks++; }, onClick: () => { clicks++; } });
            useSpawn(() => {
                useUi({ padding: 20 });
                createShapes({ shapes: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1, fill: '#222' }] });
                scopes.Window = useFocusScope({ modal: true });
                useSpawn(Button, 'R')({ name: 'R', out });
            }, 'Window')();
        });
        g.frame();
        const w = getUiRect(g.scopes.Window!.box)!;
        g.point('pointerdown', w.x + 3, w.y + 3);
        g.point('pointerup', w.x + 3, w.y + 3);
        g.frame();
        expect(clicks).toBe(0);
    });

    it('lets a picture inside the window take a click under a decoration, when what the window sits in listens', () => {
        let clicks = 0;
        let outer = 0;
        let clicker!: TBox;
        const g = game((out, scopes) => {
            listen(getActiveBox()!, { onClick: () => { outer++; } });
            useSpawn(() => {
                useUi({ padding: 20 });
                scopes.Window = useFocusScope({ modal: true });
                useSpawn(Button, 'R')({ name: 'R', out });
                useSpawn(() => {
                    clicker = getActiveBox()!;
                    useUi();
                    createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 }, onClick: () => { clicks++; } });
                    // Drawn over it, listening to nothing.
                    useSpawn(() => { createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 } }); }, 'Glow')();
                }, 'Clicker')();
            }, 'Window')();
        });
        g.frame();
        const r = getUiRect(clicker)!;
        g.point('pointerdown', r.x + 5, r.y + 5);
        g.point('pointerup', r.x + 5, r.y + 5);
        g.frame();
        expect(clicks).toBe(1);
        expect(outer).toBe(0);
    });

    it('lets no drop zone the window sits in take a drag inside it', () => {
        const log: string[] = [];
        const g = game((out, scopes) => {
            useDropZone(getActiveBox()!, { onEnter: () => { log.push('enter'); }, onDrop: () => { log.push('drop'); } });
            useSpawn(() => {
                useUi({ padding: 20 });
                createShapes({ shapes: [{ type: 'rect', x: 0, y: 0, width: 1, height: 1, fill: '#222' }] });
                scopes.Window = useFocusScope({ modal: true });
                useSpawn(() => {
                    useUi();
                    createSprite({ width: 10, height: 10, anchor: { x: 0, y: 0 }, onDragStart: () => { log.push('start'); } });
                })();
                useSpawn(Button, 'R')({ name: 'R', out });
            }, 'Window')();
        });
        g.frame();
        const w = getUiRect(g.scopes.Window!.box)!;
        g.point('pointerdown', w.x + 23, w.y + 23);
        g.frame();
        g.point('pointermove', w.x + 5, w.y + 40);
        g.frame();
        g.point('pointermove', w.x + 3, w.y + 3);
        g.frame();
        g.point('pointerup', w.x + 3, w.y + 3);
        g.frame();
        expect(log).toEqual(['start']);
    });

    it('goes back where it was before the lower window when the lower one closes first', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['L'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        g.tap('ArrowDown');
        lower.visible = true;
        g.frame();
        g.frame();
        upper.visible = true;
        g.frame();
        g.frame();
        lower.visible = false;
        g.frame();
        upper.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
    });

    it('keeps a game action held when a button made mid-game brings the UI actions', () => {
        const seen: boolean[] = [];
        let spawnNow = false;
        const { store } = createTestGame({ actions: [{ name: 'jump', bindings: [{ type: 'key', key: 'x' }] }] }, createFakeCanvas(320, 180));
        startTestScene(store, 'Level', () => {
            const actions = useActions();
            const spawnButton = useSpawn(() => {
                useScreenSpace();
                useUi();
                createSprite({ width: 10, height: 10, anchor: { x: 0, y: 0 } });
                useButton();
            });
            useUpdate(() => {
                if (spawnNow) {
                    spawnNow = false;
                    spawnButton();
                    // A handle made after it (a piece spawned now) reads the map.
                    store.get('input').actions.handle(2);
                }
                seen.push(actions.isDown('jump'));
            });
            return createScene();
        });
        const ctx = createFrameContext();
        let now = 0;
        const frame = () => { const prev = now; now += 16; tick(store, ctx, now, prev); };
        frame();
        globalThis.dispatchEvent(Object.assign(new Event('keydown'), { key: 'x' }));
        frame();
        spawnNow = true;
        seen.length = 0;
        frame();
        frame();
        globalThis.dispatchEvent(Object.assign(new Event('keyup'), { key: 'x' }));
        expect(seen).toEqual([true, true]);
    });

    it('goes back where it was when a window clicked before its first frame closes', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['X', 'Y'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        window.visible = true;
        g.frame();
        const y = getUiRect(g.out.Y!.box)!;
        window.visible = false;
        g.frame();
        g.frame();
        // Shown again and clicked before the focus has seen it.
        window.visible = true;
        g.point('pointerdown', y.x + 2, y.y + 2);
        g.point('pointerup', y.x + 2, y.y + 2);
        g.frame();
        expect(g.focused()).toBe('Y');
        g.frame();
        expect(g.focused()).toBe('Y');
        window.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
    });

    it('goes back where it was when the focus moved twice inside a window before its first frame', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['X', 'Y'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        window.visible = true;
        g.frame();
        window.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
        // Shown again, and moved twice inside before the focus has seen it.
        window.visible = true;
        focusUi(g.out.X!.box);
        focusUi(g.out.Y!.box);
        g.frame();
        expect(g.focused()).toBe('Y');
        window.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
    });

    it('scrolls a window\'s list under a list outside it drawn after', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                window = getActiveBox()!;
                useSpawn(Group, 'Pause')({ names: ['P', 'Q', 'R', 'S', 'T'], out, style: { height: 30, overflow: 'scroll' }, scope: { modal: true }, scopes });
            }, 'Window')();
        }, {}, () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 100, height: 30, overflow: 'scroll' });
                for (let i = 0; i < 5; i++) {
                    useSpawn(() => {
                        useUi();
                        createSprite({ width: 40, height: 10, anchor: { x: 0, y: 0 } });
                    }, 'Row')();
                }
            }, 'Behind')();
        });
        g.frame();
        const list = window.children[0]!;
        const rect = getUiRect(list)!;
        g.canvas.dispatchEvent(Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 10, deltaMode: 0, clientX: rect.x + 5, clientY: rect.y + 5 }));
        g.frame();
        expect(list.ui!.scrollY).toBeGreaterThan(0);
    });

    it('ends a drag of a list a window comes over, so it does not jump when the window goes', () => {
        let window!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A', 'B', 'C', 'D', 'E', 'F'], out, style: { height: 30, overflow: 'scroll' } });
            useSpawn(() => {
                window = getActiveBox()!;
                window.visible = false;
                useSpawn(Group, 'Pause')({ names: ['X'], out, scope: { modal: true }, scopes });
            }, 'Window')();
        });
        const list = g.root().children[0]!;
        const rect = getUiRect(list)!;
        const x = rect.x + 5;
        g.point('pointerdown', x, rect.y + 25);
        g.frame();
        g.point('pointermove', x, rect.y + 15);
        g.frame();
        g.point('pointermove', x, rect.y + 10);
        g.frame();
        window.visible = true;
        g.frame();
        g.frame();
        const held = list.ui!.scrollY;
        g.point('pointermove', x, rect.y - 20);
        g.frame();
        window.visible = false;
        g.frame();
        g.frame();
        g.point('pointermove', x, rect.y - 21);
        g.frame();
        expect(list.ui!.scrollY).toBe(held);
        g.point('pointerup', x, rect.y - 21);
        g.frame();
    });

    it('tells moves a blur listener makes after the one it heard, each in order', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out }));
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        const log: string[] = [];
        let once = true;
        g.out.A!.onBlur(() => {
            log.push('A blur');
            if (once) {
                once = false;
                focusUi(g.out.C!.box);
            }
        });
        g.out.B!.onFocus(() => log.push(`B focus ${g.out.B!.focused}`));
        g.out.B!.onBlur(() => log.push('B blur'));
        g.out.C!.onFocus(() => log.push(`C focus ${g.out.C!.focused}`));
        g.tap('ArrowDown');
        expect(log).toEqual(['A blur', 'B focus true', 'B blur', 'C focus true']);
        expect(g.focused()).toBe('C');
    });

    it('keeps nothing alive of buttons that are gone, once no button is left', async () => {
        const refs: WeakRef<object>[] = [];
        let menu!: TBox;
        const g = game((out) => {
            useSpawn(() => {
                menu = getActiveBox()!;
                useSpawn(Group, 'List')({ names: ['A', 'B'], out });
            }, 'Menu')();
        });
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('B');
        refs.push(new WeakRef(g.out.A!.box), new WeakRef(g.out.B!.box), new WeakRef(menu));
        destroy(menu);
        delete g.out.A;
        delete g.out.B;
        menu = undefined as unknown as TBox;
        g.frame();
        g.frame();
        // The collector also reads the stack, which may still hold a stale pointer to the last
        // layout: deep calls write over it first.
        const scrub = (n: number): number => (n === 0 ? 0 : scrub(n - 1) + 1);
        // As many times as it takes: what is only left on the stack goes in a few, what something holds
        // never does.
        const alive = (): number => refs.filter((ref) => ref.deref() !== undefined).length;
        for (let i = 0; i < 40 && (i === 0 || alive() > 0); i++) {
            scrub(5000 + i * 50);
            Bun.gc(true);
            await Bun.sleep(0);
        }
        expect(alive()).toBe(0);
    });

    it('gives the focus back where it began when the lower window is destroyed under the upper one', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['L'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        lower.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('L');
        upper.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('U');
        destroy(lower, { immediate: true });
        delete g.out.L;
        g.frame();
        g.frame();
        upper.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
    });

    it('does not focus a button a blur listener asked for and then destroyed', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out }));
        g.tap('ArrowDown');
        const log: string[] = [];
        let once = true;
        g.out.A!.onBlur(() => {
            if (!once) return;
            once = false;
            focusUi(g.out.C!.box);
            destroy(g.out.C!.box);
        });
        g.out.C!.onFocus(() => log.push('C focus'));
        g.tap('ArrowDown');
        expect(log).toEqual([]);
        expect(g.out.B!.focused).toBe(true);
    });

    it('gives the focus back where it began when the lower window\'s button is destroyed under the upper one', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'List')({ names: ['A'], out });
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['L'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        g.tap('ArrowDown');
        lower.visible = true;
        g.frame();
        g.frame();
        upper.visible = true;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('U');
        // Destroyed after this frame's step, swept before the next: out of its window when forgotten.
        destroy(g.out.L!.box);
        flushDestroyed(g.store);
        delete g.out.L;
        g.frame();
        // The lower one closes first, under the upper one still shown.
        lower.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('U');
        upper.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('A');
    });

    it('does not tell a button it has the focus when the blur before destroyed it', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out }));
        g.tap('ArrowDown');
        const log: string[] = [];
        g.out.A!.onBlur(() => destroy(g.out.B!.box));
        g.out.B!.onFocus(() => log.push('B focus'));
        g.tap('ArrowDown');
        expect(log).toEqual([]);
        expect(g.out.B!.focused).toBe(false);
    });

    it('does not tell a button it has the focus when the blur before disabled it', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out }));
        g.tap('ArrowDown');
        const log: string[] = [];
        g.out.A!.onBlur(() => { g.out.B!.disabled = true; });
        g.out.B!.onFocus(() => log.push('B focus'));
        g.tap('ArrowDown');
        expect(log).toEqual([]);
        expect(g.out.B!.focused).toBe(false);
        expect(ringOf(g.out.B!)?.visible ?? false).toBe(false);
    });

    it('counts nothing the window sits in as pressed by a finger inside it', () => {
        const g = game((out, scopes) => {
            useSpawn(Group, 'Pause')({ names: ['R'], out, scope: { modal: true }, scopes });
        });
        g.frame();
        const r = getUiRect(g.out.R!.box)!;
        g.point('pointerdown', r.x + 5, r.y + 5, 'touch');
        g.frame();
        const pointer = g.store.get('input').pointer;
        const pressed = pointer.pressedBoxes(g.store);
        expect(pressed.has(g.out.R!.box)).toBe(true);
        expect(pressed.has(g.root())).toBe(false);
        expect(pointer.isPressing(g.store, g.root())).toBe(false);
        expect(pointer.isPressing(g.store, g.out.R!.box)).toBe(true);
        g.point('pointerup', r.x + 5, r.y + 5, 'touch');
        g.frame();
    });

    it('does not focus a button a blur listener asked for and then disabled', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out }));
        g.tap('ArrowDown');
        const log: string[] = [];
        let once = true;
        g.out.A!.onBlur(() => {
            if (!once) return;
            once = false;
            focusUi(g.out.C!.box);
            g.out.C!.disabled = true;
        });
        g.out.C!.onFocus(() => log.push('C focus'));
        g.tap('ArrowDown');
        expect(log).toEqual([]);
        expect(g.focused()).toBe('B');
        expect(ringOf(g.out.C!)?.visible ?? false).toBe(false);
    });

    it('does not move behind a window the first focus of another opened, with a direction that frame', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['P', 'Q'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['X'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        let armed = false;
        let opened = false;
        g.out.P!.onFocus(() => {
            if (!armed || opened) return;
            opened = true;
            upper.visible = true;
        });
        // Shown and laid out once, then hidden: shown again, its first focus and the direction
        // come on the same frame.
        lower.visible = true;
        g.frame();
        g.frame();
        lower.visible = false;
        g.frame();
        g.frame();
        armed = true;
        lower.visible = true;
        g.key('ArrowDown');
        g.frame();
        g.key('ArrowDown', 'keyup');
        expect(opened).toBe(true);
        expect(g.focused()).not.toBe('Q');
        g.frame();
        g.frame();
        expect(g.focused()).toBe('X');
    });

    it('keeps a button of a window a focus listener showed and focused', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['P'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                useSpawn(Group, 'Upper')({ names: ['X', 'Y'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        // The upper one laid out once, then hidden.
        g.frame();
        upper.visible = false;
        g.frame();
        g.frame();
        let armed = true;
        g.out.P!.onFocus(() => {
            if (!armed) return;
            armed = false;
            upper.visible = true;
            focusUi(g.out.Y!.box);
        });
        lower.visible = true;
        g.frame();
        expect(armed).toBe(false);
        expect(g.focused()).toBe('Y');
        g.frame();
        g.frame();
        expect(g.focused()).toBe('Y');
    });

    it('keeps the focus a blur listener gave a third window when the upper one closes over a lower one never focused', () => {
        let lower!: TBox;
        let upper!: TBox;
        let third!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                lower = getActiveBox()!;
                useSpawn(Group, 'Lower')({ names: ['L'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
            useSpawn(() => {
                third = getActiveBox()!;
                useSpawn(Group, 'Third')({ names: ['Y', 'Z'], out, scope: { modal: true }, scopes });
            }, 'ThirdWindow')();
        });
        g.frame();
        third.visible = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('U');
        let armed = true;
        g.out.U!.onBlur(() => {
            if (!armed) return;
            armed = false;
            third.visible = true;
            focusUi(g.out.Z!.box);
        });
        upper.visible = false;
        g.frame();
        expect(armed).toBe(false);
        expect(g.focused()).toBe('Z');
        g.frame();
        g.frame();
        expect(g.focused()).toBe('Z');
        expect(lower.visible).toBe(true);
    });

    it('does not tell a button the keys pass over it has the focus when the blur before a click on it disabled it', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out, options: { B: { focusable: false } } }));
        g.tap('ArrowDown');
        expect(g.focused()).toBe('A');
        const log: string[] = [];
        g.out.A!.onBlur(() => { g.out.B!.disabled = true; });
        g.out.B!.onFocus(() => log.push('B focus'));
        const b = getUiRect(g.out.B!.box)!;
        g.point('pointerdown', b.x + 5, b.y + 5);
        g.frame();
        g.point('pointerup', b.x + 5, b.y + 5);
        g.frame();
        expect(log).toEqual([]);
        expect(g.out.B!.focused).toBe(false);
    });

    it('keeps the focus a click gave a button the keys pass over, and moves from it with the keys', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B', 'C'], out, options: { B: { focusable: false } } }));
        const log: string[] = [];
        g.out.B!.onFocus(() => log.push('B focus'));
        g.out.B!.onBlur(() => log.push('B blur'));
        const b = getUiRect(g.out.B!.box)!;
        g.point('pointerdown', b.x + 5, b.y + 5);
        g.frame();
        g.point('pointerup', b.x + 5, b.y + 5);
        g.frame();
        expect(log).toEqual(['B focus']);
        expect(g.focused()).toBe('B');
        g.tap('ArrowDown');
        g.tap('ArrowDown');
        expect(g.focused()).toBe('C');
    });

    it('takes the input while a button the keys pass over shows the focus a click gave it', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out, options: { B: { focusable: false } } }));
        const b = getUiRect(g.out.B!.box)!;
        g.point('pointerdown', b.x + 5, b.y + 5);
        g.frame();
        g.point('pointerup', b.x + 5, b.y + 5);
        g.frame();
        g.tap('ArrowRight');
        g.frame();
        expect(g.focused()).toBe('B');
        expect(g.ui().takingInput).toBe(true);
    });

    it('answers no when focusing a button the blur before it disabled', () => {
        const g = game((out) => useSpawn(Group, 'List')({ names: ['A', 'B'], out }));
        g.tap('ArrowDown');
        g.out.A!.onBlur(() => { g.out.B!.disabled = true; });
        expect(focusUi(g.out.B!.box)).toBe(false);
        expect(g.out.B!.focused).toBe(false);
    });

    it('does not press a button a window came over while it was held, gone before it is let go', () => {
        let win!: TFocusScopeHandle;
        const g = game((out) => {
            useSpawn(() => {
                useUi();
                win = useFocusScope({});
                // Told of the release before the button is: the window goes first.
                usePointer().onUp(() => { win.options.modal = false; });
                useSpawn(Button, 'P')({ name: 'P', out });
            }, 'PauseWindow')();
            useSpawn(Group, 'Main')({ names: ['A'], out });
        });
        const pressed: string[] = [];
        g.out.A!.onPress(() => pressed.push('A'));
        // The focus the press gives makes the window one over the rest.
        g.out.A!.onFocus(() => { win.options.modal = true; });
        const a = getUiRect(g.out.A!.box)!;
        g.point('pointerdown', a.x + 5, a.y + 5);
        g.point('pointerup', a.x + 5, a.y + 5);
        g.frame();
        expect(win.options.modal).toBe(false);
        expect(pressed).toEqual([]);
    });

    it('gives nothing the focus behind a window a blur opened while two closed together', () => {
        let lower!: TBox;
        let upper!: TBox;
        let third!: TBox;
        const g = game((out, scopes) => {
            useSpawn(Group, 'Main')({ names: ['Bg'], out });
            useSpawn(() => {
                lower = getActiveBox()!;
                lower.visible = false;
                useSpawn(Group, 'Lower')({ names: ['L'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
            useSpawn(() => {
                third = getActiveBox()!;
                third.visible = false;
                useSpawn(Group, 'Third')({ names: ['T'], out, scope: { modal: true }, scopes });
            }, 'ThirdWindow')();
        });
        g.tap('ArrowDown');
        expect(g.focused()).toBe('Bg');
        lower.visible = true;
        g.frame();
        expect(g.focused()).toBe('L');
        upper.visible = true;
        g.frame();
        expect(g.focused()).toBe('U');
        const log: string[] = [];
        g.out.Bg!.onFocus(() => log.push('Bg focus'));
        g.out.U!.onBlur(() => { third.visible = true; });
        lower.visible = false;
        upper.visible = false;
        g.frame();
        g.frame();
        expect(log).toEqual([]);
        expect(g.focused()).toBe('T');
    });

    it('tells back to a window an accept opened on the same frame', () => {
        let lower!: TBox;
        let upper!: TBox;
        const g = game((out, scopes) => {
            useSpawn(() => {
                lower = getActiveBox()!;
                useSpawn(Group, 'Lower')({ names: ['Open'], out, scope: { modal: true }, scopes });
            }, 'LowerWindow')();
            useSpawn(() => {
                upper = getActiveBox()!;
                upper.visible = false;
                useSpawn(Group, 'Upper')({ names: ['U'], out, scope: { modal: true }, scopes });
            }, 'UpperWindow')();
        });
        g.out.Open!.onPress(() => { upper.visible = true; });
        g.scopes.Lower!.onBack(() => { lower.visible = false; });
        g.scopes.Upper!.onBack(() => { upper.visible = false; });
        g.tap('ArrowDown');
        g.key('Enter');
        g.key('Escape');
        g.frame();
        expect(lower.visible).toBe(true);
    });
});

describe('the focus asked before a button has its place', () => {
    const NAMES = ['a', 'b', 'c'];

    it('comes to it once a scene being built is laid out', () => {
        const answers: boolean[] = [];
        const g = game((out) => {
            useSpawn(Group, 'List')({ names: NAMES, out });
            answers.push(focusUi(out.b!.box));
        });
        g.frame();
        g.frame();
        expect(answers).toEqual([false]);
        expect([g.out.a!.focused, g.out.b!.focused, g.out.b!.focusShown]).toEqual([false, true, true]);
    });

    it('comes to the first of a group asked while it is built, or the one it starts on', () => {
        for (const defaultFocus of [undefined, 'c']) {
            const g = game((out, scopes) => {
                useSpawn(Group, 'List')({ names: NAMES, out, scope: { defaultFocus }, scopes });
                scopes.List!.focusFirst();
            });
            g.frame();
            g.frame();
            expect(NAMES.filter((name) => g.out[name]!.focused)).toEqual([defaultFocus ?? 'a']);
        }
    });

    it('comes to one in a part just shown for the first time, away from the one that had it', () => {
        let part!: TBox;
        const g = game((out) => {
            useSpawn(Group, 'List')({ names: ['a'], out });
            useSpawn(() => {
                useUi();
                part = getActiveBox()!;
                useSpawn(Group, 'Inside')({ names: ['b', 'c'], out });
            })();
            part.visible = false;
        });
        g.frame();
        g.out.a!.focus();
        part.visible = true;
        focusUi(g.out.c!.box);
        g.frame();
        g.frame();
        expect(NAMES.filter((name) => g.out[name]!.focused)).toEqual(['c']);
    });

    it('is the one asked for, not the first, in a window that comes with it', () => {
        const heard: string[] = [];
        const g = game((out, scopes) => {
            useSpawn(Group, 'Window')({ names: NAMES, out, scope: { modal: true }, scopes });
            for (const name of NAMES) out[name]!.onFocus(() => heard.push(name));
            focusUi(out.b!.box);
        });
        for (let i = 0; i < 4; i++) g.frame();
        expect(heard).toEqual(['b']);
    });

    it('is not given once it was asked for another, taken away, or its button cannot have it', () => {
        const ways: Record<string, (g: ReturnType<typeof game>) => void> = {
            another: ({ out }) => void focusUi(out.a!.box),
            blur: ({ ui }) => ui().blur(),
            clicked: ({ point }) => { point('pointermove', 15, 15); point('pointerdown', 15, 15); point('pointerup', 15, 15); },
            hidden: ({ out }) => { out.b!.box.visible = false; },
            disabled: ({ out }) => { out.b!.disabled = true; },
            destroyed: ({ out }) => destroy(out.b!.box),
        };
        for (const [way, act] of Object.entries(ways)) {
            const g = game((out) => {
                useSpawn(Group, 'List')({ names: NAMES, out });
                focusUi(out.b!.box);
            });
            act(g);
            g.frame();
            g.frame();
            g.out.b!.box.visible = true;
            g.out.b!.disabled = false;
            g.frame();
            g.frame();
            expect([way, NAMES.filter((name) => g.out[name]!.focused)]).toEqual([way, way === 'another' || way === 'clicked' ? ['a'] : []]);
        }
    });

    it('presses what the player saw with the focus, not the one asked for that comes on that frame', () => {
        let part!: TBox;
        const presses: string[] = [];
        const g = game((out) => {
            useSpawn(Group, 'List')({ names: ['a'], out });
            useSpawn(() => {
                useUi();
                part = getActiveBox()!;
                useSpawn(Group, 'Inside')({ names: ['c'], out });
            })();
            part.visible = false;
            for (const name of ['a', 'c']) out[name]!.onPress(() => presses.push(name));
        });
        g.frame();
        g.out.a!.focus();
        part.visible = true;
        focusUi(g.out.c!.box);
        g.frame();
        g.tap('Enter');
        expect([presses, g.focused()]).toEqual([['a'], 'a']);
    });

    it('is given up for a direction held down, on any frame of its repeat', () => {
        for (let wait = 20; wait < 40; wait++) {
            let part!: TBox;
            const heard: string[] = [];
            const g = game((out) => {
                useSpawn(Group, 'List')({ names: ['a', 'b', 'c', 'x', 'y'], out });
                useSpawn(() => {
                    useUi();
                    part = getActiveBox()!;
                    useSpawn(Group, 'Inside')({ names: ['d', 'e'], out });
                })();
                part.visible = false;
                out.d!.onFocus(() => heard.push('d'));
            });
            g.out.a!.focus();
            g.key('ArrowDown');
            for (let i = 0; i < wait; i++) g.frame();
            const before = g.focused();
            part.visible = true;
            focusUi(g.out.d!.box);
            g.frame();
            g.frame();
            g.key('ArrowDown', 'keyup');
            // It moved on the way it was held, or got what was asked: never both on one frame.
            expect(g.focused() === 'e' && heard.length > 0 ? `${before} d e` : 'one').toBe('one');
        }
    });

    it('is given up by a button disabled while it waited', () => {
        let part!: TBox;
        const g = game((out) => {
            useSpawn(Group, 'List')({ names: ['a'], out });
            useSpawn(() => {
                useUi();
                part = getActiveBox()!;
                useSpawn(Group, 'Inside')({ names: ['b'], out });
            })();
            part.visible = false;
        });
        g.out.a!.focus();
        part.visible = true;
        focusUi(g.out.b!.box);
        g.out.b!.disabled = true;
        g.frame();
        g.out.b!.disabled = false;
        g.frame();
        g.frame();
        expect(g.focused()).toBe('a');
    });

    it('is not kept for a group already laid out whose scene is paused', () => {
        const g = game((out, scopes) => useSpawn(Group, 'List')({ names: NAMES, out, scope: { defaultFocus: 'b' }, scopes }));
        g.frame();
        const scene = g.root().parent!;
        setScenePaused(g.store, scene, true);
        g.scopes.List!.focusFirst();
        g.frame();
        setScenePaused(g.store, scene, false);
        g.frame();
        g.frame();
        expect(g.focused()).toBe(null);
    });

    it('is never waited for by a button hidden when asked', () => {
        const g = game((out) => {
            useSpawn(Group, 'List')({ names: NAMES, out });
            out.b!.box.visible = false;
            focusUi(out.b!.box);
        });
        g.frame();
        g.out.b!.box.visible = true;
        g.frame();
        g.frame();
        expect(g.out.b!.focused).toBe(false);
    });
});
