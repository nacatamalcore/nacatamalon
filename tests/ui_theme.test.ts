import { describe, expect, it, spyOn } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { createText } from '../src/gameobjects/text';
import { useScreenSpace } from '../src/hooks/camera/use_screen_space';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { withActiveGame } from '../src/store';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { createUiTheme, setUiThemeDoc, useButton, useUi, useUiTheme } from '../src/ui';
import { giveUiTheme, parseUiThemeDoc, replaceUiThemeDoc, uiThemeFrom } from '../src/ui/theme/ui_theme';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createTestVectorFont } from './helpers/test_ttf';
import { installFakeAudio } from './helpers/test_audio';
import { playUiSound } from '../src/ui/theme/ui_sounds';
import { uiRingPreviewsOf } from '../src/ui/focus';
import { destroy } from '../src/destroy';
import { newAudio } from '../src/loaders';
import type { TAudioClip } from '../src/loaders';
import { parseProject } from '../src/project/parse_project';
import { gameOptionsFromProject } from '../src/project/game_options_from_project';
import { previewUiState, uiLaidStyleOf, uiStyleNamesOf, uiStyleSourceOf } from '../src/ui/theme/style_ui';
import { parseUiStyle } from '../src/ui/parse_ui_style';
import { layoutOfText } from '../src/layout/measure_text';
import { fontOf, styleOf } from '../src/gameobjects/text/text_wrap';
import { worldPlacementOf } from '../src/box';
import { createTestGame, createFakeCanvas, startTestScene } from './helpers/test_game';
import type { TFrameContext, TRenderPass } from '../src/render/interface';
import type { TShapes, TShapeRect } from '../src/gameobjects/shapes/types/t_shapes';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import type { TBox } from '../src/box';
import type { TDrawable } from '../src/gameobjects/types';
import { collectDrawables } from '../src/game/loop/helper/collect_drawables';
import type { TUi, TUiStyle, TUiTheme, TUiThemeDoc } from '../src/ui';

type TStore = ReturnType<typeof createTestGame>['store'];

const frame = (store: TStore, delta = 0): TRenderPass => {
    lastStore = store;
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, delta);
    return ctx.passes[0];
};

let lastStore: TStore | null = null;

/** What the walk hands the renderer for the running scenes, before shapes become meshes. */
const collected = (store: TStore): TDrawable[] => {
    const out: TDrawable[] = [];
    for (const scene of store.get('world').scenes) collectDrawables(scene, out, [], -1);
    return out;
};

/** The background drawn for a box: the first shapes walked. */
const backdropIn = (_pass: TRenderPass): TShapes | undefined =>
    collected(lastStore!).find((drawable) => drawable.type === 'shapes') as TShapes | undefined;

/** The first drawable of a kind walked this frame. */
const walked = <T extends TDrawable>(type: T['type']): T | undefined =>
    collected(lastStore!).find((drawable) => drawable.type === type) as T | undefined;

const fillOf = (shapes: TShapes | undefined) => (shapes?.shapes[0] as TShapeRect | undefined)?.fill;

const THEME: TUiThemeDoc = {
    colors: { accent: '#ff0000', ink: '#00ff00' },
    sizes: { space: 6 },
    styles: {
        button: {
            background: '#0000ff', padding: '$space', color: '$ink',
            hover: { background: '$accent' },
            pressed: { scale: 0.5 },
            focused: { ringColor: '$accent', ringSize: 3 },
            disabled: { opacity: 0.25 },
        },
        danger: { basedOn: 'button', background: '#ffffff', fontSize: 20 },
        panel: { background: '#101010', border: 2, borderColor: '#202020', radius: 4 },
    },
};

/** A screen with one button holding a text, given `own` as its style, under `theme`. */
const withButton = (theme: TUiTheme | null, own: TUiStyle = {}) => {
    const { store } = createTestGame({}, createFakeCanvas(200, 100));
    let button!: TBox;
    let ui!: TUi;
    let label!: TText;
    let handle!: ReturnType<typeof useButton>;
    startTestScene(store, 'Level', () => {
        if (theme !== null) useUiTheme().set(theme);
        useSpawn(() => {
            useScreenSpace();
            useUi({ direction: 'row' });
            useSpawn(() => {
                ui = useUi(own);
                button = getActiveBox()!;
                label = createText({ text: 'GO' });
                handle = useButton();
            })();
        })();
        return createScene();
    });
    return { store, button: () => button, ui: () => ui, label: () => label, handle: () => handle };
};

describe('ui themes', () => {
    it('dresses a button from its kind\'s style, with its states on top', () => {
        const { store, button, ui } = withButton(createUiTheme(THEME));
        let pass = frame(store);
        expect(fillOf(backdropIn(pass))).toEqual({ r: 0, g: 0, b: 1, a: 1 });
        // The room its style gives it: 6 all round.
        expect(ui().padding).toEqual({ top: 6, right: 6, bottom: 6, left: 6 });
        previewUiState(button(), 'hover');
        pass = frame(store);
        expect(fillOf(backdropIn(pass))).toEqual({ r: 1, g: 0, b: 0, a: 1 });
        previewUiState(button(), 'pressed');
        frame(store);
        expect(worldPlacementOf(button()).scaleX).toBe(0.5);
        previewUiState(button(), 'disabled');
        pass = frame(store);
        expect(backdropIn(pass)!.tint.a).toBeCloseTo(0.25);
        previewUiState(button(), null);
        frame(store);
        expect(worldPlacementOf(button()).scaleX).toBe(1);
    });

    it('takes a named style based on another, and its own style wins over both', () => {
        const { store, ui, label } = withButton(createUiTheme(THEME), { style: 'danger', padding: 1 });
        const pass = frame(store);
        expect(fillOf(backdropIn(pass))).toEqual({ r: 1, g: 1, b: 1, a: 1 });
        expect(ui().padding.top).toBe(1);
        // Its texts at the size its style says, without their own style written.
        expect(label().style.fontSize).toBeUndefined();
        expect(styleOf(label()).fontSize).toBe(20);
        // Measured at that size.
        expect(layoutOfText(label()).height).toBe(20);
        ui().style.background = '#000000';
        expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    });

    it('colours the texts in it, and keeps each text\'s own tint', () => {
        const { store, label } = withButton(createUiTheme(THEME));
        frame(store);
        const drawn = walked<TText>('text')!;
        expect(drawn).not.toBe(label());
        expect(drawn.tint).toEqual({ r: 0, g: 1, b: 0, a: 1 });
        expect(label().tint).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    });

    it('goes from one look to the next over its transition', () => {
        const doc: TUiThemeDoc = { styles: { button: { opacity: 1, transition: 1, disabled: { opacity: 0 } } } };
        const { store, button, handle } = withButton(createUiTheme(doc));
        frame(store, 0);
        handle().disabled = true;
        frame(store, 0.5);
        frame(store, 0);
        const half = walked<TText>('text')!;
        expect(half.tint.a).toBeGreaterThan(0);
        expect(half.tint.a).toBeLessThan(1);
        frame(store, 1);
        frame(store, 0);
        expect(walked<TText>('text')).toBeUndefined();
        // A state shown on purpose (an editor's) is seen at once.
        handle().disabled = false;
        frame(store, 1);
        frame(store, 0);
        expect(walked<TText>('text')!.tint.a).toBe(1);
        previewUiState(button(), 'disabled');
        frame(store, 0);
        expect(walked<TText>('text')).toBeUndefined();
    });

    it('goes over its transition to its first state, from a resting look that says nothing', () => {
        const doc: TUiThemeDoc = { styles: { button: { transition: 1, disabled: { opacity: 0.4 } } } };
        const { store, handle } = withButton(createUiTheme(doc));
        frame(store, 0);
        frame(store, 0);
        handle().disabled = true;
        frame(store, 0.1);
        frame(store, 0);
        const a = walked<TText>('text')!.tint.a;
        expect(a).toBeGreaterThan(0.4);
        expect(a).toBeLessThan(1);
    });

    it('takes the ink of the boxes above as where a colour its look stops saying goes back to', () => {
        const doc: TUiThemeDoc = { styles: { button: { background: '#000000', transition: 1, disabled: { color: '#0000ff' } } } };
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        let handle!: ReturnType<typeof useButton>;
        startTestScene(store, 'Level', () => {
            useUiTheme().set(createUiTheme(doc));
            useSpawn(() => {
                useScreenSpace();
                useUi({ color: '#ff0000' });
                useSpawn(() => {
                    useUi();
                    createText({ text: 'GO' });
                    handle = useButton();
                })();
            })();
            return createScene();
        });
        frame(store, 0);
        handle.disabled = true;
        frame(store, 1);
        frame(store, 0);
        expect(walked<TText>('text')!.tint).toMatchObject({ r: 0, g: 0, b: 1 });
        handle.disabled = false;
        frame(store, 0.5);
        frame(store, 0);
        const half = walked<TText>('text')!.tint;
        expect(half.g).toBeCloseTo(0);
        expect(half.r).toBeGreaterThan(0);
        expect(half.b).toBeGreaterThan(0);
        frame(store, 1);
        frame(store, 0);
        expect(walked<TText>('text')!.tint).toMatchObject({ r: 1, g: 0, b: 0 });
    });

    it('plays a sound file loaded again after the one it played was released', () => {
        const audio = installFakeAudio();
        try {
            const doc: TUiThemeDoc = { styles: { button: { sounds: { press: '/click.wav' } } } };
            const { store, button } = withButton(createUiTheme(doc));
            const { sounds } = store.get('assets');
            const key = [...sounds.keys()].find((one) => one.includes('click'))!;
            const ready = (record: TAudioClip, buffer: unknown): void => {
                (record as { status: string }).status = 'ready';
                (record as { buffer: unknown }).buffer = buffer;
            };
            const first = sounds.get(key)!;
            ready(first, { name: 'first' });
            playUiSound(store, button(), 'press');
            const context = audio.contexts[audio.contexts.length - 1];
            expect(context.sources.at(-1)!.buffer).toEqual({ name: 'first' });
            // Released, then loaded again: a new record under the same key.
            (first as { status: string }).status = 'released';
            (first as { buffer: unknown }).buffer = null;
            sounds.delete(key);
            const again = newAudio('/click.wav', key);
            ready(again, { name: 'again' });
            sounds.set(key, again);
            playUiSound(store, button(), 'press');
            expect(context.sources.at(-1)!.buffer).toEqual({ name: 'again' });
        } finally {
            audio.restore();
        }
    });

    it('draws the focus frame of a button an editor shows focused, in a scene only shown', () => {
        const doc = parseSceneDoc({
            format: SCENE_FORMAT, version: 1, name: 'Menu', assets: [],
            root: {
                id: 'root', name: 'Menu', transform: null, components: [],
                children: [{
                    id: 'screen', name: 'Screen', transform: null, screenSpace: true,
                    components: [{ type: 'ui', id: 'u0', width: 100, height: 40 }],
                    children: [{
                        id: 'play', name: 'Play', transform: null,
                        components: [{ type: 'ui', id: 'u1' }, { type: 'button', id: 'b1' }, { type: 'text', id: 't1', text: 'PLAY' }],
                        children: [],
                    }],
                }],
            },
        }, 'scenes/menu.scene');
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        giveUiTheme(store, 'nacatamalon:default');
        const root = startTestScene(store, 'menu', () => {
            sceneFromDoc(doc, 'scenes/menu.scene', { scripts: 'attach' })();
            return createScene();
        });
        const find = (box: TBox): TBox | undefined => (box.name === 'Play' ? box : box.children.map(find).find((found) => found !== undefined));
        const play = find(root)!;
        const sides = (): TShapeRect[] => {
            const ring = play.children.find((child) => child.name === 'FocusRing');
            const shapes = ring?.drawables.find((drawable) => drawable.type === 'shapes') as TShapes | undefined;
            return (shapes?.shapes ?? []) as TShapeRect[];
        };
        frame(store, 0);
        expect(sides().some((side) => side.visible !== false)).toBe(false);
        previewUiState(play, 'focused');
        frame(store, 0);
        expect(sides().length).toBe(4);
        expect(sides().every((side) => side.visible !== false)).toBe(true);
        expect(sides()[0]!.fill).toMatchObject({ r: 1, g: 0.8, b: 0.2 });
        previewUiState(play, null);
        frame(store, 0);
        expect(sides().some((side) => side.visible !== false)).toBe(false);
        // Shown and let go again and again, it keeps one cleanup.
        previewUiState(play, 'focused');
        frame(store, 0);
        const cleanups = play.cleanups.length;
        for (let i = 0; i < 5; i++) {
            previewUiState(play, null);
            frame(store, 0);
            previewUiState(play, 'focused');
            frame(store, 0);
        }
        expect(play.cleanups.length).toBe(cleanups);
        // Kept by its game: a game gone takes its previews with it.
        previewUiState(play, 'focused');
        expect(uiRingPreviewsOf(store)?.has(play)).toBe(true);
        destroy(play);
        frame(store, 0);
        expect(uiRingPreviewsOf(store)?.has(play)).toBe(false);
    });

    it('follows a theme changed while it runs, and one given to the whole game later', () => {
        const theme = createUiTheme(THEME);
        const { store } = withButton(null);
        expect(backdropIn(frame(store))).toBeUndefined();
        withActiveGame(store, () => useUiTheme().set(theme));
        expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 0, g: 0, b: 1, a: 1 });
        setUiThemeDoc(theme, { styles: { button: { background: '#00ff00' } } });
        expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 0, g: 1, b: 0, a: 1 });
        withActiveGame(store, () => useUiTheme().set(null));
        expect(backdropIn(frame(store))).toBeUndefined();
    });

    it('gives the game a theme from an event, through the handle taken while the scene was built', () => {
        const theme = createUiTheme(THEME);
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        let handle!: ReturnType<typeof useUiTheme>;
        startTestScene(store, 'Level', () => {
            handle = useUiTheme();
            useSpawn(() => {
                useScreenSpace();
                useUi();
                createText({ text: 'GO' });
                useButton();
            })();
            return createScene();
        });
        expect(backdropIn(frame(store))).toBeUndefined();
        // No game is being built here, as in a button's onPress or an update.
        handle.set(theme);
        expect(handle.current).toBe(theme);
        expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 0, g: 0, b: 1, a: 1 });
        handle.set(null);
        expect(handle.current).toBeNull();
        expect(backdropIn(frame(store))).toBeUndefined();
    });

    it('says nothing of a named style the engine\'s own theme does not have, and warns of one a game\'s theme lacks', () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const { store } = withButton(null, { style: 'primaryOfMine' });
            withActiveGame(store, () => useUiTheme().set('nacatamalon:default'));
            frame(store);
            expect(warn.mock.calls.some(([said]) => String(said).includes('primaryOfMine'))).toBe(false);
            withActiveGame(store, () => useUiTheme().set(createUiTheme(THEME)));
            frame(store);
            expect(warn.mock.calls.some(([said]) => String(said).includes('primaryOfMine'))).toBe(true);
        } finally {
            warn.mockRestore();
        }
    });

    it('a box naming a theme gives it to the boxes under it, over the game\'s', () => {
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        const own = createUiTheme({ styles: { image: { background: '#ff00ff' } } });
        startTestScene(store, 'Level', () => {
            useUiTheme().set(createUiTheme({ styles: { image: { background: '#00ffff' } } }));
            useSpawn(() => {
                useScreenSpace();
                useUi({ theme: own });
                useSpawn(() => {
                    useUi();
                    createSprite({ width: 4, height: 4 });
                })();
            })();
            return createScene();
        });
        expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 1, g: 0, b: 1, a: 1 });
    });

    it('draws a panel\'s border inside its edge', () => {
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        const sprites: TSprite[] = [];
        startTestScene(store, 'Level', () => {
            useUiTheme().set(createUiTheme(THEME));
            useSpawn(() => {
                useScreenSpace();
                useUi({ width: 40, height: 20, style: 'panel' });
                sprites.push(createSprite({ width: 2, height: 2 }));
            })();
            return createScene();
        });
        const rect = backdropIn(frame(store))!.shapes[0] as TShapeRect;
        expect(rect).toMatchObject({ x: 1, y: 1, width: 38, height: 18, radius: 3 });
        expect(rect.stroke).toMatchObject({ width: 2, color: { r: 32 / 255, g: 32 / 255, b: 32 / 255, a: 1 } });
    });

    it('says where each value comes from', () => {
        const { store, button } = withButton(createUiTheme(THEME), { style: 'danger', padding: 1 });
        frame(store);
        expect(uiStyleSourceOf(button(), 'padding')).toBe('local');
        expect(uiStyleSourceOf(button(), 'background')).toBe('style:danger');
        // From the style it is based on.
        expect(uiStyleSourceOf(button(), 'color')).toBe('style:button');
        expect(uiStyleSourceOf(button(), 'tint')).toBe('engine');
        previewUiState(button(), 'hover');
        frame(store);
        expect(uiStyleSourceOf(button(), 'background')).toBe('state:hover');
    });

    it('gives a style\'s layoutTransition and layoutEasing, under the box\'s own', () => {
        const theme = createUiTheme({ sizes: { slow: 0.5 }, styles: { button: { layoutTransition: '$slow', layoutEasing: 'linear' } } });
        const { store, button, ui } = withButton(theme);
        frame(store);
        expect(uiLaidStyleOf(button())).toMatchObject({ layoutTransition: 0.5, layoutEasing: 'linear' });
        ui().style.layoutTransition = 0.1;
        frame(store);
        expect(uiLaidStyleOf(button())).toMatchObject({ layoutTransition: 0.1, layoutEasing: 'linear' });
        expect(parseUiThemeDoc({ styles: { button: { layoutTransition: '0.2', layoutEasing: 'nope' } } }).styles!.button).toEqual({ layoutTransition: 0.2 });
    });

    it('reads a padding of one number written as words', () => {
        expect(parseUiThemeDoc({ styles: { button: { padding: '8' } } }).styles!.button!.padding).toBe(8);
        expect(parseUiThemeDoc({ styles: { button: { padding: '2 4' } } }).styles!.button!.padding).toEqual([2, 4]);
    });

    it('reads a theme file as it is written, and warns of a style that goes round', () => {
        const doc = parseUiThemeDoc({
            name: 'Dark', colors: { a: '#fff', bad: [] }, sizes: { s: '4', t: 'x' },
            styles: { button: { background: '$a', padding: '2 4', hover: { scale: '1.1' }, nonsense: 1, sounds: { press: 'ui/click.wav', focus: { sfx: { preset: 'coin' } } } }, a: { basedOn: 'b' }, b: { basedOn: 'a' } },
            sounds: { open: 'ui/open.wav', close: 3 },
        });
        expect(doc.colors).toEqual({ a: '#fff' });
        expect(doc.sizes).toEqual({ s: 4 });
        expect(doc.styles!.button).toEqual({ background: '$a', padding: [2, 4], hover: { scale: 1.1 }, sounds: { press: 'ui/click.wav', focus: { sfx: { preset: 'coin' } } } });
        expect(doc.sounds).toEqual({ open: 'ui/open.wav' });
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const { store } = withButton(createUiTheme(doc), { style: 'a' });
            frame(store);
            expect(warn.mock.calls.some(([said]) => String(said).includes('goes round'))).toBe(true);
        } finally {
            warn.mockRestore();
        }
    });

    it('reads a ui component\'s theme and look from a scene document', () => {
        expect(parseUiStyle({ style: 'danger', theme: 'themes/dark.theme', background: '#123456', border: '2', borderColor: 'red', radius: -1, color: 'white', fontSize: 12, backgroundImage: 'ui/panel.png', backgroundSlice: '4' })).toEqual({
            style: 'danger', theme: 'themes/dark.theme', background: '#123456', border: 2, borderColor: 'red', radius: 0, color: 'white', fontSize: 12, backgroundImage: 'ui/panel.png', backgroundSlice: 4,
        });
    });

    it('takes the project\'s theme file, and a new document for it while the game runs', async () => {
        expect(gameOptionsFromProject(parseProject({ uiTheme: ' themes/main.theme ' })).uiTheme).toBe('themes/main.theme');
        expect(gameOptionsFromProject(parseProject({})).uiTheme).toBeUndefined();
        const asked: string[] = [];
        const fetching = spyOn(globalThis, 'fetch').mockImplementation(((src: string) => {
            asked.push(src);
            return Promise.resolve(new Response(JSON.stringify({ styles: { button: { background: '#0000ff' }, danger: { basedOn: 'button' } } })));
        }) as typeof fetch);
        try {
            const { store, button } = withButton(null);
            giveUiTheme(store, 'themes/main.theme');
            frame(store);
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(asked).toEqual(['themes/main.theme']);
            expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 0, g: 0, b: 1, a: 1 });
            expect(uiStyleNamesOf(button())).toEqual(['danger']);
            expect(replaceUiThemeDoc(store, '/themes/main.theme', { styles: { button: { background: '#ff0000' } } })).toBe(1);
            expect(replaceUiThemeDoc(store, 'themes/other.theme', {})).toBe(0);
            expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 1, g: 0, b: 0, a: 1 });
        } finally {
            fetching.mockRestore();
        }
    });
    it('keeps a document given while its file was on its way', async () => {
        let answer!: (response: Response) => void;
        const fetching = spyOn(globalThis, 'fetch').mockImplementation((() => new Promise<Response>((resolve) => { answer = resolve; })) as unknown as typeof fetch);
        try {
            const { store } = withButton(null);
            giveUiTheme(store, 'themes/late.theme');
            frame(store);
            expect(replaceUiThemeDoc(store, 'themes/late.theme', { styles: { button: { background: '#ff0000' } } })).toBe(1);
            answer(new Response(JSON.stringify({ styles: { button: { background: '#0000ff' } } })));
            await new Promise((resolve) => setTimeout(resolve, 0));
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(fillOf(backdropIn(frame(store)))).toEqual({ r: 1, g: 0, b: 0, a: 1 });
        } finally {
            fetching.mockRestore();
        }
    });

    it('writes down a theme from a file by its path, and the font a UI gives its texts', () => {
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        let root!: TBox;
        root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                getActiveBox()!.name = 'Panel';
                useScreenSpace();
                useUi({ theme: uiThemeFrom(store, 'nacatamalon:default'), font: 'test-sans.ttf' });
                createText({ text: 'HI' });
            })();
            return createScene();
        });
        createTestVectorFont(store);
        frame(store);
        const written = serializeScene(root);
        const panel = written.root.children.find((child) => child.name === 'Panel')!;
        expect(panel.components.find((component) => component.type === 'ui')).toMatchObject({ theme: 'nacatamalon:default', font: 'test-sans.ttf' });
        expect(written.assets).toContainEqual(expect.objectContaining({ type: 'font', key: 'test-sans.ttf' }));
    });

    it('writes down the fonts a scene loaded, used yet or not', () => {
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const { store } = createTestGame({}, createFakeCanvas(200, 100));
            const doc = parseSceneDoc({
                format: SCENE_FORMAT, version: 1, name: 'Level',
                assets: [{ type: 'bitmap-font', key: 'dialogue', json: 'fonts/dialogue.json', atlas: 'fonts/dialogue.png' }],
                root: { id: 'root', name: 'Level', transform: null, components: [], children: [] },
            }, 'scenes/level.scene');
            const root = startTestScene(store, 'Level', sceneFromDoc(doc, 'scenes/level.scene'));
            expect(serializeScene(root).assets).toContainEqual(expect.objectContaining({ type: 'bitmap-font', key: 'dialogue' }));
        } finally {
            warn.mockRestore();
        }
    });

    it('has the engine\'s own theme by name, ready at once without a file', () => {
        const fetching = spyOn(globalThis, 'fetch');
        try {
            const { store } = withButton(null);
            giveUiTheme(store, 'nacatamalon:default');
            // Its first look is seen at once, not on its way from none over its transition.
            frame(store);
            const backdrop = backdropIn(frame(store));
            expect(fetching).not.toHaveBeenCalled();
            const fill = fillOf(backdrop) as { r: number; g: number; b: number };
            expect([fill.r, fill.g, fill.b].map((c) => Math.round(c * 255))).toEqual([0x34, 0x3a, 0x5a]);
        } finally {
            fetching.mockRestore();
        }
    });
    it('gives the texts in the engine\'s default font its own font, by name or by its fonts', () => {
        const doc: TUiThemeDoc = { fonts: { body: 'nacatamalon:thin' }, styles: { button: { font: '$body' } } };
        const { store, label, ui } = withButton(createUiTheme(doc));
        frame(store);
        expect(fontOf(label()).key).toBe('nacatamalon:thin');
        expect(label().font.key).toBe('nacatamalon:arcade');
        // Its own style's font wins over its theme's.
        ui().style.font = 'nacatamalon:square';
        frame(store);
        expect(fontOf(label()).key).toBe('nacatamalon:square');
        // A text that chose another font than the default keeps it.
        const own = label().font;
        label().font = { ...own, key: 'nacatamalon:thin' } as typeof own;
        frame(store);
        expect(fontOf(label()).key).toBe('nacatamalon:thin');
        label().font = own;
        // Its own style may name one of its theme's fonts too.
        doc.styles!.button!.font = undefined;
        ui().style.font = '$body';
        frame(store);
        expect(fontOf(label()).key).toBe('nacatamalon:thin');
        // One the game has not loaded is said, and the text keeps its own.
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            ui().style.font = 'missing-font';
            frame(store);
            expect(fontOf(label()).key).toBe('nacatamalon:arcade');
            expect(warn.mock.calls.some(([said]) => String(said).includes("'missing-font'"))).toBe(true);
        } finally {
            warn.mockRestore();
        }
    });

    it('gives a UI past a group without one what its texts take from above, once a frame', () => {
        const doc: TUiThemeDoc = { styles: { label: { opacity: 1, transition: 1 }, faded: { opacity: 0 } } };
        const { store } = createTestGame({}, createFakeCanvas(200, 100));
        let label!: TText;
        let inner!: TBox;
        startTestScene(store, 'Level', () => {
            useUiTheme().set(createUiTheme(doc));
            useSpawn(() => {
                useScreenSpace();
                useUi({ fontSize: 24, color: '#ff0000', font: 'nacatamalon:thin' });
                useSpawn(() => {
                    // A group without a UI, holding one.
                    useSpawn(() => {
                        useUi();
                        inner = getActiveBox()!;
                        label = createText({ text: 'HI' });
                    })();
                })();
            })();
            return createScene();
        });
        frame(store);
        expect(styleOf(label).fontSize).toBe(24);
        expect(fontOf(label).key).toBe('nacatamalon:thin');
        expect(walked<TText>('text')!.tint).toEqual({ r: 1, g: 0, b: 0, a: 1 });
        // Its look moves once a frame: half way through its transition after half a second (eased
        // out, a quarter left), not at its end.
        inner.ui!.style.style = 'faded';
        frame(store, 0.5);
        frame(store, 0);
        expect(walked<TText>('text')!.tint.a).toBeCloseTo(0.25, 2);
    });

    it('keeps its kind\'s transition under a named style that says none', () => {
        const doc: TUiThemeDoc = { styles: { button: { opacity: 1, transition: 1, disabled: { opacity: 0 } }, primary: { background: '#ff0000' } } };
        const { store, handle } = withButton(createUiTheme(doc), { style: 'primary' });
        frame(store, 0);
        handle().disabled = true;
        frame(store, 0.5);
        frame(store, 0);
        const half = walked<TText>('text')!;
        expect(half.tint.a).toBeGreaterThan(0);
        expect(half.tint.a).toBeLessThan(1);
    });
});

describe('ui looks and the pointer', () => {
    it('a picture drawn with a UI\'s colour is clicked as itself', () => {
        const canvas = createFakeCanvas(200, 100);
        const { store } = createTestGame({}, canvas);
        const log: string[] = [];
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                useScreenSpace();
                useUi({ opacity: 0.5, width: 40, height: 40 });
                createSprite({ width: 40, height: 40, anchor: { x: 0, y: 0 }, onClick: () => { log.push('click'); } });
            })();
            return createScene();
        });
        frame(store);
        const fire = (type: string, x: number, y: number) => {
            canvas.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse' }));
        };
        fire('pointerdown', 20, 20);
        fire('pointerup', 20, 20);
        store.get('input').pointer.dispatch(store);
        expect(log).toEqual(['click']);
    });
});
