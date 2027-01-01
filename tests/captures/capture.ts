import { createTestGame, startTestScene, takeDownTestGames } from '@engine/tests/helpers/test_game';
import { createWebGPURenderer } from '@engine/src/render/webgpu/webgpu_renderer';
import { createWebGL2Renderer } from '@engine/src/render/webgl2/webgl2_renderer';
import { fillFrameContext } from '@engine/src/game/loop/fill_frame_context';
import { SCENES } from './scenes';
import type { TFrameContext } from '@engine/src/render';

/**
 * Draws a scene and reads it back, on either backend: bundled by `run.ts` with the engine it is told,
 * and run in Bun (WebGPU, on Dawn) or in a page (WebGL2).
 */
export const WIDTH = 320;
export const HEIGHT = 224;

/** Frames drawn before the picture is read: what is made the first time it is drawn is there by then. */
const FRAMES = 4;

export type TCapture = {
    width: number;
    height: number;
    data: Uint8Array;
    /** Draws the card was asked for in the last frame, the reading back left out. */
    draws: number;
    /** What the card or the engine complained of. */
    errors: string[];
};

export const names = Object.keys(SCENES);

let draws = 0;
/** Pipelines still being compiled apart from the frame. */
let compiling = 0;

type TAny = Record<string, (...args: unknown[]) => unknown>;

/** Counts the draws and the pipelines on the way, once: everything made later goes through here. */
const watch = (): void => {
    const g = globalThis as unknown as Record<string, { prototype: TAny } | undefined>;
    for (const [owner, calls] of [
        ['GPURenderPassEncoder', ['draw', 'drawIndexed']],
        ['WebGL2RenderingContext', ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']],
    ] as const) {
        const prototype = g[owner]?.prototype;
        for (const call of prototype === undefined ? [] : calls) {
            const real = prototype![call]!;
            prototype![call] = function (this: unknown, ...args) { draws++; return real.apply(this, args); };
        }
    }
    const device = g.GPUDevice?.prototype;
    if (device !== undefined) {
        const real = device.createRenderPipelineAsync!;
        device.createRenderPipelineAsync = function (this: unknown, ...args) {
            compiling++;
            const made = real.apply(this, args) as Promise<unknown>;
            const done = () => { compiling--; };
            made.then(done, done);
            return made;
        };
    }
};
let watching = false;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const capture = async (backend: 'webgpu' | 'webgl2', name: string, canvas: HTMLCanvasElement): Promise<TCapture> => {
    if (!watching) {
        watch();
        watching = true;
    }
    const { body, msaa = 1 } = SCENES[name]!;
    const errors: string[] = [];
    const { error, warn } = console;
    console.error = (...args: unknown[]) => { errors.push(args.map(String).join(' ')); };
    console.warn = console.error;
    // The same chance every time.
    const { random } = Math;
    let seed = 7;
    Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    try {
        canvas.width = WIDTH;
        canvas.height = HEIGHT;
        const renderer = await (backend === 'webgpu' ? createWebGPURenderer : createWebGL2Renderer)(canvas, { msaa });
        const { store } = createTestGame({ width: WIDTH, height: HEIGHT, msaa, background: { r: 0.08, g: 0.08, b: 0.12, a: 1 } }, canvas);
        store.setState('screen', { renderer });
        startTestScene(store, 'Capture', body);
        const target = renderer.createRenderTexture(WIDTH, HEIGHT);
        for (let i = 0; i < FRAMES; i++) {
            const ctx = { passes: [{}], time: 1, delta: 1 / 60, progress: 0, phase: 0 } as unknown as TFrameContext;
            fillFrameContext(store, ctx, 1 / 60);
            // The screen's pass into a picture that can be read, with everything else of it as it is.
            ctx.passes = ctx.passes.map((pass) => pass.renderTarget === undefined ? { ...pass, renderTarget: target } : pass);
            draws = 0;
            renderer.frame(ctx);
            // Said by the card on its own time: a pipeline that is ready, and a mistake.
            await sleep(5);
            while (compiling > 0) await sleep(5);
        }
        const drawn = draws;
        const read = await renderer.readTexture(target);
        const result = { width: read.width, height: read.height, data: new Uint8Array(read.data), draws: drawn, errors };
        takeDownTestGames();
        renderer.destroy();
        return result;
    } finally {
        Object.assign(console, { error, warn });
        Math.random = random;
    }
};
