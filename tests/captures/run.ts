/**
 * Draws the scenes of `scenes.ts` on both backends with no window, and compares the pictures:
 *
 * - **WebGPU against WebGL2**, which should draw the same but for the last bits of an edge;
 * - **this engine against another copy of it** (`--against <folder>`), which should draw exactly the
 *   same unless a change is meant to be seen.
 *
 * ```sh
 * bun run captures                          # both backends of this engine, one against the other
 * bun run captures --against ../before      # and each against the engine in that folder
 * bun run captures --only shadows           # the scenes whose name has that in it
 * bun run captures --gpu                    # on the computer's own card instead of in software
 * ```
 *
 * WebGPU runs in Bun, on Dawn, with no browser. WebGL2 has no such thing that keeps to what a browser
 * does, so it runs in Chrome with no window (`CHROME` says where it is, when it is not where it is
 * usually installed). In software by default, so the pictures do not depend on the card: Mesa or
 * WARP for Dawn, SwiftShader for Chrome.
 *
 * The pictures are left in `.local/captures`, one folder for each engine and backend, and what
 * differs in `.local/captures/diff`. Ends with 1 when something differs or a card complained.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodePng } from './png';
import type * as TCaptureModule from './capture';
import type { TCapture } from './capture';

type TShots = Map<string, TCapture>;

const root = resolve(import.meta.dirname, '../..');
const out = join(root, '.local/captures');

const args = process.argv.slice(2);
const valueOf = (flag: string): string | null => {
    const at = args.indexOf(flag);
    return at < 0 ? null : args[at + 1] ?? null;
};
const against = valueOf('--against');
const only = valueOf('--only') ?? '';
const onCard = args.includes('--gpu');

/**
 * A channel this far apart on the two backends, from the same pixel and from every one beside it, is a
 * pixel that differs, and this many of them in a hundred is a picture that does. Beside it, because the
 * edge of a shape or of a shadow falls a pixel apart here and there from one rasteriser to another.
 */
const APART = 24;
const MOST_APART = 0.5;

/** The scenes and the engine in `engine`, in one file: the scenes are this copy's for both. */
const bundle = async (engine: string, name: string): Promise<string> => {
    const folder = join(out, 'build', name);
    const built = await Bun.build({
        entrypoints: [join(import.meta.dirname, 'capture.ts')],
        outdir: folder,
        target: 'browser',
        format: 'esm',
        plugins: [{
            name: 'engine',
            setup: (build) => {
                build.onResolve({ filter: /^@engine\// }, ({ path }) => {
                    const file = join(engine, path.slice('@engine/'.length));
                    return { path: existsSync(`${file}.ts`) ? `${file}.ts` : join(file, 'index.ts') };
                });
            },
        }],
    });
    if (!built.success) {
        throw new AggregateError(built.logs, `captures: ${name} could not be built`);
    }
    return join(folder, 'capture.js');
};

/** WebGPU in this process, on Dawn. */
const onDawn = async (file: string): Promise<TShots> => {
    const { create, globals } = await import('webgpu');
    Object.assign(globalThis, globals);
    const software = process.platform === 'win32' ? ['adapter=Microsoft Basic Render Driver'] : process.platform === 'linux' ? ['adapter=llvmpipe'] : [];
    const gpu = create(onCard ? [] : software);
    Object.defineProperty(globalThis, 'navigator', { value: { gpu }, configurable: true });
    const { capture, names } = await import(pathToFileURL(file).href) as typeof TCaptureModule;
    const shots: TShots = new Map();
    for (const name of names.filter((name) => name.includes(only))) {
        // A canvas with no page: its picture is one more texture, which nobody looks at.
        let screen: GPUTexture | null = null;
        const canvas = Object.assign(new EventTarget(), {
            width: 1, height: 1, style: {},
            getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }),
            getContext: () => context,
        });
        const context = {
            canvas,
            configure: ({ device, format }: GPUCanvasConfiguration) => {
                screen = device.createTexture({ size: [canvas.width, canvas.height], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
            },
            unconfigure: () => {},
            getCurrentTexture: () => screen,
        };
        shots.set(name, await capture('webgpu', name, canvas as unknown as HTMLCanvasElement));
    }
    return shots;
};

const chromePath = (): string => {
    const found = [
        process.env.CHROME,
        '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].map((folder) => folder && join(folder, 'Google/Chrome/Application/chrome.exe')),
    ].find((path) => path !== undefined && path !== '' && existsSync(path));
    if (found === undefined) {
        throw new Error('captures: Chrome was not found. Say where it is with CHROME=<path>.');
    }
    return found;
};

/**
 * WebGL2 in Chrome with no window: the page draws every scene and sends each one here, so nothing has
 * to drive the browser.
 */
const inChrome = async (file: string): Promise<TShots> => {
    const shots: TShots = new Map();
    const { promise: done, resolve: finish, reject: fail } = Promise.withResolvers<void>();
    const page = `<!doctype html><script type="module">
        try {
            const { capture, names } = await import('/capture.js');
            for (const name of names.filter((name) => name.includes(${JSON.stringify(only)}))) {
                const canvas = document.createElement('canvas');
                document.body.append(canvas);
                const { data, ...rest } = await capture('webgl2', name, canvas);
                await fetch('/shot', { method: 'POST', headers: { 'x-shot': encodeURIComponent(JSON.stringify({ name, ...rest })) }, body: data });
                canvas.remove();
            }
            await fetch('/done', { method: 'POST' });
        } catch (error) {
            await fetch('/failed', { method: 'POST', body: String(error?.stack ?? error) });
        }
    </script>`;
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch: async (request) => {
            const { pathname } = new URL(request.url);
            if (pathname === '/') return new Response(page, { headers: { 'content-type': 'text/html' } });
            if (pathname === '/capture.js') return new Response(Bun.file(file), { headers: { 'content-type': 'text/javascript' } });
            if (pathname === '/shot') {
                const { name, ...rest } = JSON.parse(decodeURIComponent(request.headers.get('x-shot')!));
                shots.set(name, { ...rest, data: new Uint8Array(await request.arrayBuffer()) });
                last = performance.now();
            }
            if (pathname === '/failed') fail(new Error(`captures: the page stopped. ${await request.text()}`));
            if (pathname === '/done') finish();
            return new Response(null, { status: 204 });
        },
    });
    const profile = mkdtempSync(join(tmpdir(), 'captures-'));
    const chrome = Bun.spawn([
        chromePath(), '--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
        ...(process.env.CI === undefined ? [] : ['--no-sandbox']),
        ...(onCard ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
        `http://127.0.0.1:${server.port}/`,
    ], { stdout: 'ignore', stderr: 'ignore' });
    // From one scene to the next, not for all of them: a slow computer is not one that stopped.
    let last = performance.now();
    const late = setInterval(() => {
        if (performance.now() - last > 90_000) fail(new Error(`captures: Chrome drew ${shots.size} scenes and then nothing for 90 s`));
    }, 1000);
    try {
        await done;
    } finally {
        clearInterval(late);
        chrome.kill();
        await chrome.exited;
        await server.stop(true);
        // Chrome may hold on to its files a moment after it ends, and a folder left in the system's
        // own temporary one does no harm.
        try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left there */ }
    }
    return shots;
};

const save = (folder: string, name: string, { width, height, data }: TCapture): void => {
    const file = join(out, folder, `${name}.png`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, encodePng(width, height, data));
};

/**
 * How many pixels of `a` have a channel more than `apart` away from `b`, and a picture of them in
 * white. With `around`, from what the pixel and the ones beside it span in `b`.
 */
const compare = (a: TCapture, b: TCapture, apart: number, around = 0): { pixels: number; most: number; picture: TCapture } => {
    const { width, height } = a;
    const data = new Uint8Array(a.data.length);
    let pixels = 0;
    let most = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            let far = 0;
            for (let c = 0; c < 4; c++) {
                let low = 255;
                let high = 0;
                for (let v = Math.max(y - around, 0); v <= Math.min(y + around, height - 1); v++) {
                    for (let u = Math.max(x - around, 0); u <= Math.min(x + around, width - 1); u++) {
                        const value = b.data[(v * width + u) * 4 + c]!;
                        low = Math.min(low, value);
                        high = Math.max(high, value);
                    }
                }
                far = Math.max(far, low - a.data[i + c]!, a.data[i + c]! - high);
            }
            most = Math.max(most, far);
            const differs = far > apart;
            if (differs) pixels++;
            data.set(differs ? [255, 255, 255, 255] : [a.data[i]! >> 2, a.data[i + 1]! >> 2, a.data[i + 2]! >> 2, 255], i);
        }
    }
    return { pixels, most, picture: { ...a, data } };
};

rmSync(out, { recursive: true, force: true });
const wrong: string[] = [];
const engines = [{ name: 'now', folder: root }, ...(against === null ? [] : [{ name: 'before', folder: resolve(against) }])];
const shots = new Map<string, TShots>();
// Everything at once but Dawn, which is one process: a scene after another, an engine after the other.
const started = performance.now();
const files = await Promise.all(engines.map(({ name, folder }) => bundle(folder, name)));
const [webgl2, webgpu] = await Promise.all([
    Promise.all(files.map(inChrome)),
    (async () => {
        const made: TShots[] = [];
        for (const file of files) made.push(await onDawn(file));
        return made;
    })(),
]);
console.log(`Drawn in ${((performance.now() - started) / 1000).toFixed(1)} s`);
engines.forEach(({ name }, e) => {
    for (const [backend, made] of [['webgpu', webgpu[e]!], ['webgl2', webgl2[e]!]] as const) {
        shots.set(`${name} ${backend}`, made);
        for (const [scene, shot] of made) {
            save(`${name}/${backend}`, scene, shot);
            for (const error of shot.errors) wrong.push(`${name}, ${backend}, ${scene}: ${error.slice(0, 400)}`);
        }
    }
});

const now = { webgpu: shots.get('now webgpu')!, webgl2: shots.get('now webgl2')! };
if (now.webgpu.size === 0) {
    wrong.push(`no scene has "${only}" in its name`);
}
console.log('WebGPU against WebGL2');
for (const [scene, shot] of now.webgpu) {
    const other = now.webgl2.get(scene)!;
    const { pixels, picture } = compare(shot, other, APART, 1);
    // Both ways: what one draws and the other does not is beside nothing only from one side.
    const share = Math.max(pixels, compare(other, shot, APART, 1).pixels) / (shot.width * shot.height) * 100;
    console.log(`  ${scene.padEnd(20)} ${share.toFixed(2).padStart(6)} % apart   draws ${String(shot.draws).padStart(4)} / ${String(other.draws).padStart(4)}`);
    if (share > MOST_APART) {
        wrong.push(`${scene}: WebGPU and WebGL2 differ in ${share.toFixed(2)} % of the picture`);
        save('diff', `${scene}-backends`, picture);
    }
}
if (against !== null) {
    console.log(`This engine against ${resolve(against)}`);
    for (const backend of ['webgpu', 'webgl2'] as const) {
        for (const [scene, shot] of now[backend]) {
            const old = shots.get(`before ${backend}`)!.get(scene)!;
            const { pixels, most, picture } = compare(shot, old, 0);
            console.log(`  ${backend} ${scene.padEnd(20)} ${pixels === 0 ? 'same' : `${pixels} pixels, by ${most} at most`}   draws ${old.draws} -> ${shot.draws}`);
            if (pixels > 0) {
                wrong.push(`${scene}, ${backend}: ${pixels} pixels are not what they were, by ${most} of 255 at most`);
                save('diff', `${scene}-${backend}`, picture);
            }
        }
    }
}
if (wrong.length > 0) {
    console.error(`\n${wrong.length} to look at (pictures in ${out}):\n  ${wrong.join('\n  ')}`);
}
process.exit(wrong.length > 0 ? 1 : 0);
