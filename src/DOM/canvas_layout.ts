import type { TCanvasKeep } from './types/t_canvas_keep';
import type { TCanvasLayout } from './types/t_canvas_layout';
import type { TCanvasLimits } from './types/t_canvas_limits';
import type { TCanvasScaling } from './types/t_canvas_scaling';

/**
 * `integer` counts its whole multiple in the screen's own pixels, not in CSS ones: at a density of
 * 1.25 (Windows at 125%) a CSS 3× is 3.75 of the screen's pixels, and painted with nearest
 * neighbour a game pixel came out 3 wide in some columns and 4 in others. 7 of the screen's pixels
 * is 5.6 CSS ones, and every game pixel is 7 wide. On a density of 2 it also takes the half steps a
 * CSS whole number skipped (3.5×, which is 7 of the screen's pixels).
 *
 * Above a density of 1.5 the canvas must also come out a whole number of CSS pixels, or it is not
 * painted crisp: Chromium painted a canvas 382.5 CSS pixels wide at a density of 2 with stripes of
 * 2 and 3 of the screen's pixels where all were 3, at 2.5, 3 and 4 the same, and at 1.75 a third
 * of the time; at 1.25 and 1.5 a size with fractions was crisp every time. So there it takes the
 * largest whole number of the screen's pixels whose `sides` (the game's pinned sides, in its
 * pixels) come out whole CSS, looking at the largest and the few under it (as many in all as the
 * density's whole steps, and none under 1× when the largest is 1× or more), and the largest when
 * none of those does: 160 at a density of 2 still takes
 * its 3.5×, 255 takes 3× rather than 3.5×, and a density such as 2.625, where that is seldom whole,
 * is never brought down to a fraction of its size for it. Taking the largest one that does within
 * those few means a bigger window never gives a smaller scale.
 *
 * Under one of the screen's pixels a game pixel there is no whole number to snap to, so it falls
 * back to the exact fit rather than refusing to show the game: shrinking resamples either way. One of
 * them is less than 1× on a screen of more than one: 0.8× at 125%, 0.5× at a density of 2. Counted in
 * CSS pixels instead, a game a pixel too big for 1× was drawn at its exact fit, 0.99×, and one that
 * just fitted at 0.8×: a window a pixel wider drew the game smaller.
 */
const roundScale = (raw: number, scaling: TCanvasScaling, density: number, sides: number[]): number => {
    if (!Number.isFinite(raw) || raw <= 0) return 1;
    if (scaling === 'contain') return raw;
    // A hair over: 1.2 × 5 is 5.999999999999999 in floating point.
    const most = floorWithin(raw * density);
    if (most < 1) return raw;
    if (density <= FRACTIONS_PAINTED_CRISP) return most / density;
    // Never from 1× or more to under it for a whole CSS size: at 2.4 (a density of 2 zoomed to 120%)
    // 3 of the screen's pixels are 1.25×, and the whole CSS under them, 2, would be 0.83×.
    const least = most >= Math.ceil(density) ? Math.ceil(density) : 1;
    for (let fewer = 0; fewer < Math.ceil(density) && most - fewer >= least; fewer++) {
        const whole = most - fewer;
        if (sides.every((side) => isWhole((side * whole) / density))) return whole / density;
    }
    return most / density;
};

/**
 * The highest density a canvas whose CSS size has fractions is still painted crisp at (see
 * `roundScale`).
 */
const FRACTIONS_PAINTED_CRISP = 1.5;

const isWhole = (value: number): boolean => Math.abs(value - Math.round(value)) < 1e-9;

/**
 * The floor of a number a rounding left a hair under a whole one: 1.2 × 5 is 5.999999999999999 and
 * 9 over 9/7 is 6.999999999999999. The hair is a part in a million millions of the number, not a
 * fixed one: a game a million million pixels wide that misses fitting by 100 still does not fit.
 */
const floorWithin = (value: number): number => Math.floor(value + Math.abs(value) * 1e-12);

/** A limit given as a number of whole pixels, at least 1, or none. */
const limit = (value: number | undefined): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.round(value) : null;

/**
 * The free side's limits for `keep`, in game pixels, a maximum under its minimum taken as the
 * minimum: the width's with `'height'`, the height's with `'width'`, and none otherwise.
 */
const freeLimits = (keep: TCanvasKeep, limits: TCanvasLimits | undefined): { min: number | null; max: number | null } => {
    if (limits === undefined || (keep !== 'height' && keep !== 'width')) return { min: null, max: null };
    const min = limit(keep === 'height' ? limits.minWidth : limits.minHeight);
    const max = limit(keep === 'height' ? limits.maxWidth : limits.maxHeight);
    return { min, max: max !== null && min !== null && max < min ? min : max };
};

/**
 * Resolves the canvas size from the base resolution and the space available.
 *
 * Scale first, from the sides `keep` pins: they are the only ones with a fixed reference.
 * With nothing pinned the scale would be circular, so `keep: 'none'` stays at 1×.
 *
 * A game pixel is `aspect` times as wide as it is tall (`pixelAspect`: 8/7 for the consoles that drew
 * 256 across a 4:3 television). The scale is the one of its height, and its width takes that times
 * `aspect`: with `integer` the rows stay a whole multiple and the columns come out with fractions,
 * which is the television's shape exactly. A whole multiple both ways would be crisper and the
 * wrong shape: 5 across and 4 down for 8:7 is a picture 9% too wide.
 *
 * @param density The screen's pixels to a CSS one (`devicePixelRatio`): what `integer` counts its
 * whole multiple in, and what the CSS size is rounded to.
 * @param aspect How wide a game pixel is against how tall, `1` for square. `fill` ignores it: it
 * stretches the picture to the container anyway.
 * @param limits How far the free side of `keep: 'height'` or `'width'` may go (`TCanvasLimits`):
 * past the most it stops and leaves bars, and under the fewest the scale comes down so they fit.
 *
 * @category Game
 * @since 1.0.0
 */
export const computeCanvasLayout = (
    baseWidth: number,
    baseHeight: number,
    availWidth: number,
    availHeight: number,
    scaling: TCanvasScaling,
    keep: TCanvasKeep,
    density = 1,
    aspect = 1,
    limits?: TCanvasLimits,
): TCanvasLayout => {
    const screen = Number.isFinite(density) && density > 0 ? density : 1;
    const wide = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    // As wide as the picture is drawn, in the units its height is: the game's width times how wide a
    // pixel of it is.
    const shownWidth = baseWidth * wide;
    const availW = Number.isFinite(availWidth) && availWidth > 0 ? availWidth : baseWidth;
    const availH = Number.isFinite(availHeight) && availHeight > 0 ? availHeight : baseHeight;

    if (scaling === 'fill') {
        return {
            bufferWidth: baseWidth,
            bufferHeight: baseHeight,
            // Down to the screen's pixels, as every other mode: a container 100.5 wide was filled
            // with 101, half a pixel past it.
            cssWidth: Math.floor(availW * screen + 1e-6) / screen,
            cssHeight: Math.floor(availH * screen + 1e-6) / screen,
            scale: 1,
            scaleX: 1,
        };
    }

    // The fewest pixels the free side may have must fit too, so it scales like a pinned side would:
    // a phone narrower than the safe zone shows all of it, smaller, rather than cutting it off.
    const { min, max } = freeLimits(keep, limits);
    // The pinned sides, which `integer` keeps on whole CSS pixels where it must (see `roundScale`).
    // A width of pixels wider than tall has fractions anyway (`pixelAspect`), so only its rows count.
    const square = wide === 1;
    const scale =
        scaling === 'none' ? 1
        : keep === 'both'   ? roundScale(Math.min(availW / shownWidth, availH / baseHeight), scaling, screen, square ? [baseWidth, baseHeight] : [baseHeight])
        : keep === 'height' ? roundScale(min === null ? availH / baseHeight : Math.min(availW / (min * wide), availH / baseHeight), scaling, screen, [baseHeight])
        : keep === 'width'  ? roundScale(min === null ? availW / shownWidth : Math.min(availW / shownWidth, availH / min), scaling, screen, square ? [baseWidth] : [])
        : 1;

    const lockedW = keep === 'both' || keep === 'width';
    const lockedH = keep === 'both' || keep === 'height';

    // `floor`, not `round`: an unlocked side is multiplied back by `scale` two lines down, so
    // rounding it up overflows the container. With an integer scale of 3 in 500px, `round`
    // gives 167 rows and paints 501px: one pixel is enough for a scrollbar.
    // The free side then kept within its limits: past the most, the rest is bars. Under the fewest
    // only by a rounding, since the scale above already made room for them. With `scaling: 'none'`
    // there is no scale to make room with, and the fewest are drawn whole, past the container if
    // it is smaller: the safe zone is kept over the page.
    const within = (free: number): number => {
        const least = Math.max(min ?? 1, free);
        return Math.max(1, max === null ? least : Math.min(max, least));
    };
    const scaleX = scale * wide;
    // A hair over before the floor, as in `roundScale`: 9 over 9/7 is 6.999999999999999, and the
    // game saw one column of world less than fits. Then one fewer if that hair let in one that does
    // not fit, painted down to the screen's pixels as below (a scale of a million millions).
    const room = (space: number, per: number): number => {
        const fits = floorWithin(space / per);
        return Math.floor(fits * per * screen + 1e-6) / screen > space ? fits - 1 : fits;
    };
    // The free side, with `integer` where fractions are not painted crisp: a few pixels less if that
    // makes it whole CSS pixels (as many as the density's whole steps at most), never under its fewest.
    const crisp = (free: number, per: number): number => {
        if (scaling !== 'integer' || screen <= FRACTIONS_PAINTED_CRISP) return free;
        // Counted apart from `n`: a side of more than 2^53 pixels (a container a millionth of a pixel
        // tall) is not changed by taking one away.
        for (let fewer = 0; fewer < Math.ceil(screen); fewer++) {
            const n = free - fewer;
            if (n < Math.max(1, min ?? 1)) break;
            if (isWhole(n * per)) return n;
        }
        return free;
    };
    const bufferWidth = lockedW ? baseWidth : square ? crisp(within(room(availW, scaleX)), scaleX) : within(room(availW, scaleX));
    const bufferHeight = lockedH ? baseHeight : crisp(within(room(availH, scale)), scale);

    // Rounded to the screen's pixels, not to whole CSS ones: 160 game pixels 7 of the screen's wide
    // at 1.25 are 896 CSS pixels exactly, and 853.33 at 1.5, which a whole CSS pixel would spoil.
    // Down, not to the nearest: 733 game pixels at 1× on a density of 1.5 are 1099.5 of the screen's,
    // and 1100 of them is a third of a CSS pixel more than the space, enough for a scrollbar.
    return {
        bufferWidth,
        bufferHeight,
        cssWidth: Math.floor(bufferWidth * scaleX * screen + 1e-6) / screen,
        cssHeight: Math.floor(bufferHeight * scale * screen + 1e-6) / screen,
        scale,
        scaleX,
    };
};
