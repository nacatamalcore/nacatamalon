import type { TRuntimeStore } from '../store';

/**
 * Where in the game's own picture a point of the screen shows: the same point for a chain that
 * only colours the frame, somewhere else behind a curved screen, whose edges show what is further
 * out than where they are drawn.
 *
 * Walked from the last effect back to the first, since what is seen is the last one's picture and
 * each reads the one before it. A switched-off effect, or the whole chain switched off, moves
 * nothing, as it draws nothing.
 *
 * @param store The game whose chain it is.
 * @param x Across the screen, in game pixels.
 * @param y Down the screen, in game pixels.
 * @param width The game's width.
 * @param height The game's height.
 * @returns The point of the game's picture shown there, in game pixels.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const seenThroughPost = (
    store: TRuntimeStore,
    x: number,
    y: number,
    width: number,
    height: number,
): { x: number; y: number } => {
    const post = store.get('post');
    if (!post.enabled || width <= 0 || height <= 0) return { x, y };
    let point = { x: (x / width) * 2 - 1, y: (y / height) * 2 - 1 };
    let moved = false;
    for (let at = post.effects.length - 1; at >= 0; at--) {
        const effect = post.effects[at];
        if (effect === undefined || !effect.enabled || effect.bend === undefined) continue;
        point = effect.bend(effect.uniforms, point);
        moved = true;
    }
    if (!moved) return { x, y };
    return { x: ((point.x + 1) / 2) * width, y: ((point.y + 1) / 2) * height };
};
