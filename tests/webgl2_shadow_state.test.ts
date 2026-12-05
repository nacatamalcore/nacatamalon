import { describe, expect, it } from 'bun:test';
import { createShadowPipeline } from '../src/render/webgl2/shadow/shadow_pipeline';
import type { TShadowMap } from '../src/render/webgl2/shadow/shadow_map';

/**
 * A context that agrees to everything and keeps the switches it was told: which capabilities are on
 * and whether depth is written. Constants are their own names, as in `shadow_map.test.ts`.
 */
const switchesGl = () => {
    const on = new Set<string>();
    let depthWrite = false;
    const gl = new Proxy({
        enable: (what: string) => { on.add(what); },
        disable: (what: string) => { on.delete(what); },
        depthMask: (write: boolean) => { depthWrite = write; },
    } as Record<string, unknown>, {
        get: (target, key: string) => {
            if (key in target) return target[key];
            // A constant is its own name; anything else is a call that works.
            return /^[A-Z0-9_]+$/.test(key) ? key : () => ({});
        },
    }) as unknown as WebGL2RenderingContext;
    return { gl, on, depthWrite: () => depthWrite };
};

describe('the WebGL2 shadow pass', () => {
    it('leaves depth, culling and the offset off once a map is done, as everything after it draws', () => {
        const { gl, on, depthWrite } = switchesGl();
        const pipeline = createShadowPipeline(gl);
        const map = { texture: {}, framebuffer: {} } as unknown as TShadowMap;

        pipeline.begin(map, new Float32Array(16));
        expect(on.has('DEPTH_TEST')).toBe(true);
        pipeline.end();

        // A sprite drawn next, before any model, would otherwise be tested against the depth the
        // pass cleared and hide the ones drawn after it at the same depth.
        expect([...on]).toEqual([]);
        expect(depthWrite()).toBe(false);
    });
});
