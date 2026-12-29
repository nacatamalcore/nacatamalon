import * as mat from '../../math/mat4';
import type { Mat4 } from '../../math/mat4';
import { computeModelMatrix, normalMatrixOf } from './compute_mvp_3d';
import type { TCameraSpace } from './compute_mvp_3d';
import { pickMeshLights } from './pick_mesh_lights';
import { meshBoundsOf } from './mesh_instances';
import type { TDrawMesh } from '../interface/draw/t_draw_mesh';
import type { TDrawLight } from '../interface/draw/t_draw_light';

/**
 * How many numbers one model's block holds. Sixteen apiece for three matrices, four apiece after.
 */
export const MESH_UNIFORM_FLOATS = 64;

/**
 * Where the matrices are worked out before they are copied into their places.
 *
 * Kept here rather than made per call, which is per model per frame: what this function produces is
 * copied into the caller's own buffer and never handed out, so one of each is enough however many
 * models a frame draws.
 */
const modelScratch = mat.create();
const mvpScratch = mat.create();
const normalScratch = mat.create();
const uprightScratch = mat.create();
/** A model's own `y` turned over: what stands it upright in a world whose `y` goes down. */
export const UPRIGHT = { x: 1, y: -1, z: 1 };

/** No snapping, which is nearly every model: one for them all, never written. */
const NO_GRID: readonly [columns: number, rows: number] = [0, 0];

/**
 * The grid a `vertexSnap` material puts its corners on in a view, as columns and rows; zero rows is
 * no snapping. `true` is the game's own pixels; a number is that many rows, with the columns
 * following the view's shape so the cells stay square.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const snapGridOf = (vertexSnap: boolean | number | undefined, space: TCameraSpace): readonly [columns: number, rows: number] => {
    const rows = vertexSnap === true
        ? space.height
        : typeof vertexSnap === 'number' && vertexSnap > 0 ? vertexSnap : 0;
    return rows === 0 ? NO_GRID : [rows * (space.width / space.height), rows];
};

/**
 * Writes everything a backend needs about one model: where it ends up on screen, where it is in the
 * world, which way its surfaces face, and what its surface is like.
 *
 * **The lights are deliberately not here.** They are the same for every model in the frame, so they
 * live in their own block written once. What is here is which of them light this one: the eight of
 * `lights` that reach it most (`pickMeshLights`), as their places in that block.
 *
 * Three matrices and not one, because each answers a different question. The combined one puts the
 * corner on screen. The world one is needed as well, because a lamp shines from a place and the
 * shading has to know where the corner really is, not just where it ended up in the picture. And
 * the turning one is kept apart because a direction must never be squashed by the projection: run
 * through the combined matrix, every surface would face the wrong way the moment the camera moved.
 *
 * Written once here and read by both backends, so the two cannot drift.
 *
 * @param out - The run of blocks, as this left it or all zeros: part of what a block holds is read
 * before it is written over, and kept where it is still right.
 * @param way - The view's projection over its view over where the model is, when whoever judged
 * whether it is on the screen has it already (`wayJustJudged`). Worked out here without it.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const fillMeshUniforms = (out: Float32Array, at: number, mesh: TDrawMesh, space: TCameraSpace, lights: readonly TDrawLight[] = [], way: Mat4 | null = null): void => {
    // Its own placement, worked out here only when nothing above it did: a model inside a box that
    // moved already had this done while the tree was walked.
    let model = mesh.worldMatrix ?? computeModelMatrix(mesh.transform, modelScratch);
    // Seen through the 2D camera, the world is the 2D one, `y` down, and a model built `y` up would
    // stand on its head: turned upright in its own frame first. Two mirrorings (this one and the
    // screen's) make none, so its faces still face the way they were built and none is culled.
    if (space.flat) model = mat.scale(model, UPRIGHT, uprightScratch);

    const onScreen = way ?? mat.multiply(space.viewProjection, model, mvpScratch);
    // How it was turned and sized is still in its place from the last time it was written, and beside
    // it which way its surfaces faced: the same nine numbers, and those are its facings too, whichever
    // model they were. A place never written is all zeros, which is what the facings of zeros are.
    const turned = !(out[at + 16] === model[0] && out[at + 17] === model[1] && out[at + 18] === model[2]
        && out[at + 20] === model[4] && out[at + 21] === model[5] && out[at + 22] === model[6]
        && out[at + 24] === model[8] && out[at + 25] === model[9] && out[at + 26] === model[10]);
    for (let i = 0; i < 16; i++) {
        out[at + i] = onScreen[i]!;
        out[at + 16 + i] = model[i]!;
    }
    // How its facings turn, taken from where it ended up: a model inside something that turned has
    // to have its surfaces turn with it, and one stretched unevenly to have them lean the other way.
    // The last number of each column is written over below, turned or not.
    if (turned) out.set(normalMatrixOf(model, normalScratch), at + 32);
    refillMeshLights(out, at, mesh, space, lights, model);
    refillMeshSurface(out, at, mesh, space);
};

/**
 * The part of a model's block that says which lights reach it.
 *
 * @param placed - Where it is, as the view sees it, when it has just been worked out.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const refillMeshLights = (out: Float32Array, at: number, mesh: TDrawMesh, space: TCameraSpace, lights: readonly TDrawLight[], placed: Mat4 | null = null): void => {
    let model = placed;
    if (model === null) {
        model = mesh.worldMatrix ?? computeModelMatrix(mesh.transform, modelScratch);
        if (space.flat) model = mat.scale(model, UPRIGHT, uprightScratch);
    }
    // Two of the three free numbers of the facings' fourth column carry which of the scene's lights
    // reach this model: eight places in its block, four to a number.
    const [first, second] = pickMeshLights(lights, model, meshBoundsOf(mesh));
    out[at + 44] = first;
    out[at + 45] = second;
};

/**
 * The places in a block that `refillMeshSurface` writes.
 *
 * @internal
 */
export const SURFACE_PLACES = [35, 39, 43, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63] as const;

/**
 * The part of a model's block that comes from its material and from where it is looked at.
 *
 * It writes every number of `SURFACE_PLACES` and no other: whoever looks for a change in a model that
 * keeps still looks at those.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const refillMeshSurface = (out: Float32Array, at: number, mesh: TDrawMesh, space: TCameraSpace): void => {
    const surface = mesh.material;
    // The fourth number of each of its first three columns is free too, since a direction is turned
    // with w = 0 and only x, y and z of the answer are read. The first carries how much of its
    // occlusion is applied, zero for a model with none, and the second whether that occlusion is laid
    // out by the second picture coordinate, which a material reads; the built-in drawing has a
    // pipeline of its own for it. That second one also carries, plus two, whether the material works
    // its light out at every pixel (`perPixel`): both are yes-or-no, only a material reads either,
    // and no number was left for a flag of its own. 0 neither, 1 the coordinate, 2 the light, 3 both.
    const occlusion = surface.occlusion;
    // What it says, or what the view's style says for a material that does not.
    const style = space.style;
    const perPixel = surface.perPixel ?? style?.perPixel ?? false;
    const affine = surface.affine ?? style?.affine ?? false;
    const vertexSnap = surface.vertexSnap ?? style?.vertexSnap;
    // Kept from 0 to 1 here too, for one changed after the material was made; one that is not a
    // number is all of it, as a file's is, rather than a value the card does as it likes with.
    const strength = occlusion?.strength ?? 1;
    out[at + 35] = occlusion === null || occlusion === undefined ? 0 : Number.isFinite(strength) ? Math.min(Math.max(strength, 0), 1) : 1;
    out[at + 39] = (occlusion?.uv === 'uv2' ? 1 : 0) + (perPixel ? 2 : 0);
    // And the third whether it adds its colour, which the fog needs: one that adds fades into the fog
    // by adding less, since adding the fog's colour would brighten it.
    out[at + 43] = surface.blend === 'additive' ? 1 : 0;
    // Its fourth column is never read as a matrix (every shader turns a direction with it, w = 0),
    // so its last number carries whether the picture is stretched straight across the screen, the
    // PlayStation's swimming textures: one for `affine`, zero for held true to the surface.
    out[at + 47] = affine ? 1 : 0;
    // And the last one carries the alpha below which a pixel is cut out: zero cuts nothing, since
    // no alpha is below it.
    out[at + 46] = surface.alphaCutoff ?? 0;

    out[at + 48] = surface.tint.r;
    out[at + 49] = surface.tint.g;
    out[at + 50] = surface.tint.b;
    out[at + 51] = surface.alpha * surface.tint.a;

    // The two spare fourth numbers carry the grid a `vertexSnap` material puts its corners on, its
    // columns in one and its rows in the other; zero is no snapping. They ride here rather than in a
    // block of their own because they were free, and the layout stays the same.
    const [columns, rows] = snapGridOf(vertexSnap, space);
    const snap = rows > 0;

    // A glow picture that is not on the card yet, or never will be, reads as white there: the glow
    // would cover the whole model rather than its windows. No glow is wrong in a smaller place.
    const glow = surface.emissiveTexture;
    const dark = glow !== null && glow !== undefined && (glow.status !== 'ready' || glow.gpu === null);
    out[at + 52] = dark ? 0 : surface.emissive.r;
    out[at + 53] = dark ? 0 : surface.emissive.g;
    out[at + 54] = dark ? 0 : surface.emissive.b;
    out[at + 55] = snap ? columns : 0;

    // Where it is looked at from, which the shine needs: a highlight is where the light bounces
    // straight into the eye, so it moves when the viewer does.
    out[at + 56] = space.x;
    out[at + 57] = space.y;
    out[at + 58] = space.z;
    out[at + 59] = snap ? rows : 0;

    out[at + 60] = surface.specular.r;
    out[at + 61] = surface.specular.g;
    out[at + 62] = surface.specular.b;
    out[at + 63] = surface.shininess;
};
