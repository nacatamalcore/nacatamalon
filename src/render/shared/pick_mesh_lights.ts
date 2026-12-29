import { MAX_LIGHTS } from '../../light/types/t_light';
import type { Mat4 } from '../../math/mat4';
import type { TDrawLight } from '../interface/draw/t_draw_light';

/**
 * A box around a shape in its own space, as its geometry measures it.
 */
type TBounds = { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };

/**
 * How many bits one light's number takes in a packed list: its place in the scene's block plus one,
 * so that nothing (0) ends the list. Six hold the thirty-two a scene keeps, and four of them, 24 bits,
 * fit a 32-bit float exactly, which is how two numbers carry all eight.
 */
const BITS = 6;
const PER_NUMBER = 4;

/** Ahead of every lamp, however strong: a sun reaches everything, so it is always among the eight. */
const SUN = 1e9;

/** The place and the score of each light that reaches, kept from one model to the next so picking makes nothing new. */
let chosen = new Uint32Array(32);
let scores = new Float64Array(32);

/** What is handed back, read straight away by the one caller, and written again by the next. */
const packed: [number, number] = [0, 0];

/**
 * How far a point is from a box in the world, zero inside it.
 */
const distanceToBox = (
    x: number, y: number, z: number,
    minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number,
): number => {
    const dx = Math.max(minX - x, 0, x - maxX);
    const dy = Math.max(minY - y, 0, y - maxY);
    const dz = Math.max(minZ - z, 0, z - maxZ);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
};

/**
 * The eight of a scene's lights that reach a model most, packed in two numbers for its block.
 *
 * A light reaches the model when its reach touches the box around it, measured from the nearest
 * point of that box and not from its middle, so a long floor with a lamp at one end is lit there.
 * One that does not reach it is left out, which changes nothing that is seen: its light would have
 * faded to nothing before getting there. Among those that reach, a sun first, then each lamp by how
 * much of it is left at that nearest point, as the shader fades it. The eight are given in the order
 * the scene holds them, so a model lit by all of them adds them up in the order it always did.
 *
 * A model with no box to measure (one whose shape has none yet) is taken as the point it stands on.
 *
 * @param lights - The scene's lights, as they sit in its block.
 * @param model - Where the model is in the world.
 * @param bounds - The box around its shape, in its own space.
 * @returns Two numbers, four lights' places in each, `0` where the list has ended: the same pair
 * every time, written again by the next call, so read them before picking for another model.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const pickMeshLights = (lights: readonly TDrawLight[], model: Mat4, bounds: TBounds | null): [number, number] => {
    packed[0] = 0;
    packed[1] = 0;
    if (lights.length === 0) {
        return packed;
    }

    // The box in the world, worked out at the first lamp: a scene lit only by suns never needs it.
    let boxed = false;
    let minX = 0;
    let minY = 0;
    let minZ = 0;
    let maxX = 0;
    let maxY = 0;
    let maxZ = 0;

    if (chosen.length < lights.length) {
        chosen = new Uint32Array(lights.length * 2);
        scores = new Float64Array(lights.length * 2);
    }
    let count = 0;
    for (let index = 0; index < lights.length; index++) {
        const light = lights[index]!;
        const strength = Math.max(light.color.r, light.color.g, light.color.b) * light.intensity;
        let score: number;
        if (light.type === 'directional') {
            score = SUN + strength;
        } else {
            const range = light.range ?? 0;
            if (range <= 0) {
                continue;
            }
            if (!boxed) {
                boxed = true;
                // Its middle moved, and its half sizes as far as the turn spreads them.
                minX = model[12];
                minY = model[13];
                minZ = model[14];
                maxX = minX;
                maxY = minY;
                maxZ = minZ;
                if (bounds !== null) {
                    const cx = (bounds.min.x + bounds.max.x) / 2;
                    const cy = (bounds.min.y + bounds.max.y) / 2;
                    const cz = (bounds.min.z + bounds.max.z) / 2;
                    const ex = (bounds.max.x - bounds.min.x) / 2;
                    const ey = (bounds.max.y - bounds.min.y) / 2;
                    const ez = (bounds.max.z - bounds.min.z) / 2;
                    const wx = model[0] * cx + model[4] * cy + model[8] * cz + model[12];
                    const wy = model[1] * cx + model[5] * cy + model[9] * cz + model[13];
                    const wz = model[2] * cx + model[6] * cy + model[10] * cz + model[14];
                    const hx = Math.abs(model[0]) * ex + Math.abs(model[4]) * ey + Math.abs(model[8]) * ez;
                    const hy = Math.abs(model[1]) * ex + Math.abs(model[5]) * ey + Math.abs(model[9]) * ez;
                    const hz = Math.abs(model[2]) * ex + Math.abs(model[6]) * ey + Math.abs(model[10]) * ez;
                    minX = wx - hx;
                    minY = wy - hy;
                    minZ = wz - hz;
                    maxX = wx + hx;
                    maxY = wy + hy;
                    maxZ = wz + hz;
                }
            }
            const place = light.transform;
            // A panel shines from its nearest point, up to its half diagonal away from its middle.
            const spread = light.type === 'rect' ? Math.hypot(light.width ?? 1, light.height ?? 1) / 2 : 0;
            const distance = Math.max(0, distanceToBox(place.x, place.y, place.z, minX, minY, minZ, maxX, maxY, maxZ) - spread);
            if (distance >= range) {
                continue;
            }
            score = strength * (1 - distance / range);
        }
        chosen[count] = index;
        scores[count] = score;
        count++;
    }

    // Taken in the scene's order, so they are in it already: with too many, the one that reaches it least
    // is left out until they fit, the later of two that reach it the same.
    while (count > MAX_LIGHTS) {
        let least = 0;
        for (let k = 1; k < count; k++) {
            if (scores[k]! <= scores[least]!) least = k;
        }
        count--;
        for (let k = least; k < count; k++) {
            chosen[k] = chosen[k + 1]!;
            scores[k] = scores[k + 1]!;
        }
    }

    let first = 0;
    let second = 0;
    for (let k = 0; k < count; k++) {
        const place = (chosen[k]! + 1) * 2 ** (BITS * (k % PER_NUMBER));
        if (k < PER_NUMBER) first += place;
        else second += place;
    }
    packed[0] = first;
    packed[1] = second;
    return packed;
};
