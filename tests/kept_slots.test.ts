import { afterAll, describe, expect, it } from 'bun:test';
import { createMesh } from '../src/gameobjects/mesh';
import { createScene } from '../src/scene/create_scene';
import { useAmbientLight, useCamera3d, useCubeGeometry, usePointLight, useSphereGeometry } from '../src/hooks';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import { beginSentRun, newSentRun, sendRun } from '../src/render/shared/sent_run';
import { meshStillInView, newKeptSights, noteViews, startSights } from '../src/render/shared/kept_sight';
import { newSentSlots, noteSlot, noteWhole } from '../src/render/shared/sent_slots';
import { cameraSpacesFor } from '../src/render/shared/compute_mvp_3d';
import * as mat from '../src/math/mat4';
import { createTestGame, startTestScene, takeDownTestGames } from './helpers/test_game';
import { drawOnCard, newCard } from './helpers/still_models';
import type { TCamera3d } from '../src/camera';
import type { TMesh } from '../src/gameobjects/mesh';
import type { TPointLight } from '../src/light';
import type { TFrameContext } from '../src/render';
import type { TDrawMesh } from '../src/render/interface';

/**
 * What the card is sent of the models and the sprites: only what changed, and never one thing less.
 *
 * The first half is what makes it worth having, and nothing on the screen would tell if it were lost.
 * The second is what makes it safe: a slot thought to be on the card and that is not draws a model
 * where it was, or as it was.
 */

afterAll(takeDownTestGames);

const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const crowd = (count: number) => {
    const { store } = createTestGame();
    const models: TMesh[] = [];
    let camera!: TCamera3d;
    let lamp!: TPointLight;
    startTestScene(store, 'Crowd', () => {
        const shapes = [useCubeGeometry(), useSphereGeometry({ radius: 0.4 })];
        camera = useCamera3d({ projection: 'perspective', transform: { z: 14 } });
        useAmbientLight();
        lamp = usePointLight({ range: 5, transform: { x: 0, y: 0, z: 1 } });
        for (let i = 0; i < count; i++) {
            models.push(createMesh({ geometry: shapes[i % 2]!, transform: { x: (i % 12) - 6, y: Math.floor(i / 12) - 3, z: -(i % 5) } }));
        }
        return createScene();
    });
    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    const card = newCard();
    const draw = () => {
        fillFrameContext(store, ctx);
        const got = drawOnCard(card, ctx);
        expect(got.wrong).toEqual([]);
        return got;
    };
    return { models, camera, lamp, card, draw };
};

describe('the models\' slots', () => {
    it('are not sent again while nothing changes', () => {
        const { draw } = crowd(60);
        expect(draw().sent).toBeGreaterThan(0);
        for (let i = 0; i < 3; i++) draw();
        for (let i = 0; i < 30; i++) {
            const { sent, answered } = draw();
            expect(sent).toBe(0);
            expect(answered).toBe(60);
        }
    });

    it('are sent alone when one of many changes, in its place or in its colour', () => {
        const { models, draw } = crowd(60);
        for (let i = 0; i < 5; i++) draw();
        models[20]!.material.tint.r = 0.123;
        expect(draw().sent).toBe(1);
        expect(draw().sent).toBe(0);
        models[20]!.transform.x += 0.25;
        expect(draw().sent).toBe(1);
    });

    it('are sent again when only the lamps change, and then no more', () => {
        const { lamp, draw } = crowd(60);
        for (let i = 0; i < 5; i++) draw();
        lamp.transform.x = 5;
        expect(draw().sent).toBeGreaterThan(0);
        expect(draw().sent).toBe(0);
    });

    it('stop being asked about when everything moves, and are kept again once it is still', () => {
        const { models, card, draw } = crowd(60);
        let asleep = 0;
        for (let i = 0; i < 80; i++) {
            for (const model of models) model.transform.rotationY += 0.1;
            draw();
            if (card.sights.asleep > 0) asleep++;
        }
        expect(asleep).toBeGreaterThan(50);
        for (let i = 0; i < 24; i++) draw();
        expect(draw()).toEqual({ wrong: [], sent: 0, answered: 60 });
    });

    it('stop being asked about while the camera moves, and are kept again once it stops', () => {
        const { camera, card, draw } = crowd(60);
        let asleep = 0;
        for (let i = 0; i < 80; i++) {
            camera.transform.x = Math.sin(i / 10);
            draw();
            if (card.sights.asleep > 0) asleep++;
        }
        expect(asleep).toBeGreaterThan(50);
        for (let i = 0; i < 24; i++) draw();
        expect(draw().sent).toBe(0);
    });

    it('walk no further than the models there are, however many frames go by', () => {
        const { card, draw } = crowd(60);
        for (let i = 0; i < 50; i++) draw();
        expect(card.sights.next).toBe(60);
        expect(card.sights.room).toBe(256);
        expect(card.sights.views.length).toBe(1);
    });

    it('are right after anything at all, in any order, for hundreds of frames', () => {
        for (let seed = 1; seed <= 6; seed++) {
            const next = random(seed);
            const { models, camera, lamp, card, draw } = crowd(90);
            const pick = () => models[Math.floor(next() * models.length)]!;
            for (let frame = 0; frame < 250; frame++) {
                // Long stretches of keeping still, of a few things moving, and of everything moving.
                const mood = Math.floor(frame / 25) % 4;
                const times = mood === 0 ? 0 : mood === 1 ? 1 : mood === 2 ? 6 : 90;
                for (let i = 0; i < times; i++) {
                    const it = pick();
                    const what = next();
                    if (what < 0.4) it.transform.x += next() - 0.5;
                    else if (what < 0.55) it.transform.rotationY += next();
                    else if (what < 0.65) it.transform.scaleY = next() * 2;
                    else if (what < 0.72) it.material.tint.g = next();
                    else if (what < 0.78) it.material.alpha = next() < 0.5 ? 1 : 0.5;
                    else if (what < 0.84) it.visible = !it.visible;
                    else if (what < 0.88) it.geometry = pick().geometry;
                    else if (what < 0.91) it.boundsMargin = next() < 0.5 ? undefined : next();
                    else if (what < 0.94) it.material.vertexSnap = next() < 0.5 ? undefined : 40;
                    else if (what < 0.96) it.transform.x = next() < 0.5 ? 1000 : 0;
                    else if (what < 0.98) lamp.transform.x = next() * 10 - 5;
                    else camera.transform.y = next();
                }
                draw();
                // A frame that stopped half way: a slot written and not sent, and nothing noted after it.
                if (next() < 0.02) {
                    noteSlot(card.sent, Math.floor(next() * 20));
                }
            }
        }
    });
});

describe('what a model on the screen is kept by', () => {
    /** A model asked about until it is kept, then changed, then asked about once more. */
    const after = (change: (mesh: any, bounds: any, camera: any) => void) => {
        const bounds = { min: { x: -1, y: -1, z: -1 }, max: { x: 1, y: 1, z: 1 } };
        const mesh: any = { type: 'mesh', worldMatrix: mat.identity(mat.create()), geometry: { bounds }, skeleton: null, material: { vertex: null, vertexGlsl: null } };
        const camera: any = { projection: 'orthographic', near: 0.1, far: 100, fov: 60, zoom: 1, transform: { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 } };
        const kept = newKeptSights();
        const ask = () => {
            startSights(kept);
            const views = [{ camera, lights: [] }];
            const spaces = cameraSpacesFor(views, 320, 224);
            noteViews(kept, views, spaces, spaces.map((space) => space.viewProjection));
            meshStillInView(kept, mesh as TDrawMesh, 0, spaces[0]!.viewProjection, spaces[0]!);
            return kept.stamp;
        };
        ask();
        const first = ask();
        expect(first).toBeGreaterThan(0);
        expect(ask()).toBe(first);
        change(mesh, bounds, camera);
        return { first, then: ask() };
    };

    it('is the same for nothing changed', () => {
        const { first, then } = after(() => {});
        expect(then).toBe(first);
    });

    const CHANGES: Record<string, Parameters<typeof after>[0]> = {
        'its bones': (mesh) => { mesh.skeleton = { jointMatrices: new Float32Array(16) }; },
        'being always drawn': (mesh) => { mesh.alwaysDrawn = true; },
        'a margin': (mesh) => { mesh.boundsMargin = 3; },
        'a shader that moves its corners': (mesh) => { mesh.material.vertex = 'x'; },
        'the same for the other card': (mesh) => { mesh.material.vertexGlsl = 'x'; },
        'a grid its corners land on': (mesh) => { mesh.material.vertexSnap = 40; },
        'its shape gone': (mesh) => { mesh.geometry = null; },
        'the camera': (_mesh, _bounds, camera) => { camera.transform.x = 1; },
        'how near the camera looks': (_mesh, _bounds, camera) => { camera.zoom = 2; },
    };
    for (const at of [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]) CHANGES[`number ${at} of its place`] = (mesh) => { mesh.worldMatrix[at] += 0.5; };
    for (const end of ['min', 'max']) for (const axis of ['x', 'y', 'z']) CHANGES[`${end}.${axis} of its box`] = (_mesh, bounds) => { bounds[end][axis] += 0.25; };
    for (const [name, change] of Object.entries(CHANGES)) {
        it(`is let go for ${name}`, () => {
            const { first, then } = after(change);
            expect(then).not.toBe(first);
        });
    }
});

describe('the runs of slots to send', () => {
    it('know nothing of what was written without looking, one more slot than was used included', () => {
        const sent = newSentSlots(8);
        sent.stamps.fill(5);
        noteWhole(sent, 3);
        expect([...sent.stamps]).toEqual([0, 0, 0, 0, 5, 5, 5, 5]);
        expect([sent.from, sent.to]).toEqual([[0], [3]]);
    });

    it('go together when they are near, apart when they are not, and are never too many', () => {
        const sent = newSentSlots(100000);
        for (const slot of [3, 4, 4, 20, 200, 201]) noteSlot(sent, slot);
        expect([sent.from, sent.to]).toEqual([[3, 200], [21, 202]]);
        for (let slot = 300; slot < 90000; slot += 100) noteSlot(sent, slot);
        expect(sent.from.length).toBeLessThanOrEqual(64);
        for (let slot = 300; slot < 90000; slot += 100) {
            expect(sent.from.some((first, i) => slot >= first && slot < sent.to[i]!)).toBe(true);
        }
        // From the start again, as after a frame that never sent its own.
        noteSlot(sent, 1);
        expect(sent.from.at(-1)).toBe(1);
    });
});

describe('the sprites\' numbers', () => {
    it('leave on the card exactly what was written, whatever changed', () => {
        const next = random(9);
        const run = newSentRun(22 * 1000);
        const card = new Float32Array(22 * 1000);
        const now = Float32Array.from({ length: 22 * 1000 }, () => next());
        let skipped = 0;
        for (let frame = 0; frame < 400; frame++) {
            const changes = [0, 0, 1, 3, 2000][Math.floor(next() * 5)]!;
            for (let i = 0; i < changes; i++) now[Math.floor(next() * now.length)] = next() < 0.02 ? NaN : next() < 0.1 ? -0 : next() * 100 - 50;
            // As many sprites as there are this time, often other than the last.
            const length = 22 * (next() < 0.7 ? 1000 : Math.floor(next() * 1000) + 1);
            const data = beginSentRun(run);
            data.set(now.subarray(0, length));
            // One that threw before sending: what it wrote is on no card.
            if (next() < 0.05) continue;
            let sent = 0;
            sendRun(run, length, (from, at, count) => { sent += count; card.set(from.subarray(at, at + count), at); });
            if (sent < length) skipped++;
            for (let i = 0; i < length; i++) {
                if (card[i] !== now[i] && !(Number.isNaN(card[i]!) && Number.isNaN(now[i]!))) throw new Error(`frame ${frame}: ${card[i]} at ${i}, and should be ${now[i]}`);
            }
        }
        expect(skipped).toBeGreaterThan(100);
    });
});
