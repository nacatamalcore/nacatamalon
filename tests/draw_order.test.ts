import { describe, expect, it } from 'bun:test';
import { createScene } from '../src/scene/create_scene';
import { createMesh } from '../src/gameobjects/mesh/create_mesh';
import { createSprite } from '../src/gameobjects/sprite/create_sprite';
import { useCamera3d, useCubeGeometry } from '../src/hooks';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { createTestGame, startTestScene } from './helpers/test_game';
import type { TMesh } from '../src/gameobjects/mesh/types/t_mesh';
import type { TSprite } from '../src/gameobjects/sprite/types/t_sprite';
import type { TTexture } from '../src/loaders';
import type { TFrameContext } from '../src/render';

/**
 * The order a scene is drawn in, when what decides it changes from one frame to the next.
 *
 * A scene already in order is not sorted, and the danger is one taken for ordered that is not: nothing
 * throws, and one thing is drawn under another. So every frame is held against the same order worked
 * out here, from the rule and from nothing the engine keeps.
 */

type TThing = TMesh | TSprite;

/** The same numbers every run. */
const dice = (seed: number) => (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
};

const picture = { width: 8, height: 8 } as unknown as TTexture;
const isGlass = (thing: TThing): boolean => thing.type === 'mesh' && thing.material.alpha < 1;

/** By `zIndex`, models under what is flat, glass after the solid ones and furthest first, and then as they were made. */
const expected = (made: readonly TThing[]): TThing[] => {
    const rank = (thing: TThing): number => (thing.type === 'mesh' ? (isGlass(thing) ? 1 : 0) : 2);
    const far = (thing: TThing): number => (isGlass(thing) ? (thing as TMesh).transform.z : 0);
    return made
        .map((thing, at) => ({ thing, at }))
        .filter(({ thing }) => thing.visible !== false)
        .sort((a, b) => (a.thing.zIndex ?? 0) - (b.thing.zIndex ?? 0) || rank(a.thing) - rank(b.thing) || far(a.thing) - far(b.thing) || a.at - b.at)
        .map(({ thing }) => thing);
};

const game = (build: () => void) => {
    const { store } = createTestGame();
    startTestScene(store, 'Level', () => {
        useCamera3d({ projection: 'perspective', fov: 60, transform: { z: 50 } });
        build();
        return createScene();
    });
    return () => {
        const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
        fillFrameContext(store, ctx);
        return ctx.passes[0]!;
    };
};

describe('the order a scene is drawn in', () => {
    for (const [name, models, flat] of [['models', 10, 0], ['sprites', 0, 10], ['models and sprites', 6, 6]] as const) {
        it(`is the one the rule says, whatever changes: ${name}`, () => {
            const random = dice(models * 31 + flat);
            const made: TThing[] = [];
            const frame = game(() => {
                const cube = useCubeGeometry();
                // By turns, the flat one first: a scene that has to be sorted though nobody says a number.
                for (let i = 0; i < Math.max(models, flat); i++) {
                    if (i < flat) made.push(createSprite({ texture: picture, transform: { x: i, y: i } }));
                    if (i < models) made.push(createMesh({ geometry: cube, transform: { x: i, z: i % 3 } }));
                }
            });
            let sorted = 0;
            for (let turn = 0; turn < 600; turn++) {
                // Now and then all as it began, so ordered frames follow unordered ones and back, and at
                // times all of glass: in order by number, and only its distance left to sort by.
                const reset = random() < 0.15;
                const alpha = random() < 0.5 ? 1 : 0.5;
                for (const thing of made) {
                    if (reset) {
                        thing.zIndex = undefined;
                        thing.visible = true;
                        if (thing.type === 'mesh') thing.material.alpha = alpha;
                    }
                }
                const thing = made[Math.floor(random() * made.length)]!;
                const what = random();
                if (what < 0.35) thing.zIndex = Math.floor(random() * 5) - 2;
                else if (what < 0.45) thing.zIndex = random() * 2 - 1;
                else if (what < 0.6) thing.visible = thing.visible === false;
                else if (thing.type === 'mesh' && what < 0.8) thing.material.alpha = random() < 0.5 ? 1 : 0.5;
                else if (thing.type === 'mesh') thing.transform.z = Math.floor(random() * 20);
                const right = expected(made);
                const pass = frame();
                expect((pass.drawables ?? []).map((one) => made.indexOf(one as TThing))).toEqual(right.map((one) => made.indexOf(one)));
                expect((pass.viewIndex ?? []).slice(0, right.length)).toEqual(right.map((one) => (one.type === 'mesh' ? 0 : -1)));
                if (right.some((one, at) => at > 0 && made.indexOf(one) < made.indexOf(right[at - 1]!))) sorted++;
            }
            // Both ways were gone through many times: sorted, and left as it was. Made by turns, it is
            // always sorted.
            expect(sorted).toBeGreaterThan(50);
            if (models === 0 || flat === 0) expect(sorted).toBeLessThan(590);
        });
    }
});
