import { describe, expect, it } from 'bun:test';
import { cleanGameOptions } from '../src/game/bootstrap/clean_gameoptions';
import { DEFAULT_PROJECT_SETTINGS, gameOptionsFromProject, parseProject } from '../src/project';
import { createContext } from '../src/render/webgl2/utils/create_context';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { createScene } from '../src/scene/create_scene';
import { createTestGame, startTestScene } from './helpers/test_game';

describe('the transparent option', () => {
    it('is an opaque screen when it is not said, with the loud background', () => {
        const config = cleanGameOptions({ width: 320, height: 240 });
        expect(config.transparent).toBe(false);
        expect(config.background.a).toBe(1);
    });

    it('has no background of its own when it names none: the page is its background', () => {
        const config = cleanGameOptions({ width: 320, height: 240, transparent: true });
        expect(config.transparent).toBe(true);
        expect(config.background).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    });

    it('keeps the background it is given, alpha and all', () => {
        const config = cleanGameOptions({ width: 320, height: 240, transparent: true, background: 'rgba(0, 0, 0, 0.5)' });
        expect(config.background.a).toBeCloseTo(0.5);
    });

    it('refuses what is not true or false', () => {
        expect(() => cleanGameOptions({ width: 320, height: 240, transparent: 'yes' as never })).toThrow('transparent must be true or false, got yes');
    });

    it('is read from a project and given to the game', () => {
        expect(parseProject({ format: 'nacatamalon-project', version: 1 }).transparent).toBe(false);
        const settings = parseProject({ format: 'nacatamalon-project', version: 1, transparent: true });
        expect(settings.transparent).toBe(true);
        expect(gameOptionsFromProject(settings).transparent).toBe(true);
        expect(parseProject({ format: 'nacatamalon-project', version: 1, transparent: 'yes' }).transparent).toBe(DEFAULT_PROJECT_SETTINGS.transparent);
    });

    it('has no background in a project that names none, as in createGame', () => {
        expect(parseProject({ format: 'nacatamalon-project', version: 1, transparent: true }).background).toEqual({ r: 0, g: 0, b: 0, a: 0 });
        expect(parseProject({ format: 'nacatamalon-project', version: 1 }).background.a).toBe(1);
    });
});

describe('the WebGL2 canvas', () => {
    const asked = (transparent?: boolean): WebGLContextAttributes => {
        let attributes: WebGLContextAttributes = {};
        const canvas = {
            getContext: (_kind: string, given: WebGLContextAttributes) => {
                attributes = given;
                return {} as WebGL2RenderingContext;
            },
        } as unknown as HTMLCanvasElement;
        createContext(canvas, transparent);
        return attributes;
    };

    it('is opaque unless the game is see-through', () => {
        expect(asked()).toMatchObject({ alpha: false, premultipliedAlpha: false });
        expect(asked(true)).toMatchObject({ alpha: true, premultipliedAlpha: true });
    });
});

describe('the screen of a see-through game', () => {
    (globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

    const clearOf = (transparent: boolean): unknown => {
        const { store } = createTestGame({ transparent, background: { r: 1, g: 0.5, b: 0, a: 0.5 } });
        startTestScene(store, 'Level', () => createScene());
        const ctx = createFrameContext();
        tick(store, ctx, 16, 0);
        return ctx.passes[ctx.passes.length - 1]!.clearColor;
    };

    it('is cleared to its background times its alpha, as the canvas reads every colour in it', () => {
        expect(clearOf(true)).toEqual({ r: 0.5, g: 0.25, b: 0, a: 0.5 });
    });

    it('is cleared to the background as it is when the screen is opaque', () => {
        expect(clearOf(false)).toEqual({ r: 1, g: 0.5, b: 0, a: 0.5 });
    });
});
