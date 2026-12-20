import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createText } from '../src/gameobjects/text';
import { getActiveBox } from '../src/store/active_box';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { layoutOfText, measureText } from '../src/layout/measure_text';
import { letterAt } from '../src/layout/letter_at';
import { useTextReveal } from '../src/ui';
import { runHookUpdates } from '../src/game/loop/runHookUpdates';
import { revealSpanOf } from '../src/gameobjects/text/expand_text';
import { readMarks } from '../src/gameobjects/text/rich/read_marks';
import { iconNameOf } from '../src/gameobjects/text/rich/rich_icons';
import { richContentOf } from '../src/gameobjects/text/rich/rich_content';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { newAtlas } from '../src/loaders';
import { assetKey } from '../src/loaders/asset_key';
import { createUiTheme, useUi, useUiTheme } from '../src/ui';
import { parseSceneDoc, sceneFromDoc, serializeScene } from '../src/scene/document';
import { createFakePad, installFakePads } from './helpers/test_gamepad';
import { builtinFontInMemory } from '../src/gameobjects/text/default_font';
import { createTestVectorFont, TEST_TTF_SPEC } from './helpers/test_ttf';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TDrawSprite, TFrameContext } from '../src/render/interface';
import type { TLoadedAtlas } from '../src/loaders';
import type { TRichLayout } from '../src/gameobjects/text/rich/layout_rich_text';
import type { TBox } from '../src/box';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TTextOptions } from '../src/gameobjects/text/types/t_text_options';

/** A sheet of two drawings: a square coin and a space bar twice as wide. */
const iconSheet = (): TLoadedAtlas => {
    const sheet = newAtlas('ui/icons.atlas', 'icons');
    Object.assign(sheet.texture, { width: 32, height: 8, status: 'ready' });
    Object.assign(sheet, {
        status: 'ready', frames: 2, columns: 2, rows: 1, names: { coin: 0, 'key-space': 1 },
        rects: [{ uvOffset: { x: 0, y: 0 }, uvScale: { x: 0.25, y: 1 } }, { uvOffset: { x: 0.25, y: 0 }, uvScale: { x: 0.5, y: 1 } }],
    });
    return sheet;
};

type TGame = ReturnType<typeof createTestGame>;
const shown = (options: TTextOptions, game: TGame = createTestGame()): { text: TText; game: TGame } => {
    let text!: TText;
    startTestScene(game.store, 'Level', () => {
        // The engine's own, with its letters already there.
        text = createText({ font: builtinFontInMemory(), ...options });
        return createScene();
    });
    return { text, game };
};
const drawn = ({ store }: TGame): TDrawSprite[] => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, 0);
    return (ctx.passes[0].drawables ?? []).filter((one): one is TDrawSprite => one.type === 'sprite');
};
const says = (text: TText): string => richContentOf(text).letters.map((letter) => letter.char).join('');
const rich = (text: TText): TRichLayout => layoutOfText(text) as TRichLayout;

let quiet: ReturnType<typeof spyOn> | null = null;
const warnings = (): string[] => {
    const said: string[] = [];
    quiet = spyOn(console, 'warn').mockImplementation((...words: unknown[]) => { said.push(words.join(' ')); });
    return said;
};
afterEach(() => { quiet?.mockRestore(); quiet = null; });

describe('the marks of a text', () => {
    it('reads marks, one inside another and crossed', () => {
        const pieces = readMarks('a[color=red]b[shake]c[/color]d[/shake]');
        expect(pieces.map((piece) => piece.source)).toEqual(['a', '[color=red]', 'b', '[shake]', 'c', '[/color]', 'd', '[/shake]']);
        expect(pieces.some((piece) => piece.bad)).toBe(false);
    });

    it('leaves as words what is not a mark that works, and [[ as a bracket', () => {
        for (const bad of ['[colour=red]', '[color]', '[size=big]', '[size=0]', '[shake]', '[/wave]', '[icon]', '[shake=2]']) {
            const [piece] = readMarks(bad);
            expect([bad, piece!.kind, piece!.bad, piece!.source]).toEqual([bad, 'words', true, bad]);
        }
        expect(readMarks('[[color=red]').map((piece) => piece.source).join('')).toBe('[color=red]');
        // What nobody would write as a mark is said nothing about.
        expect(readMarks('[E] [1/3] []').some((piece) => piece.bad)).toBe(false);
    });

    it('shows a colour it does not know as written, its closing mark too, and says so once', () => {
        const said = warnings();
        const { text, game } = shown({ text: '[color=blurple]a[/color]', rich: true });
        drawn(game);
        drawn(game);
        expect(says(text)).toBe('[color=blurple]a[/color]');
        expect(said.filter((one) => one.includes('blurple')).length).toBe(1);
    });

    it('without rich, brackets are words', () => {
        const { text } = shown({ text: '[shake]a[/shake]' });
        expect(measureText(text).lines).toEqual(['[shake]a[/shake]']);
        expect('rich' in text).toBe(false);
    });
});

describe('a text with marks, laid out', () => {
    const words = 'You made it to the village, AVATAR!\n  The bridge  washed away.';
    for (const align of ['left', 'center', 'right'] as const) {
        it(`is laid out as a plain one when it has none (${align})`, () => {
            const game = createTestGame();
            for (const font of [undefined, createTestVectorFont(game.store, { ...TEST_TTF_SPEC, kern: [[1, 2, -100]] })]) {
                const options = { text: words, ...(font === undefined ? {} : { font }), style: { maxWidth: 90, align, letterSpacing: 1, lineSpacing: 2 } };
                const plain = layoutOfText(shown(options).text);
                const marked = rich(shown({ ...options, rich: true }).text);
                expect(marked.lines).toEqual(plain.lines);
                expect(marked.width).toBeCloseTo(plain.width, 6);
                expect(marked.height).toBeCloseTo(plain.height, 6);
                expect(marked.placements.length).toBe(plain.placements.length);
                plain.placements.forEach((one, i) => {
                    const other = marked.placements[i]!;
                    for (const key of ['x', 'y', 'width', 'height', 'cellX', 'cellWidth', 'index', 'line'] as const) expect(other[key]).toBeCloseTo(one[key], 6);
                    expect(other.source).toEqual(one.source);
                });
            }
        });
    }

    it('gives a line the height of its biggest letter, all on one baseline', () => {
        const { text } = shown({ text: 'a[size=3]B[/size]c\nd', rich: true });
        const { tops, heights, placements, height } = rich(text);
        expect(heights).toEqual([24, 8]);
        expect(tops).toEqual([0, 24]);
        expect(height).toBe(32);
        const bottom = (i: number, size: number): number => placements[i]!.y + 7 * size;
        expect(bottom(0, 1)).toBe(bottom(1, 3));
        expect(bottom(2, 1)).toBe(bottom(1, 3));
    });

    it('a drawing is as tall as its line and as wide as it is drawn, big letters included', () => {
        const { text } = shown({ text: '[icon=coin][size=2][icon=key-space][/size]', rich: true, icons: iconSheet() });
        expect(rich(text).placements.map((one) => [one.width, one.height])).toEqual([[8, 8], [32, 16]]);
    });

    it('never cuts the name of a control, however narrow', () => {
        const game = createTestGame({ actions: [{ name: 'jump', bindings: [{ type: 'key', key: ' ' }] }] } as never);
        const { text } = shown({ text: 'a[action=jump]b', rich: true, style: { maxWidth: 20 } }, game);
        expect(rich(text).lines).toEqual(['a', 'Space', 'b']);
    });

    it('follows its sheet cut or named otherwise in place', () => {
        const icons = iconSheet();
        icons.sequences.spin = { frames: [0] };
        const { text } = shown({ text: '[icon=spin][icon=late]', rich: true, icons });
        expect(rich(text).placements[0]!.width).toBe(8);
        (icons.sequences.spin.frames as number[])[0] = 1;
        icons.names!.late = 0;
        expect(rich(text).placements.map((one) => one.width)).toEqual([16, 8]);
        icons.rects![0]!.uvScale.x = 0.5;
        expect(rich(text).placements.map((one) => one.width)).toEqual([16, 16]);
        // Another piece of the same size, in the same list.
        (icons.rects as Array<(typeof icons.rects & object)[number]>)[0] = { uvOffset: { x: 0.5, y: 0 }, uvScale: { x: 0.5, y: 1 } };
        expect(richContentOf(text).letters[1]!.icon!.uvOffset.x).toBe(0.5);
    });

    it('keeps the room of a drawing whose sheet has not arrived, and takes its own when it has', () => {
        const icons = iconSheet();
        icons.status = 'loading';
        const { text } = shown({ text: '[icon=key-space]', rich: true, icons });
        expect(rich(text).placements[0]!.width).toBe(8);
        icons.status = 'ready';
        expect(rich(text).placements[0]!.width).toBe(16);
    });
});

describe('a text with marks, drawn', () => {
    it('gives its letters their colour, as faint as the text, and leaves the others the text\'s', () => {
        const { text, game } = shown({ text: 'a[color=#ff0000]b[/color][icon=coin]', rich: true, icons: iconSheet(), tint: { r: 0, g: 1, b: 0, a: 0.5 } });
        const [a, b, coin] = drawn(game);
        expect(a!.tint).toEqual(text.tint);
        expect(b!.tint).toEqual({ r: 1, g: 0, b: 0, a: 0.5 });
        expect(coin!.tint).toEqual({ r: 1, g: 1, b: 1, a: 0.5 });
        expect(coin!.texture).toBe(text.icons!.texture);
        expect(coin!.uvScale).toEqual({ x: 0.25, y: 1 });
        // The letters changed, what was a drawing is a letter again.
        text.text = 'abc';
        expect(drawn(game)[2]!.texture).toBe(text.font.texture);
        expect(drawn(game)[2]!.tint).toBe(text.tint);
    });

    it('moves the letters that shake and wave by whole pixels, by its scene\'s clock, and lays out nothing again', () => {
        const { text, game } = shown({ text: 'a[wave]bcd[/wave][shake]efg[/shake]', rich: true });
        const layout = rich(text);
        const places = (time: number): number[] => {
            game.store.get('world').scenes[0]!.time = time;
            return drawn(game).flatMap((one) => [one.transform!.x, one.transform!.y]);
        };
        const seen = [0, 0.1, 0.2, 0.3, 0.4].map(places);
        for (const at of seen) {
            expect(at.every(Number.isInteger)).toBe(true);
            expect(at.slice(0, 2)).toEqual([0, 0]);
        }
        expect(new Set(seen.map((at) => at.slice(2, 8).join())).size).toBeGreaterThan(1);
        expect(new Set(seen.map((at) => at.slice(8).join())).size).toBeGreaterThan(1);
        expect(places(0.1)).toEqual(seen[1]!);
        expect(rich(text)).toBe(layout);
    });

    it('is revealed letter by letter, its marks not counted and a drawing as one', () => {
        const { text, game } = shown({ text: '[color=red]ab[/color][icon=coin] c', rich: true, icons: iconSheet() });
        expect(revealSpanOf(text, layoutOfText(text))).toBe(5);
        text.revealLetters = 2;
        expect(drawn(game).length).toBe(2);
        text.revealLetters = 3;
        expect(drawn(game)[2]!.texture).toBe(text.icons!.texture);
    });
});

describe('which letter of a text with marks is touched', () => {
    it('answers its place as it is written, the whole mark of a drawing, and lines of their own height', () => {
        const { text, game } = shown({ text: '[size=2]A[/size]b[icon=coin]\nc', rich: true, icons: iconSheet() });
        drawn(game);
        const at = (x: number, y: number) => letterAt(text, { screenX: x, screenY: y });
        expect(at(2, 2)).toEqual({ index: 8, char: 'A', line: 0 });
        // A small letter beside a big one is touched along the whole line.
        expect(at(20, 2)).toEqual({ index: 16, char: 'b', line: 0 });
        expect(at(30, 14)).toEqual({ index: 17, char: '[icon=coin]', line: 0 });
        // The edge between the two is the top of the one below.
        expect(at(2, 16)).toEqual({ index: 29, char: 'c', line: 1 });
        expect(at(2, 18)).toEqual({ index: 29, char: 'c', line: 1 });
        expect(at(60, 2)).toBeNull();
        expect(at(2, 40)).toBeNull();
        text.revealLetters = 1;
        expect(at(20, 2)).toBeNull();
    });
});

describe('a text with marks revealed by useTextReveal', () => {
    it('is done after its letters, not its marks', () => {
        const game = createTestGame();
        let text!: TText;
        let reveal!: ReturnType<typeof useTextReveal>;
        const root = startTestScene(game.store, 'Level', () => {
            useSpawn(() => {
                text = createText({ text: '[color=red]abc[/color]', rich: true, font: builtinFontInMemory() });
                reveal = useTextReveal(text, { lettersPerSecond: 1 });
            })();
            return createScene();
        });
        runHookUpdates(root, 2);
        expect([reveal.done, text.revealLetters]).toEqual([false, 2]);
        runHookUpdates(root, 1);
        expect(reveal.done).toBe(true);
    });
});

describe('the control of an action among the words', () => {

    it('is the one for what the player used last, its drawing or its name', () => {
        const fake = installFakePads();
        try {
            const pad = createFakePad();
            fake.pads[0] = pad;
            const game = createTestGame({ actions: [{ name: 'jump', bindings: [{ type: 'key', key: ' ' }, { type: 'button', button: 'a' }] }] } as never);
            const { text } = shown({ text: 'Press [action=jump]!', rich: true }, game);
            const step = (): void => { const input = game.store.get('input'); input.gamepads.beginFrame(); input.actions.sample(0.1); };
            says(text);
            step();
            expect(says(text)).toBe('Press Space!');
            // Its name comes whole.
            expect(revealSpanOf(text, layoutOfText(text))).toBe(8);
            pad.press(0);
            step();
            expect(says(text)).toBe('Press A!');
            pad.release(0);
            step();
            expect(says(text)).toBe('Press A!');
            game.store.get('input').actions.setOverride('jump', [{ type: 'button', button: 'x' }]);
            expect(says(text)).toBe('Press X!');
            game.store.get('input').actions.setOverride('jump', null);
            text.icons = iconSheet();
            game.store.get('input').actions.setOverride('jump', [{ type: 'key', key: ' ' }]);
            expect(richContentOf(text).letters[6]!.icon!.aspect).toBe(2);
        } finally {
            fake.restore();
        }
    });

    it('says an action the game does not have as it is written', () => {
        expect(says(shown({ text: '[action=fly]', rich: true }).text)).toBe('[action=fly]');
    });

    it('gives each control a name of its own among the drawings', () => {
        expect(iconNameOf({ type: 'key', key: 'a' })).toBe('key-a');
        expect(iconNameOf({ type: 'key', key: 'ArrowLeft' })).toBe('key-arrow-left');
        expect(iconNameOf({ type: 'mouse', button: 'main' })).toBe('mouse-left');
        expect(iconNameOf({ type: 'button', button: 'a' })).toBe('pad-a');
        expect(iconNameOf({ type: 'axis', axis: 'leftY', dir: -1 })).toBe('pad-ls-up');
    });
});

describe('a text with marks in a UI', () => {
    it('takes its theme\'s colours by name, under its boxes\' opacity and not its text colour', () => {
        const said = warnings();
        const game = createTestGame();
        startTestScene(game.store, 'Level', () => {
            useUiTheme().set(createUiTheme({ colors: { gold: '#ffff00', red: '#800000' }, styles: { label: { color: '#0000ff' } } }));
            useSpawn(() => {
                useUi({ opacity: 0.5 });
                createText({ text: 'a[color=gold]b[/color][color=$red]c[/color]', rich: true, font: builtinFontInMemory() });
            })();
            return createScene();
        });
        drawn(game);
        const [a, b, c] = drawn(game).map((one) => ({ ...one.tint! }));
        expect(a).toEqual({ r: 0, g: 0, b: 1, a: 0.5 });
        expect(b).toEqual({ r: 1, g: 1, b: 0, a: 0.5 });
        expect(c!.r).toBeCloseTo(128 / 255, 5);
        expect(said).toEqual([]);
    });

    it('takes the sheet its theme names when the game has another under that name', () => {
        const game = createTestGame();
        const atlases = game.store.get('assets').atlases;
        const put = (): TLoadedAtlas => {
            const sheet = iconSheet();
            sheet.key = assetKey('ui/icons.atlas');
            atlases.set(sheet.key, sheet);
            return sheet;
        };
        const first = put();
        startTestScene(game.store, 'Level', () => {
            useSpawn(() => {
                useUi({ theme: createUiTheme({ icons: 'ui/icons.atlas' }) });
                createText({ text: '[icon=coin]', rich: true, font: builtinFontInMemory() });
            })();
            return createScene();
        });
        expect(drawn(game)[0]!.texture).toBe(first.texture);
        const second = put();
        expect(drawn(game)[0]!.texture).toBe(second.texture);
    });

    it('wraps in its box as it is drawn, big words and drawings in it', () => {
        const game = createTestGame();
        let box!: TBox;
        let text!: TText;
        startTestScene(game.store, 'Level', () => {
            useSpawn(() => {
                box = getActiveBox()!;
                useUi({ width: 64 });
                text = createText({ text: 'one [size=2]two[/size] [icon=coin] three', rich: true, icons: iconSheet(), font: builtinFontInMemory() });
            })();
            return createScene();
        });
        drawn(game);
        const layout = rich(text);
        expect(layout.lines).toEqual(['one', 'two', ' three']);
        expect(layout.heights).toEqual([8, 16, 8]);
        expect(box.ui!.height).toBe(32);
    });

    it('lays the UI out again when what its marks say changes', () => {
        const game = createTestGame();
        const icons = iconSheet();
        icons.status = 'loading';
        let box!: TBox;
        startTestScene(game.store, 'Level', () => {
            useSpawn(() => {
                box = getActiveBox()!;
                useUi();
                createText({ text: '[icon=key-space]', rich: true, icons });
            })();
            return createScene();
        });
        drawn(game);
        expect(box.ui!.width).toBe(8);
        icons.status = 'ready';
        drawn(game);
        expect(box.ui!.width).toBe(16);
    });
});

describe('a text with marks in a scene document', () => {
    it('is written and read back with its icons', () => {
        const game = createTestGame();
        const icons = iconSheet();
        game.store.get('assets').atlases.set('icons', icons);
        let text!: TText;
        const root = startTestScene(game.store, 'Level', () => {
            text = createText({ text: '[icon=coin]', rich: true, icons: 'icons' });
            return createScene();
        });
        expect(text.icons).toBe(icons);
        const doc = parseSceneDoc(JSON.parse(JSON.stringify(serializeScene(root))), 'scenes/level.scene');
        const written = doc.root.components.find((one) => one.type === 'text') as { rich?: boolean; icons?: string };
        expect([written.rich, written.icons]).toEqual([true, 'icons']);
        expect(doc.assets.some((one) => one.type === 'atlas' && one.key === 'icons')).toBe(true);
        const other = createTestGame();
        other.store.get('assets').atlases.set('icons', iconSheet());
        const again = startTestScene(other.store, 'Level', sceneFromDoc(doc, 'scenes/level.scene'));
        const back = again.drawables.find((one) => one.type === 'text') as TText;
        expect([back.rich, back.icons?.key]).toEqual([true, 'icons']);
    });
});
