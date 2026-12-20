import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { useLoadPack } from '../src/hooks/loaders/use_load_pack';
import { rootOf } from '../src/box';
import { createPack } from '../src/gameobjects/pack';
import { useReport } from '../src/hooks/events/use_report';
import { whenLoaded } from '../src/loaders/track_load';
import { clearScripts, registerScript } from '../src/scripts/script_registry';
import { createTestGame, startTestScene } from './helpers/test_game';
import { applyStoreDocs, clearGameStores, createGameStore, getGameStore, parseStoreDoc } from '../src/game_store';
import type { TLoadedPack } from '../src/loaders/pack';
import type { TBox } from '../src/box';

const tint = { r: 1, g: 1, b: 1, a: 1 };
const NOWHERE = { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 };

/**
 * A box file the way the editor saves one: its box is the only child of a container root.
 */
const boxFile = (name: string, components: unknown[], assets: unknown[] = []) => ({
    format: 'nacatamal-box',
    version: 2,
    box: {
        format: 'nacatamalon-scene',
        version: 1,
        name,
        assets,
        root: { id: `${name}-container`, name, transform: null, components: [], children: [{ id: name, name, transform: { ...NOWHERE }, components, children: [] }] },
    },
});

/**
 * An installed pack, as the import leaves it: its documents' paths start with `packs/<name>/`.
 */
const SIGNS = {
    'pack.json': {
        format: 'nacatamalon-pack',
        version: 1,
        name: 'signs',
        packVersion: '2.0.0',
        exports: { boxes: ['Signpost', 'Arrow'], scenes: [] },
        files: ['boxes/Signpost.box', 'boxes/Arrow.box', 'assets/sign.png'],
        requires: { actions: [{ name: 'talk', bindings: [{ type: 'key', key: 'e' }] }] },
    },
    'boxes/Signpost.box': boxFile('Signpost', [
        { type: 'sprite', id: 'face', texture: 'packs/signs/assets/sign.png', width: 16, height: 16, tint },
        { type: 'script', id: 'talk', ref: 'sign_talk', props: { bob: 3, label: 'HI' } },
    ], [{ type: 'texture', key: 'packs/signs/assets/sign.png', src: 'packs/signs/assets/sign.png' }]),
    'boxes/Arrow.box': boxFile('Arrow', [{ type: 'sprite', id: 'shaft', texture: null, width: 20, height: 4, tint }]),
};

let fetchSpy: ReturnType<typeof spyOn> | null = null;
let asked: string[] = [];

/**
 * Serves `files` under `/packs/<folder>/`, and a 1x1 picture for any `.png`.
 */
const serve = (folder: string, files: Record<string, unknown>): void => {
    asked = [];
    Object.assign(globalThis, {
        createImageBitmap: async () => ({ width: 1, height: 1, close: () => {} }),
        location: { href: 'http://nacatamalon.local/' },
    });
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (input: string) => {
        const url = String(input);
        asked.push(url);
        const path = url.replace(`/packs/${folder}/`, '');
        if (url.endsWith('.png')) return { ok: true, blob: async () => new Blob(['png']) };
        if (path in files) return { ok: true, json: async () => structuredClone(files[path]) };
        return { ok: false, status: 404 };
    }) as unknown as typeof fetch);
};

let warn: ReturnType<typeof spyOn>;
beforeEach(() => {
    warn = spyOn(console, 'warn').mockImplementation(() => {});
    clearScripts();
});
afterEach(() => {
    fetchSpy?.mockRestore();
    fetchSpy = null;
    warn.mockRestore();
    clearScripts();
});

const said = (): string => warn.mock.calls.map((call: unknown[]) => String(call[0])).join('\n');

describe('useLoadPack', () => {
    it('refuses to be called outside a scene body', () => {
        expect(() => useLoadPack({ src: '/packs/signs' })).toThrow('[NacatamalOn] useLoadPack');
    });

    it('hands back the pack at once, and fills in what it offers when it lands', async () => {
        serve('signs', SIGNS);
        const { store } = createTestGame();
        let pack!: TLoadedPack;
        const root = startTestScene(store, 'Level', () => {
            pack = useLoadPack({ src: '/packs/signs' });
            return createScene();
        });

        expect(pack.status).toBe('loading');
        expect(pack.src).toBe('/packs/signs/');
        // Counted with the scene's other loads, which is what `useLoadProgress` reads.
        expect(rootOf(root).loads).toContain(pack);

        await whenLoaded(pack);

        expect(pack.status).toBe('ready');
        expect(pack.name).toBe('signs');
        expect(pack.version).toBe('2.0.0');
        expect(pack.exports).toEqual({ boxes: ['Signpost', 'Arrow'], scenes: [] });
        // The box file's container is dropped: the box itself is what a copy is made of.
        expect(pack.boxes.Signpost!.root.name).toBe('Signpost');
    });

    it("finds the documents' pictures inside the pack's folder, wherever it is served", async () => {
        serve('shop', { ...SIGNS, 'pack.json': { ...SIGNS['pack.json'] } });
        const { store } = createTestGame();
        let pack!: TLoadedPack;
        startTestScene(store, 'Level', () => {
            pack = useLoadPack({ src: '/packs/shop/' });
            return createScene();
        });
        await whenLoaded(pack);

        // Installed as `packs/signs/…`, served from `/packs/shop/`: the prefix goes, the folder stays.
        const asset = pack.boxes.Signpost!.assets[0]!;
        expect(asset.type === 'texture' && asset.src).toBe('/packs/shop/assets/sign.png');
        // The key is left alone, so the sprite that names it still finds it.
        expect(asset.key).toBe('packs/signs/assets/sign.png');
    });

    it("finds every file its documents list inside the pack's folder: songs, motions, state machines and plugins' files too", async () => {
        const listed = [
            { type: 'song', key: 'packs/signs/music/a.song', src: 'packs/signs/music/a.song' },
            { type: 'motion', key: 'packs/signs/motions/a.motion', src: 'packs/signs/motions/a.motion' },
            { type: 'machine', key: 'packs/signs/machines/a.machine', src: 'packs/signs/machines/a.machine' },
            { type: 'plugin', kind: 'test-rig', key: 'packs/signs/rigs/a.json', src: 'packs/signs/rigs/a.json' },
        ];
        serve('shop', { ...SIGNS, 'pack.json': { ...SIGNS['pack.json'] }, 'boxes/Arrow.box': boxFile('Arrow', [], listed) });
        const { store } = createTestGame();
        let pack!: TLoadedPack;
        startTestScene(store, 'Level', () => {
            pack = useLoadPack({ src: '/packs/shop/' });
            return createScene();
        });
        await whenLoaded(pack);

        const srcs = pack.boxes.Arrow!.assets.map((asset) => ('src' in asset ? asset.src : null));
        expect(srcs).toEqual(['/packs/shop/music/a.song', '/packs/shop/motions/a.motion', '/packs/shop/machines/a.machine', '/packs/shop/rigs/a.json']);
    });

    it('reads a pack once however many scenes ask for it', async () => {
        serve('signs', SIGNS);
        const { store } = createTestGame();
        const packs: TLoadedPack[] = [];
        startTestScene(store, 'A', () => {
            packs.push(useLoadPack({ src: '/packs/signs' }));
            packs.push(useLoadPack({ src: '/packs/signs/' }));
            return createScene();
        });
        await whenLoaded(packs[0]!);

        expect(packs[0]).toBe(packs[1]!);
        expect(asked.filter((url) => url.endsWith('pack.json'))).toHaveLength(1);
    });

    it('adds the actions it needs to the game, and never changes one the game has', async () => {
        serve('signs', {
            ...SIGNS,
            'pack.json': { ...SIGNS['pack.json'], requires: { actions: [{ name: 'talk', bindings: [{ type: 'key', key: 'e' }] }, { name: 'jump', bindings: [{ type: 'key', key: 'x' }] }] } },
        });
        const { store } = createTestGame({ actions: [{ name: 'jump', bindings: [{ type: 'key', key: ' ' }] }] });
        let pack!: TLoadedPack;
        startTestScene(store, 'Level', () => {
            pack = useLoadPack({ src: '/packs/signs' });
            return createScene();
        });
        await whenLoaded(pack);

        const { defs } = store.get('input').actions;
        expect(defs.map((d) => d.name)).toEqual(['jump', 'talk']);
        expect(defs.find((d) => d.name === 'jump')!.bindings).toEqual([{ type: 'key', key: ' ' }]);
    });

    describe('the stores it carries', () => {
        const wallet = { format: 'nacatamalon-store', version: 2, key: 'wallet', fields: [{ name: 'coins', type: 'number', value: 5 }] };
        /**
         * The signs pack carrying store files, beside what it already carries.
         */
        const withStores = (files: Record<string, unknown>): Record<string, unknown> => ({
            ...SIGNS,
            ...files,
            'pack.json': { ...SIGNS['pack.json'], files: [...SIGNS['pack.json'].files, ...Object.keys(files)] },
        });
        /**
         * The pack loaded in a game of its own, until it lands.
         */
        const load = async (): Promise<TLoadedPack> => {
            const { store } = createTestGame();
            let pack!: TLoadedPack;
            startTestScene(store, 'Level', () => {
                pack = useLoadPack({ src: '/packs/signs' });
                return createScene();
            });
            await whenLoaded(pack);
            return pack;
        };
        afterEach(() => {
            clearGameStores();
        });

        it('makes them before it is ready, with what their files say', async () => {
            serve('signs', withStores({ 'stores/wallet.store': wallet }));
            const pack = await load();

            expect(pack.status).toBe('ready');
            expect(pack.stores).toEqual(['wallet']);
            expect(getGameStore('wallet')!.state.coins).toBe(5);
        });

        it('names a store file with no key of its own by its file', async () => {
            serve('signs', withStores({ 'stores/purse.store': { ...wallet, key: undefined } }));
            const pack = await load();

            expect(pack.stores).toEqual(['purse']);
            expect(getGameStore('purse')!.state.coins).toBe(5);
        });

        it('never changes a store the game already gave a file to, and says so', async () => {
            await applyStoreDocs([parseStoreDoc({ ...wallet, fields: [{ name: 'coins', type: 'number', value: 99 }] }, 'stores/wallet.store')]);
            serve('signs', withStores({ 'stores/wallet.store': wallet }));
            await load();

            expect(getGameStore('wallet')!.state.coins).toBe(99);
            expect(said()).toContain("brings the store 'wallet', and the game already has one");
        });

        it('lays its file over a store declared only in code, as a project does, and says so', async () => {
            // What the pack's own script does when importing its `.pack.ts` declares the store.
            createGameStore({ key: 'wallet', state: { coins: 0, spent: 2 } });
            serve('signs', withStores({ 'stores/wallet.store': wallet }));
            await load();

            expect(getGameStore('wallet')!.state).toEqual({ coins: 5, spent: 2 });
            expect(said()).toContain("which code had already declared, so its file is laid over it");
        });

        it('keeps the store it made itself, with its state, when it is loaded again', async () => {
            serve('signs', withStores({ 'stores/wallet.store': wallet }));
            await load();
            getGameStore('wallet')!.set((s) => { s.coins = 12; });
            // Played again: the store outlives the run, and it is the pack's own.
            await load();

            expect(getGameStore('wallet')!.state.coins).toBe(12);
            expect(said()).not.toContain("brings the store 'wallet'");
        });

        it('takes the store it laid its file over as its own, and says nothing when loaded again', async () => {
            createGameStore({ key: 'wallet', state: { coins: 0 } });
            serve('signs', withStores({ 'stores/wallet.store': wallet }));
            await load();
            getGameStore('wallet')!.set((s) => { s.coins = 12; });
            warn.mockClear();
            await load();

            expect(getGameStore('wallet')!.state.coins).toBe(12);
            expect(said()).not.toContain("brings the store 'wallet'");
        });

        it('tells two packs with no name apart by their folders', async () => {
            const unnamed = { ...SIGNS['pack.json'], name: undefined, files: [...SIGNS['pack.json'].files, 'stores/wallet.store'] };
            serve('signs', { ...SIGNS, 'stores/wallet.store': wallet, 'pack.json': unnamed });
            await load();
            serve('other', { ...SIGNS, 'stores/wallet.store': wallet, 'pack.json': unnamed });
            const { store } = createTestGame();
            let other!: TLoadedPack;
            startTestScene(store, 'Level', () => {
                other = useLoadPack({ src: '/packs/other' });
                return createScene();
            });
            await whenLoaded(other);

            expect(said()).toContain("'/packs/other/' brings the store 'wallet', and the game already has one");
        });

        it('uses the first of two files of one store, and says so', async () => {
            serve('signs', withStores({ 'stores/wallet.store': wallet, 'stores/more/wallet.store': { ...wallet, fields: [{ name: 'coins', type: 'number', value: 7 }] } }));
            const pack = await load();

            expect(pack.stores).toEqual(['wallet']);
            expect(getGameStore('wallet')!.state.coins).toBe(5);
            expect(said()).toContain("carries the store 'wallet' twice");
        });

        it('leaves out a store file it cannot read, and the rest still arrives', async () => {
            const listed = SIGNS['pack.json'];
            serve('signs', { ...SIGNS, 'stores/wallet.store': wallet, 'pack.json': { ...listed, files: [...listed.files, 'stores/gone.store', 'stores/wallet.store'] } });
            const pack = await load();

            expect(pack.status).toBe('ready');
            expect(pack.stores).toEqual(['wallet']);
            expect(said()).toContain("the store 'stores/gone.store' of '/packs/signs/' could not be read");
        });
    });

    it('ends as an error, and says so, when there is no pack there', async () => {
        serve('signs', {});
        const { store } = createTestGame();
        let pack!: TLoadedPack;
        startTestScene(store, 'Level', () => {
            pack = useLoadPack({ src: '/packs/nothing' });
            return createScene();
        });
        await whenLoaded(pack);

        expect(pack.status).toBe('error');
        expect(said()).toContain("'/packs/nothing/' could not be loaded");
    });
});

describe('createPack', () => {
    /**
     * A scene placing whatever `body` asks for, run until the pack has landed.
     */
    const placed = async (body: (pack: TLoadedPack) => void): Promise<{ root: TBox; pack: TLoadedPack; store: ReturnType<typeof createTestGame>['store'] }> => {
        serve('signs', SIGNS);
        const { store } = createTestGame();
        let pack!: TLoadedPack;
        const root = startTestScene(store, 'Level', () => {
            pack = useLoadPack({ src: '/packs/signs' });
            body(pack);
            return createScene();
        });
        await whenLoaded(pack);
        // `createPack` builds on the same landing, a tick after it.
        await Promise.resolve();
        return { root, pack, store };
    };

    it('hands back the copy at once, and builds the box inside it when the pack lands', async () => {
        let copy!: TBox;
        const { root } = await placed((pack) => {
            copy = createPack({ pack, box: 'Arrow', transform: { x: 40, y: 50 } });
            expect(copy.children).toHaveLength(0);
        });

        expect(root.children).toContain(copy);
        expect([copy.transform!.x, copy.transform!.y]).toEqual([40, 50]);
        expect(copy.children).toHaveLength(1);
        expect(copy.children[0]!.name).toBe('Arrow');
        expect(copy.children[0]!.drawables).toHaveLength(1);
    });

    it('makes each call its own copy, with its own settings laid over the pack\'s', async () => {
        const seen: Record<string, unknown>[] = [];
        registerScript('sign_talk', (_self, props) => { seen.push({ ...props }); });
        const copies: TBox[] = [];
        await placed((pack) => {
            copies.push(createPack({ pack, box: 'Signpost' }));
            copies.push(createPack({ pack, box: 'Signpost', props: { bob: 8 } }));
        });

        expect(seen).toEqual([{ bob: 3, label: 'HI' }, { bob: 8, label: 'HI' }]);
        // Two copies are two objects, with ids of their own.
        expect(copies[0]!.children[0]!.id).not.toBe(copies[1]!.children[0]!.id);
    });

    it('builds straight away when the pack is already here', async () => {
        const { store } = await placed(() => {});
        let copy!: TBox;
        startTestScene(store, 'Other', () => {
            copy = createPack({ pack: useLoadPack({ src: '/packs/signs' }), box: 'Arrow' });
            return createScene();
        });
        expect(copy.children.map((child) => child.name)).toEqual(['Arrow']);
    });

    it("hears what a copy tells it through on, connected before the pack even landed", async () => {
        registerScript('sign_talk', (_self, props) => {
            const said = useReport<string>('said');
            said(String(props.label));
        });
        const heard: string[] = [];
        await placed((pack) => {
            createPack({ pack, box: 'Signpost', on: { said: (label) => heard.push(`one: ${String(label)}`) } });
            createPack({ pack, box: 'Signpost', props: { label: 'BYE' }, on: { said: (label) => heard.push(`two: ${String(label)}`) } });
        });

        // Each copy hears its own, with its own settings.
        expect(heard).toEqual(['one: HI', 'two: BYE']);
    });

    it('names a script nothing registered, and tells you what to import', async () => {
        await placed((pack) => { createPack({ pack, box: 'Signpost' }); });
        expect(said()).toContain('"sign_talk", which nothing has registered');
        expect(said()).toContain('signs.pack.ts');
    });

    it('asks which, listing what the pack offers, when it offers more than one and none is named', async () => {
        let copy!: TBox;
        await placed((pack) => { copy = createPack({ pack }); });
        expect(copy.children).toHaveLength(0);
        expect(said()).toContain('offers 2 things (Signpost, Arrow); say which with box or scene');
    });

    it('says what it offers when the name is not one of them', async () => {
        await placed((pack) => { createPack({ pack, box: 'Bench' }); });
        expect(said()).toContain('offers no box "Bench". It offers box "Signpost", box "Arrow"');
    });
});
