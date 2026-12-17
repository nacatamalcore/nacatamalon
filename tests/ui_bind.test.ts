import { afterEach, describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createText } from '../src/gameobjects/text';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { clearGameStores, createGameStore } from '../src/game_store';
import { useButton, useSlider, useUi, useUiBind } from '../src/ui';
import { buttonOf } from '../src/ui/focus';
import { formatUiValue, parseUiBind, uiBoundNumbers, writeUiBound } from '../src/ui/bind/ui_bind';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createTestGame, startTestScene } from './helpers/test_game';
import { DEFAULT_FONT_KEY } from '../src/gameobjects/text/default_font';
import type { TFrameContext } from '../src/render/interface';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TBox } from '../src/box';
import type { TUiBindOptions } from '../src/ui';

type TStore = ReturnType<typeof createTestGame>['store'];

const frame = (store: TStore): void => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, 0);
};

/** The words of the box called Coins, wherever it is under `root`. */
const wordsIn = (root: TBox): TText => {
    const find = (box: TBox): TBox | undefined => (box.name === 'Coins' ? box : box.children.map(find).find((found) => found !== undefined));
    return find(root)!.drawables.find((drawable) => drawable.type === 'text') as TText;
};

afterEach(() => {
    clearGameStores();
});

/** A box with a text and a button, bound as `binds` say. */
const bound = (binds: TUiBindOptions[]) => {
    const { store } = createTestGame();
    let box!: TBox;
    let text!: TText;
    startTestScene(store, 'Level', () => {
        useSpawn(() => {
            box = getActiveBox()!;
            useUi();
            text = createText({ text: '?' });
            useButton();
            for (const bind of binds) useUiBind(bind);
        })();
        return createScene();
    });
    return { store, box: () => box, text: () => text };
};

describe('ui bindings', () => {
    it('stops the bindings of a scene whose body failed', () => {
        const player = createGameStore({ key: 'player', state: { n: 1 } });
        const { store } = createTestGame();
        let text!: TText;
        expect(() => startTestScene(store, 'Broken', () => {
            useSpawn(() => {
                useUi();
                text = createText({ text: '?' });
                useUiBind({ store: 'player', field: 'n', to: 'text' });
            })();
            throw new Error('broken');
        })).toThrow('broken');
        expect(text.text).toBe('1');
        player.set((state) => { state.n = 2; });
        frame(store);
        expect(text.text).toBe('1');
    });

    it('marks a toggle from a store, and writes back what the player pressed', () => {
        const settings = createGameStore({ key: 'settings', state: { music: true } });
        const { store } = createTestGame();
        let box!: TBox;
        let toggle!: ReturnType<typeof useButton>;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                box = getActiveBox()!;
                useUi();
                toggle = useButton({ toggle: true });
                useUiBind({ store: 'settings', field: 'music', to: 'selected' });
            })();
            return createScene();
        });
        frame(store);
        expect(buttonOf(box)!.options.selected).toBe(true);
        settings.set((state) => { state.music = false; });
        frame(store);
        expect(toggle.selected).toBe(false);
        // Turned on (as a press of the player's turns it): so is the field.
        toggle.selected = true;
        frame(store);
        expect(settings.get().music).toBe(true);
        expect(toggle.selected).toBe(true);
        expect(parseUiBind({ store: 'settings', field: 'music', to: 'selected' })).toMatchObject({ to: 'selected' });
    });

    it('writes on a text and a button made after it', () => {
        createGameStore({ key: 'player', state: { n: 42, out: true } });
        const { store } = createTestGame();
        let text!: TText;
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                box = getActiveBox()!;
                useUi();
                useUiBind({ store: 'player', field: 'n', to: 'text' });
                useUiBind({ store: 'player', field: 'out', to: 'disabled' });
                text = createText({ text: '?' });
                useButton();
            })();
            return createScene();
        });
        frame(store);
        expect(text.text).toBe('42');
        expect(buttonOf(box)!.options.disabled).toBe(true);
    });

    it('writes numbers as words the way it is told', () => {
        expect(formatUiValue(7, { digits: 3, prefix: 'x' })).toBe('x007');
        expect(formatUiValue(3.14159, { decimals: 2 })).toBe('3.14');
        expect(formatUiValue(0.5, { percent: true })).toBe('50%');
        expect(formatUiValue(0.256, { percent: true, decimals: 1 })).toBe('25.6%');
        expect(formatUiValue(95, { time: 'mm:ss' })).toBe('01:35');
        expect(formatUiValue(-4, { digits: 2 })).toBe('-04');
        expect(formatUiValue('Ana', { suffix: '!' })).toBe('Ana!');
        expect(formatUiValue(undefined, undefined)).toBe('');
    });

    it('shows a field as it changes, and stops with its box', () => {
        const player = createGameStore({ key: 'player', state: { coins: 3, hp: 50, alive: true } });
        const { box, text } = bound([
            { store: 'player', field: 'coins', to: 'text', format: { prefix: 'x', digits: 2 } },
            { store: 'player', field: 'hp', to: 'disabled', when: { op: '<', value: 20 } },
        ]);
        expect(text().text).toBe('x03');
        expect(buttonOf(box())!.options.disabled).toBe(false);
        player.set((state) => { state.coins = 12; state.hp = 10; });
        expect(text().text).toBe('x12');
        expect(buttonOf(box())!.options.disabled).toBe(true);
    });

    it('waits for a store made later', () => {
        const { store, box } = bound([{ store: 'later', field: 'shown', to: 'visible' }]);
        expect(box().visible).toBe(true);
        createGameStore({ key: 'later', state: { shown: false } });
        frame(store);
        expect(box().visible).toBe(false);
    });

    it('keeps the numbers a control reads, by a path into the state', () => {
        const stats = createGameStore({ key: 'stats', state: { player: { hp: 30, maxHp: 40 } } });
        const { box } = bound([
            { store: 'stats', field: 'player.hp', to: 'value' },
            { store: 'stats', field: 'player.maxHp', to: 'max' },
        ]);
        expect(uiBoundNumbers(box())).toMatchObject({ value: 30, max: 40 });
        stats.set((state) => { state.player.hp = 5; });
        expect(uiBoundNumbers(box())!.value).toBe(5);
    });

    it('is read from a scene document and written back, and writes nothing on a scene only shown', () => {
        createGameStore({ key: 'player', state: { coins: 9 } });
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Hud', assets: [],
            root: {
                id: 'root', name: 'Hud', transform: null, components: [],
                children: [{
                    id: 'coins', name: 'Coins', transform: null,
                    components: [
                        { type: 'text', id: 'words', text: 'x00', font: DEFAULT_FONT_KEY },
                        { type: 'bind', id: 'b1', store: 'player', field: 'coins', to: 'text', format: { prefix: 'x', digits: 2, nonsense: 1 } },
                        { type: 'bind', id: 'b2', store: 'player', to: 'text' },
                    ],
                    children: [],
                }],
            },
        }, 'scenes/hud.scene');
        const binds = doc.root.children[0]!.components.filter((component) => component.type === 'bind');
        expect(binds).toEqual([{ type: 'bind', id: 'b1', store: 'player', field: 'coins', to: 'text', format: { prefix: 'x', digits: 2 } }]);

        const { store } = createTestGame();
        const root = startTestScene(store, 'hud', () => {
            sceneFromDoc(doc, 'scenes/hud.scene', { scripts: 'attach' })();
            return createScene();
        });
        const words = wordsIn(root);
        expect(words.text).toBe('x00');
        const written = serializeScene(root);
        const coins = (node: typeof written.root): typeof written.root | undefined =>
            node.name === 'Coins' ? node : node.children.map(coins).find((found) => found !== undefined);
        expect(coins(written.root)!.components.find((component) => component.type === 'bind')).toEqual(binds[0]);

        const { store: playing } = createTestGame();
        const running = startTestScene(playing, 'hud', () => {
            sceneFromDoc(doc, 'scenes/hud.scene')();
            return createScene();
        });
        expect(wordsIn(running).text).toBe('x09');
    });

    it('reads and writes a field through a list in the state', () => {
        const party = createGameStore({ key: 'party', state: { players: [{ hp: 42, volume: 0.2 }] } });
        const { store, text } = bound([{ store: 'party', field: 'players.0.hp', to: 'text' }]);
        frame(store);
        expect(text().text).toBe('42');
        party.set((s) => {
            s.players[0].hp = 7;
        });
        frame(store);
        expect(text().text).toBe('7');
        let slider!: ReturnType<typeof useSlider>;
        startTestScene(store, 'Options', () => {
            useSpawn(() => {
                useUi({ width: 40, height: 6 });
                slider = useSlider({ min: 0, max: 1, step: 0.1 });
                useUiBind({ store: 'party', field: 'players.0.volume', to: 'value' });
            })();
            return createScene();
        });
        frame(store);
        expect(slider.value).toBeCloseTo(0.2);
        expect(writeUiBound(slider.box, 0.6)).toBe(true);
        expect(party.state.players[0].volume).toBe(0.6);
    });

    it('keeps what a disabled binding wrote when a control made after it says otherwise', () => {
        createGameStore({ key: 'settings', state: { locked: false } });
        const { store } = createTestGame();
        let button!: ReturnType<typeof useButton>;
        startTestScene(store, 'Options', () => {
            useSpawn(() => {
                useUi({ width: 40, height: 6 });
                button = useButton();
                useUiBind({ store: 'settings', field: 'locked', to: 'disabled' });
                useSlider({ disabled: true });
            })();
            return createScene();
        });
        frame(store);
        frame(store);
        expect(button.disabled).toBe(false);
    });

    it('reads only what binds something', () => {
        expect(parseUiBind({ store: 'a', field: 'b', to: 'colour' })).toBeNull();
        expect(parseUiBind({ store: 'a', field: 'b', to: 'visible', when: { op: '~', value: 1 } })).toEqual({ store: 'a', field: 'b', to: 'visible' });
    });
});
