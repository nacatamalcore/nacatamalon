import { afterEach, describe, expect, it } from 'bun:test';
import { computeCanvasLayout } from '../src/DOM/canvas_layout';
import { fitCanvas } from '../src/DOM/fit_canvas';

/**
 * `scaling: 'integer'` counts its whole multiple in the screen's own pixels. On a screen at 125% a
 * CSS 3× is 3.75 of them, and painted with nearest neighbour a game pixel came out 3 wide in some
 * columns and 4 in others: measured in Chromium and WebKit at 1.25, 1.5 and 1.75, 118 stripes of
 * one width and 40 of another where the game drew them all the same.
 */

/** How many of the screen's pixels one game pixel is painted across. */
const screenPixelsPer = (layout: { cssWidth: number; bufferWidth: number }, density: number): number =>
    layout.cssWidth * density / layout.bufferWidth;

describe('integer scaling on screens of every density', () => {
    it('is the same as before on a density of 1', () => {
        const layout = computeCanvasLayout(160, 120, 1000, 700, 'integer', 'both', 1);
        expect(layout).toEqual({ bufferWidth: 160, bufferHeight: 120, cssWidth: 800, cssHeight: 600, scale: 5, scaleX: 5 });
    });

    it.each([
        [1.25, 7, 896, 672],
        [1.5, 8, 853.3333333333334, 640],
        [1.75, 10, 914.2857142857143, 685.7142857142857],
        [2, 11, 880, 660],
    ])('paints a game pixel a whole number of the screen\'s pixels at %p: %p of them', (density, whole, cssWidth, cssHeight) => {
        const layout = computeCanvasLayout(160, 120, 1000, 700, 'integer', 'both', density);
        expect(screenPixelsPer(layout, density)).toBeCloseTo(whole, 9);
        expect(layout.cssWidth).toBeCloseTo(cssWidth, 9);
        expect(layout.cssHeight).toBeCloseTo(cssHeight, 9);
        // And still fits.
        expect(layout.cssWidth).toBeLessThanOrEqual(1000);
        expect(layout.cssHeight).toBeLessThanOrEqual(700);
    });

    it('keeps a free side on whole screen pixels too, and inside the container', () => {
        const density = 1.25;
        const layout = computeCanvasLayout(160, 120, 1000, 700, 'integer', 'height', density);
        expect(layout.bufferHeight).toBe(120);
        expect(layout.bufferWidth).toBe(178);
        expect(screenPixelsPer(layout, density)).toBeCloseTo(7, 9);
        expect(layout.cssWidth).toBeLessThanOrEqual(1000);
    });

    it('takes one of the screen\'s pixels a game pixel below 1×, on a screen of more than one', () => {
        // 0.78× fits, which is 1.56 of the screen's pixels a game pixel: 1 of them, crisp, 0.5×.
        const layout = computeCanvasLayout(640, 480, 500, 500, 'integer', 'both', 2);
        expect(layout.scale).toBe(0.5);
    });

    it('falls back to the exact fit when not even one screen pixel a game pixel fits', () => {
        // Zoomed out to 80%: 1.1 CSS pixels are 0.88 of the screen's.
        const layout = computeCanvasLayout(100, 100, 110, 110, 'integer', 'both', 0.8);
        expect(layout.scale).toBeCloseTo(1.1, 9);
    });

    it('leaves contain, fill and none as they were', () => {
        expect(computeCanvasLayout(160, 120, 1000, 700, 'contain', 'both', 1.25).scale).toBeCloseTo(700 / 120, 9);
        expect(computeCanvasLayout(160, 120, 1000, 700, 'fill', 'both', 1.25).cssWidth).toBe(1000);
        expect(computeCanvasLayout(160, 120, 1000, 700, 'none', 'both', 1.25).cssWidth).toBe(160);
    });
});

describe('fitting a canvas on a screen at 125%', () => {
    afterEach(() => {
        for (const name of ['document', 'devicePixelRatio', 'innerWidth', 'innerHeight']) {
            delete (globalThis as Record<string, unknown>)[name];
        }
    });

    it('reads the screen\'s density and paints 7 of its pixels a game pixel, leaving the buffer alone', () => {
        // A canvas with no page of its own is the global window's, so the page goes there.
        Object.assign(globalThis, { document: { body: {} }, devicePixelRatio: 1.25, innerWidth: 1000, innerHeight: 1000 });
        const style = {} as CSSStyleDeclaration;
        const canvas = { width: 300, height: 150, style, parentElement: { clientWidth: 1000, clientHeight: 700 } } as unknown as HTMLCanvasElement;

        fitCanvas(canvas, { width: 160, height: 120, scaling: 'integer' });

        expect([canvas.width, canvas.height]).toEqual([160, 120]);
        expect([style.width, style.height]).toEqual(['896px', '672px']);
    });
});

describe('centring a canvas on a screen of any density', () => {
    afterEach(() => {
        for (const name of ['document', 'devicePixelRatio', 'innerWidth', 'innerHeight']) {
            delete (globalThis as Record<string, unknown>)[name];
        }
    });

    const centred = (density: number, space: number): string => {
        Object.assign(globalThis, { document: { body: {} }, devicePixelRatio: density, innerWidth: 1000, innerHeight: 1000 });
        const style = {} as CSSStyleDeclaration;
        const canvas = { width: 300, height: 150, style, parentElement: { clientWidth: space, clientHeight: 517 } } as unknown as HTMLCanvasElement;
        fitCanvas(canvas, { width: 160, height: 120, scaling: 'integer' });
        return `${style.top || '0px'} ${style.margin.split(' ')[3]}`;
    };

    // Half of an odd leftover is part of a screen pixel, and so is a margin on whole screen pixels
    // that the browser cannot place exactly in its 1/64 of a CSS pixel: Chromium painted a third of
    // the columns a pixel narrower or wider. Measured over 256 fits in Chromium and WebKit.
    // Down and across, rounded the same way.
    it.each([
        [1, '18px 46px'],
        [1.25, '16px 44px'],
        [1.5, '18px 46px'],
        [2, '18.5px 46.5px'],
    ])('starts the canvas on a whole pixel of the screen the browser can place at %p', (density, place) => {
        expect(centred(density, 733)).toBe(place);
    });
});

describe('integer scaling a browser paints crisp, on every density', () => {
    const isWhole = (value: number): boolean => Math.abs(value - Math.round(value)) < 1e-9;

    // A canvas whose CSS size has fractions was painted with stripes of two widths in Chromium above
    // a density of 1.5 (382.5 CSS pixels at 2: 2 and 3 of the screen's pixels where all were 3).
    it('takes 3× rather than 3.5× for 255 pixels at a density of 2, so the size is whole CSS pixels', () => {
        const layout = computeCanvasLayout(255, 143, 1920, 1080, 'integer', 'both', 2);
        expect(layout.scale).toBe(7);
        expect([layout.cssWidth, layout.cssHeight]).toEqual([1785, 1001]);
    });

    it('still takes a half step where that is whole CSS pixels', () => {
        // 160 × 5.5 is 880 and 120 × 5.5 is 660: 11 of the screen's pixels a game pixel.
        expect(computeCanvasLayout(160, 120, 1000, 700, 'integer', 'both', 2).scale).toBe(5.5);
    });

    it('takes a whole number of the screen\'s pixels rather than the exact fit near 1×, never under 1× for a whole CSS size', () => {
        // At 3.75 (3× zoomed to 125%) 4 of the screen's pixels fit, 1.07×, though 341.33 CSS wide; 3
        // would be whole CSS but 0.8×, so it keeps 4.
        expect(computeCanvasLayout(320, 180, 342, 212, 'integer', 'both', 3.75).scale * 3.75).toBeCloseTo(4, 9);
        // At 2.4 (2× zoomed to 120%) 3 fit, 1.25×: 2 would be whole CSS but 0.83×, so it keeps 3.
        expect(computeCanvasLayout(480, 270, 601, 373, 'integer', 'both', 2.4).scale * 2.4).toBeCloseTo(3, 9);
    });

    it('ends on a container a millionth of a pixel tall, whose free side is more pixels than a number counts one by one', () => {
        const layout = computeCanvasLayout(320, 180, 1000.5, 1e-12, 'integer', 'height', 2);
        expect(layout.bufferHeight).toBe(180);
    });

    it.each([2, 3, 4])('comes out whole CSS pixels at a density of %p, pinned sides and free ones', (density) => {
        for (const [w, h] of [[255, 143], [256, 224], [320, 180], [83, 61], [181, 180]] as const) {
            for (let room = 300; room <= 2600; room += 37) {
                for (const keep of ['both', 'height', 'width'] as const) {
                    const layout = computeCanvasLayout(w, h, room, Math.round(room * 0.61), 'integer', keep, density);
                    if (layout.scale < 1) continue;
                    expect(isWhole(layout.cssWidth) && isWhole(layout.cssHeight)).toBe(true);
                    expect(isWhole(layout.scale * density)).toBe(true);
                }
            }
        }
    });

    it('keeps the fractions at 1.25 and 1.5, where they are painted crisp', () => {
        expect(computeCanvasLayout(160, 120, 1000, 700, 'integer', 'both', 1.5).cssWidth).toBeCloseTo(853.3333333333334, 9);
    });

    it('never brings a density such as 2.625 down to a fraction of its size', () => {
        // 143 rows whole at 2.625 only every 21 of the screen's pixels: it keeps the largest.
        const layout = computeCanvasLayout(255, 143, 2000, 2000, 'integer', 'both', 2.625);
        expect(layout.scale * 2.625).toBe(Math.floor(Math.min(2000 / 255, 2000 / 143) * 2.625));
    });
});

describe('integer scaling as the window grows', () => {
    // At 125% a game that just fits 1× was drawn at one of the screen's pixels a game pixel (0.8×),
    // and one a pixel narrower at the exact fit: a window a pixel wider drew it 318 CSS pixels to 256.
    // The pinned side is what is compared: the free one comes and goes by a game pixel as it fills.
    it('never gives a smaller scale in a bigger window', () => {
        for (const density of [1, 1.25, 1.5, 1.75, 2, 2.625, 3]) {
            for (const [w, h] of [[320, 180], [255, 143], [3, 7]] as const) {
                for (const keep of ['both', 'height', 'width'] as const) {
                    let last = 0;
                    for (let room = 1; room <= 1400; room++) {
                        const layout = computeCanvasLayout(w, h, room, room, 'integer', keep, density);
                        const shown = keep === 'width' ? layout.cssWidth : layout.cssHeight;
                        expect(shown).toBeGreaterThanOrEqual(last - 1e-9);
                        last = shown;
                    }
                }
            }
        }
    });

    it('draws a game that just fits 1× at 125% as one a pixel narrower: one of the screen\'s pixels a game pixel', () => {
        expect(computeCanvasLayout(320, 180, 320, 180, 'integer', 'both', 1.25).cssWidth).toBe(256);
        expect(computeCanvasLayout(320, 180, 319, 180, 'integer', 'both', 1.25).cssWidth).toBe(256);
    });

    it('does not take a scale that does not fit, with the hair that keeps the ones that do', () => {
        const layout = computeCanvasLayout(1e12, 1e12, 999999999900, 1e12, 'integer', 'both', 1);
        expect(layout.cssWidth).toBeLessThanOrEqual(999999999900);
        expect(computeCanvasLayout(5, 5, 6, 6, 'integer', 'both', 5).scale).toBe(1.2);
    });

    it('does not let in a column that does not fit, with the hair that keeps the ones that do', () => {
        for (const per of [1e12, 3e11, 7.77e9]) {
            const layout = computeCanvasLayout(1, 1, per * 5 + 0.5, per, 'contain', 'height');
            expect(layout.cssWidth).toBeLessThanOrEqual(per * 5 + 0.5);
        }
    });

    it('sees all the world that fits, without losing a column to a rounding', () => {
        // 9 over 9/7 is 6.999999999999999 in floating point.
        expect(computeCanvasLayout(3, 7, 9, 9, 'contain', 'height').bufferWidth).toBe(7);
    });
});

describe('fill', () => {
    it('stays inside a container with fractions', () => {
        const layout = computeCanvasLayout(320, 180, 100.5, 70.5, 'fill', 'both');
        expect([layout.cssWidth, layout.cssHeight]).toEqual([100, 70]);
    });
});
