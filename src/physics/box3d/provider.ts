import { useCleanup } from '../../hooks/scene/use_cleanup';
import { getGeometry } from '../../geometry';
import { getActiveGame } from '../../store';
import { gameOfBox } from '../../box/box_game';
import { rootOf } from '../../box/root_of';
import { whenLoaded } from '../../loaders';
import { isSceneStopped } from '../../scene/stopped_scenes';
import { modelShapesOf, piecesOf } from '../../scene/document/model_shapes';
import { firstTimeIn, forgetOnPage } from '../../utils/first_time_in';
import { registerPhysicsProvider } from '../physics_provider';
import type { TGameObject } from '../../hooks/spawn/use_spawn';
import type { TCollisionShape, TCollisionShape3d, TPhysicsBody, TPhysicsBody3d, TPhysicsWorld } from '../types/t_physics';
import type { TRuntimeStore } from '../../store';
import type { TPhysicsProvider } from '../physics_provider';
import { bodyOfObject3d, characterOfObject3d, charactersOfWorld3d, usePhysicsWorld } from './physics_world';
import type { TCharacter3d } from '../types/t_physics';
import type { TCharacterOptions3d } from './character_body';
import type { TCharacterShape3d } from './physics_world';
import { DEBUG_COLORS } from '../../debug/t_debug_draw';
import type { TDebugDraw } from '../../debug/t_debug_draw';
import type { TPhysicsBodyHandle3d, TPhysicsWorldHandle3d, TColliderOptions3d } from './types';

/**
 * The world the current scene's document declared, if any. Module state because the provider
 * is a single registered object while worlds come and go with scenes: `createWorld` opens
 * one, `createBody` adds to it, and the scene's teardown closes it.
 */
let current: TPhysicsWorldHandle3d | null = null;

/**
 * The game `current` belongs to.
 *
 * A world outlives the deserialization that built it, and `useCleanup` only clears the
 * pointer when that scene is torn down *properly*. Two situations are not that: the editor runs
 * a second engine instance for Play alongside the live one, and a scene can simply be abandoned.
 * In both, a bare module pointer keeps answering with a world belonging to somewhere else, which
 * is the failure this adapter hit first in the other engine and the reason the check is here from
 * the start.
 */
let owner: TRuntimeStore | null = null;

/**
 * The 3D physics world the running scene built, or `null` if it has none.
 *
 * The seam between authored data and authored behaviour, and the twin of the 2D adapter's
 * accessor of the same name. A collider is data: the scene declares it and this provider
 * simulates it, with no code on either side. Steering is not, and neither is a character, a
 * ray or a trigger's answer, so this is the way back out.
 *
 * To move or listen to one object's body, `getPhysicsBody3d(object)` is the way: it needs no world.
 *
 * `null` is an ordinary answer, not an error, and scripts must handle it: a tool that opens a
 * scene to edit it deserializes the same objects with **no provider registered**, so a script
 * runs there with no world and must simply do nothing. That is what keeps a workspace from
 * simulating while somebody is building in it.
 *
 * ```ts
 * registerScript('lookout', () => {
 *     const world = getPhysicsWorld3d();
 *     if (!world) return;                          // editing, not playing
 *     useUpdate(() => {
 *         // What is under the middle of the room: a question only the world can answer.
 *         const hit = world.raycast({ x: 0, y: 10, z: 0 }, { x: 0, y: -1, z: 0 });
 *         if (hit) console.log(`${hit.box.name} is ${hit.distance} below`);
 *     });
 * });
 * ```
 *
 * Call it while the scene is being built, which is when a script runs, so this is the ordinary
 * case. Outside that there is no active game to compare against and the answer is always `null`.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const getPhysicsWorld3d = (): TPhysicsWorldHandle3d | null =>
    owner !== null && owner === getActiveGame() ? current : null;


/**
 * The body of `object` as the simulation moves it, or `null` if it has none.
 *
 * `usePhysicsBody3d` says what an object is made of, and this gives the body it became: the one to
 * push, stop, spin and listen to. It is the same pair as `usePhysicsWorld3d` and `getPhysicsWorld3d`.
 * It finds the body by the object alone, wherever and whenever it is asked: while the scene is
 * built, from a script on a box of a scene file, or in any frame after.
 *
 * Each object has **one handle**, so a listener connected through one call and one connected
 * through another hear the same contacts. A character's object gives its own collider if it has
 * one, never the capsule that moves it: that is `useCharacterBody3d`'s.
 *
 * `null` is an ordinary answer and the game must allow for it: in the editor, while a scene is being
 * built rather than played, nothing simulates; an object with no collider has no body; and a script
 * that runs before its own collider is declared asks too early. Asked in `useUpdate`, it is found
 * as soon as there is one.
 *
 * @example
 * ```ts
 * import { createMesh, createScene, useCubeGeometry, useSpawn, usePhysicsBody3d, usePhysicsWorld3d, useSelf } from 'nacatamalon';
 * import { getPhysicsBody3d } from 'nacatamalon/physics3d';
 *
 * const Gate = () => {
 *     createMesh({ geometry: useCubeGeometry(), tint: '#4a8cff', transform: { y: 1 } });
 *     usePhysicsBody3d({ body: 'static', collider: { shape: 'box', size: [1, 1, 1] }, sensor: true });
 *
 *     // What went through it, by name.
 *     getPhysicsBody3d(useSelf())?.onEnter((other) => {
 *         console.log(`${other.name} went through`);
 *     });
 * };
 *
 * const Level = () => {
 *     usePhysicsWorld3d();
 *     useSpawn(Gate)();
 *     return createScene();
 * };
 * ```
 *
 * @param object - The object whose body is wanted: `self` in a script, `useSelf()` while one is
 *   built, or any object found or spawned.
 * @returns Its body, or `null` while it has none.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const getPhysicsBody3d = (object: TGameObject): TPhysicsBodyHandle3d | null =>
    bodyOfObject3d.get(object) ?? null;

/**
 * Forgets that a collider with no world was already reported. For the tests, like
 * `resetShadowWarnings`: said once for the page, the first file to trip it would silence the rest.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const resetNoWorldWarning = (): void => forgetOnPage('physics 3d: collider with no world');

/**
 * The world each box's body was put in, for `hasBody`. Weak, so a box gone is forgotten.
 */
const worldOfBody = new WeakMap<TGameObject, TPhysicsWorldHandle3d>();

/**
 * A hull or triangle-mesh collider naming a shape the scene never loaded. Warned once per name
 * rather than once per body, because a wall of two hundred identical lines says nothing the
 * first one did not.
 */
const warnMissingGeometry = (box: TGameObject, key: string): void => {
    if (!firstTimeIn(gameOfBox(box), `physics 3d: missing shape: ${key}`)) return;
    console.warn(
        `[NacatamalOn] physics3d: a collider is shaped after "${key}", which this scene has not loaded, so ` +
        'it is inert. A collider names a shape the same way anything else that draws one does: ' +
        'put it in the scene\'s manifest.',
    );
};

/**
 * The surface half of a collider, which is identical in every shape, so it is read off the
 * record once rather than spelled out in each of the five branches below.
 */
const surfaceOf = (record: TPhysicsBody3d): TColliderOptions3d => ({
    bounce: record.bounce,
    friction: record.friction,
    density: record.density,
    sensor: record.sensor,
    offset: record.offset,
    layer: record.layer,
    collidesWith: record.collidesWith,
});

/**
 * Moves the physics a scene declares in three dimensions, using box3d.
 *
 * This is the adapter's half of the split: the engine keeps colliders, writes them down and reads
 * them back while deliberately being unable to move them, and registering this is what makes a
 * scene actually fall. Nothing here is needed to **author** physics: a tool opens, edits and saves
 * a scene with none of it installed.
 *
 * It is handed everything a scene declares, whether that came from a file or from a line somebody
 * typed, because the engine records it and then asks. There is nothing here that only one of those
 * two paths goes through.
 *
 * ```ts
 * import { registerPhysicsProvider } from 'nacatamalon/extend';
 * import { physics3dProvider } from 'nacatamalon/physics3d';
 *
 * registerPhysicsProvider(physics3dProvider);
 * ```
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const physics3dProvider: TPhysicsProvider = {
    createWorld: (record: TPhysicsWorld) => {
        // A 2D world in the document is not an error, it is simply not ours: a project can
        // register both adapters and let each answer for its own dimension.
        if (record._type !== 'physics-world-3d') return;

        current = usePhysicsWorld({ gravity: record.gravity });
        owner = getActiveGame();

        // Without this the pointer outlives its scene, and the next scene's bodies would be
        // added to a world that has already freed its WASM memory.
        //
        // Cleared only if it is still OURS, because a scene transition initializes the incoming
        // scene *before* tearing down the outgoing one: that ordering is what avoids a blank
        // frame while the new room's assets load. By the time this runs, `current` is usually
        // the next scene's world already, and an unconditional `current = null` would erase it,
        // so the room you just walked into would come up with a world nothing can reach.
        const mine = current;
        useCleanup(() => {
            if (current !== mine) return;
            current = null;
            owner = null;
        });
    },

    createBody: (box: TGameObject, record: TPhysicsBody) => {
        if (record._type !== 'physics-body-3d') return;

        // This game's world only: one left behind by a scene that was abandoned, or by the other
        // game on the page, is not where this body goes.
        const world = getPhysicsWorld3d();
        if (world === null) {
            if (firstTimeIn(gameOfBox(box), 'physics 3d: collider with no world')) {
                console.warn(
                    '[NacatamalOn] physics3d: an object declares a 3D collider but the scene has no physics ' +
                    'world: give the scene a Physics World 3D of its own. The collider is inert.',
                );
            }
            return;
        }

        bodyIntoWorld(world, box, record);
        worldOfBody.set(box, world);
    },

    addShape: (owner: TGameObject, box: TGameObject, shape: TCollisionShape) => {
        if (shape._type !== 'collision-shape-3d') return;
        const world = worldOfBody.get(owner);
        if (world === undefined) return;
        shapeIntoWorld(world, owner, box, shape);
    },

    createCharacter3d: (box, record) => {
        const world = getPhysicsWorld3d();
        if (world === null) {
            if (firstTimeIn(gameOfBox(box as TGameObject), 'useCharacterBody3d: no world')) {
                console.warn(
                    '[NacatamalOn] useCharacterBody3d: the scene has no 3D world, so the character never moves. ' +
                    'Give the scene a Physics World 3D (usePhysicsWorld3d() in the scene\'s body, before what is in it).',
                );
            }
            return;
        }
        characterOfObject3d.set(box as TGameObject, world.addCharacter(box as TGameObject, characterOptionsOf(record)));
    },

    watchContacts: (box, told) => {
        const body = bodyOfObject3d.get(box as TGameObject);
        if (body === undefined) return false;
        // Listening is what asks the simulation to report this body's contacts.
        body.onEnter((other) => told(other, true));
        body.onExit((other) => told(other, false));
        return true;
    },

    hasBody: (box) => {
        const world = worldOfBody.get(box as TGameObject);
        return world === undefined ? undefined : bodyOfObject3d.has(box as TGameObject);
    },

    // The engine draws the colliders each object keeps; a walking character keeps none, so its
    // capsule is drawn from the world, where it is solved, in the colour of what the game drives.
    drawDebug: (scene, draw) => {
        if (current === null || owner !== gameOfBox(scene as TGameObject)) return;
        const camera = (scene as TGameObject).camera3d;
        for (const character of charactersOfWorld3d.get(current) ?? []) {
            if (character.box.destroyed || rootOf(character.box) !== scene) continue;
            // The one the game is seen through (a player in the first person) is not drawn: from
            // inside, its capsule is a line across the screen and nothing else.
            if (camera !== null && seesFromInside(character, camera.transform, camera.near)) continue;
            drawCapsule(character, draw);
        }
    },
};

/**
 * Whether a point (the camera's) is inside a character's capsule, or as near its skin as the camera
 * sees: its distance from the capsule's spine is the radius at most.
 */
const seesFromInside = (
    { centre, radius, halfSegment }: TCharacterShape3d,
    at: { x: number; y: number; z: number },
    near: number,
): boolean => {
    const y = Math.max(centre.y - halfSegment, Math.min(centre.y + halfSegment, at.y));
    return Math.hypot(at.x - centre.x, at.y - y, at.z - centre.z) <= radius + near;
};

/**
 * What the world's character is asked for, from the character a scene says: its capsule, where it
 * sits, how it walks and its layers.
 *
 * @internal
 */
export const characterOptionsOf = (record: TCharacter3d): TCharacterOptions3d => ({
    radius: record.collider.radius,
    height: record.collider.height,
    offset: record.offset,
    slopeLimit: record.slopeLimit,
    ...(record.gravity !== null ? { gravity: record.gravity } : {}),
    layer: record.layer,
    collidesWith: record.collidesWith,
});

/** Segments in one ring of a character's capsule, as the engine draws the others. */
const CAPSULE_STEPS = 16;

/**
 * A character's capsule as lines, where the world has it: a ring at each end, the four sides and
 * the arcs that close its domes, standing on Y.
 */
const drawCapsule = ({ centre, radius, halfSegment }: TCharacterShape3d, draw: TDebugDraw): void => {
    const color = DEBUG_COLORS.driven;
    const at = (x: number, y: number, z: number) => ({ x: centre.x + x, y: centre.y + y, z: centre.z + z });
    for (const y of [halfSegment, -halfSegment]) {
        for (let i = 0; i < CAPSULE_STEPS; i++) {
            const a = (i / CAPSULE_STEPS) * Math.PI * 2;
            const b = ((i + 1) / CAPSULE_STEPS) * Math.PI * 2;
            draw.line3d(at(Math.cos(a) * radius, y, Math.sin(a) * radius), at(Math.cos(b) * radius, y, Math.sin(b) * radius), color);
        }
    }
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        draw.line3d(at(x * radius, -halfSegment, z * radius), at(x * radius, halfSegment, z * radius), color);
    }
    // The domes: half a turn over each end, across X and across Z.
    const half = CAPSULE_STEPS / 2;
    for (const [end, up] of [[halfSegment, 1], [-halfSegment, -1]] as const) {
        for (const [ux, uz] of [[1, 0], [0, 1]] as const) {
            for (let i = 0; i < half; i++) {
                const a = (i / half) * Math.PI;
                const b = ((i + 1) / half) * Math.PI;
                draw.line3d(
                    at(Math.cos(a) * radius * ux, end + Math.sin(a) * radius * up, Math.cos(a) * radius * uz),
                    at(Math.cos(b) * radius * ux, end + Math.sin(b) * radius * up, Math.cos(b) * radius * uz),
                    color,
                );
            }
        }
    }
};

/**
 * Installs this as what simulates the solid half of a scene's physics. **The one line a game
 * writes**, and the only one: everything else about physics is the engine's vocabulary, so a scene
 * says what it is made of and this makes it move.
 *
 * It is a call and not something that happens on import, for three separate reasons, any one of
 * which would be enough. The engine declares itself free of side effects, so a bundler is allowed
 * to drop an import nothing is used from, and a game that worked in development would sit still
 * once built. A tool must be able to open a scene and NOT simulate it, which is what lets you build
 * a level in a workspace that holds still. And a game may install the flat half as well, which it
 * does the same way, by saying so.
 *
 * ```ts
 * import { installPhysics3d } from 'nacatamalon/physics3d';
 *
 * installPhysics3d();
 * ```
 *
 * Installing twice does nothing the second time.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const installPhysics3d = (): void => {
    registerPhysicsProvider(physics3dProvider);
};

/**
 * Puts one declared collider into a world.
 *
 * Its own function because this is the whole of what this adapter promises and none of what box3d
 * does: a shape that arrives as the wrong one, or a field quietly dropped on the way, is a bug
 * here, and it can be read without simulating anything.
 *
 * `record.body` is already the backend's vocabulary ('static' | 'dynamic' | 'kinematic'), and that
 * is no coincidence: the engine's type is the set every 2D and 3D engine agrees on, so neither
 * side needs a translation table that can drift.
 *
 * Nothing is written down here, which is the difference from the other engine's adapter: the
 * object already carries its record, because the engine records it and then asks. One way in, so
 * a scene somebody typed and the same scene opened from a file are the same scene, and an adapter
 * cannot forget the half nobody sees.
 *
 * @internal
 */
export const bodyIntoWorld = (world: TPhysicsWorldHandle3d, box: TGameObject, record: TPhysicsBody3d): void => {
    const collider = record.collider;
    const surface = surfaceOf(record);

    // Its shapes are the collision shapes under it, each added as it is made.
    if (collider === null) {
        world.addEmpty(box, { type: record.body, ...surface });
        return;
    }
    // A shape turned inside its object is one placed on a body of none of its own, turned as it says:
    // the way a collision shape is.
    const turn = record.rotation !== undefined && record.rotation.some((angle) => angle !== 0) ? record.rotation : undefined;
    if (turn !== undefined && collider.shape !== 'hull' && collider.shape !== 'mesh') {
        world.addEmpty(box, { type: record.body, ...surface });
        world.addShape(box, box, { ...collider, ...surface, offset: record.offset, rotation: turn });
        return;
    }

    switch (collider.shape) {
        case 'box':
            world.addBox(box, { type: record.body, size: collider.size, ...surface });
            break;
        case 'sphere':
            world.addSphere(box, { type: record.body, radius: collider.radius, ...surface });
            break;
        case 'capsule':
            world.addCapsule(box, { type: record.body, radius: collider.radius, height: collider.height, ...(collider.axis !== undefined ? { axis: collider.axis } : {}), ...surface });
            break;
        case 'hull':
        case 'mesh': {
            // A collider names a shape the same way a model does, so it is resolved the same way:
            // through the game's own store, and not by reaching into what the object draws. A
            // collider may legitimately be shaped after something the object does not draw, which
            // is how a simplified stand-in for a complicated model is done.
            const geometry = getGeometry(collider.geometry);
            // A model file's shape is its pieces, which only exist once the file is here: the body
            // now, with no shape, and one shape of it for each piece when they land (every piece
            // for the whole file, the one named otherwise), so a level made of many surfaces is
            // solid all over.
            const game = gameOfBox(box);
            const fromModel = geometry === null && game !== undefined ? modelShapesOf(game).get(collider.geometry) : undefined;
            if (fromModel !== undefined) {
                world.addEmpty(box, { type: record.body, ...surface });
                void whenLoaded(fromModel.model).then(() => {
                    if (box.destroyed || isSceneStopped(rootOf(box)) || fromModel.model.status !== 'ready') return;
                    for (const part of piecesOf(fromModel)) {
                        world.addShape(box, box, { shape: collider.shape, geometry: part.geometry, ...surface, offset: record.offset, ...(turn !== undefined ? { rotation: turn } : {}) });
                    }
                });
                break;
            }
            if (geometry === null) {
                warnMissingGeometry(box, collider.geometry);
                break;
            }
            if (turn !== undefined) {
                world.addEmpty(box, { type: record.body, ...surface });
                world.addShape(box, box, { shape: collider.shape, geometry, ...surface, offset: record.offset, rotation: turn });
                break;
            }
            const options = { type: record.body, geometry, ...surface };
            if (collider.shape === 'hull') {
                world.addHull(box, options);
            } else {
                world.addMesh(box, options);
            }
            break;
        }
        default: {
            const never: never = collider;
            return never;
        }
    }
};

/**
 * Puts one collision shape on the body of `owner`, placed by `box`. Its surface is what it says of
 * its own; the rest is the body's, which the world fills in. A hull or a mesh is named the way a
 * body's own is, and one the scene never loaded is said once and left out.
 *
 * @internal
 */
export const shapeIntoWorld = (world: TPhysicsWorldHandle3d, owner: TGameObject, box: TGameObject, record: TCollisionShape3d): void => {
    const surface = {
        bounce: record.bounce, friction: record.friction, density: record.density, sensor: record.sensor,
        layer: record.layer, collidesWith: record.collidesWith, offset: record.offset,
        ...(record.rotation !== undefined ? { rotation: record.rotation } : {}),
    };
    const collider = record.collider;
    if (collider.shape === 'hull' || collider.shape === 'mesh') {
        const geometry = getGeometry(collider.geometry);
        if (geometry === null) {
            warnMissingGeometry(box, collider.geometry);
            return;
        }
        world.addShape(owner, box, { shape: collider.shape, geometry, ...surface });
        return;
    }
    world.addShape(owner, box, { ...collider, ...surface });
};
