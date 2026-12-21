import type { TBox } from './types/t_box';
import type { TRuntimeStore } from '../store';
import { screenSizeOf } from '../DOM/screen_size';
import { viewOf } from './view_of';

/**
 * The size of the screen each scene's pinned boxes count their `anchorTo` from, in game pixels: the
 * game's screen, or the one a tool shows it as (`TEditorHandle.setScreenSize2d`). Noted by the frame
 * for every running scene before anything is drawn, so every pass, and everything that asks where a
 * box is, counts from the same screen.
 */
const sizes = new WeakMap<TBox, { readonly width: number; readonly height: number }>();

/**
 * Notes the screen a scene's pinned boxes count their anchor from, or forgets it with `null`.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteAnchorScreen = (scene: TBox, size: { readonly width: number; readonly height: number } | null): void => {
    if (size === null) sizes.delete(scene);
    else sizes.set(scene, size);
};

/**
 * The screen a game's pinned boxes count their anchor from now: the one a tool gave, or the game's
 * own, in game pixels. `null` for a game with no canvas yet.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const anchorScreenOf = (store: TRuntimeStore): { width: number; height: number } | null => {
    const given = store.get('viewport').screenSize2d;
    if (given !== null) {
        return given;
    }
    const canvas = store.get('screen').canvas as HTMLCanvasElement | null | undefined;
    if (canvas === null || canvas === undefined) {
        return null;
    }
    const { width, height } = screenSizeOf(canvas);
    return { width, height };
};

/**
 * Notes the screen every running scene of a game counts its anchor from: at the start of each frame,
 * before anything moves, so a body or a script placing a pinned box this frame already counts from
 * the screen as it is now.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteAnchorScreens = (store: TRuntimeStore, scenes: readonly TBox[] = store.get('world').scenes): void => {
    const size = anchorScreenOf(store);
    for (const scene of scenes) {
        noteAnchorScreen(scene, size);
    }
};

/**
 * How far a box's `anchorTo` carries it across and down the screen, or `null` when it does not:
 * only the top box pinned to the screen (`pinnedAbove` says whether one above it is) counts from a
 * point of the screen, and only once its scene's screen is known: from when the scene starts.
 *
 * Added to the frame its own placement is measured in, before that placement: what it draws, the
 * boxes under it and its place in the world all move with it, and its `transform` stays as written.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const anchorShiftOf = (box: TBox, pinnedAbove: boolean): { x: number; y: number } | null => {
    if (pinnedAbove || !box.screenSpace || box.anchorTo === null) {
        return null;
    }
    // Inside a picture (`createSpriteTexture`), the picture is the screen.
    const view = viewOf(box);
    const size = view.spriteTexture ?? sizes.get(view);
    if (size === undefined) {
        return null;
    }
    const x = box.anchorTo.x * size.width;
    const y = box.anchorTo.y * size.height;
    return x === 0 && y === 0 ? null : { x, y };
};
