import { createCanvas } from "../../DOM/create_canvas";
import { storesRead } from '../../game_store/store_loads';
import { STORES_READ_LIMIT } from '../../DEFAULTS';
import { startGameSystems, stopGameSystems } from '../../game_systems/game_systems';
import { startLanguages } from "../../language/language_state";
import { teardownBox } from "../../box";
import { createRenderer } from "../../render";
import { installPostChain, normalizePostChain } from "../../post";
import { createRuntimeStore, type TRuntimeStore } from "../../store";
import { createFrameContext, tick } from "../loop";
import { registerScene, startScene, type TSceneFn } from "../../scene";
import type { TGameConfig } from "../types/t_game_config";
import type { TGameInstance } from "../types/t_game_instance";
import type { TGameOptions } from "../types/t_game_options";
import { cleanGameOptions } from "./clean_gameoptions";
import { isHostClaimed, openHost } from "../handle/editor_handle_of";
import { isDevelopmentPage, shouldShowSplash } from "../../splash/should_show_splash";
import { clearSplash, expectSplash } from "../../splash/behind_splash";
import { createGameEvents } from "./create_game_events";
import { createGameHandle } from "../handle/create_game_handle";
import { holdingSound, watchVisibility } from "./watch_visibility";
import { watchPage } from './watch_page';
import { VERSION } from "../../version";
import { settleCapture } from "../capture";
import { windowOf } from "../../DOM/window_of";
import { giveUiTheme } from "../../ui/theme/ui_theme";
import type { TRendererBackend } from "../../render/interface";

/**
 * Where a game puts its canvas: a CSS selector or an element to put it in (a `<canvas>` is drawn on
 * as it is), or `null` for the page's body.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TGameTarget = string | HTMLElement | null;

/**
 * The startup line: the engine, its version, and **which backend actually started**.
 *
 * The backend rides on the banner instead of getting a line of its own because it is the first
 * question asked of any drawing bug, and a banner that answers it turns a conversation into one
 * screenshot. It is also why this prints *after* the renderer resolves and not at `createGame`:
 * nobody knows which one won before that, and a line that had to guess would be worse than one
 * that arrives a few milliseconds late.
 *
 * It deliberately does not clear the console. A page can hold more than one game (an editor
 * opening a play window over its viewport is the case that settles it), and clearing would wipe
 * the host's own messages at the exact moment a second game is started to look into something.
 */
const logBanner = (backend: TRendererBackend): void => {
    console.log(
        `%c NacatamalOn %c v${VERSION} %c ${backend} `,
        'background:linear-gradient(180deg,#0067C6 0%,#0067C6 33%,#FFFFFF 33%,#FFFFFF 66%,#0067C6 66%,#0067C6 100%); color:orangered; font-weight:bold; padding:4px 8px; font-size:16px;',
        'color:#888; font-size:12px;',
        `color:${backend === 'WEBGPU' ? '#8ee6a0' : '#e8a03c'}; font-size:12px; font-weight:bold;`,
    );
};

/** What the player's system speaks, the most liked first. */
const systemLanguages = (): readonly string[] => {
    const { languages, language } = globalThis.navigator ?? {};
    return languages !== undefined && languages.length > 0 ? languages : typeof language === 'string' ? [language] : [];
};

/** Waits for something to settle, and no longer than `limit` milliseconds. */
const withinTime = async (wait: Promise<void>, limit: number): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([wait, new Promise<void>((resolve) => { timer = setTimeout(resolve, limit); })]);
    clearTimeout(timer);
};

/**
 * Puts a game in the page: a canvas inside `target`, drawn at `width × height`.
 *
 * It is called twice. The first call makes the canvas and returns a function; calling that with the
 * game's scenes starts it, on the first one or on the one named second. A scene is named by its key,
 * which is how `useScene().change('Level')` finds it later.
 *
 * Nothing waits. The renderer starts on its own time, so what comes back is the running game at
 * once: `on('ready', …)` hears when it is up, and `on('error', …)` why it could not start.
 *
 * @example
 * ```ts
 * const Title: TSceneFn = () => createScene();
 * const Level: TSceneFn = () => createScene();
 *
 * const game = createGame('#game', {
 *     width: 320,
 *     height: 224,
 *     background: '#000000',
 *     scaling: 'integer',
 * })({ Title, Level }, 'Title');
 *
 * game.on('error', (error) => console.error(error));
 * ```
 *
 * @param target - Where the canvas goes: a CSS selector, an element, or `null` for the page's body.
 * @param game_options - Its resolution, background, and how it scales to the page. See {@link TGameOptions}.
 * @returns The function that starts the game with its scenes, and returns the running game.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createGame = (target: TGameTarget, game_options: TGameOptions) => {
    const cleanedOptions = cleanGameOptions(game_options);
    const {
        width,
        height,
        background,
        transparent,
        renderer,
        seed: _seed,
        smooth,
        smoothScaling,
        msaa,
        scaling,
        keep,
        pixelRatio,
        pixelAspect,
        fullscreenScaling,
        align,
        minWidth,
        maxWidth,
        minHeight,
        maxHeight,
        pauseOnBlur,
        banner,
        splash
    } = cleanedOptions;
    // The canvas is scaled up by `smoothScaling`; `smooth` is how the renderer reads the pictures.
    const screen = createCanvas(target, { width, height, smooth: smoothScaling ?? smooth, scaling, keep, pixelRatio, pixelAspect, fullscreenScaling, align, minWidth, maxWidth, minHeight, maxHeight });
    // Null until half 2: the store cannot exist without a renderer, and the renderer is the
    // await. Everything in half 1 that touches it, `destroy` above all, has to cope with that.
    let store: TRuntimeStore | null = null;

    let destroyRequested = false;
    // Dropped on destroy along with everything else. `store.destroy()` would take it anyway; this
    // is here so the renderer stops hearing about settings the moment it is on its way out.
    let unwatchConfig: (() => void) | null = null;
    // What the page around the game hears: `ready`, `error` and `destroy` (see `TGameInstance.on`).
    const events = createGameEvents();

    const destroy = (): void => {
        if (destroyRequested) return;
        destroyRequested = true;

        // A local const so the check and the use read the same value. If the store does not
        // exist yet, the renderer has not answered: half 2 sees `destroyRequested` and shuts
        // it down when it does.
        const current = store;
        if (current !== null) {
            // The flag first, so the frame already queued returns on its first line instead of
            // reaching a renderer that is about to go.
            current.setState('loop', { destroyed: true });
            // No frame will draw a capture still waiting for one.
            settleCapture(current, new Error('[NacatamalOn] capture: the game was destroyed before it was drawn.'));
            // Every live scene runs its unmount cleanups before the renderer goes, so a cleanup
            // that releases something of its own still finds the game in one piece.
            for (const scene of current.get('world').scenes) {
                teardownBox(scene);
            }
            // Then the systems, which outlive every scene, the last started first.
            stopGameSystems(current);
            unwatchConfig?.();
            current.get('input').keyboard.destroy();
            current.get('input').pointer.destroy();
            current.get('input').gamepads.destroy();
            current.get('audio').manager?.destroy();
            current.get('screen').renderer.destroy();
            current.destroy();
        }
        screen.destroy();
        events.emit('destroy', undefined);
    };
    
    // Each key is the scene's name. `initialProps` is what the first scene is opened with.
    return (scenes: Readonly<Record<string, TSceneFn>>, initialScene?: string, initialProps?: object): TGameInstance => {
        // TypeScript already rejects an array, but from plain JavaScript `[MainScene]` would register
        // a scene called '0'. The API used to take an array, so this is the likeliest mistake.
        if (Array.isArray(scenes)) {
            throw new Error('[NacatamalOn] createGame: scenes go in an object keyed by name, e.g. ({ MainScene }).');
        }
        if (initialScene !== undefined && !Object.hasOwn(scenes, initialScene)) {
            throw new Error(`[NacatamalOn] createGame: initial scene '${initialScene}' is not in the scenes object.`);
        }

        // Registered before the renderer starts, so a tool asking for this game's handle straight
        // after `createGame` returns gets something to wait on (see `editorHandleOf`).
        const instance: TGameInstance = { destroy, on: events.on };
        const host = openHost(instance);

        const run = async () => {
            // Fetched while the renderer starts, so it is there by the time the first scene is, and
            // never fetched at all by a game that does not show it: the splash and its picture are a
            // module of their own. A failure to fetch it costs the splash, never the game.
            const splashModule = shouldShowSplash(splash)
                ? import('../../splash/run_splash').catch(() => null)
                : null;
            // Said once, so a game that asked for the splash and never sees it while being made
            // knows it is not broken, and knows it will show once published.
            if (splash === true && isDevelopmentPage()) {
                console.info('[NacatamalOn] createGame: the splash is skipped while developing (localhost or a browser driven by automation); it shows once the game is published. `splash: \'always\'` shows it here too.');
            }
            // Not named `renderer`: that one is already taken by the destructuring above, where
            // it is the REQUEST ('AUTO' | 'WEBGPU' | 'WEBGL2'). This is the instance that won.
            const rendererInstance = await createRenderer(screen.canvas, { renderer, msaa, background, transparent, smooth });
            // Destroyed while the renderer was starting: checked before anything else is made, so
            // there is no store, no keyboard listening on the window, nothing left alive but this
            // renderer, which goes too. A tool waiting on `editorHandleOf` hears why instead of
            // waiting for ever.
            if (destroyRequested) {
                rendererInstance.destroy();
                host.cancel(new Error('[NacatamalOn] editorHandleOf: the game was destroyed before it started.'));
                return;
            }
            if (banner) {
                logBanner(rendererInstance.capabilities.backend);
            }

            // A local const, and `store` is assigned FROM it. Anything below captures this
            // reference instead of re-reading the outer `let` later, which is what makes the
            // `!` unnecessary rather than merely silenced.
            const runtime = createRuntimeStore({
                canvas: screen.canvas,
                fullscreen: screen.fullscreen,
                setFit: screen.setFit,
                setCanvasOptions: screen.setCanvasOptions,
                renderer: rendererInstance,
                config: cleanedOptions as TGameConfig,
            });
            store = runtime;

            // Before any scene, so the game's own look sits in front of whatever a scene adds.
            const askedChain = (cleanedOptions as TGameConfig).post;
            if (askedChain !== undefined && askedChain.length > 0) {
                installPostChain(runtime, normalizePostChain(askedChain));
            }
            // The UIs' theme, asked for now so it has come by the time the first UI is laid out.
            const uiTheme = (cleanedOptions as TGameConfig).uiTheme;
            if (uiTheme !== undefined) giveUiTheme(runtime, uiTheme);
            // The words of the language it opens in, asked for now and waited for before the first scene.
            const languages = (cleanedOptions as TGameConfig).languages;
            const words = languages === undefined ? null : startLanguages(runtime, languages, systemLanguages());

            // The object's keys are the names. The same door any later registration goes through.
            for (const [name, scene] of Object.entries(scenes)) {
                registerScene(runtime, name, scene);
            }

            // The renderer follows the game's `smooth` instead of being told once at boot. This is
            // what that section of the store is for: whoever changes the setting (an editor, an
            // options screen) does not have to know a renderer exists. The selector is a boolean,
            // so writing anything else in `config` does not wake it.
            const unwatchSmooth = runtime.subscribe(
                'config',
                (config) => config.smooth,
                (smooth) => rendererInstance.setSmooth(smooth),
            );
            // The canvas, scaled up to the page smoothly or by whole pixels, follows its own setting.
            const unwatchScaling = runtime.subscribe(
                'config',
                (config) => config.smoothScaling ?? config.smooth,
                (smoothScaling) => screen.setCanvasOptions({ smooth: smoothScaling }),
            );
            // And the shape of its pixels, which a scene's style can bring (the 8:7 of a NES).
            const unwatchAspect = runtime.subscribe(
                'config',
                (config) => config.pixelAspect,
                (pixelAspect) => screen.setCanvasOptions({ pixelAspect }),
            );
            // The canvas follows the resolution the same way (`setResolution`, a scene's style). The
            // selector is text so the two numbers are one value, and a frame sees the new size.
            const unwatchSize = runtime.subscribe(
                'config',
                (config) => `${config.width}x${config.height}`,
                () => {
                    const { width, height } = runtime.get('config');
                    screen.setCanvasOptions({ width, height });
                },
            );
            // The first error a scene's update throws goes out to the page as well, since whoever
            // holds the game may not be reading the console. `emit` says each event once, which is
            // what `TRuntimeState.loop.failure` promises too.
            const unwatchFailure = runtime.subscribe(
                'loop',
                (loop) => loop.failure,
                (failure) => {
                    if (failure !== null) {
                        events.emit('error', failure);
                    }
                },
            );
            // A graphics card lost for good (WebGPU; WebGL2 recovers on its own) is said once, in the
            // console and to the page, which can offer to reload. A game destroyed meanwhile hears nothing.
            rendererInstance.deviceLost?.then((error) => {
                if (error !== null && !destroyRequested) {
                    console.error(error.message);
                    events.emit('error', error);
                }
            });
            // `pauseOnBlur`: the browser holds the loop while the page is hidden, beside any other hold,
            // and its sound with it, every sound where it was, as a console's did when it was paused.
            // The page the canvas is in, which is not this script's when a tool shows the game in a
            // window of its own: that one hidden is what holds it.
            const page = screen.canvas.ownerDocument;
            const view = windowOf(screen.canvas);
            const unwatchVisibility = pauseOnBlur
                ? watchVisibility(holdingSound(createGameHandle(runtime), runtime), page, (callback) => view.requestAnimationFrame(callback))
                : () => {};
            // What happens to the page, for the game's `onHidden`, `onLeaving` and the rest.
            const unwatchPage = watchPage(runtime, page, page.defaultView ?? undefined);
            unwatchConfig = () => {
                unwatchSmooth();
                unwatchScaling();
                unwatchAspect();
                unwatchSize();
                unwatchFailure();
                unwatchVisibility();
                unwatchPage();
            };

            // Only the requested scene runs; the rest stay dormant until something launches them.
            // Without an initial scene, the first one declared starts. With no scenes, nothing does.
            const initial = initialScene ?? Object.keys(scenes)[0];
            // Decided here and not at `createGame`: a tool asks for the handle just after that
            // returns, and a game a tool drives opens on its scene, not on a logo. And before the
            // systems start, so a sound one starts on its own waits behind the splash too.
            const withSplash = initial !== undefined && splashModule !== null && !isHostClaimed(instance) ? await splashModule : null;
            // What the stores saved is in them before anything of the game runs, its systems and its
            // first scene, so no game has to wait for it by hand.
            const reading = storesRead(STORES_READ_LIMIT);
            if (reading !== null) {
                await reading;
            }
            // And its words, so the first scene says them from its first frame. Not for longer than that.
            if (words !== null) {
                await withinTime(words, STORES_READ_LIMIT);
            }
            // Destroyed while the splash, the words or the stores were arriving: `destroy` has already taken down what there
            // was, so nothing starts now in a game nobody will take down again, its systems least
            // of all, whose cleanups would never run.
            if (destroyRequested) {
                host.cancel(new Error('[NacatamalOn] editorHandleOf: the game was destroyed before it started.'));
                return;
            }
            if (withSplash) {
                expectSplash(runtime);
            }
            // The game's systems before any scene, so they see the whole game from its start.
            startGameSystems(runtime);
            // One of them ended the game: no scene starts in it.
            if (destroyRequested) {
                host.cancel(new Error('[NacatamalOn] editorHandleOf: the game was destroyed before it started.'));
                return;
            }
            if (initial !== undefined) {
                try {
                    if (withSplash) {
                        withSplash.startWithSplash(runtime, initial, screen.canvas, initialProps);
                    } else {
                        startScene(runtime, initial, initialProps);
                    }
                } catch (error) {
                    // No game after all: its systems go with it, and nothing waits behind a splash.
                    clearSplash(runtime);
                    stopGameSystems(runtime);
                    throw error;
                }
                // The first scene ended the game, from its body or its `useReady`: no frame, and no
                // `ready` after the `destroy` the page has already heard.
                if (destroyRequested) {
                    host.cancel(new Error('[NacatamalOn] editorHandleOf: the game was destroyed before it started.'));
                    return;
                }
            }
            // `runtime`, not `store`: the const that cannot be null, rather than the outer `let`
            // that only exists so `destroy` can look at it from half 1.
            // `performance.now()` for the first call because there is no scheduler timestamp
            // yet, and it is the same clock `requestAnimationFrame` hands over afterwards.
            const startTime = performance.now();
            tick(runtime, createFrameContext(), startTime, startTime);
            host.resolve(runtime);
            events.emit('ready', createGameHandle(runtime));
        }

        // A failure to start (no WebGPU and no WebGL2) goes to whoever is waiting on the handle. With
        // nobody waiting it still surfaces as an unhandled rejection, the way it did before.
        run().catch((error: unknown) => {
            host.reject(error);
            events.emit('error', error instanceof Error ? error : new Error(String(error)));
        });
        return instance;
    }

}
