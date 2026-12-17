import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createText } from '../src/gameobjects/text';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { getActiveBox } from '../src/store/active_box';
import { runHookUpdates } from '../src/game/loop/runHookUpdates';
import { revealedOf, revealSpanOf } from '../src/gameobjects/text/expand_text';
import { createTestVectorFont } from './helpers/test_ttf';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import type { TFrameContext } from '../src/render/interface';
import { layoutOfText } from '../src/layout/measure_text';
import { watchReports } from '../src/events/reports';
import { useTextReveal } from '../src/ui';
import { parseSceneDoc, sceneFromDoc, serializeScene } from '../src/scene/document';
import { previewMotion, endMotionPreview } from '../src/motion/preview_motion';
import { MOTION_FORMAT, MOTION_VERSION } from '../src/motion';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TText } from '../src/gameobjects/text/types/t_text';
import type { TBox } from '../src/box';
import type { TTextRevealHandle } from '../src/ui';
import type { TMotionDoc } from '../src/motion';

/** How many letters of the texts are drawn this frame. */
const drawnLetters = (store: ReturnType<typeof createTestGame>['store']): number => {
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    fillFrameContext(store, ctx, 0);
    return (ctx.passes[0].drawables ?? []).filter((drawable) => drawable.type === 'sprite').length;
};

describe('text reveal', () => {
    it('draws only the first letters, laid out as the whole text', () => {
        const { store } = createTestGame();
        let text!: TText;
        startTestScene(store, 'Level', () => {
            text = createText({ text: 'AB CD' });
            return createScene();
        });
        const whole = layoutOfText(text);
        // Its characters, the space among them.
        const letters = whole.placements.length;
        expect(letters).toBe(5);
        expect(revealedOf(text, letters)).toBe(5);
        text.revealLetters = 1;
        expect(revealedOf(text, letters)).toBe(1);
        expect(layoutOfText(text).width).toBe(whole.width);
        text.revealLetters = undefined;
        text.reveal = 0.5;
        expect(revealedOf(text, letters)).toBe(2);
        text.reveal = 1;
        expect(revealedOf(text, letters)).toBe(5);
        text.reveal = 0;
        expect(revealedOf(text, letters)).toBe(0);
        text.revealLetters = 9;
        expect(revealedOf(text, letters)).toBe(5);
    });

    it('waits for a font on its way before it starts', () => {
        const { store } = createTestGame();
        let text!: TText;
        let reveal!: TTextRevealHandle;
        const root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                text = createText({ text: 'ABCD' });
                reveal = useTextReveal(text, { lettersPerSecond: 2 });
            })();
            return createScene();
        });
        const font = text.font;
        text.font = { ...font, key: 'later-font', status: 'loading', chars: [] } as unknown as typeof font;
        runHookUpdates(root, 5);
        expect(reveal.done).toBe(false);
        expect(text.revealLetters).toBe(0);
        text.font = font;
        runHookUpdates(root, 1);
        expect(reveal.done).toBe(false);
        expect(text.revealLetters).toBe(2);
    });

    it('comes at a number of letters a second, tells when it is done, and can be hurried', () => {
        const { store } = createTestGame();
        let text!: TText;
        let reveal!: TTextRevealHandle;
        let box!: TBox;
        const root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                box = getActiveBox()!;
                text = createText({ text: 'ABCD' });
                reveal = useTextReveal(text, { lettersPerSecond: 2 });
            })();
            return createScene();
        });
        const said: string[] = [];
        watchReports(root, (name) => said.push(name));
        let done = 0;
        reveal.onDone(() => { done += 1; });
        expect(text.revealLetters).toBe(0);
        runHookUpdates(root, 1);
        expect(text.revealLetters).toBe(2);
        runHookUpdates(root, 1.5);
        expect(reveal.done).toBe(true);
        expect(text.revealLetters).toBeUndefined();
        expect(done).toBe(1);
        expect(said).toContain('revealed');
        reveal.play();
        expect(text.revealLetters).toBe(0);
        reveal.skip();
        expect(done).toBe(2);
        expect(box.destroyed).toBe(false);
    });

    it('tells every listener and the report when one listener throws', () => {
        const { store } = createTestGame();
        let reveal!: TTextRevealHandle;
        const root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                reveal = useTextReveal(createText({ text: 'AB' }), { lettersPerSecond: 10 });
            })();
            return createScene();
        });
        const said: string[] = [];
        watchReports(root, (name) => said.push(name));
        let second = 0;
        reveal.onDone(() => { throw new Error('boom'); });
        reveal.onDone(() => { second += 1; });
        const error = console.error;
        const errors: unknown[] = [];
        console.error = (...args: unknown[]) => { errors.push(args); };
        try {
            runHookUpdates(root, 1);
        } finally {
            console.error = error;
        }
        expect(reveal.done).toBe(true);
        expect(second).toBe(1);
        expect(said).toContain('revealed');
        expect(errors.length).toBe(1);
    });

    it('shows the whole text once done, whatever share it was left at', () => {
        const { store } = createTestGame();
        let text!: TText;
        let reveal!: TTextRevealHandle;
        const root = startTestScene(store, 'Level', () => {
            useSpawn(() => {
                text = createText({ text: 'ABCD' });
                text.reveal = 0.5;
                reveal = useTextReveal(text, { lettersPerSecond: 100 });
            })();
            return createScene();
        });
        runHookUpdates(root, 1);
        expect(reveal.done).toBe(true);
        expect(revealedOf(text, 4)).toBe(4);
    });

    it('counts an emoji as one letter, however its words are written', () => {
        const { store } = createTestGame();
        let text!: TText;
        startTestScene(store, 'Level', () => {
            const font = createTestVectorFont(store);
            text = createText({ text: 'A\u{1F600}B', font, style: { fontSize: 20 } });
            return createScene();
        });
        const layout = layoutOfText(text);
        // A, the emoji and B: three to go through, whatever the font draws of them.
        expect(revealSpanOf(text, layout)).toBe(3);
        const drawn = layout.placements.length;
        text.revealLetters = 3;
        expect(drawnLetters(store)).toBe(drawn);
        text.revealLetters = 2;
        expect(drawnLetters(store)).toBe(drawn - 1);
    });

    it('counts a space a font draws nothing for as a letter', () => {
        const { store } = createTestGame();
        let text!: TText;
        startTestScene(store, 'Level', () => {
            const font = createTestVectorFont(store);
            text = createText({ text: 'A A', font, style: { fontSize: 20 } });
            return createScene();
        });
        const layout = layoutOfText(text);
        // Two drawn, three to go through.
        expect(layout.placements.length).toBe(2);
        expect(revealSpanOf(text, layout)).toBe(3);
        text.revealLetters = 2;
        expect(drawnLetters(store)).toBe(1);
        text.revealLetters = 3;
        expect(drawnLetters(store)).toBe(2);
    });

    it('keeps how much is shown when its scene is written down and built again', () => {
        const { store } = createTestGame();
        let text!: TText;
        const root = startTestScene(store, 'Level', () => {
            text = createText({ text: 'ABCD' });
            text.revealLetters = 2;
            text.reveal = 0.25;
            return createScene();
        });
        const doc = serializeScene(root);
        const again = createTestGame().store;
        const built = startTestScene(again, 'Level', sceneFromDoc(parseSceneDoc(JSON.parse(JSON.stringify(doc)), 'scenes/level.scene'), 'scenes/level.scene'));
        const copy = built.drawables.find((drawable) => drawable.type === 'text') as TText;
        expect(copy.revealLetters).toBe(2);
        expect(copy.reveal).toBe(0.25);
    });

    it('is moved by a motion', () => {
        const { store } = createTestGame();
        let text!: TText;
        startTestScene(store, 'Level', () => {
            useSpawn(() => {
                getActiveBox()!.id = 'talk';
                text = createText({ text: 'HELLO' });
                text.id = 'words';
            })();
            return createScene();
        });
        const doc: TMotionDoc = {
            format: MOTION_FORMAT, version: MOTION_VERSION, kind: 'motion', name: 'talk', duration: 1, loop: false,
            tracks: [{ box: 'talk', component: 'words', path: 'reveal', keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }],
            events: [],
        } as unknown as TMotionDoc;
        expect(previewMotion(store, doc, 0.5).problems).toEqual([]);
        expect(text.reveal).toBe(0.5);
        endMotionPreview(store);
        expect('reveal' in text).toBe(false);
    });
});
