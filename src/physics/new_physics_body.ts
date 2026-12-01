import { ALL_LAYERS } from './layers';
import { nanoId } from '../utils';
import type {
    TCharacter3d, TCollider2d, TCollider3d, TCollisionShape2d, TCollisionShape3d, TPhysicsBody2d, TPhysicsBody3d, TPhysicsBodyType, TPhysicsSurface,
} from './types/t_physics';

/**
 * What a collider is made of when it says nothing.
 *
 * The defaults bodies always had, so that filling them in explicitly changes nothing: a body written
 * before the record existed behaves the same once it has one.
 */
const DEFAULT_SURFACE: TPhysicsSurface = {
    bounce: 0,
    friction: 0.5,
    density: 1,
    sensor: false,
    layer: 0,
    collidesWith: ALL_LAYERS,
};

/**
 * The six fields of a surface, taken from what was asked for and filled in from the defaults.
 */
const surface = (options: Partial<TPhysicsSurface>): TPhysicsSurface => ({
    bounce: options.bounce ?? DEFAULT_SURFACE.bounce,
    friction: options.friction ?? DEFAULT_SURFACE.friction,
    density: options.density ?? DEFAULT_SURFACE.density,
    sensor: options.sensor ?? DEFAULT_SURFACE.sensor,
    layer: options.layer ?? DEFAULT_SURFACE.layer,
    collidesWith: options.collidesWith ?? DEFAULT_SURFACE.collidesWith,
});

/**
 * A complete flat collider from a partial description.
 *
 * The factory exists so that "a rectangular collider" is one call instead of six fields somebody can
 * forget: **every record that reaches a document is complete by construction**, which is what lets
 * the format promise that a scene means the same thing whoever simulates it.
 * @param options - What is known: at least its shape. Everything left out takes its default.
 * @returns A complete collider.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createPhysicsBody2d = (
    options: { id?: string; name?: string; body: TPhysicsBodyType; collider: TCollider2d | null } & Partial<TPhysicsSurface>,
): TPhysicsBody2d => ({
    _type: 'physics-body-2d',
    id: options.id ?? nanoId(),
    name: options.name ?? 'Body',
    body: options.body,
    collider: options.collider,
    ...surface(options),
});

/**
 * A complete collider in three dimensions from a partial description: the sibling of
 * {@link createPhysicsBody2d}, filling in the same defaults.
 * @param options - What is known: at least its shape. Everything left out takes its default.
 * @returns A complete collider.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createPhysicsBody3d = (
    options: {
        id?: string;
        name?: string;
        body: TPhysicsBodyType;
        collider: TCollider3d | null;
        offset?: [number, number, number];
        rotation?: [number, number, number];
    } & Partial<TPhysicsSurface>,
): TPhysicsBody3d => ({
    _type: 'physics-body-3d',
    id: options.id ?? nanoId(),
    name: options.name ?? 'Body',
    body: options.body,
    collider: options.collider,
    offset: options.offset ?? [0, 0, 0],
    ...turnedBy(options.rotation),
    ...surface(options),
});

/** A shape's own turn, said only when it is one: an unturned shape is written as it always was. */
const turnedBy = (rotation: [number, number, number] | undefined): { rotation?: [number, number, number] } =>
    rotation !== undefined && rotation.some((angle) => angle !== 0) ? { rotation: [...rotation] } : {};

/**
 * The surface a collision shape says of its own: only what it was given, since what it leaves out is
 * its body's.
 */
const ownSurface = (options: Partial<TPhysicsSurface>): Partial<TPhysicsSurface> => {
    const out: Partial<TPhysicsSurface> = {};
    if (options.bounce !== undefined) out.bounce = options.bounce;
    if (options.friction !== undefined) out.friction = options.friction;
    if (options.density !== undefined) out.density = options.density;
    if (options.sensor !== undefined) out.sensor = options.sensor;
    if (options.layer !== undefined) out.layer = options.layer;
    if (options.collidesWith !== undefined) out.collidesWith = options.collidesWith;
    return out;
};

/**
 * A flat collision shape as the engine keeps it, from what was said of it.
 *
 * @internal
 */
export const createCollisionShape2d = (
    options: { id?: string; name?: string; collider: TCollider2d } & Partial<TPhysicsSurface>,
): TCollisionShape2d => ({
    _type: 'collision-shape-2d',
    id: options.id ?? nanoId(),
    name: options.name ?? 'Shape',
    collider: options.collider,
    ...ownSurface(options),
});

/**
 * A collision shape in space as the engine keeps it, from what was said of it.
 *
 * @internal
 */
export const createCollisionShape3d = (
    options: { id?: string; name?: string; collider: TCollider3d; offset?: [number, number, number]; rotation?: [number, number, number] } & Partial<TPhysicsSurface>,
): TCollisionShape3d => ({
    _type: 'collision-shape-3d',
    id: options.id ?? nanoId(),
    name: options.name ?? 'Shape',
    collider: options.collider,
    offset: options.offset ?? [0, 0, 0],
    ...turnedBy(options.rotation),
    ...ownSurface(options),
});

/** The steepest ground a character stands on unless it says otherwise: about 50°. */
export const CHARACTER_SLOPE_LIMIT = (50 * Math.PI) / 180;

/**
 * A walking character as the scene keeps it, from what is known: its capsule at least. Everything left
 * out takes its default, as a body's does.
 * @param options - Its capsule, and whatever else is known.
 * @returns A complete character.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createCharacter3d = (
    options: {
        id?: string;
        name?: string;
        collider: Extract<TCollider3d, { shape: 'capsule' }>;
        offset?: [number, number, number];
        slopeLimit?: number;
        gravity?: number | null;
        layer?: number;
        collidesWith?: number;
    },
): TCharacter3d => ({
    _type: 'character-body-3d',
    id: options.id ?? nanoId(),
    name: options.name ?? 'Character',
    collider: { shape: 'capsule', radius: options.collider.radius, height: options.collider.height },
    offset: options.offset ?? [0, 0, 0],
    slopeLimit: options.slopeLimit ?? CHARACTER_SLOPE_LIMIT,
    gravity: options.gravity ?? null,
    layer: options.layer ?? 0,
    collidesWith: options.collidesWith ?? ALL_LAYERS,
});
