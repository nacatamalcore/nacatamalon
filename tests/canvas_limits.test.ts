import { describe, expect, it } from 'bun:test';
import { computeCanvasLayout } from '../src/DOM/canvas_layout';
import { cleanGameOptions } from '../src/game/bootstrap/clean_gameoptions';
import { parseProject } from '../src/project/parse_project';
import { gameOptionsFromProject } from '../src/project/game_options_from_project';

/**
 * `minWidth` and `maxWidth` with `keep: 'height'` (and the heights with `'width'`): how far the free
 * side may go. Past the most it leaves bars; under the fewest the game is drawn smaller so they fit,
 * which is the safe zone a game lays out what must never be cut off in.
 */
describe('the limits of the free side', () => {
    const limits = { minWidth: 1280, maxWidth: 1600 };

    it('changes nothing between the two', () => {
        const free = computeCanvasLayout(1280, 720, 1400 * 1.5, 720 * 1.5, 'contain', 'height');
        const held = computeCanvasLayout(1280, 720, 1400 * 1.5, 720 * 1.5, 'contain', 'height', 1, 1, limits);
        expect(held).toEqual(free);
        expect(held.bufferWidth).toBe(1400);
    });

    it('stops at the most, and the rest is bars', () => {
        // 24:9 at 1.5x: 2160 game pixels of room, 1600 kept.
        const layout = computeCanvasLayout(1280, 720, 2160 * 1.5, 1080, 'contain', 'height', 1, 1, limits);
        expect(layout.bufferWidth).toBe(1600);
        expect(layout.bufferHeight).toBe(720);
        expect(layout.scale).toBeCloseTo(1.5, 9);
        expect(layout.cssWidth).toBe(2400);
    });

    it('draws the game smaller under the fewest, so they are all seen', () => {
        // 4:3 room, 1024 x 768: 1280 wide must fit, so the scale is 0.8 and the height is bars.
        const layout = computeCanvasLayout(1280, 720, 1024, 768, 'contain', 'height', 1, 1, limits);
        expect(layout.bufferWidth).toBe(1280);
        expect(layout.bufferHeight).toBe(720);
        expect(layout.scale).toBeCloseTo(0.8, 9);
        expect(layout.cssWidth).toBeLessThanOrEqual(1024);
        expect(layout.cssHeight).toBeLessThan(768);
    });

    it('keeps whole multiples with integer scaling', () => {
        // 960 x 540 room for a 640 x 360 game, fewest 640: 1.5 is no whole multiple, so 1x.
        const layout = computeCanvasLayout(640, 360, 960, 540, 'integer', 'height', 1, 1, { minWidth: 640, maxWidth: 800 });
        expect(layout.scale).toBe(1);
        expect(layout.bufferWidth).toBe(800);
        // Narrower than the fewest at 2x: back to 1x, and the 640 fit.
        const narrow = computeCanvasLayout(640, 360, 1200, 900, 'integer', 'height', 1, 1, { minWidth: 640 });
        expect(narrow.scale).toBe(1);
        expect(narrow.bufferWidth).toBe(1200);
        const wide = computeCanvasLayout(640, 360, 1400, 900, 'integer', 'height', 1, 1, { minWidth: 640 });
        expect(wide.scale).toBe(2);
        expect(wide.bufferWidth).toBe(700);
    });

    it('counts wide pixels in the room they take', () => {
        // Pixels 8/7 wide: 256 of them take 292.57 across.
        const layout = computeCanvasLayout(256, 224, 280, 224, 'contain', 'height', 1, 8 / 7, { minWidth: 256 });
        expect(layout.bufferWidth).toBe(256);
        expect(layout.cssWidth).toBeLessThanOrEqual(280);
    });

    it('limits the height with keep width', () => {
        const tall = computeCanvasLayout(360, 640, 360, 1000, 'contain', 'width', 1, 1, { minHeight: 640, maxHeight: 800 });
        expect(tall.bufferHeight).toBe(800);
        expect(tall.bufferWidth).toBe(360);
        const short = computeCanvasLayout(360, 640, 360, 500, 'contain', 'width', 1, 1, { minHeight: 640, maxHeight: 800 });
        expect(short.bufferHeight).toBe(640);
        expect(short.cssHeight).toBeLessThanOrEqual(500);
    });

    it('does nothing with keep both or none, or the side keep does not free', () => {
        const both = computeCanvasLayout(320, 180, 1000, 1000, 'contain', 'both', 1, 1, limits);
        expect(both).toEqual(computeCanvasLayout(320, 180, 1000, 1000, 'contain', 'both'));
        const none = computeCanvasLayout(320, 180, 1000, 1000, 'contain', 'none', 1, 1, limits);
        expect(none).toEqual(computeCanvasLayout(320, 180, 1000, 1000, 'contain', 'none'));
        const height = computeCanvasLayout(320, 180, 1000, 1000, 'contain', 'height', 1, 1, { minHeight: 500, maxHeight: 200 });
        expect(height).toEqual(computeCanvasLayout(320, 180, 1000, 1000, 'contain', 'height'));
    });

    it('keeps the fewest with no most, whatever the scale', () => {
        // Its own size: no scale to make room, so the fewest are drawn whole, past a smaller page.
        expect(computeCanvasLayout(640, 360, 400, 360, 'none', 'height', 1, 1, { minWidth: 640 }).bufferWidth).toBe(640);
        // A fitted scale that rounds a pixel short is raised back to the fewest.
        expect(computeCanvasLayout(640, 360, 100, 900, 'contain', 'height', 1, 1, { minWidth: 127 }).bufferWidth).toBe(127);
        expect(computeCanvasLayout(360, 640, 900, 100, 'contain', 'width', 1, 1, { minHeight: 127 }).bufferHeight).toBe(127);
    });

    it('takes a most under the fewest as the fewest', () => {
        const layout = computeCanvasLayout(1280, 720, 4000, 720, 'contain', 'height', 1, 1, { minWidth: 1500, maxWidth: 1000 });
        expect(layout.bufferWidth).toBe(1500);
    });

    it('is refused by createGame when it is not a number of pixels, and rounded when it is', () => {
        expect(() => cleanGameOptions({ width: 320, height: 180, minWidth: 0 })).toThrow('minWidth');
        expect(() => cleanGameOptions({ width: 320, height: 180, maxHeight: Number.NaN })).toThrow('maxHeight');
        const config = cleanGameOptions({ width: 320, height: 180, minWidth: 320.4, maxWidth: 400 });
        expect(config.minWidth).toBe(320);
        expect(config.maxWidth).toBe(400);
        expect(config.minHeight).toBeUndefined();
    });

    it('comes from the project, and anything else there is no limit', () => {
        const settings = parseProject({ width: 1280, height: 720, keep: 'height', minWidth: 1280, maxWidth: 1600, minHeight: 'tall', maxHeight: -3 });
        expect(settings.minWidth).toBe(1280);
        expect(settings.maxWidth).toBe(1600);
        expect('minHeight' in settings).toBe(false);
        expect('maxHeight' in settings).toBe(false);
        const options = gameOptionsFromProject(settings);
        expect(options.minWidth).toBe(1280);
        expect(options.maxWidth).toBe(1600);
        expect('minHeight' in options).toBe(false);
    });
});
