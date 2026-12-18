import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createText } from '../src/gameobjects/text';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { getActiveBox, withActiveBox } from '../src/store/active_box';
import { withActiveGame } from '../src/store/active_game';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { destroy } from '../src/destroy';
import { watchReports } from '../src/events/reports';
import { applyStoreDocs, clearGameStores, createGameStore, getGameStore, parseStoreDoc } from '../src/game_store';
import { focusUi, useButton, useSlider, useUi, useUiBind, useUiList } from '../src/ui';
import { buttonOf, focusedButtonBox } from '../src/ui/focus';
import { writeUiBound } from '../src/ui/bind/ui_bind';
import { parseUiList } from '../src/ui/list/ui_list';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { previewListRows } from '../src/scene/document/scene_from_doc';
import { DEFAULT_FONT_KEY } from '../src/gameobjects/text/default_font';
import { createPixelTexture } from '../src/gameobjects/pixel_texture';
import { pixelsFromRows } from '../src/pixels';
import { createSpriteAtlas } from '../src/atlas/create_sprite_atlas';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TBox } from '../src/box';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TUiListHandle, TUiListOptions, TUiListRow, TUiStyle } from '../src/ui';

// The loop asks for the next frame: the test steps them itself.
(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

type TItem = { id: string; amount: number };
const item = (id: string, amount = 1): TItem => ({ id, amount });

let quiet: Array<ReturnType<typeof spyOn>> = [];
const silence = (how: 'warn' | 'error' = 'warn') => {
    const spy = spyOn(console, how).mockImplementation(() => {});
    quiet.push(spy);
    return spy;
};
afterEach(() => {
    for (const spy of quiet) spy.mockRestore();
    quiet = [];
    clearGameStores();
});

const textOf = (box: TBox): string | undefined => (box.drawables.find((drawable) => drawable.type === 'text') as TText | undefined)?.text;

const stepper = (store: ReturnType<typeof createTestGame>['store']) => {
    const ctx = createFrameContext();
    let now = 0;
    return (): void => {
        const prev = now;
        now += 1000 / 60;
        tick(store, ctx, now, prev);
    };
};

const key = (name: string, type: 'keydown' | 'keyup' = 'keydown'): void => {
    globalThis.dispatchEvent(Object.assign(new Event(type), { key: name }));
};

/** A list of buttons, its items' ids and amounts on them. */
const bag = (items: TItem[], options: Partial<TUiListOptions> = {}, style: TUiStyle = {}, Row?: (row: TUiListRow<TItem>) => unknown) => {
    const bagStore = createGameStore({ key: 'bag', state: { items } });
    const { store } = createTestGame({}, createFakeCanvas(320, 180));
    let box!: TBox;
    let list!: TUiListHandle<TItem>;
    let made = 0;
    const Slot = (): void => {
        made++;
        useUi({ width: 20, height: 10 });
        createText({ text: '?' });
        useButton();
        useUiBind({ from: 'row', field: 'amount', to: 'text' });
    };
    startTestScene(store, 'Level', () => {
        useSpawn(() => {
            useScreenSpace();
            useUi();
            useSpawn(() => {
                box = getActiveBox()!;
                useUi({ width: 100, ...style });
                list = useUiList<TItem>({ store: 'bag', field: 'items', key: 'id', ...options }, Row ?? Slot);
            }, 'List')();
        }, 'Root')();
        return createScene();
    });
    const frame = stepper(store);
    const tap = (name: string): void => {
        key(name);
        frame();
        key(name, 'keyup');
        frame();
    };
    return { store, bagStore, box: () => box, list: () => list, made: () => made, frame, tap, ids: () => list.rows.map((row) => row.item.id) };
};

describe('ui list', () => {
    it('makes a box per item from the start, laid out in order', () => {
        const g = bag([item('a', 3), item('b', 4)]);
        expect(g.box().children.map(textOf)).toEqual(['3', '4']);
        expect(g.box().children.map((child) => child.ui!.y)).toEqual([0, 10]);
        expect(g.list().rows[1]).toMatchObject({ index: 1, key: 'b', item: { id: 'b' } });
    });

    it('follows its store before the next frame is drawn, keeping the boxes of the items that stay', () => {
        const g = bag([item('a'), item('b'), item('c')]);
        const [a, b, c] = g.box().children;
        g.bagStore.set((s) => {
            s.items = [s.items[2]!, item('d', 9), s.items[0]!];
            s.items[0]!.amount = 7;
        });
        g.bagStore.set((s) => { s.items[2]!.amount = 8; });
        expect(g.box().children).toEqual([a!, b!, c!]);
        g.frame();
        expect(g.ids()).toEqual(['c', 'd', 'a']);
        expect(g.box().children[0]).toBe(c!);
        expect(g.box().children[2]).toBe(a!);
        expect(b!.destroyed).toBe(true);
        expect(g.box().children.map(textOf)).toEqual(['7', '9', '8']);
        expect(g.box().children.map((child) => child.ui!.y)).toEqual([0, 10, 20]);
        expect(g.made()).toBe(4);
    });

    it('takes an item as its place when there is no key', () => {
        const g = bag([item('a', 1), item('b', 2)], { key: undefined });
        const [first] = g.box().children;
        g.bagStore.set((s) => { s.items.shift(); });
        g.frame();
        expect(g.box().children).toEqual([first!]);
        expect(textOf(first!)).toBe('2');
        expect(g.list().rows[0]!.key).toBe(0);
    });

    it('shows every item when two have the same key or one has none, and says so once', () => {
        const said = silence();
        const g = bag([item('a', 1), item('a', 2), { amount: 3 } as TItem]);
        expect(g.box().children.map(textOf)).toEqual(['1', '2', '3']);
        g.bagStore.set((s) => { s.items[0]!.amount = 5; });
        g.frame();
        expect(g.box().children.map(textOf)).toEqual(['5', '2', '3']);
        expect(said.mock.calls.filter(([words]) => String(words).includes('useUiList')).length).toBe(2);
    });

    it('waits for its store to be made, and shows its empty box only while it holds nothing', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        let box!: TBox;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                box = getActiveBox()!;
                useUi();
                useUiList({ store: 'late', field: 'items', empty: 'Nothing' }, () => { useUi(); });
                useSpawn(() => { useUi(); }, 'Nothing')();
            })();
            return createScene();
        });
        const frame = stepper(store);
        frame();
        const nothing = (): boolean => box.children.find((child) => child.name === 'Nothing')!.visible;
        expect(nothing()).toBe(false);
        const late = createGameStore({ key: 'late', state: { items: [] as TItem[] } });
        frame();
        expect(nothing()).toBe(true);
        late.set((s) => { s.items.push(item('a')); });
        frame();
        expect(nothing()).toBe(false);
        expect(box.children.length).toBe(2);
        // Its rows are first in it.
        expect(box.children[1]!.name).toBe('Nothing');
    });

    it('tells which row a button was pressed in, and its plain fields in a report', () => {
        const g = bag([item('a'), item('b', 5)]);
        const heard: unknown[] = [];
        const told: unknown[] = [];
        g.list().onPress((press) => {
            heard.push([press.key, press.index, press.item.amount, press.button === press.box]);
            g.bagStore.set((s) => { s.items.splice(press.index, 1); });
        });
        watchReports(g.box(), (name, payload) => { if (name === 'row-press') told.push(payload); });
        focusUi(g.box().children[1]!);
        g.tap('Enter');
        expect(heard).toEqual([['b', 1, 5, true]]);
        expect(told).toEqual([{ id: 'b', amount: 5, key: 'b', index: 1, button: 'Slot' }]);
        expect(g.ids()).toEqual(['a']);
    });

    it('tells the row that was pressed though its own button takes it out first', () => {
        const g = bag([item('a', 1), item('b', 2)], { key: undefined }, {}, () => {
            useUi({ width: 20, height: 10 });
            useButton().onPress(() => g.bagStore.set((s) => { s.items.shift(); }));
        });
        const told: unknown[] = [];
        g.list().onPress((press) => told.push(press.item.id));
        watchReports(g.box(), (name, payload) => { if (name === 'row-press') told.push((payload as TItem).id); });
        focusUi(g.box().children[0]!);
        g.tap('Enter');
        expect(told).toEqual(['a', 'a']);
        expect(g.ids()).toEqual(['b']);
    });

    it('moves the focus by the lines seen when what it shows while empty takes one', () => {
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        createGameStore({ key: 'none', state: { items: [] } });
        const buttons: Record<string, TBox> = {};
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ columns: 3, width: 150 });
                useUiList({ store: 'none', field: 'items', empty: 'Nothing' }, () => { useUi(); });
                useSpawn(() => { useUi({ height: 10 }); }, 'Nothing')();
                for (const name of ['A', 'B', 'C']) {
                    useSpawn(() => {
                        buttons[name] = getActiveBox()!;
                        useUi({ height: 10 });
                        useButton();
                    }, name)();
                }
            }, 'List')();
            return createScene();
        });
        const frame = stepper(store);
        frame();
        focusUi(buttons.A!);
        key('ArrowDown');
        frame();
        key('ArrowDown', 'keyup');
        frame();
        key('ArrowDown');
        frame();
        key('ArrowDown', 'keyup');
        // B and C are beside it, not under it.
        expect(focusedButtonBox(store)?.name).toBe('A');
    });

    it('passes the focus of a row that goes to the next one, and to the one before when it was the last', () => {
        const g = bag([item('a'), item('b'), item('c')]);
        g.frame();
        focusUi(g.box().children[1]!);
        const take = (id: string): void => {
            g.bagStore.set((s) => { s.items = s.items.filter((each) => each.id !== id); });
            g.frame();
        };
        const c = g.box().children[2]!;
        take('b');
        expect(focusedButtonBox(g.store)).toBe(c);
        take('c');
        expect(focusedButtonBox(g.store)).toBe(g.box().children[0]!);
        take('a');
        expect(focusedButtonBox(g.store)).toBe(null);
    });

    it('passes the focus to the row in its place when every item is another', () => {
        const g = bag([item('a'), item('b'), item('c')]);
        g.frame();
        focusUi(g.box().children[2]!);
        g.bagStore.set((s) => { s.items = [item('x'), item('y')]; });
        g.frame();
        g.frame();
        expect(focusedButtonBox(g.store)).toBe(g.box().children[1]!);
    });

    it('passes the focus to a button of a new row whose own box is no part of the UI', () => {
        const g = bag([item('a')], {}, {}, () => {
            useSpawn(() => {
                useUi({ width: 20, height: 10 });
                useButton();
            }, 'Press')();
        });
        g.frame();
        const button = () => g.box().children[0]!.children[0]!;
        focusUi(button());
        expect(focusedButtonBox(g.store)).toBe(button());
        g.bagStore.set((s) => { s.items = [item('b')]; });
        g.frame();
        g.frame();
        expect(focusedButtonBox(g.store)).toBe(button());
    });

    it('keeps the focus on the same button of the next row, one that can be pressed', () => {
        const Card = (): void => {
            useUi({ direction: 'row' });
            for (const name of ['Buy', 'Sell']) {
                useSpawn(() => {
                    useUi({ width: 20, height: 10 });
                    useButton();
                    if (name === 'Sell') useUiBind({ from: 'row', field: 'amount', to: 'disabled', when: { op: '<', value: 1 } });
                }, name)();
            }
        };
        const g = bag([item('a'), item('b', 0), item('c')], {}, {}, Card);
        g.frame();
        expect(buttonOf(g.box().children[1]!.children[1]!)!.options.disabled).toBe(true);
        focusUi(g.box().children[0]!.children[1]!);
        const [, b, c] = g.box().children;
        g.bagStore.set((s) => { s.items.shift(); });
        g.frame();
        // Sell cannot be pressed in b: its other button.
        expect(focusedButtonBox(g.store)).toBe(b!.children[0]!);
        focusUi(b!.children[0]!);
        g.bagStore.set((s) => { s.items.shift(); });
        g.frame();
        expect(focusedButtonBox(g.store)).toBe(c!.children[0]!);
    });

    it('passes the focus to a row as it is after the same change, not as it was', () => {
        const Slot = (): void => {
            useUi({ width: 20, height: 10 });
            useButton();
            useUiBind({ from: 'row', field: 'amount', to: 'disabled', when: { op: '<', value: 1 } });
        };
        const g = bag([item('a'), item('b'), item('c')], {}, {}, Slot);
        g.frame();
        focusUi(g.box().children[0]!);
        const c = g.box().children[2]!;
        g.bagStore.set((s) => {
            s.items.shift();
            s.items[0]!.amount = 0;
        });
        g.frame();
        expect(focusedButtonBox(g.store)).toBe(c);
    });

    it('keeps each item its own box though its key is the word a place goes by', () => {
        silence();
        const g = bag([{ amount: 1 } as TItem, item('#0', 2)]);
        const [, kept] = g.box().children;
        expect(g.list().rows.map((row) => row.key)).toEqual(['#0#', '#0']);
        g.bagStore.set((s) => { s.items.shift(); });
        g.frame();
        expect(g.box().children).toEqual([kept!]);
        // Now one with no key, which goes by the same word: another item, so another box.
        g.bagStore.set((s) => { s.items = [{ amount: 3 } as TItem]; });
        g.frame();
        expect(g.list().rows[0]!.key).toBe('#0');
        expect(kept!.destroyed).toBe(true);
    });

    it('passes the focus over a row that is hidden, one never laid out too', () => {
        const Slot = (): void => {
            useUi({ width: 20, height: 10 });
            useButton();
            useUiBind({ from: 'row', field: 'amount', to: 'visible', when: { op: '>', value: 0 } });
        };
        const g = bag([item('a'), item('b', 0), item('c')], {}, {}, Slot);
        g.frame();
        focusUi(g.box().children[0]!);
        const c = g.box().children[2]!;
        g.bagStore.set((s) => { s.items.shift(); });
        g.frame();
        g.frame();
        expect(focusedButtonBox(g.store)).toBe(c);
    });

    it('keeps the box of an item that goes by its place when another comes whose key is that word', () => {
        silence();
        const g = bag([{ amount: 1 } as TItem]);
        const [first] = g.box().children;
        g.bagStore.set((s) => { s.items.push(item('#0', 2)); });
        g.frame();
        expect(g.box().children[0]).toBe(first!);
        expect(g.list().rows.map((row) => row.key)).toEqual(['#0#', '#0']);
        expect(g.made()).toBe(2);
    });

    it('hides the box it shows while empty also when another is made in its place', () => {
        const g = bag([item('a')], { empty: 'Nothing' });
        const make = (): TBox => {
            let made!: TBox;
            withActiveGame(g.store, () => withActiveBox(g.store, g.box(), () => useSpawn(() => {
                made = getActiveBox()!;
                useUi();
            }, 'Nothing')()));
            g.frame();
            return made;
        };
        const first = make();
        expect(first.visible).toBe(false);
        destroy(first as never);
        g.frame();
        expect(make().visible).toBe(false);
    });

    it('writes to the item in its place when two have the same key, though both were made anew', () => {
        silence();
        const g = bag([item('a', 1), item('a', 2)], {}, {}, () => {
            useUi({ width: 50, height: 10 });
            useSlider({ max: 10 });
            useUiBind({ from: 'row', field: 'amount', to: 'value' });
        });
        const second = g.box().children[1]!;
        g.bagStore.set((s) => { s.items = [item('a', 3), item('a', 4)]; });
        expect(writeUiBound(second, 6)).toBe(true);
        expect(g.bagStore.state.items).toEqual([item('a', 3), item('a', 6)]);
    });

    it('writes what the player sets in a row into its item, wherever it is by then', () => {
        let slider!: TBox;
        const Volume = (row: TUiListRow<TItem>): void => {
            useUi({ width: 50, height: 10 });
            if (row.key === 'b') slider = getActiveBox()!;
            useSlider({ max: 10 });
            useUiBind({ from: 'row', field: 'amount', to: 'value' });
        };
        const g = bag([item('a'), item('b')], {}, {}, Volume);
        g.bagStore.set((s) => { s.items.reverse(); });
        expect(writeUiBound(slider, 6)).toBe(true);
        expect(g.bagStore.state.items).toEqual([item('b', 6), item('a')]);
        g.bagStore.set((s) => { s.items = [item('a')]; });
        expect(writeUiBound(slider, 9)).toBe(false);
        expect(g.bagStore.state.items).toEqual([item('a')]);
    });

    it('shows a picture by its file or its key, and hides one with none', () => {
        const Icon = (): void => {
            useUi();
            createSprite({ width: 8, height: 8 });
            useUiBind({ from: 'row', field: 'id', to: 'image' });
        };
        const g = bag([item('items/potion.png'), item('')], { key: undefined }, {}, Icon);
        const sprites = g.box().children.map((child) => child.drawables[0] as TSprite);
        expect(sprites[0]!.texture?.src).toContain('items/potion.png');
        expect(sprites.map((sprite) => sprite.visible !== false)).toEqual([true, false]);
        g.bagStore.set((s) => { s.items.reverse(); });
        g.frame();
        expect(sprites.map((sprite) => sprite.visible !== false)).toEqual([false, true]);
    });

    it('loads a picture whose file has no ending, and waits for a word that is the key of one to come', () => {
        const Icon = (): void => {
            useUi();
            createSprite({ width: 8, height: 8 });
            useUiBind({ from: 'row', field: 'id', to: 'image' });
        };
        const g = bag([item('/icons/potion'), item('sword')], {}, {}, Icon);
        g.frame();
        expect(g.box().children.map((child) => (child.drawables[0] as TSprite).texture?.src)).toEqual(['/icons/potion', undefined]);
    });

    it('goes back to its sheet for a frame after a picture of its own', () => {
        let picture: unknown;
        const g = bag([item('a', 0)], {}, {}, () => {
            useUi();
            const texture = createPixelTexture(pixelsFromRows(['rg'], { r: '#ff0000', g: '#00ff00' }));
            picture = texture;
            createSprite({ atlas: createSpriteAtlas({ texture, columns: 2 }) });
            useUiBind({ from: 'row', field: 'amount', to: 'image' });
        });
        const sprite = g.box().children[0]!.drawables[0] as TSprite;
        const sheet = sprite.atlas;
        const show = (amount: unknown): void => {
            g.bagStore.set((s) => { s.items[0]!.amount = amount as number; });
            g.frame();
        };
        show('portrait.png');
        expect([sprite.atlas, sprite.texture?.src?.includes('portrait.png')]).toEqual([undefined, true]);
        show(1);
        expect(sprite.atlas).toBe(sheet);
        expect(sprite.frame).toBe(1);
        expect(sprite.texture === picture).toBe(true);
        expect(sprite.uvOffset!.x).toBeCloseTo(0.5, 1);
    });

    it('goes on when a row made later throws, and stops when its box goes', () => {
        const said = silence('error');
        const Bad = (row: TUiListRow<TItem>): void => {
            useUi();
            if (row.key === 'bad') throw new Error('no');
        };
        const g = bag([item('a')], {}, {}, Bad);
        g.bagStore.set((s) => { s.items.push(item('bad'), item('c')); });
        g.frame();
        g.frame();
        expect(g.list().rows.length).toBe(3);
        expect(said.mock.calls.length).toBe(1);
        destroy(g.box() as never);
        g.frame();
        g.bagStore.set((s) => { s.items.push(item('d')); });
        g.frame();
        expect(g.list().rows.length).toBe(3);
    });

    it('is as many rows as its items after a change made while a row is made', () => {
        const g = bag([item('a')], {}, {}, (row) => {
            useUi();
            if (row.key === 'b') g.bagStore.set((s) => { if (s.items.length < 3) s.items.push(item('c')); });
        });
        g.bagStore.set((s) => { s.items.push(item('b')); });
        g.frame();
        g.frame();
        expect(g.ids()).toEqual(['a', 'b', 'c']);
        expect(g.box().children.length).toBe(3);
    });
});

describe('a list in a scene document', () => {
    const scene = () => parseSceneDoc({
        format: SCENE_FORMAT, version: 1, name: 'Bag', assets: [],
        root: {
            id: 'root', name: 'Bag', components: [], children: [{
                id: 'list', name: 'List', components: [
                    { type: 'ui', id: 'u', columns: 2, width: 100 },
                    { type: 'list', id: 'l', store: 'bag', field: 'items', key: 'id', empty: 'Nothing', nonsense: 1 },
                ],
                children: [
                    { id: 'nothing', name: 'Nothing', components: [{ type: 'ui', id: 'nu' }], children: [] },
                    {
                        id: 'slot', name: 'Slot', components: [
                            { type: 'ui', id: 'su' },
                            { type: 'text', id: 'st', text: 'NAME', font: DEFAULT_FONT_KEY },
                            { type: 'bind', id: 'sb', from: 'row', field: 'id', to: 'text' },
                        ], children: [],
                    },
                ],
            }],
        },
    }, 'bag.scene');
    const stores = () => applyStoreDocs([parseStoreDoc({
        format: 'nacatamalon-store', version: 2, key: 'bag',
        fields: [{ name: 'items', type: 'list', columns: [{ name: 'id', type: 'string' }], value: [{ id: 'potion' }, { id: 'sword' }, { id: 'key' }] }],
    }, 'bag.store')]);

    it('reads only a list that says its store and its field', () => {
        expect(parseUiList({ store: ' bag ', field: 'items', key: '', empty: 3 })).toEqual({ store: 'bag', field: 'items' });
        expect(parseUiList({ store: 'bag' })).toBeNull();
    });

    it('makes its rows of its first box, and is written down as it was', () => {
        void stores();
        const doc = scene();
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        const root = startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene')) as unknown as TBox;
        const list = store.get('world').scenes[0]!.children[0]!;
        expect(list.children.map(textOf)).toEqual(['potion', 'sword', 'key', undefined]);
        expect(list.children.map((child) => [child.ui!.x, child.visible])).toEqual([[0, true], [50, true], [0, true], [0, false]]);
        expect(new Set(list.children.map((child) => child.id)).size).toBe(4);
        const written = serializeScene(store.get('world').scenes[0]!).root.children[0]!;
        expect(written.components.find((component) => component.type === 'list')).toEqual({ type: 'list', id: 'l', store: 'bag', field: 'items', key: 'id', empty: 'Nothing' });
        expect(written.children.map((child) => child.name)).toEqual(['Slot', 'Nothing']);
        expect(written.children[0]).toEqual(doc.root.children[0]!.children[1]!);
        expect(root).toBeDefined();
        getGameStore('bag')!.set((s) => { (s.items as unknown[]).length = 0; });
        stepper(store)();
        expect(list.children.map((child) => [child.name, child.visible])).toEqual([['Nothing', true]]);
    });

    it('is written down with the files its rows are made with, though it holds nothing', () => {
        silence();
        const doc = scene();
        const picture = { type: 'texture' as const, key: 'frame', src: 'ui/frame.png', mipmaps: true as const };
        const motion = { type: 'motion' as const, key: 'frame', src: 'ui/frame.motion' };
        const kept = { type: 'texture' as const, key: 'noted', src: 'ui/noted.png' };
        const shader = { type: 'shader' as const, key: 'fx', src: 'ui/fx.wgsl' };
        // Files of several types by one key: those its fields name, and only those.
        doc.assets.push({ type: 'particles', key: 'frame', src: 'ui/frame.particles' }, { type: 'particles', key: 'fx', src: 'ui/fx.particles' }, motion, picture, kept, shader, { type: 'texture', key: 'other', src: 'ui/other.png' });
        const row = doc.root.children[0]!.children[1]!;
        row.components.push(...parseSceneDoc({ ...doc, root: { id: 'r', name: 'r', children: [], components: [
            { type: 'sprite', id: 'sp', texture: 'frame', width: 8, height: 8 },
            { type: 'motion', id: 'mo', motion: 'frame' },
        ] } }, 'x').root.components);
        // A field by a name every object has.
        row.extra = { constructor: 'noted', material: { effect: 'fx' } };
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene'));
        expect(serializeScene(store.get('world').scenes[0]!).assets).toEqual([picture, motion, kept, { type: 'particles', key: 'fx', src: 'ui/fx.particles' }, shader]);
        // Another document's file by a key this one has: the first loaded is the one shown.
        const other = { ...doc, name: 'Other', assets: [{ type: 'texture', key: 'frame', src: 'ui/another.png' }], root: { id: 'o', name: 'Other', components: [], children: [] } };
        startTestScene(store, 'Other', sceneFromDoc(parseSceneDoc(other, 'other.scene'), 'other.scene'));
        expect(serializeScene(store.get('world').scenes[0]!).assets).toEqual([picture, motion, kept, { type: 'particles', key: 'fx', src: 'ui/fx.particles' }, shader]);
    });

    it('finds the shape a row keeps to though it comes later in its scene', () => {
        void stores();
        const said = silence();
        const doc = scene();
        const [list] = doc.root.children;
        const more = parseSceneDoc({ ...doc, root: {
            id: 'r', name: 'r', components: [{ type: 'mask', id: 'm', by: 'shape' }], children: [{ id: 'shape', name: 'Shape', components: [], children: [] }],
        } }, 'x').root;
        list!.children[1]!.components.push(more.components[0]!);
        doc.root.children.push(more.children[0]!);
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene'));
        const [box, shape] = store.get('world').scenes[0]!.children;
        expect(box!.children.slice(0, 3).map((row) => row.mask!.by === shape)).toEqual([true, true, true]);
        getGameStore('bag')!.set((s) => { (s.items as unknown[]).push({ id: 'late' }); });
        stepper(store)();
        expect(box!.children[3]!.mask!.by).toBe(shape!);
        expect(said.mock.calls.length).toBe(0);
    });

    it('finds the shape of a list in a row made later, though it comes after that list in the row', () => {
        applyStoreDocs([parseStoreDoc({
            format: 'nacatamalon-store', version: 2, key: 'bag',
            fields: ['outer', 'inner'].map((name) => ({ name, type: 'list', columns: [{ name: 'id', type: 'string' }], value: name === 'inner' ? [{ id: 'x' }] : [] })),
        }, 'bag.store')]);
        const box = (id: string, components: object[], children: object[] = []) => ({ id, name: id, components: components.map((c, i) => ({ id: `${id}${i}`, ...c })), children });
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Bag', assets: [],
            root: box('root', [], [box('outer', [{ type: 'ui' }, { type: 'list', store: 'bag', field: 'outer' }], [
                box('row', [{ type: 'ui' }], [
                    box('inner', [{ type: 'ui' }, { type: 'list', store: 'bag', field: 'inner' }], [box('cell', [{ type: 'ui' }, { type: 'mask', by: 'shape' }])]),
                    box('shape', []),
                ]),
            ])]),
        }, 'bag.scene');
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene'));
        getGameStore('bag')!.set((s) => { (s.outer as unknown[]).push({ id: 'late' }); });
        stepper(store)();
        const [inner, shape] = store.get('world').scenes[0]!.children[0]!.children[0]!.children;
        expect(inner!.children[0]!.mask!.by).toBe(shape!);
    });

    it('gives what it shows while empty a whole line of its grid', () => {
        const doc = scene();
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene', { scripts: 'attach' }));
        const list = store.get('world').scenes[0]!.children[0]!;
        previewListRows(list, doc.root.children[0]!.children[1]!, list.children[1]!, [{ id: 'potion' }, { id: 'sword' }]);
        stepper(store)();
        expect(list.children.map((child) => [child.name, child.ui!.x, child.ui!.width])).toEqual([
            ['Nothing', 0, 100], ['Slot', 0, 50], ['Slot', 50, 50], ['Slot', 0, 50],
        ]);
    });

    it('only shown, keeps its box as written, with rows an editor asks for that are not written down', () => {
        const doc = scene();
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene', { scripts: 'attach' }));
        const list = store.get('world').scenes[0]!.children[0]!;
        const frame = stepper(store);
        frame();
        const slot = list.children[1]!;
        expect(list.children.map(textOf)).toEqual([undefined, 'NAME']);
        const template = doc.root.children[0]!.children[1]!;
        expect(previewListRows(list, template, slot, [{ id: 'potion' }, { id: 'sword' }]).length).toBe(2);
        frame();
        expect(list.children.map(textOf)).toEqual([undefined, 'NAME', 'potion', 'sword']);
        const names = () => serializeScene(store.get('world').scenes[0]!).root.children[0]!.children.map((child) => child.name);
        expect(names()).toEqual(['Nothing', 'Slot']);
        previewListRows(list, template, slot, [{ id: 'key' }]);
        expect(list.children.map(textOf)).toEqual([undefined, 'NAME', 'key']);
        previewListRows(list, template, slot, []);
        expect(list.children.length).toBe(2);
        expect(store.get('world').buildScripts).toBe('run');
    });

    it('says when it has no box to make its rows of', () => {
        void stores();
        const said = silence();
        const doc = scene();
        doc.root.children[0]!.children.pop();
        const { store } = createTestGame({}, createFakeCanvas(320, 180));
        startTestScene(store, 'Bag', sceneFromDoc(doc, 'bag.scene'));
        expect(said.mock.calls.some(([words]) => String(words).includes('no box in it'))).toBe(true);
    });
});
