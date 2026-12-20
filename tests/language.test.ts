import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { createHeadlessGame } from '../src/headless';
import { createScene } from '../src/scene/create_scene';
import { createText } from '../src/gameobjects/text';
import { clearGameStores, createGameStore } from '../src/game_store';
import { setText } from '../src/box/set_text';
import { destroy } from '../src/destroy/destroy';
import { getActiveBox, getActiveGame } from '../src/store';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { parseSceneDoc, sceneFromDoc, serializeScene } from '../src/scene/document';
import { gameOptionsFromProject, parseProject } from '../src/project';
import { parseLanguageDoc, setTextKey, useLanguage } from '../src/language';
import { serializeLanguageDoc } from '../src/language/serialize_language';
import { languageCodeOf } from '../src/language/parse_language';
import { languageForms, pluralFormOf } from '../src/language/plural_form';
import { fillGaps, languageTextGaps, numberInWords, stretchWords } from '../src/language/fill_text';
import { currentLanguage, previewLanguage, replaceLanguageDoc, replaceLanguages, spokenBy, startLanguages } from '../src/language/language_state';
import { authoredWords, giveKey, stepKeyedTexts } from '../src/language/keyed_texts';
import { stopScene } from '../src/scene/stop_scene';
import { keepOwnFont } from '../src/language/language_fonts';
import { newFont } from '../src/loaders/font/new_font';
import { fontOf } from '../src/gameobjects/text/text_wrap';
import { useSelector, useUi, useUiBind } from '../src/ui';
import { parseSelectorOptions } from '../src/ui/controls/parse_controls';
import { parseUiBind } from '../src/ui/bind/ui_bind';
import { richContentOf } from '../src/gameobjects/text/rich/rich_content';
import { useRules } from '../src/rules/use_rules';
import { parseStep } from '../src/rules/parse_rules';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TBox } from '../src/box';
import type { TRuntimeStore } from '../src/store';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TLanguageHandle } from '../src/language';

const FILES: Record<string, unknown> = {
    'https://game.test/en.lang': {
        name: 'English',
        texts: {
            'menu.play': 'PLAY', 'only.main': 'MAIN ONLY', 'won': '{name} has won', 'items.potion': 'Potion', 'easy': 'Easy', 'hard': 'Hard',
            'coins': { 0: 'No coins', one: '{n} coin', other: '{n} coins' },
        },
    },
    'https://game.test/es.lang': {
        name: 'Español', numbers: { decimal: ',', thousands: '.' },
        texts: {
            'menu.play': 'JUGAR', 'won': 'Ha ganado {name}', 'items.potion': 'Poción', 'easy': 'Fácil', 'hard': 'Difícil',
            'coins': { one: '{n} moneda', other: '{n} monedas' },
        },
    },
    'https://game.test/ja.lang': { name: '日本語', font: 'https://game.test/kana.ttf', texts: { 'menu.play': 'プレイ' } },
};
const files = ['https://game.test/en.lang', 'https://game.test/es.lang'];

let warn: ReturnType<typeof spyOn>;
let fetched: ReturnType<typeof spyOn>;
const said = (): string[] => warn.mock.calls.map((call: unknown[]) => String(call[0]));
beforeEach(() => {
    warn = spyOn(console, 'warn').mockImplementation(() => {});
    const real = globalThis.fetch;
    fetched = spyOn(globalThis, 'fetch').mockImplementation((async (input: RequestInfo | URL, init?: RequestInit) => {
        const src = String(input);
        if (src in FILES) return new Response(JSON.stringify(FILES[src]));
        if (src.startsWith('https://game.test/')) return new Response('', { status: 404 });
        return real(input, init);
    }) as unknown as typeof fetch);
});
afterEach(() => { fetched.mockRestore(); warn.mockRestore(); clearGameStores(); });

type TSeen = { store: TRuntimeStore; language: TLanguageHandle };
/** A game in both languages, its words here, with `build` in its scene's body. */
const play = async (build: (seen: TSeen) => void, languages: { files: string[]; main?: string } = { files }) => {
    const seen = {} as TSeen;
    function Level() {
        seen.store = getActiveGame()!;
        seen.language = useLanguage();
        build(seen);
        return createScene();
    }
    const game = createHeadlessGame({ width: 64, height: 64, scenes: { Level }, languages });
    await game.loaded();
    game.run(1);
    return { game, ...seen };
};
const inBox = (build: () => void): TBox => {
    let box!: TBox;
    useSpawn(() => { box = getActiveBox()!; build(); })();
    return box;
};

describe('a .lang file', () => {
    it('keeps what is right, whatever a key is called, and is written back as it was read', () => {
        const doc = parseLanguageDoc({ name: ' Español ', texts: { a: 'A', b: 3, c: { one: 'x', other: 4 }, d: {}, '': 'no', constructor: 'K' }, numbers: { decimal: ',' }, font: 4, fonts: { title: 'f.ttf', bad: 3 } });
        expect(doc.name).toBe('Español');
        expect({ ...doc.texts, c: { ...(doc.texts.c as object) } }).toEqual({ a: 'A', c: { one: 'x' }, constructor: 'K' } as never);
        expect(doc.font).toBeUndefined();
        expect({ ...doc.fonts }).toEqual({ title: 'f.ttf' });
        expect(parseLanguageDoc(JSON.parse(serializeLanguageDoc(doc)))).toEqual(doc);
        expect(parseLanguageDoc(null).texts).toEqual({});
    });

    it('is of the language it is named after', () => {
        expect(languageCodeOf('languages/pt-BR.lang')).toBe('pt-BR');
        expect(languageCodeOf('/a/es.lang?v=2')).toBe('es');
    });
});

describe('counting', () => {
    it('counts as each language does, the same as the browser', () => {
        const numbers = [0, 1, 1.5, 2, 3, 4, 5, 10, 11, 12, 14, 19, 20, 21, 22, 25, 100, 101, 102, 111, 112, 121, 1000000, 2000000];
        for (const code of ['en', 'de', 'es', 'it', 'ca', 'fr', 'pt', 'pt-PT', 'da', 'ru', 'uk', 'pl', 'cs', 'sk', 'ro', 'lt', 'ar', 'ja', 'zh', 'ko', 'tr', 'hu', 'el', 'bg', 'hi', 'fi', 'eu', 'gl', 'nl', 'sv', 'nb', 'id', 'vi', 'th', 'be', 'fa', 'bn']) {
            const rules = new Intl.PluralRules(code);
            for (const n of numbers) expect(`${code} ${n} ${pluralFormOf(code, n)}`).toBe(`${code} ${n} ${rules.select(n)}`);
        }
        for (const code of ['pt-pt', 'pt_PT', 'PT-pt']) expect([0, 1, 1.5].map((n) => pluralFormOf(code, n))).toEqual(['other', 'one', 'other']);
        expect(pluralFormOf('pt-br', 0)).toBe('one');
        expect(pluralFormOf('sl', 2)).toBe('two');
        expect(pluralFormOf('sl_SI', 2)).toBe('two');
        expect(pluralFormOf('not a code', 1)).toBe('one');
        expect(pluralFormOf('es-MX', -1)).toBe('one');
        expect(['ja', 'es', 'ru', 'ar'].map(languageForms)).toEqual([['other'], ['one', 'other'], ['one', 'few', 'many', 'other'], ['zero', 'one', 'two', 'few', 'many', 'other']]);
    });
});

describe('gaps and numbers', () => {
    it('fills gaps once, and leaves one nothing was given for', () => {
        expect(fillGaps('{a} {b} {{a}} {c}', { a: '{b}', b: 2 }, undefined, false)).toBe('{b} 2 {a} {c}');
        expect(fillGaps('{constructor}', {}, undefined, false)).toBe('{constructor}');
        expect(fillGaps('{a}', { a: '$&[red]' }, undefined, true)).toBe('$&[[red]');
        expect(languageTextGaps('{a} {{b}} {c.d} {a}')).toEqual(['a', 'c.d']);
    });

    it('writes numbers with the language\'s marks', () => {
        const es = { decimal: ',', thousands: '.' };
        expect([1234567.5, -1234, 12, 0.25, 1e21, Infinity].map((n) => numberInWords(n, es))).toEqual(['1.234.567,5', '-1.234', '12', '0,25', '1e+21', 'Infinity']);
        expect(numberInWords(1234.5, undefined)).toBe('1234.5');
    });

    it('stretches words and leaves gaps and marks as they are', () => {
        const longer = stretchWords('[color=red]Player {name}[/color] wins', true);
        expect(longer).toContain('[color=red]');
        expect(longer).toContain('{name}');
        expect(longer).toContain('[/color]');
        expect(stretchWords('プレイ', false).length).toBeGreaterThan(3);
        expect(stretchWords('', false)).toBe('');
    });
});

describe('the language a game opens in', () => {
    it('is the one its player\'s system speaks, or one of the same tongue', () => {
        expect(spokenBy(['en', 'es'], ['es-MX', 'en'])).toBe('es');
        expect(spokenBy(['en', 'pt-BR'], ['pt'])).toBe('pt-BR');
        expect(spokenBy(['pt-PT', 'pt-BR'], ['pt_BR'])).toBe('pt-BR');
        expect(spokenBy(['en', 'es'], ['ja'])).toBeUndefined();
    });

    it('is the player\'s last choice, kept apart by its name, and the choice is kept', async () => {
        const kept = new Map<string, string>();
        const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } } });
        try {
            const open = async (system: string[]) => {
                const { store } = createTestGame();
                let language!: TLanguageHandle;
                await startLanguages(store, { files, remember: 'mine' }, system);
                startTestScene(store, 'Level', () => { language = useLanguage(); return createScene(); });
                return { store, language };
            };
            const first = await open(['es-ES']);
            expect(first.language.current).toBe('es');
            expect(kept.size).toBe(0);
            // A tool looking at another is not the player choosing.
            await previewLanguage(first.store, 'en', false);
            expect(kept.size).toBe(0);
            expect(await first.language.set('en')).toBe(true);
            expect([...kept]).toEqual([['nacatamalon:language:mine', 'en']]);
            expect((await open(['es-ES'])).language.current).toBe('en');
        } finally {
            if (was === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
            else Object.defineProperty(globalThis, 'localStorage', was);
        }
    });

    it('is the main one when its file does not load', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files: ['https://game.test/en.lang', 'https://game.test/fr.lang'] }, ['fr']);
        startTestScene(store, 'Level', () => {
            const language = useLanguage();
            expect(language.current).toBe('en');
            expect(language.t('menu.play')).toBe('PLAY');
            return createScene();
        });
        expect(said().some((line) => line.includes('fr.lang'))).toBe(true);
    });

    it('comes from the project, and is nothing in one that names no file', () => {
        expect(gameOptionsFromProject(parseProject({ languages: { files: ['languages/en.lang', ' ', 3], main: 'en' } })).languages).toEqual({ files: ['languages/en.lang'], main: 'en' });
        expect(gameOptionsFromProject(parseProject({ languages: { files: [] } })).languages).toBeUndefined();
        expect(gameOptionsFromProject(parseProject({})).languages).toBeUndefined();
    });
});

describe('a text with a key', () => {
    it('says it in the language, changes with it and with its values, and its size follows', async () => {
        let text!: TText;
        let coins!: TText;
        const { game, language } = await play(() => {
            text = createText({ text: 'sample', textKey: 'menu.play' });
            coins = createText({ text: 'n', textKey: 'coins', textValues: { n: 1 } });
        });
        expect([text.text, coins.text]).toEqual(['PLAY', '1 coin']);
        expect(await language.set('es')).toBe(true);
        expect(language.current).toBe('es');
        game.run(1);
        expect([text.text, coins.text]).toEqual(['JUGAR', '1 moneda']);
        coins.textValues!.n = 1234;
        game.run(1);
        expect(coins.text).toBe('1.234 monedas');
        coins.textValues = { n: 0 };
        await language.set('en');
        game.run(1);
        expect(coins.text).toBe('No coins');
        text.textKey = 'only.main';
        game.run(1);
        expect(text.text).toBe('MAIN ONLY');
        game.destroy();
    });

    it('says the main language\'s where its own lacks it, then its sample, warned about once', async () => {
        let text!: TText;
        let none!: TText;
        const { game, language } = await play(() => {
            text = createText({ text: 'sample', textKey: 'only.main' });
            none = createText({ text: 'sample', textKey: 'nowhere' });
        });
        await language.set('es');
        game.run(3);
        expect([text.text, none.text, language.t('nowhere')]).toEqual(['MAIN ONLY', 'sample', 'nowhere']);
        expect(said().filter((line) => line.includes("'only.main'")).length).toBe(1);
        game.destroy();
    });

    it('keeps the words the game writes over it, until it is given a key again', async () => {
        let written!: TText;
        let over!: TText;
        let box!: TBox;
        const { game, language } = await play(() => {
            written = createText({ text: '', textKey: 'menu.play' });
            box = inBox(() => { over = createText({ text: 'sample', textKey: 'menu.play' }); });
        });
        written.text = 'MINE';
        setText(box, 'PLAY');
        await language.set('es');
        game.run(1);
        expect([written.text, over.text]).toEqual(['MINE', 'PLAY']);
        expect(written.textKey).toBeUndefined();
        expect(setTextKey(box, 'won', { name: 'ANA' })).toBe(true);
        expect(over.text).toBe('Ha ganado ANA');
        await language.set('en');
        game.run(1);
        expect(over.text).toBe('ANA has won');
        setTextKey(box, 'won', { name: 'LUIS' });
        expect(over.text).toBe('LUIS has won');
        destroy(over);
        await language.set('es');
        game.run(1);
        expect(over.text).toBe('LUIS has won');
        game.destroy();
    });

    it('never reads what fills a gap as a mark', async () => {
        let text!: TText;
        const { game, language } = await play(() => {
            text = createText({ text: '', rich: true, textKey: 'won', textValues: { name: '[shake]' } });
        });
        expect(richContentOf(text).letters.map((letter) => letter.char).join('')).toBe('[shake] has won');
        expect(language.t('won', { name: '[a]' })).toBe('[a] has won');
        expect(language.t('won', { name: '[a]' }, { rich: true })).toBe('[[a] has won');
        game.destroy();
    });

    it('is its sample in a game with no languages', () => {
        const { store } = createTestGame();
        let text!: TText;
        startTestScene(store, 'Level', () => {
            text = createText({ text: 'PLAY', textKey: 'menu.play' });
            expect(useLanguage().all).toEqual([]);
            expect(useLanguage().current).toBe('');
            return createScene();
        });
        expect(text.text).toBe('PLAY');
    });

    it('is drawn in its language\'s font, and in its own again after', async () => {
        let text!: TText;
        const { game, language } = await play(() => { text = createText({ text: '', textKey: 'menu.play' }); }, { files: [...files, 'https://game.test/ja.lang'] });
        const own = fontOf(text);
        await language.set('ja');
        game.run(1);
        expect(text.text).toBe('プレイ');
        expect(fontOf(text).key).toContain('kana.ttf');
        expect(text.font).toBe(own);
        await language.set('es');
        expect(fontOf(text)).toBe(own);
        game.destroy();
    });
});

describe('changing language', () => {
    it('puts only the last one asked for, says so, and refuses one there is not', async () => {
        const heard: string[] = [];
        let box!: TBox;
        const { game, language } = await play((seen) => {
            seen.language.onChange((code) => heard.push(code));
            box = inBox(() => { useLanguage().onChange(() => heard.push('box')); });
        });
        expect(language.all).toEqual([{ code: 'en', name: 'English' }, { code: 'es', name: 'Español' }]);
        const [first, last] = await Promise.all([language.set('es'), language.set('en')]);
        expect([first, last, language.current]).toEqual([false, true, 'en']);
        expect(heard).toEqual([]);
        await language.set('ES');
        expect(heard).toEqual(['es', 'box']);
        expect(await language.set('fr')).toBe(false);
        expect(said().some((line) => line.includes("no language 'fr'"))).toBe(true);
        destroy(box as never);
        game.run(1);
        await language.set('en');
        expect(heard).toEqual(['es', 'box', 'en']);
        game.destroy();
    });

    it('takes a file an editor writes, and longer texts', async () => {
        let text!: TText;
        const { game, store } = await play(() => { text = createText({ text: '', textKey: 'menu.play' }); });
        expect(replaceLanguageDoc(store, '/https://game.test/en.lang', { texts: { 'menu.play': 'START' } })).toBe(true);
        expect(replaceLanguageDoc(store, 'languages/xx.lang', { texts: {} })).toBe(false);
        game.run(1);
        expect(text.text).toBe('START');
        await previewLanguage(store, null, true);
        game.run(1);
        expect(text.text.length).toBeGreaterThan(5);
        await previewLanguage(store, null, false);
        game.run(1);
        expect(text.text).toBe('START');
        game.destroy();
    });

    it('takes other languages an editor gives it, keeping the words and the one it is in', async () => {
        let text!: TText;
        const { game, store, language } = await play(() => { text = createText({ text: 'sample', textKey: 'menu.play' }); }, { files: [files[0]!] });
        replaceLanguageDoc(store, files[0]!, { texts: { 'menu.play': 'START' } });
        await replaceLanguages(store, { files, main: 'es' });
        game.run(1);
        expect([language.current, text.text, language.all.length]).toEqual(['en', 'START', 2]);
        await previewLanguage(store, null, false);
        game.run(1);
        expect(text.text).toBe('JUGAR');
        // The one it was in taken out: the main one that is left.
        await replaceLanguages(store, { files: [files[0]!] });
        game.run(1);
        expect([language.current, text.text]).toEqual(['en', 'START']);
        await replaceLanguages(store, null);
        game.run(1);
        expect([language.current, text.text]).toEqual(['', 'sample']);
        await replaceLanguages(store, { files });
        game.run(1);
        expect(text.text).toBe('PLAY');
        game.destroy();
    });
});

describe('what else says a key', () => {
    it('a binding, with its field in the gap, its form and its name by key', async () => {
        const bag = createGameStore({ key: 'bag', state: { coins: 1, gold: 1234.5, item: 'potion' } });
        const texts: TText[] = [];
        const bind = (field: string, format: object) => inBox(() => {
            texts.push(createText({ text: '' }));
            useUiBind({ store: 'bag', field, to: 'text', format });
        });
        const { game, language } = await play(() => {
            bind('coins', { textKey: 'coins' });
            bind('gold', { decimals: 2, suffix: ' G' });
            bind('item', { textKey: 'items.{value}' });
        });
        expect(texts.map((text) => text.text)).toEqual(['1 coin', '1234.50 G', 'Potion']);
        await language.set('es');
        game.run(1);
        expect(texts.map((text) => text.text)).toEqual(['1 moneda', '1.234,50 G', 'Poción']);
        bag.set((state) => { state.coins = 3; });
        game.run(1);
        expect(texts[0]!.text).toBe('3 monedas');
        game.destroy();
        expect(parseUiBind({ store: 'a', field: 'b', to: 'text', format: { textKey: ' coins ' } })!.format).toEqual({ textKey: 'coins' });
    });

    it('a selector, which still tells the game its own words', async () => {
        let text!: TText;
        let selector!: ReturnType<typeof useSelector>;
        const { game, language } = await play(() => {
            inBox(() => {
                useUi();
                text = createText({ text: '' });
                selector = useSelector({ choices: ['easy', 'normal', 'hard'], choiceKeys: ['easy', '', 'hard'], arrows: false });
            });
        });
        expect([text.text, selector.value]).toEqual(['Easy', 'easy']);
        await language.set('es');
        game.run(1);
        expect([text.text, selector.value]).toEqual(['Fácil', 'easy']);
        selector.index = 1;
        game.run(1);
        expect(text.text).toBe('normal');
        game.destroy();
        expect(parseSelectorOptions({ choices: 'a, b', choiceKeys: 'k.a, k.b' }).choiceKeys).toEqual(['k.a', 'k.b']);
        expect(parseSelectorOptions({ choices: ['a', 'b'], choiceKeys: [3, 'k'] }).choiceKeys).toEqual(['', 'k']);
        expect(parseSelectorOptions({ choices: ['a'], choiceKeys: [] }).choiceKeys).toBeUndefined();
    });

    it('a rule', async () => {
        let text!: TText;
        const { game, language } = await play(() => {
            inBox(() => {
                text = createText({ text: 'sample' });
                useRules([{ id: 'r', when: { on: 'start' }, do: [{ do: 'say', box: '', text: 'x', textKey: 'menu.play' }] } as never]);
            });
        });
        expect(text.text).toBe('PLAY');
        await language.set('es');
        game.run(1);
        expect(text.text).toBe('JUGAR');
        game.destroy();
        expect(parseStep({ do: 'say', box: '', text: 'x', textKey: 'k' })).toEqual({ do: 'say', box: '', text: 'x', textKey: 'k' } as never);
    });
});

describe('a text let go of', () => {
    it('leaves with its scene', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['en']);
        let text!: TText;
        startTestScene(store, 'A', () => { text = createText({ text: 'x', textKey: 'menu.play' }); return createScene(); });
        const scene = store.get('world').scenes[0]!;
        expect(text.text).toBe('PLAY');
        stopScene(store, scene);
        await previewLanguage(store, 'es', false);
        stepKeyedTexts(store);
        expect(text.text).toBe('PLAY');
        // Given another after, by something that was still on its way, it is not taken back either.
        giveKey(text, 'won', { name: 'ANA' });
        await previewLanguage(store, 'en', false);
        stepKeyedTexts(store);
        expect(text.text).not.toBe('ANA has won');
    });

    it('leaves with a scene whose body fails', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['en']);
        let text!: TText;
        expect(() => startTestScene(store, 'A', () => {
            text = createText({ text: 'x', textKey: 'menu.play' });
            throw new Error('broken');
        })).toThrow('broken');
        await previewLanguage(store, 'es', false);
        stepKeyedTexts(store);
        expect(text.text).toBe('PLAY');
        giveKey(text, 'won', { name: 'ANA' });
        await previewLanguage(store, 'en', false);
        stepKeyedTexts(store);
        expect(text.text).not.toBe('ANA has won');
    });

    it('is its own at once when its words are written, also the same ones', async () => {
        let text!: TText;
        let box!: TBox;
        const { game, language } = await play(() => {
            box = inBox(() => { text = createText({ text: 'sample', textKey: 'menu.play' }); });
        });
        setText(box, 'PLAY');
        expect(authoredWords(text)).toBe('PLAY');
        setTextKey(box, 'nobody.has.it');
        expect(text.text).toBe('PLAY');
        game.destroy();
        void language;
    });

    it('is its own when a rule says words with no key, also the same ones', async () => {
        let text!: TText;
        const { game, language } = await play(() => {
            inBox(() => {
                text = createText({ text: 'sample', textKey: 'menu.play' });
                useRules([{ id: 'r', when: { on: 'start' }, do: [{ do: 'say', box: '', text: 'PLAY' }] } as never]);
            });
        });
        await language.set('es');
        game.run(1);
        expect(text.text).toBe('PLAY');
        game.destroy();
    });
});

describe('a language looked at', () => {
    it('still comes when another\'s file is changed while it is on its way', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['en']);
        const coming = previewLanguage(store, 'es', false);
        expect(replaceLanguageDoc(store, files[0]!, { name: 'English', texts: { 'menu.play': 'GO' } })).toBe(true);
        expect(await coming).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(currentLanguage(store)).toBe('es');
        // And when the game is given other languages, it is the one it goes to.
        const back = previewLanguage(store, 'en', false);
        await replaceLanguages(store, { files: [...files, 'https://game.test/ja.lang'] });
        await back;
        expect(currentLanguage(store)).toBe('en');
    });

    it('comes as soon as a tool gives its file, not when the one on its way does', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files: [files[0]!] }, ['en']);
        const before = fetched.getMockImplementation()!;
        fetched.mockImplementation(((input: RequestInfo | URL) => (String(input) === files[1] ? new Promise<Response>(() => {}) : before(input))) as typeof fetch);
        void replaceLanguages(store, { files });
        const coming = previewLanguage(store, 'es', false);
        replaceLanguageDoc(store, files[1]!, { texts: { 'menu.play': 'DADO' } });
        expect(await coming).toBe(true);
        expect(currentLanguage(store)).toBe('es');
    });

    it('takes its font with it when the languages go before it has come', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['en']);
        let text!: TText;
        startTestScene(store, 'A', () => { text = createText({ text: 'x' }); return createScene(); });
        const own = fontOf(text);
        replaceLanguageDoc(store, files[0]!, { texts: {}, font: 'https://game.test/late.ttf' });
        await replaceLanguages(store, null);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(fontOf(text)).toBe(own);
    });

    it('is drawn in a font named by its key once a scene loads it', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['en']);
        replaceLanguageDoc(store, files[0]!, { texts: {}, font: 'kana' });
        await new Promise((resolve) => setTimeout(resolve, 5));
        let text!: TText;
        startTestScene(store, 'A', () => { text = createText({ text: 'x' }); return createScene(); });
        const own = text.font;
        expect(fontOf(text)).toBe(own);
        fontOf(text);
        expect(said().filter((line) => line.includes("names the font 'kana'"))).toHaveLength(1);
        const kana = newFont('https://game.test/kana.ttf', 'kana', 64);
        store.get('assets').fonts.set('kana', kana);
        expect(fontOf(text)).toBe(kana);
        // The engine's own name keeps its font.
        keepOwnFont(text);
        expect(fontOf(text)).toBe(own);
    });

    it('is the last one asked for, also when it is the one shown', async () => {
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['en']);
        const slow = previewLanguage(store, 'es', false);
        const back = previewLanguage(store, 'en', false);
        expect([await slow, await back]).toEqual([false, true]);
        expect(currentLanguage(store)).toBe('en');
    });
});

describe('a scene document', () => {
    const doc = parseSceneDoc({
        format: 'nacatamalon-scene', version: 1, name: 'Menu', assets: [],
        root: { id: 'r', name: 'Menu', transform: null, children: [], components: [
            { type: 'text', id: 't', text: 'PLAY?', font: 'nacatamalon:arcade', style: {}, textKey: 'won', textValues: { name: 'ANA', bad: [] } },
        ] },
    }, 'menu.scene');

    it('keeps the key, the values and the sample its author wrote, whatever it says now', async () => {
        let root!: TBox;
        const { game, language } = await play(() => {});
        game.destroy();
        void language;
        const { store } = createTestGame();
        await startLanguages(store, { files }, ['es']);
        root = startTestScene(store, 'Menu', sceneFromDoc(doc, 'menu.scene', { scripts: 'attach' })) as unknown as TBox ?? store.get('world').scenes[0]!;
        root = store.get('world').scenes[0]!;
        const text = root.drawables[0] as TText;
        expect(text.text).toBe('Ha ganado ANA');
        expect(serializeScene(root).root.components[0]).toMatchObject({ text: 'PLAY?', textKey: 'won', textValues: { name: 'ANA' } });
        // Its author writing on it changes the sample, not the key.
        text.text = 'GO!';
        expect(serializeScene(root).root.components[0]).toMatchObject({ text: 'GO!', textKey: 'won' });
        await previewLanguage(store, 'en', false);
        const { layoutUi } = await import('../src/ui/layout_ui');
        layoutUi(store, store.get('world').scenes);
        expect(text.text).toBe('ANA has won');
        expect(serializeScene(root).root.components[0]).toMatchObject({ text: 'GO!', textKey: 'won' });
    });
});
