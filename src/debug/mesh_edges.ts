import type { TGeometry } from '../geometry';

/**
 * Corners nearer than this are one: a model file splits a corner where its pictures meet, and the
 * two halves are the same point of the surface.
 */
const WELD = 1e-4;

const edgesOfShape = new WeakMap<Float32Array, Float32Array>();

/**
 * The edges of a shape's triangles, in its own space, six numbers each (where one starts and ends):
 * what the debug mode draws a collider made of a shape's real triangles as, a wire over every face
 * that collides. Each edge once, the one two triangles share and the halves of a split corner alike.
 *
 * Worked out once for a shape and kept with its corners, because a level is thousands of triangles
 * and the debug mode draws it every frame.
 *
 * @param geometry The shape: its corners, and which three make each triangle (in order when none).
 * @returns Its edges; none for a shape with no corners kept.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const meshEdgesOf = (geometry: Pick<TGeometry, 'positions' | 'indices'>): Float32Array => {
    const { positions, indices } = geometry;
    if (positions === null) return new Float32Array(0);
    const kept = edgesOfShape.get(positions);
    if (kept !== undefined) return kept;
    const corners = Math.floor(positions.length / 3);
    // One number for each corner, the same for corners at the same point.
    const welded = new Uint32Array(corners);
    const byPlace = new Map<string, number>();
    for (let i = 0; i < corners; i++) {
        const place = `${Math.round(positions[i * 3]! / WELD)},${Math.round(positions[i * 3 + 1]! / WELD)},${Math.round(positions[i * 3 + 2]! / WELD)}`;
        let id = byPlace.get(place);
        if (id === undefined) {
            id = i;
            byPlace.set(place, id);
        }
        welded[i] = id;
    }
    const corner = (n: number): number => welded[indices === null ? n : indices[n]!]!;
    const triangles = Math.floor((indices === null ? corners : indices.length) / 3);
    const seen = new Set<number>();
    const out: number[] = [];
    const edge = (a: number, b: number): void => {
        if (a === b) return;
        const key = a < b ? a * corners + b : b * corners + a;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(positions[a * 3]!, positions[a * 3 + 1]!, positions[a * 3 + 2]!, positions[b * 3]!, positions[b * 3 + 1]!, positions[b * 3 + 2]!);
    };
    for (let t = 0; t < triangles; t++) {
        const a = corner(t * 3);
        const b = corner(t * 3 + 1);
        const c = corner(t * 3 + 2);
        edge(a, b);
        edge(b, c);
        edge(c, a);
    }
    const edges = new Float32Array(out);
    edgesOfShape.set(positions, edges);
    return edges;
};
