import { describe, expect, it } from 'bun:test';
import { replaceProjectPostChain } from '../src/post/install_post_chain';
import { seenThroughPost } from '../src/post/seen_through_post';
import { createTestGame } from './helpers/test_game';

/**
 * A press on a curved screen lands on what is seen under it: the edges of a tube show what is
 * further out than where they are drawn, so the pointer is moved out by the same bulge.
 */

describe('the pointer through a curved screen', () => {
    it('moves a point near the edge out by the tube\'s bulge', () => {
        const { store } = createTestGame();
        replaceProjectPostChain(store, [{ builtin: 'crt', uniforms: { curvature: 0.06 } }]);
        // 95 across a 1280 × 720 game, 215 down: centred (-0.8516, -0.4028).
        const seen = seenThroughPost(store, 95, 215, 1280, 720);
        const grow = 1 + 0.06 * (0.8516 * 0.8516 + 0.4028 * 0.4028);
        expect(seen.x).toBeCloseTo((-0.8516 * grow + 1) * 640, 0);
        expect(seen.y).toBeCloseTo((-0.4028 * grow + 1) * 360, 0);
        expect(seen.x).toBeLessThan(95);
    });

    it('leaves the middle where it is', () => {
        const { store } = createTestGame();
        replaceProjectPostChain(store, [{ builtin: 'crt' }]);
        expect(seenThroughPost(store, 640, 360, 1280, 720)).toEqual({ x: 640, y: 360 });
    });

    it('moves nothing with a flat tube, an effect that only colours, or the effect off', () => {
        const { store } = createTestGame();
        replaceProjectPostChain(store, [{ builtin: 'crt', uniforms: { curvature: 0 } }]);
        expect(seenThroughPost(store, 95, 215, 1280, 720)).toEqual({ x: 95, y: 215 });

        replaceProjectPostChain(store, [{ builtin: 'grain' }]);
        expect(seenThroughPost(store, 95, 215, 1280, 720)).toEqual({ x: 95, y: 215 });

        replaceProjectPostChain(store, [{ builtin: 'crt', enabled: false }]);
        expect(seenThroughPost(store, 95, 215, 1280, 720)).toEqual({ x: 95, y: 215 });
    });
});
