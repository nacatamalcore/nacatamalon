import { afterAll, describe, expect, it } from 'bun:test';
import { createMesh } from '../src/gameobjects/mesh';
import { createScene } from '../src/scene/create_scene';
import { useAmbientLight, useCamera3d, useCubeGeometry, usePointLight, useSphereGeometry, useSpawn, useTransform } from '../src/hooks';
import { destroy, flushDestroyed } from '../src/destroy';
import { fillFrameContext } from '../src/game/loop/fill_frame_context';
import * as mat from '../src/math/mat4';
import { fromEuler } from '../src/math/quat';
import { computeModelMatrix } from '../src/render/shared/compute_mvp_3d';
import { placeIn, startPlaces } from '../src/render/shared/kept_placement';
import { createTestGame, startTestScene, takeDownTestGames } from './helpers/test_game';
import { drawOnCard, newCard, staleModels } from './helpers/still_models';
import type { TBox } from '../src/box';
import type { TCamera3d } from '../src/camera';
import type { TMesh } from '../src/gameobjects/mesh';
import type { TTransform3d } from '../src/gameobjects/types/t_transform_3d';
import type { TPointLight } from '../src/light';
import type { TFrameContext } from '../src/render';

/**
 * Models that keep still, and then do not.
 *
 * A transform is plain data: nobody is told when a game writes to it, or puts another in its place, or
 * moves a box three levels up. Each way of moving a model is done here after frames of keeping still,
 * and the very next frame has to be what it would be worked out from nothing (`staleModels`).
 */

afterAll(takeDownTestGames);

type TPiece = { box: TBox; mesh: TMesh };

/** A row of three boxes one inside another, each with a model, and a model loose in the scene. */
const world = () => {
    const { store } = createTestGame();
    const pieces: TPiece[] = [];
    let loose!: TMesh;
    let camera!: TCamera3d;
    const lamps: TPointLight[] = [];
    let addTo!: (box: TBox) => TPiece;
    const scene = startTestScene(store, 'Level', () => {
        const cube = useCubeGeometry();
        const ball = useSphereGeometry({ radius: 1 });
        camera = useCamera3d({ projection: 'perspective', transform: { z: 12 } });
        useAmbientLight();
        // More than the eight a model is given, so moving one can change which.
        for (let i = 0; i < 11; i++) lamps.push(usePointLight({ range: 6, transform: { x: i - 5, y: 1 } }));
        loose = createMesh({ geometry: cube, transform: { x: 3 } });
        const make = useSpawn(() => {
            useTransform({ x: 1, rotationY: 0.3 });
            return createMesh({ geometry: pieces.length % 2 ? ball : cube, transform: { y: 0.5, rotation: 0.1 } });
        });
        addTo = (parent) => {
            const box = make() as unknown as TBox;
            const piece = { box, mesh: box.drawables[0] as TMesh };
            into(box, parent);
            pieces.push(piece);
            return piece;
        };
        return createScene();
    });
    const first = addTo(scene);
    const second = addTo(first.box);
    addTo(second.box);

    const ctx: TFrameContext = { passes: [{}], time: 0, progress: 0, phase: 0 };
    const card = newCard();
    const frame = (): string[] => {
        fillFrameContext(store, ctx);
        return [...staleModels([scene], ctx), ...drawOnCard(card, ctx).wrong];
    };
    return { store, scene, pieces, loose, camera, lamps, ctx, card, frame, addTo };
};

/** Puts a box under another, wherever it was. */
const into = (box: TBox, parent: TBox): void => {
    const from = box.parent!;
    from.children.splice(from.children.indexOf(box), 1);
    box.parent = parent;
    parent.children.push(box);
};

type TWorld = ReturnType<typeof world>;

/** Every way there is to move a model, or to change what it hands the card, without telling anyone. */
const WAYS: Record<string, (w: TWorld) => void> = {
    'a number of its own transform': ({ loose }) => { loose.transform.x += 1; },
    'a turn': ({ pieces }) => { pieces[2]!.mesh.transform.rotationX = 0.7; },
    'an uneven size': ({ pieces }) => { pieces[1]!.mesh.transform.scaleY = 2.5; },
    'a size turned inside out': ({ loose }) => { loose.transform.scaleX = -1; },
    'a size of nothing': ({ loose }) => { loose.transform.scaleZ = 0; },
    'another transform in its place': ({ loose }) => { loose.transform = { ...loose.transform, y: 2 }; },
    'a quaternion given': ({ loose }) => { loose.transform.quaternion = fromEuler(0.2, 0.9, 0); },
    'a pivot given': ({ pieces }) => { pieces[0]!.mesh.transform.pivot = { x: 0, y: -0.5, z: 0 }; pieces[0]!.mesh.transform.rotationX = 1; },
    'the box it is in': ({ pieces }) => { pieces[2]!.box.transform!.z = -2; },
    'a box far above it': ({ pieces }) => { pieces[0]!.box.transform!.rotationY += 1; },
    'a box above it given another transform': ({ pieces }) => { pieces[0]!.box.transform = { ...pieces[0]!.box.transform!, y: 3 }; },
    'a box above it left with none': ({ pieces }) => { pieces[1]!.box.transform = null; },
    'a box above that had none given one': ({ scene }) => { scene.transform = { x: 0, y: 1, z: 0, rotation: 0.2, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 }; },
    'its box put in another': ({ pieces, scene }) => { into(pieces[2]!.box, scene); },
    'it alone put in another box': ({ loose, scene, pieces }) => { scene.drawables.splice(scene.drawables.indexOf(loose), 1); pieces[2]!.box.drawables.push(loose); },
    'its colour, in place': ({ loose }) => { loose.material.tint.g = 0.2; loose.material.alpha = 0.5; },
    'another material': ({ loose, pieces }) => { loose.material = { ...pieces[0]!.mesh.material, shininess: 40 }; },
    'another shape': ({ loose, pieces }) => { loose.geometry = pieces[1]!.mesh.geometry; },
    'the camera': ({ camera }) => { camera.transform.x = 4; camera.transform.rotationY = 0.3; },
    'a camera seeing wider': ({ camera }) => { camera.fov = 90; },
    'a lamp gone by': ({ lamps }) => { lamps[0]!.transform.x = 4; lamps[9]!.transform.y = -5; },
    'a lamp brighter': ({ lamps }) => { lamps[2]!.intensity = 9; lamps[2]!.range = 20; },
};

describe('a model that has been still', () => {
    for (const [name, change] of Object.entries(WAYS)) {
        it(`is drawn right at once after ${name}`, () => {
            const w = world();
            for (let i = 0; i < 4; i++) expect(w.frame()).toEqual([]);
            change(w);
            expect(w.frame()).toEqual([]);
            // And stays so once it is still again.
            expect(w.frame()).toEqual([]);
            expect(w.frame()).toEqual([]);
        });
    }

    it('is where it is when it shows again, moved while it was hidden', () => {
        const w = world();
        const { box, mesh } = w.pieces[1]!;
        w.frame();
        mesh.visible = false;
        box.visible = false;
        expect(w.frame()).toEqual([]);
        mesh.transform.x = 5;
        w.pieces[0]!.box.transform!.y = 2;
        expect(w.frame()).toEqual([]);
        mesh.visible = true;
        box.visible = true;
        expect(w.frame()).toEqual([]);
    });

    it('follows a quaternion and a pivot written in place', () => {
        const w = world();
        w.loose.transform.quaternion = fromEuler(0, 0.4, 0);
        w.loose.transform.pivot = { x: 1, y: 0, z: 0 };
        for (let i = 0; i < 3; i++) expect(w.frame()).toEqual([]);
        (w.loose.transform.quaternion as number[])[0] = 0.5;
        expect(w.frame()).toEqual([]);
        w.loose.transform.pivot.x = -2;
        expect(w.frame()).toEqual([]);
        w.loose.transform.quaternion = null;
        expect(w.frame()).toEqual([]);
        w.loose.transform.pivot = null;
        expect(w.frame()).toEqual([]);
    });

    it('is right when two share one transform', () => {
        const w = world();
        const shared = w.loose.transform;
        w.pieces[2]!.mesh.transform = shared;
        for (let i = 0; i < 3; i++) expect(w.frame()).toEqual([]);
        shared.y = 3;
        expect(w.frame()).toEqual([]);
        expect(w.frame()).toEqual([]);
    });

    it('is right after moving and coming back between two frames, and after a number that is none', () => {
        const w = world();
        w.frame();
        w.loose.transform.x += 2;
        w.loose.transform.x -= 2;
        expect(w.frame()).toEqual([]);
        w.loose.transform.x = NaN;
        expect(w.frame()).toEqual([]);
        expect(w.frame()).toEqual([]);
        w.loose.transform.x = 1;
        expect(w.frame()).toEqual([]);
    });
});

describe('a placement kept by its place in the walk', () => {
    const plain = (): TTransform3d => ({ x: 1, y: 2, z: 3, rotation: 0.1, rotationX: 0.2, rotationY: 0.3, scaleX: 1.5, scaleY: 0.5, scaleZ: 2 });
    const turned = (): TTransform3d => ({ ...plain(), quaternion: [0.1, 0.2, 0.3, 0.9], pivot: { x: 1, y: 2, z: 3 } });
    const from = (transform: TTransform3d, above: Float32Array | null) => {
        const own = computeModelMatrix(transform, mat.create());
        return above === null ? own : mat.multiply(above, own, mat.create());
    };
    /** What the first place of the walk answers, asked again. */
    const first = (transform: TTransform3d, above: Float32Array | null) => {
        startPlaces();
        return placeIn(above, transform, mat.create());
    };

    it('is worked out again for any one number that changes', () => {
        const above = computeModelMatrix({ ...plain(), x: 7 }, mat.create());
        const changes: Array<(t: TTransform3d, a: Float32Array) => void> = [
            ...(['x', 'y', 'z', 'scaleX', 'scaleY', 'scaleZ'] as const).map((key) => (t: TTransform3d) => { t[key] += 1; }),
            ...[0, 1, 2, 3].map((i) => (t: TTransform3d) => { t.quaternion![i]! += 0.5; }),
            ...(['x', 'y', 'z'] as const).map((key) => (t: TTransform3d) => { t.pivot![key] += 1; }),
            ...[0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => (_: TTransform3d, a: Float32Array) => { a[i]! += 0.5; }),
        ];
        for (const change of changes) {
            const transform = turned();
            const over = above.slice();
            expect(first(transform, over)).toEqual(from(transform, over));
            change(transform, over);
            expect(first(transform, over)).toEqual(from(transform, over));
        }
        for (const key of ['rotation', 'rotationX', 'rotationY'] as const) {
            const transform = plain();
            first(transform, null);
            transform[key] += 1;
            expect(first(transform, null)).toEqual(from(transform, null));
        }
    });

    it('is right for one after another of every kind in the same place', () => {
        const above = computeModelMatrix(plain(), mat.create());
        const { quaternion, pivot } = turned();
        for (const over of [null, above, null]) {
            for (const kind of [{}, { quaternion }, { pivot }, { quaternion, pivot }, {}, { pivot }, { quaternion: null, pivot: null }]) {
                const transform = { ...plain(), ...kind };
                expect(first(transform, over)).toEqual(from(transform, over));
            }
        }
    });

    it('is right for more things than there was room for, and when all of them come one place later', () => {
        // Among them one with every number at nought, which is what a place never used must not pass for.
        const many = Array.from({ length: 3000 }, (_, i): TTransform3d => (i % 7 === 3
            ? { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 0, scaleY: 0, scaleZ: 0 }
            : { ...plain(), x: i }));
        for (const list of [many, many, [plain(), ...many], many.slice(5), [...many, ...many]]) {
            startPlaces();
            const wrong = list.filter((transform) => {
                const got = placeIn(null, transform, mat.create());
                return from(transform, null).some((value, i) => value !== got[i]);
            });
            expect(wrong).toHaveLength(0);
        }
    });

    it('is right written over the very matrix above it', () => {
        const over = computeModelMatrix(plain(), mat.create());
        const right = from(turned(), over);
        startPlaces();
        expect(placeIn(over, turned(), over)).toEqual(right);
    });
});

/** The same numbers for the same seed, so a run that fails can be run again. */
const randomOf = (seed: number) => (): number => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('a tree changed at random', () => {
    const FIELDS = ['x', 'y', 'z', 'rotation', 'rotationX', 'rotationY', 'scaleX', 'scaleY', 'scaleZ'] as const;

    const run = (seed: number): void => {
        const random = randomOf(seed);
        const w = world();
        const spread = (): number => random() * 4 - 2;
        const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
        const isUnder = (box: TBox | null, above: TBox): boolean => box !== null && (box === above || isUnder(box.parent, above));
        const did: string[] = [];

        const move = (place: TTransform3d): void => {
            const way = random();
            if (way < 0.7) place[pick(FIELDS)] = spread();
            else if (way < 0.8) place.quaternion = random() < 0.3 ? null : fromEuler(spread(), spread(), spread());
            else if (way < 0.9) place.pivot = random() < 0.3 ? null : { x: spread(), y: spread(), z: spread() };
            else if (place.quaternion) place.quaternion[1] = spread();
            else if (place.pivot) place.pivot.z = spread();
        };

        for (let n = 0; n < 60; n++) {
            // Most frames nothing happens, which is when something could go stale.
            for (let k = random() < 0.5 ? 0 : 1 + Math.floor(random() * 3); k > 0; k--) {
                const { box, mesh } = pick(w.pieces);
                const way = Math.floor(random() * 11);
                did.push(`${n}: ${way}`);
                if (way < 3) move(mesh.transform);
                else if (way < 5) { if (box.transform !== null) move(box.transform); }
                else if (way === 5) mesh.visible = random() < 0.6;
                else if (way === 6) box.visible = random() < 0.6;
                else if (way === 7) {
                    const parent = random() < 0.3 ? w.scene : pick(w.pieces).box;
                    if (!isUnder(parent, box)) into(box, parent);
                } else if (way === 8) w.addTo(random() < 0.5 ? w.scene : box);
                else if (way === 9) mesh.transform = { ...pick(w.pieces).mesh.transform };
                else if (w.pieces.length > 4) {
                    destroy(box as never);
                    flushDestroyed(w.store);
                    for (let i = w.pieces.length - 1; i >= 0; i--) if (w.pieces[i]!.box.destroyed) w.pieces.splice(i, 1);
                    if (w.pieces.length === 0) w.addTo(w.scene);
                }
            }
            if (random() < 0.1) w.camera.transform[pick(['x', 'y', 'rotationY'] as const)] = spread();
            if (random() < 0.1) pick(w.lamps).transform.x = spread() * 3;
            const wrong = w.frame();
            if (wrong.length > 0) throw new Error(`seed ${seed}, frame ${n}, after ${did.join(', ')}:\n${wrong.join('\n')}`);
        }
    };

    it('is, every frame, what it would be worked out from nothing', () => {
        for (let seed = 1; seed <= 40; seed++) run(seed);
    });
});

/**
 * A check that never complains passes everything. These spoil a good frame the way a kept matrix
 * would, and it has to say so.
 */
describe('the check itself', () => {
    it('sees a model left where it was, moved by itself or by a box above', () => {
        for (const spoil of [(w: TWorld) => { w.loose.transform.x += 1; }, (w: TWorld) => { w.pieces[0]!.box.transform!.x += 0.001; }]) {
            const w = world();
            expect(w.frame()).toEqual([]);
            spoil(w);
            // Not filled in again: the frame is the one from before the move.
            expect(staleModels([w.scene], w.ctx).length).toBeGreaterThan(0);
        }
    });

    it('sees one drawn that is not there any more, and one missing', () => {
        const w = world();
        w.frame();
        w.pieces[2]!.box.visible = false;
        expect(staleModels([w.scene], w.ctx).join()).toContain('is hidden');
        w.pieces[2]!.box.visible = true;
        (w.ctx.passes[0] as { drawables: unknown[] }).drawables.pop();
        expect(staleModels([w.scene], w.ctx).join()).toContain('is not drawn');
    });
});
