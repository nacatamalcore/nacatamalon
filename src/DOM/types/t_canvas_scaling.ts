/**
 * How much the game's image is magnified. **Writes CSS, never the drawing buffer**: the game
 * keeps drawing the same number of pixels, only the size they are painted at changes.
 *
 * - `'none'`: 1×. The canvas is painted at `width × height` CSS pixels, down to a whole number of
 *   the screen's (254.4 for 255 at 125%), and ignores the space around it. The default, and what
 *   a fixed-size embed wants.
 * - `'integer'`: the largest **whole** multiple that fits (2×, 3×, 4×…), counted in the
 *   screen's own pixels. The pixel-art one: every game pixel lands on an exact square block, so
 *   nothing is resampled and no row ends up one pixel taller than its neighbour. On a screen at
 *   125% (a density of 1.25) a whole CSS multiple is not a whole one of the screen, so the CSS size
 *   comes out with fractions (5.6×, which is 7 of the screen's pixels); on a density of 2 it can be
 *   3.5×. Above a density of 1.5 it also comes out a whole number of CSS pixels where it can, as a
 *   browser paints it crisp only then: 255 pixels at a density of 2 take 3× rather than 3.5×.
 *   Leaves bars when the fit is not exact. Under one of the screen's pixels a game pixel there is
 *   no whole number to snap to, so it falls back to the exact fit; on a screen of more than one that
 *   is under 1× (a game bigger than its window at a density of 2 is drawn at 0.5×).
 * - `'contain'`: the largest fit, fractions allowed (2.37×). Fills more of the container than
 *   `'integer'` and keeps the aspect ratio, at the cost of resampling: pixel art shimmers,
 *   smooth art does not care.
 * - `'fill'`: stretched to the container on both axes, aspect ratio broken. The only value
 *   that **ignores `keep`**: the buffer stays at the base resolution and CSS does the
 *   distorting. For a background or an effect where the shape does not matter.
 *
 * Pairs with {@link TCanvasKeep}, which is the other axis and decides how much world is drawn.
 *
 * The names are in `SCREEN.SCALING` too: `SCREEN.SCALING.INTEGER` is `'integer'`.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCanvasScaling = 'none' | 'integer' | 'contain' | 'fill';
