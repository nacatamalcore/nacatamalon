import { createGameHandle } from './create_game_handle';
import { previewListRows } from '../../scene/document/scene_from_doc';
import { uiFollowerAt } from '../../ui/layout_ui';
import { uiNoticesOf } from '../../ui/ui_notices';
import { previewUiState, uiStyleNamesOf, uiStyleSourceOf } from '../../ui/theme/style_ui';
import { currentLanguage, languagesOf, previewLanguage, replaceLanguageDoc, replaceLanguages, textOfKey } from '../../language/language_state';
import { replaceUiThemeDoc } from '../../ui/theme/ui_theme';
import { getAudioManager, startSoundLog } from '../../audio';
import { loadHostScene } from '../../scene/load_host_scene';
import type { TEditorHandle } from './t_editor_handle';
import type { TGameInstance } from '../types/t_game_instance';
import type { TRuntimeStore } from '../../store';
import { captureScreen } from '../capture';
import { replaceProjectPostChain, tuneProjectPostEffect } from '../../post/install_post_chain';
import { setCameraPreview } from '../preview';
import { MAX_FRAME_DELTA } from '../../DEFAULTS';
import { replaceSongDoc } from '../../loaders/song';
import { replaceMotionDoc } from '../../loaders/motion';
import { replaceMachineDoc } from '../../loaders/machine';
import { endMotionPreview, previewMotion } from '../../motion/preview_motion';
import { assetKey } from '../../loaders/asset_key';
import { releaseLeftBehind, stopHolding, usersOf } from '../../loaders/release_asset';
import { forgetAsset } from '../../loaders/forgotten_assets';
import type { TAsset } from '../../loaders/types/t_asset';

/**
 * Each game's running state, reachable from the instance `createGame` handed back.
 *
 * Held here and not on the instance so that what a game holds stays exactly what a game may use:
 * the instance says `destroy` and nothing else, and a tool that needs more imports it from the
 * tools' door. Weak, so a game that is thrown away takes its entry with it.
 */
const hosts = new WeakMap<TGameInstance, Promise<TRuntimeStore>>();

/**
 * The games a tool has asked to drive. A tool asks for the handle straight after `createGame`
 * returns, before the renderer has answered, so by the time the game decides whether to show its
 * splash it already knows that nobody is going to play it: an editor's viewport is not a game
 * starting, and must not open with a logo.
 */
const claimed = new WeakSet<TGameInstance>();

/**
 * One frame of the game, for a step that does not say how long: its own `step` when it has one, so
 * a step of a game at 50 is one of its steps and not five sixths of one, and 1/60 on the screen's
 * time.
 */
const frameOf = (store: TRuntimeStore): number => {
    const rate = store.get('config').step;
    return typeof rate === 'number' ? 1 / rate : 1 / 60;
};

/**
 * Whether a tool has asked for this game's handle.
 *
 * @internal
 */
export const isHostClaimed = (instance: TGameInstance): boolean => claimed.has(instance);

/**
 * The running state of a game made with `createGame`, once it has started, without claiming it the
 * way a tool does: for a game's own code that reaches its game from outside (a page's HUD), which
 * must not change whether the game shows its splash. `undefined` for anything else.
 *
 * @internal
 */
export const runtimeOfInstance = (instance: TGameInstance): Promise<TRuntimeStore> | undefined => hosts.get(instance);

/**
 * Registers an instance before its game has started, and returns the two ends of the promise its
 * state arrives on.
 *
 * Before, and not once the state exists, because the renderer starts asynchronously: a tool asks
 * for the handle straight after `createGame` returns, and it must get something to wait on rather
 * than nothing.
 *
 * `cancel` is `reject` for a game that will never start because it was destroyed first: whoever
 * waits on the handle hears why, and a page that never asked hears nothing, where a plain `reject`
 * would surface as an unhandled rejection for something the page did on purpose.
 *
 * @internal
 */
export const openHost = (instance: TGameInstance): {
    resolve: (store: TRuntimeStore) => void;
    reject: (error: unknown) => void;
    cancel: (error: unknown) => void;
} => {
    let resolve!: (store: TRuntimeStore) => void;
    let reject!: (error: unknown) => void;
    const pending = new Promise<TRuntimeStore>((done, fail) => {
        resolve = done;
        reject = fail;
    });
    hosts.set(instance, pending);
    const cancel = (error: unknown): void => {
        // A handler of its own marks the rejection as seen; a caller awaiting the handle still gets it.
        pending.catch(() => {});
        reject(error);
    };
    return { resolve, reject, cancel };
};

/**
 * The handle a **tool** drives a running game with, once the game has started.
 *
 * A game never needs this: it reaches itself from inside with `useGame()`. A tool is outside, holding
 * only what `createGame` returned, and this is the way in, from the door that only tools import.
 *
 * It waits for the renderer, which starts asynchronously, and **rejects** if it could not start at
 * all (no WebGPU and no WebGL2), so a tool can say so instead of waiting for ever.
 *
 * @example
 * ```ts
 * import { createGame } from 'nacatamalon';
 * import { sceneFromDoc, type TSceneDoc } from 'nacatamalon/files';
 * import { editorHandleOf } from 'nacatamalon/authoring';
 *
 * declare const container: HTMLElement;
 * declare const doc: TSceneDoc;
 *
 * const game = createGame(container, { width: 640, height: 360 })({});
 * const editor = await editorHandleOf(game);
 * editor.loadScene('room-a', sceneFromDoc(doc, 'room-a', { scripts: 'attach' }));
 * ```
 * @param instance - What `createGame` returned.
 * @returns The handle, once the renderer is up. Rejects when neither WebGPU nor WebGL2 could start.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const editorHandleOf = async (instance: TGameInstance): Promise<TEditorHandle> => {
    const pending = hosts.get(instance);
    if (pending === undefined) {
        throw new Error('[NacatamalOn] editorHandleOf: that is not a game made with createGame.');
    }
    claimed.add(instance);
    const store = await pending;
    // What was taken out of the game and still has something on the graphics card.
    const leftBehind = new Set<TAsset>();
    return {
        ...createGameHandle(store),
        loadScene: (name, scene) => loadHostScene(store, name, scene),
        setViewportCamera: (camera) => store.setState('viewport', { camera3d: camera }),
        getViewportCamera: () => store.get('viewport').camera3d,
        setViewportCamera2d: (camera) => store.setState('viewport', { camera2d: camera }),
        getViewportCamera2d: () => store.get('viewport').camera2d,
        setScreenCamera2d: (camera) => store.setState('viewport', { screen2d: camera }),
        getScreenCamera2d: () => store.get('viewport').screen2d,
        setScreenSize2d: (size) => store.setState('viewport', {
            screenSize2d: size === null || !(size.width > 0 && size.height > 0) ? null : { width: size.width, height: size.height },
        }),
        getScreenSize2d: () => store.get('viewport').screenSize2d,
        setSafeInsets: (insets) => {
            const side = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
            store.setState('viewport', {
                safeInsets: insets === null ? null : { top: side(insets.top), right: side(insets.right), bottom: side(insets.bottom), left: side(insets.left) },
            });
        },
        getSafeInsets: () => store.get('viewport').safeInsets,
        uiNotices: (box) => uiNoticesOf(box),
        previewListRows: (box, template, after, items) => previewListRows(box, template, after, items),
        previewUiState: (box, state) => previewUiState(box, state),
        uiStyleSource: (box, key) => uiStyleSourceOf(box, key),
        uiStyleNames: (box) => uiStyleNamesOf(box),
        updateUiTheme: (src, doc) => replaceUiThemeDoc(store, src, doc),
        updateLanguage: (src, doc) => replaceLanguageDoc(store, src, doc),
        setLanguages: (options) => replaceLanguages(store, options),
        previewLanguage: (code, longer = false) => previewLanguage(store, code, longer),
        getLanguages: () => ({ current: currentLanguage(store), all: languagesOf(store) }),
        textOfKey: (key, values) => textOfKey(store, key, values, false),
        setViewportLayers: (layers) => store.setState('viewport', { layers }),
        followerAt: (x, y) => uiFollowerAt(store, x, y) as ReturnType<TEditorHandle['followerAt']>,
        getViewportLayers: () => store.get('viewport').layers,
        capture: (options) => captureScreen(store, options),
        setPostChain: (chain) => replaceProjectPostChain(store, chain),
        setPostUniforms: (index, values) => tuneProjectPostEffect(store, index, values),
        getPostEffects: () => store.get('post').effects,
        evictAsset: (key) => {
            // Under its key, or under the path it resolves to when it was loaded with none.
            const resolved = assetKey(key);
            const dropped = new Set<TAsset>();
            for (const cache of Object.values(store.get('assets')) as Map<string, TAsset>[]) {
                for (const name of [key, resolved]) {
                    const held = cache.get(name);
                    if (held !== undefined) {
                        dropped.add(held);
                        cache.delete(name);
                    }
                }
            }
            // A sheet's or a font's own picture is kept with it and not on its own: it is the sheet
            // or the font that is read again.
            const { atlases, bitmapFonts } = store.get('assets');
            for (const held of [...atlases.values(), ...bitmapFonts.values()] as TAsset[]) {
                const picture = (held as { texture?: { src?: string } | null }).texture?.src;
                if (picture !== undefined && (picture === key || assetKey(picture) === resolved)) {
                    dropped.add(held);
                }
            }
            // And what holds one of these as its own part, all the way up: kept, it would go on with the
            // old version once the scene is built again.
            for (const held of dropped) {
                for (const user of usersOf(store, held)) {
                    dropped.add(user);
                }
            }
            // Under every other name too: still found under one, it would be used again holding
            // nothing.
            for (const cache of Object.values(store.get('assets')) as Map<string, TAsset>[]) {
                for (const [name, held] of cache) {
                    if (dropped.has(held)) {
                        cache.delete(name);
                    }
                }
            }
            // Out of the game, it holds nothing for anyone: what it used is left to what else uses
            // it, and the copy loaded afresh asks for it again.
            for (const held of dropped) {
                forgetAsset(held);
                leftBehind.add(held);
            }
            for (const held of dropped) {
                stopHolding(held);
            }
            return dropped.size > 0;
        },
        releaseForgotten: () => {
            let freed = 0;
            for (const held of [...leftBehind]) {
                if (releaseLeftBehind(store, held)) {
                    leftBehind.delete(held);
                    freed++;
                }
            }
            return freed;
        },
        updateSong: (src, doc) => replaceSongDoc(store, src, doc),
        updateMotion: (src, doc) => replaceMotionDoc(store, src, doc),
        updateMachine: (src, doc) => replaceMachineDoc(store, src, doc),
        previewMotion: (doc, seconds) => previewMotion(store, doc, seconds),
        endMotionPreview: () => endMotionPreview(store),
        getFrameError: () => store.get('loop').failure,
        setCameraPreview: (preview) => setCameraPreview(store, preview),
        getCameraPreview: () => store.get('viewport').preview?.canvas ?? null,
        setCanvasFit: (fit) => store.get('screen').setFit?.(fit),
        stepFrame: (dt = frameOf(store)) => {
            const loop = store.get('loop');
            if (loop.pausedBy.length === 0 || loop.destroyed) {
                return false;
            }
            store.setState('loop', { step: Math.min(Math.max(0, dt), MAX_FRAME_DELTA) });
            return true;
        },
        stepFrames: (count, dt = frameOf(store)) => {
            const loop = store.get('loop');
            if (loop.pausedBy.length === 0 || loop.destroyed) {
                return false;
            }
            store.setState('loop', { step: Math.min(Math.max(0, dt), MAX_FRAME_DELTA), stepCount: Math.max(1, Math.floor(count)) });
            return true;
        },
        startSoundLog: () => startSoundLog(getAudioManager(store)),
        setAudioClock: (clock) => {
            store.setState('audio', { clock });
            store.get('audio').manager?.setClock(clock);
        },
        getActions: () => store.get('input').actions.handle(),
        getScenes: () => store.get('world').scenes,
        clearFrameError: () => {
            if (store.get('loop').failure === null) {
                return false;
            }
            store.setState('loop', { failure: null });
            return true;
        },
    };
};
