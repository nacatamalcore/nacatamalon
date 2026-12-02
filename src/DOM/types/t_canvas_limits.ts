/**
 * How far the free side of the game may go, in the game's own pixels: the width with
 * `keep: 'height'`, the height with `keep: 'width'`. Each one left out is no limit.
 *
 * - Past the maximum the game stops seeing more world, and the space left over becomes bars, placed
 *   by `align`: a phone wider than any the game was laid out for shows the bars and not the edge of
 *   the level. With `scaling: 'integer'` above a density of 1.5 it can stop a few pixels short of
 *   the maximum, so the canvas is a whole number of CSS pixels and painted crisp.
 * - Under the minimum the game is drawn smaller, so the minimum still fits, with bars the other
 *   way: what is inside the minimum is seen on every screen. That is the game's safe zone.
 *
 * With `keep: 'both'` and `'none'` they do nothing: the first has no free side, and the second has
 * no scale to keep a minimum with. Nor with `scaling: 'fill'`, which stretches the game to the page.
 *
 * @example
 * ```ts
 * // 720 tall, and from 16:9 (1280) to 20:9 (1600) wide.
 * createGame('#app', { width: 1280, height: 720, scaling: 'contain', keep: 'height', minWidth: 1280, maxWidth: 1600 });
 * ```
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCanvasLimits = {
    /**
     * The fewest pixels wide the game is with `keep: 'height'`.
     */
    minWidth?: number;
    /**
     * The most pixels wide the game is with `keep: 'height'`.
     */
    maxWidth?: number;
    /**
     * The fewest pixels tall the game is with `keep: 'width'`.
     */
    minHeight?: number;
    /**
     * The most pixels tall the game is with `keep: 'width'`.
     */
    maxHeight?: number;
};
