import type { TCamera2d } from './types/t_camera_2d';
import type { TCamera3d } from './types/t_camera_3d';
import type { TDrawCamera3d } from '../render/interface';
import type { TRuntimeStore } from '../store';
import type { TBox } from '../box/types/t_box';
import { screenSizeOf } from '../DOM/screen_size';

/**
 * How far a scene's 2D camera is drawn from where it says it is, for its `spare`: a screen wider
 * than the game's own (`width` in `createGame`) shows the world it has over that width on both sides
 * as `spare` shares it out, so the camera is drawn back by that share of it. On a screen narrower,
 * forward by the same share of what it lacks. In the world's pixels, so at a zoom of 2 half as many.
 *
 * Only a scene's own camera on the game's screen: a camera in a picture (a view, half of a split
 * screen) draws into the picture's size, which is its own.
 *
 * @param camera The camera, its `spare` and `zoom` as they are now.
 * @param screen The game's screen now, in game pixels.
 * @param own The game's own size, what it was laid out for.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const spareShift = (camera: TCamera2d, screen: { width: number; height: number }, own: { width: number; height: number }): { x: number; y: number } => {
    const share = typeof camera.spare === 'number' && Number.isFinite(camera.spare) ? Math.min(1, Math.max(0, camera.spare)) : 0;
    if (share === 0) {
        return NONE;
    }
    const zoom = camera.zoom > 0 ? camera.zoom : 1;
    // Across and down the screen, turned with the camera into the world's axes: a camera turned a
    // quarter has the screen's width along the world's height.
    const across = ((screen.width - own.width) / zoom) * share;
    const down = ((screen.height - own.height) / zoom) * share;
    const turn = camera.transform.rotation;
    if (turn === 0) {
        return { x: across, y: down };
    }
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return { x: across * cos - down * sin, y: across * sin + down * cos };
};

// Not frozen: one frozen `{ x, y }` slows every text (`tests/xy_shape.test.ts`). Nothing writes into it.
const NONE: { x: number; y: number } = { x: 0, y: 0 };

/**
 * The screen each scene camera of a running game is drawn on, and the game's own size, as the frame
 * last found them (`noteSpares`). Only what the shift is counted from: the shift itself is worked out
 * when asked, from the camera as it is then, so a zoom or a `spare` changed in an update counts at once.
 */
const screens = new WeakMap<TCamera2d, { screen: { width: number; height: number }; own: { width: number; height: number } }>();

/**
 * Notes the screen every running scene's cameras are drawn on: at the start of each frame, before
 * anything moves, and when the screen changes size, so the picture, the pointer and the listener all
 * count from the same one. A 3D camera is given its fit there too (`TDrawCamera3d.fit`).
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteSpares = (store: TRuntimeStore, scenes: readonly TBox[] = store.get('world').scenes): void => {
    const canvas = store.get('screen').canvas as HTMLCanvasElement | null | undefined;
    if (canvas === null || canvas === undefined) {
        return;
    }
    const { width, height } = screenSizeOf(canvas);
    const config = store.get('config');
    for (const scene of scenes) {
        if (scene.spriteTexture !== null) {
            continue;
        }
        if (scene.camera3d !== null) {
            fit3d(scene.camera3d, config);
        }
        const camera = scene.camera2d;
        if (camera === null) {
            continue;
        }
        const noted = screens.get(camera);
        if (noted === undefined) {
            screens.set(camera, { screen: { width, height }, own: { width: config.width, height: config.height } });
        } else {
            noted.screen.width = width;
            noted.screen.height = height;
            noted.own.width = config.width;
            noted.own.height = config.height;
        }
    }
};

/**
 * Whether a camera is a running scene's own on the game's screen, one the frame notes: what a tool
 * gives (an editor's camera) is not.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const isNotedCamera = (camera: TCamera2d): boolean => screens.has(camera);

/** The screen a camera was last noted on, or `null` for one not noted. */
export const notedScreenOf = (camera: TCamera2d): { readonly width: number; readonly height: number } | null => screens.get(camera)?.screen ?? null;

/**
 * How far a camera is drawn from its `transform` for its `spare`, on `screen` (the size a pass draws
 * into, the game's screen when left out), worked out now. None for a camera no running scene has on
 * the game's screen (an editor's, one in a picture), and none with `screen` `null`: a picture is drawn
 * into its own size, whatever camera it borrows.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const spareOf = (camera: TCamera2d, screen?: { width: number; height: number } | null): { x: number; y: number } => {
    const noted = screens.get(camera);
    if (noted === undefined || screen === null) {
        return NONE;
    }
    return spareShift(camera, screen ?? noted.screen, noted.own);
};

/**
 * Notes on a scene's 3D camera what fitting it to a screen counts from (`TDrawCamera3d.fit`): the
 * game's own size and what it keeps. Carried by the camera, so the copies drawn of it and
 * `worldToScreen` see it; how far it moves is worked out where the projection is, from the size
 * drawn into and the camera's `spare` and `zoom` as they are then.
 */
const fit3d = (camera: TCamera3d, config: { width: number; height: number; keep?: string }): void => {
    const holder = camera as TCamera3d & { fit?: TDrawCamera3d['fit'] };
    const keepsWidth = config.keep === 'width';
    const fit = holder.fit;
    if (fit != null && fit.width === config.width && fit.height === config.height && fit.keepsWidth === keepsWidth) {
        return;
    }
    holder.fit = { width: config.width, height: config.height, keepsWidth };
};

/** Whether a camera's fit changes how it is drawn: a width kept in perspective, a `spare` orthographic. */
const fitMatters = (camera: TDrawCamera3d): boolean => {
    const fit = camera.fit ?? null;
    if (fit === null) {
        return false;
    }
    if (camera.projection === 'perspective') {
        return fit.keepsWidth;
    }
    return (camera.flat ?? null) === null && (camera as { follow2d?: boolean }).follow2d !== true && typeof camera.spare === 'number' && camera.spare > 0;
};

/** Each scene camera as a picture borrows it: a copy without the screen's fit. */
const borrowed = new WeakMap<object, TDrawCamera3d>();

/**
 * A scene's 3D camera as a picture draws through it, and a click in the picture is cast through it:
 * without its fit to the screen (`TDrawCamera3d.fit`), since a picture is drawn into a size of its
 * own. The camera itself when it has none.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const unfitted = <T extends TDrawCamera3d | null>(camera: T): T => {
    if (camera === null || !fitMatters(camera)) {
        return camera;
    }
    let copy = borrowed.get(camera) as (TDrawCamera3d & { fit: null }) | undefined;
    if (copy === undefined) {
        copy = { ...camera, fit: null };
        borrowed.set(camera, copy);
    }
    Object.assign(copy, camera);
    copy.fit = null;
    return copy as unknown as T;
};

/**
 * How far an orthographic view is moved back on a surface `width × height` for its `spare`, in its
 * own pixels: the share of the size over the game's own, as the 2D. None for a perspective camera,
 * one that follows the 2D camera, or one with no fit.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const fitShift3d = (camera: TDrawCamera3d, width: number, height: number): { x: number; y: number } => {
    const fit = camera.fit ?? null;
    // One that follows the 2D camera takes that one's: its own is never read.
    if (fit === null || camera.projection !== 'orthographic' || (camera.flat ?? null) !== null || (camera as { follow2d?: boolean }).follow2d === true) {
        return NONE;
    }
    const spare = typeof camera.spare === 'number' && Number.isFinite(camera.spare) ? Math.min(1, Math.max(0, camera.spare)) : 0;
    if (spare === 0) {
        return NONE;
    }
    const zoom = camera.zoom > 0 ? camera.zoom : 1;
    return { x: (width - fit.width) * zoom * spare, y: (height - fit.height) * zoom * spare };
};
