import { ownerOfDrawable } from '../box/drawable_owner';
import { writeUvTransform } from '../materials/material_uv_transform';
import * as mat from '../math/mat4';
import { computeModelMatrix, fillCameraSpace, newCameraSpace } from '../render/shared/compute_mvp_3d';
import { cullOf } from '../render/shared/cull_of';
import { snapGridOf, UPRIGHT } from '../render/shared/fill_mesh_uniforms';
import { isTransparentMesh } from '../render/shared/is_transparent_mesh';
import { meshInView } from '../render/shared/mesh_in_view';
import { textureWrapOf } from '../render/shared/texture_wrap';
import type { TBox } from '../box';
import type { TMesh } from '../gameobjects/mesh/types/t_mesh';
import type { TDrawMesh, TDrawView3d } from '../render/interface';
import type { TTextureWrap } from '../materials/types/t_material';

/**
 * The models of one pass, as the renderer is handed them, and the size it is drawn at, in the game's
 * own pixels.
 *
 * @internal
 */
export type TDrawnModels = {
    drawables: ReadonlyArray<{ readonly type: string }>;
    viewIndex: readonly number[];
    views3d: readonly TDrawView3d[];
    width: number;
    height: number;
    /** Whether the drawable at an index is seen at the point, through the masks it is in. */
    seen: (index: number) => boolean;
};

/**
 * A model under a point: which, where in the pass, how deep, and the part of its picture there.
 *
 * @internal
 */
export type TDrawnMeshHit = {
    mesh: TMesh;
    /** Its place in the pass's drawables. */
    index: number;
    /** Which instance, or `-1` for a model drawn once. */
    instance: number;
    /** The first of the triangle's three in the shape's `indices`. */
    triangle: number;
    /** As the card compares it: 0 at the near plane, 1 at the far one. */
    depth: number;
    /** From the camera, in the world's units; 0 for one with no perspective, which is nowhere near or far. */
    distance: number;
    /** Before the picture repeats, clamps or mirrors past its edges. `null` for a shape with none. */
    uv: { x: number; y: number } | null;
};

const spaceNow = newCameraSpace();
const modelScratch = mat.create();
const uprightScratch = mat.create();
const instanceScratch = mat.create();
const placedScratch = mat.create();
const seenScratch = mat.create();
const uvScratch = new Float32Array(6);

/** What a corner is on the screen, less the point asked for: `x` and `y` are 0 where the point is on it. */
const CORNERS = 3;
const across = new Float64Array(CORNERS);
const down = new Float64Array(CORNERS);
const deep = new Float64Array(CORNERS);
const away = new Float64Array(CORNERS);
/** How much of each corner the point is, once a triangle is met. */
const part = new Float64Array(CORNERS);

/** Half the grid the corners of the model asked about are put on (`vertexSnap`); 0 for none. */
let snapX = 0;
let snapY = 0;

/** The camera a view skips models by when it is not its own (`cullingCamera`), and whether it has one. */
const judgeNow = newCameraSpace();
let judged = false;

/** The view a model is seen in, for what is asked of it next: its camera and its style. */
const lookThrough = (models: TDrawnModels, view: number): void => {
    fillCameraSpace(spaceNow, models.views3d[view]?.camera ?? null, models.width, models.height);
    spaceNow.style = models.views3d[view]?.style ?? null;
    const other = models.views3d[view]?.cullingCamera ?? null;
    judged = other !== null;
    if (other !== null) fillCameraSpace(judgeNow, other, models.width, models.height);
};

/** The grid of a model's material, or of its view's style, as its shader has it (`snapToGrid`). */
const snapFor = (mesh: TMesh): void => {
    const [columns, rows] = snapGridOf(mesh.material.vertexSnap ?? spaceNow.style?.vertexSnap, spaceNow);
    snapX = rows > 0 ? columns / 2 : 0;
    snapY = rows > 0 ? rows / 2 : 0;
};

/**
 * Where a point of the screen is on a triangle's plane, as parts of its three corners in `part`, or
 * `false` where the plane is edge on or behind the camera there. Held true to the perspective, as the
 * card lays a picture. `true` says nothing of whether the point is inside.
 */
const onPlane = (m: mat.Mat4, positions: ArrayLike<number>, indices: ArrayLike<number>, triangle: number, nx: number, ny: number): boolean => {
    for (let k = 0; k < CORNERS; k++) {
        const i = indices[triangle + k]! * 3;
        const x = positions[i]!;
        const y = positions[i + 1]!;
        const z = positions[i + 2]!;
        const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
        let cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        let cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        if (snapX > 0 && w > 0) {
            cx = (Math.floor((cx / w) * snapX + 0.5) / snapX) * w;
            cy = (Math.floor((cy / w) * snapY + 0.5) / snapY) * w;
        }
        across[k] = cx - nx * w;
        down[k] = cy - ny * w;
        deep[k] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
        away[k] = w;
    }
    const a = across[1]! * down[2]! - across[2]! * down[1]!;
    const b = across[2]! * down[0]! - across[0]! * down[2]!;
    const c = across[0]! * down[1]! - across[1]! * down[0]!;
    const area = a + b + c;
    if (area === 0 || !Number.isFinite(area)) return false;
    part[0] = a / area;
    part[1] = b / area;
    part[2] = c / area;
    facing = area > 0;
    return part[0]! * away[0]! + part[1]! * away[1]! + part[2]! * away[2]! > 0;
};
/** Whether the triangle `onPlane` last placed shows its front. */
let facing = true;

/** Whether the point is out of the box a shape fits in, as it is seen: every corner to one side of it. */
const outOfBox = (m: mat.Mat4, bounds: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, nx: number, ny: number): boolean => {
    let left = 0;
    let right = 0;
    let above = 0;
    let below = 0;
    for (let k = 0; k < 8; k++) {
        const x = (k & 1) === 0 ? bounds.min.x : bounds.max.x;
        const y = (k & 2) === 0 ? bounds.min.y : bounds.max.y;
        const z = (k & 4) === 0 ? bounds.min.z : bounds.max.z;
        const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
        const dx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]! - nx * w;
        const dy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]! - ny * w;
        if (dx < 0) left++;
        if (dx > 0) right++;
        if (dy < 0) below++;
        if (dy > 0) above++;
    }
    return left === 8 || right === 8 || above === 8 || below === 8;
};

/** The model's placement in the view's world, as the renderer has it (`fillMeshUniforms`). */
const modelOf = (mesh: TMesh): mat.Mat4 => {
    const model = (mesh as TDrawMesh).worldMatrix ?? computeModelMatrix(mesh.transform, modelScratch);
    return spaceNow.flat ? mat.scale(model, UPRIGHT, uprightScratch) : model;
};

/** One instance's placement from its twenty numbers: three rows, the move last in each. */
const instanceMatrix = (data: Float32Array, at: number): mat.Mat4 => {
    const from = at * 20;
    for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 4; column++) instanceScratch[column * 4 + row] = data[from + row * 4 + column]!;
    }
    instanceScratch[3] = 0;
    instanceScratch[7] = 0;
    instanceScratch[11] = 0;
    instanceScratch[15] = 1;
    return instanceScratch;
};

/**
 * The point's part of the picture, through what the material moves it by. An `affine` material's is
 * stretched straight across the screen, as its shader draws it (`affineUvOf`).
 */
const uvAt = (mesh: TMesh, triangle: number): { x: number; y: number } | null => {
    const uvs = mesh.geometry!.uvs ?? null;
    if (uvs === null) return null;
    const indices = mesh.geometry!.indices!;
    const affine = mesh.material.affine ?? spaceNow.style?.affine ?? false;
    let x = 0;
    let y = 0;
    let whole = 0;
    for (let k = 0; k < CORNERS; k++) {
        const i = indices[triangle + k]! * 2;
        const much = affine ? part[k]! * away[k]! : part[k]!;
        x += uvs[i]! * much;
        y += uvs[i + 1]! * much;
        whole += much;
    }
    if (affine) {
        x /= whole;
        y /= whole;
    }
    const moved = mesh.material.uvTransform;
    if (moved === undefined) return { x, y };
    writeUvTransform(uvScratch, 0, 4, moved);
    return {
        x: uvScratch[0]! * x + uvScratch[2]! * y + uvScratch[4]!,
        y: uvScratch[1]! * x + uvScratch[3]! * y + uvScratch[5]!,
    };
};

/**
 * Every model of a pass under a point, the nearest first, each once, where it is nearest: measured on
 * the frame as it is drawn (its cameras, a model that stands upright in a flat world, the sides its
 * material throws away), so what is met is what is seen.
 *
 * A model that bends around its bones is met as its file has it, before they move it, and one whose
 * shader moves its corners, where they were.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const meetDrawnMeshes = (models: TDrawnModels, x: number, y: number): TDrawnMeshHit[] => {
    const hits: TDrawnMeshHit[] = [];
    const nx = (x / models.width) * 2 - 1;
    const ny = 1 - (y / models.height) * 2;
    let viewNow = -1;
    for (let index = 0; index < models.drawables.length; index++) {
        const mesh = models.drawables[index] as unknown as TMesh;
        if (mesh.type !== 'mesh') continue;
        const geometry = mesh.geometry;
        const view = models.viewIndex[index] ?? -1;
        // A shape let go of keeps its corners here and is not drawn any more.
        if (mesh.destroyed || view < 0 || geometry === null || geometry.indexCount === 0 || geometry.positions === null || geometry.indices === null || !models.seen(index)) continue;
        if (view !== viewNow) {
            lookThrough(models, view);
            viewNow = view;
        }
        // Skipped by the view's other camera: it is in front of this one, and not drawn.
        if (judged && !meshInView(mesh as TDrawMesh, judgeNow.viewProjection, spaceNow)) continue;
        const model = modelOf(mesh);
        snapFor(mesh);
        const run = mesh.instances ?? null;
        const count = run === null ? 1 : run.count;
        for (let each = 0; each < count; each++) {
            const placed = run === null ? model : mat.multiply(model, instanceMatrix(run.data, each), placedScratch);
            const m = mat.multiply(spaceNow.viewProjection, placed, seenScratch);
            // A corner put on a grid may be out of the box by half a cell.
            if (geometry.bounds !== null && snapX === 0 && outOfBox(m, geometry.bounds, nx, ny)) continue;
            const hit = nearestOf(m, mesh, nx, ny);
            if (hit === null) continue;
            onPlane(m, geometry.positions, geometry.indices, hit.triangle, nx, ny);
            const perspective = models.views3d[view]?.camera?.projection === 'perspective';
            hits.push({
                mesh, index, instance: run === null ? -1 : each, triangle: hit.triangle, depth: hit.depth,
                distance: perspective ? distanceOf(placed, geometry.positions, geometry.indices, hit.triangle) : 0,
                uv: uvAt(mesh, hit.triangle),
            });
        }
    }
    return hits.sort((a, b) => a.depth - b.depth || overAtOneDepth(a, b));
};

/**
 * Which of two at one depth is seen: the solid one drawn first, since the card keeps what it has unless
 * the next is nearer, and over a see-through one, which leaves no depth, the one drawn after it.
 */
const overAtOneDepth = (a: TDrawnMeshHit, b: TDrawnMeshHit): number => {
    // The instances of one model are drawn in their order too.
    if (a.index === b.index) return isTransparentMesh(a.mesh as TDrawMesh) ? b.instance - a.instance : a.instance - b.instance;
    const first = a.index < b.index ? a : b;
    return (first === a) === isTransparentMesh(first.mesh as TDrawMesh) ? 1 : -1;
};

/** How many depths the card tells apart, near to far: 24 bits of them. */
const DEPTH_STEPS = 2 ** 24 - 1;

/** The nearest triangle of a model under the point, of those its material shows. */
const nearestOf = (m: mat.Mat4, mesh: TMesh, nx: number, ny: number): { triangle: number; depth: number } | null => {
    const positions = mesh.geometry!.positions!;
    const indices = mesh.geometry!.indices!;
    const cull = cullOf(mesh as TDrawMesh);
    const glass = isTransparentMesh(mesh as TDrawMesh);
    let triangle = -1;
    let depth = Infinity;
    for (let t = 0; t + 2 < indices.length; t += 3) {
        if (!onPlane(m, positions, indices, t, nx, ny)) continue;
        if ((cull === 'back' && !facing) || (cull === 'front' && facing)) continue;
        if (part[0]! < 0 || part[1]! < 0 || part[2]! < 0) continue;
        const w = part[0]! * away[0]! + part[1]! * away[1]! + part[2]! * away[2]!;
        // As finely as the card keeps it, so two in one plane come out at one depth here too.
        const z = Math.round(((part[0]! * deep[0]! + part[1]! * deep[1]! + part[2]! * deep[2]!) / w) * DEPTH_STEPS) / DEPTH_STEPS;
        // Nearer than the near plane or past the far one is not drawn.
        if (z < 0 || z > 1 || (glass ? z > depth : z >= depth)) continue;
        triangle = t;
        depth = z;
    }
    return triangle === -1 ? null : { triangle, depth };
};

/** How far from the camera the point `part` holds is. */
const distanceOf = (placed: mat.Mat4, positions: ArrayLike<number>, indices: ArrayLike<number>, triangle: number): number => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < CORNERS; k++) {
        const i = indices[triangle + k]! * 3;
        x += positions[i]! * part[k]!;
        y += positions[i + 1]! * part[k]!;
        z += positions[i + 2]! * part[k]!;
    }
    return Math.hypot(
        placed[0]! * x + placed[4]! * y + placed[8]! * z + placed[12]! - spaceNow.x,
        placed[1]! * x + placed[5]! * y + placed[9]! * z + placed[13]! - spaceNow.y,
        placed[2]! * x + placed[6]! * y + placed[10]! * z + placed[14]! - spaceNow.z,
    );
};

/**
 * Where a point is on the plane of a triangle met before, as if the picture went on past the model:
 * what a slider held goes by once the pointer is off its screen. `null` when the model is not drawn
 * now, or its plane is not under the point.
 *
 * @internal
 */
export const onMetPlane = (models: TDrawnModels, met: Pick<TDrawnMeshHit, 'mesh' | 'instance' | 'triangle'>, x: number, y: number): { x: number; y: number } | null => {
    const index = models.drawables.indexOf(met.mesh as never);
    const { mesh } = met;
    const geometry = mesh.geometry;
    if (index === -1 || mesh.destroyed || geometry === null || geometry.positions === null || geometry.indices === null || met.triangle + 2 >= geometry.indices.length) return null;
    const run = mesh.instances ?? null;
    if (met.instance >= 0 && (run === null || met.instance >= run.count)) return null;
    lookThrough(models, models.viewIndex[index] ?? -1);
    const model = modelOf(mesh);
    snapFor(mesh);
    const placed = met.instance < 0 || run === null ? model : mat.multiply(model, instanceMatrix(run.data, met.instance), placedScratch);
    const m = mat.multiply(spaceNow.viewProjection, placed, seenScratch);
    if (!onPlane(m, geometry.positions, geometry.indices, met.triangle, (x / models.width) * 2 - 1, 1 - (y / models.height) * 2)) return null;
    return uvAt(mesh, met.triangle);
};

/** Which time round a picture that repeats a coordinate is in: 0 is the first. */
const tileOf = (at: number, wrap: TTextureWrap): number => (wrap === 'clamp' || (at >= 0 && at <= 1) ? 0 : Math.floor(at));

const inTile = (at: number, tile: number, wrap: TTextureWrap): number => (wrap === 'mirror' && (tile & 1) !== 0 ? 1 - (at - tile) : at - tile);

/**
 * The point of a model's picture a coordinate of its surface shows, from 0 to 1, with how its material
 * goes on past the edges, and which time round it is. Given the time round it was met in, the point as
 * if that one went on: past 0 and 1 off its edges.
 *
 * @internal
 */
export const pictureAt = (mesh: TMesh, uv: { x: number; y: number }, held?: { x: number; y: number }): { at: { x: number; y: number }; tile: { x: number; y: number } } => {
    const wrap = textureWrapOf(mesh.material);
    const tile = held ?? { x: tileOf(uv.x, wrap.u), y: tileOf(uv.y, wrap.v) };
    const at = { x: inTile(uv.x, tile.x, wrap.u), y: inTile(uv.y, tile.y, wrap.v) };
    if (held === undefined) {
        // A clamped picture shows its edge all the way out.
        at.x = Math.min(1, Math.max(0, at.x));
        at.y = Math.min(1, Math.max(0, at.y));
    }
    return { at, tile };
};

/**
 * Whether a model carries a tag: itself, its box or any above it.
 *
 * @internal
 */
export const meshCarries = (mesh: TMesh, tag: string): boolean => {
    if ((mesh as { tags?: string[] }).tags?.includes(tag) === true) return true;
    for (let box: TBox | null = ownerOfDrawable(mesh)?.box ?? null; box !== null; box = box.parent) {
        if (box.tags.includes(tag)) return true;
    }
    return false;
};
