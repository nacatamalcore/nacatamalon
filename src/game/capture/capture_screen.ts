import { getColor } from '../../color';
import { screenSizeOf } from '../../DOM/screen_size';
import type { TRuntimeStore } from '../../store';
import type { TCaptureResult } from '../../render/interface';
import type { TCaptureOptions } from './types/t_capture_options';
import type { TBox } from '../../box/types/t_box';
import type { TDrawable } from '../../gameobjects/types';

/**
 * Draws the running scenes once more, into a picture of their own, and brings its pixels back.
 *
 * The screen of a WebGPU game cannot be read: it is handed to the page at the end of every frame and
 * gone by the time anything asks. So the frame draws everything a second time into a picture that
 * keeps its pixels, and they are read once the frame is over. It costs one more pass over the scenes
 * and a trip back from the graphics card, so it is for taking a picture, not for every frame.
 *
 * It works while the game is paused: a paused game still draws, and a capture asks for pixels, not
 * for time. One at a time: a second one asked for before the first is drawn is refused, since both
 * would want the same frame.
 *
 * @internal
 */
export const captureScreen = async (
    store: TRuntimeStore,
    options: TCaptureOptions = {},
    boxes: { hide?: ReadonlySet<TBox | TDrawable> | null; only?: ReadonlySet<TBox | TDrawable> | null; effects?: boolean } = {},
): Promise<TCaptureResult> => {
    if (store.get('loop').destroyed) {
        throw new Error('[NacatamalOn] capture: the game has been destroyed.');
    }
    if (store.get('capture').request !== null) {
        throw new Error('[NacatamalOn] capture: another capture is waiting for its frame.');
    }

    const { canvas, renderer } = store.get('screen');
    const viewport = store.get('viewport');
    // The game's size, not the buffer's: a capture is of the game, at the resolution it measures in,
    // whatever `pixelRatio` the screen is drawn with.
    const screen = screenSizeOf(canvas);
    const width = Math.max(1, Math.floor(options.width ?? screen.width));
    const height = Math.max(1, Math.floor(options.height ?? screen.height));
    const target = renderer.createRenderTexture(width, height);

    try {
        await new Promise<void>((resolve, reject) => {
            store.setState('capture', {
                request: {
                    // Left out and `null` are two answers in these three, see `TCaptureOptions`. A `null`
                    // camera is left to each scene, which is what the frame does with no tool's camera.
                    camera3d: 'camera3d' in options ? options.camera3d ?? null : viewport.camera3d,
                    camera2d: 'camera2d' in options ? options.camera2d ?? null : viewport.camera2d,
                    // A capture through a camera of its own is the game as that camera sees it,
                    // its screen in screen pixels; one of the tool's view keeps the tool's screen.
                    screen2d: 'camera2d' in options ? null : viewport.screen2d,
                    layers: 'layers' in options ? options.layers ?? null : viewport.layers,
                    background: options.background === undefined ? store.get('config').background : getColor(options.background),
                    // What a game's photo leaves out or keeps alone (`useCapture`); a tool's has neither.
                    hide: boxes.hide ?? null,
                    only: boxes.only ?? null,
                    effects: boxes.effects ?? true,
                    target,
                    width,
                    height,
                    settle: (error) => (error === undefined ? resolve() : reject(error)),
                },
            });
        });

        // After the frame and not inside it: the picture outlives its pass, so nothing here has to reach
        // into the loop.
        return unpremultiplied(await renderer.readTexture(target));
    } finally {
        // Read or failed, nothing will look at it again: the next capture is framed by its own options.
        renderer.destroyTexture(target);
    }
};

/**
 * The picture's colours as a picture keeps them, apart from their alpha. Drawn over a cleared picture
 * they come out multiplied by it (the clear is too, see `fill_frame_context`), which is the same
 * where the picture is whole and darker at a see-through edge.
 */
const unpremultiplied = <T extends { data: Uint8Array }>(picture: T): T => {
    const data = picture.data;
    for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3]!;
        if (alpha === 255 || alpha === 0) continue;
        data[i] = Math.min(255, Math.round((data[i]! * 255) / alpha));
        data[i + 1] = Math.min(255, Math.round((data[i + 1]! * 255) / alpha));
        data[i + 2] = Math.min(255, Math.round((data[i + 2]! * 255) / alpha));
    }
    return picture;
};
