import type { TDrawable } from '../../../gameobjects/types';
import type { TTransform3d } from '../../../gameobjects/types/t_transform_3d';
import type { TGeometry } from '../../../geometry';
import type { TMaskLevel } from '../../../mask/mask_walk';
import type { TDrawMaterial, TDrawMesh, TDrawSprite } from '../../../render/interface';
import type { TCullMode, TTextureWrap } from '../../../materials/types/t_material';
import * as mat from '../../../math/mat4';
import { hasSolidCorners } from '../../../geometry/solid_corners';
import { isSolidTexture } from '../../../loaders/texture/solid_texture';
import { computeModelMatrix } from '../../../render/shared/compute_mvp_3d';
import { cullOf } from '../../../render/shared/cull_of';

/** Fewer changes of shape or picture saved than this are not worth a look. */
const FEWEST_CHANGES = 8;
/** How many models there may be for each change saved: working the turns out costs by the model. */
const MODELS_A_CHANGE = 4;
/** How far a model may go before the turns are worked out again, over its size. */
const LEEWAY = 0.35;
/** How many frames a stretch that was not worth it is left alone. */
const LEFT_ALONE = 60;
/** How many models one is measured against, on average, before the stretch is left as it is. */
const MOST_LOOKS = 32;
/** And how many looks are never too many: nothing to a frame. */
const FREE_LOOKS = 20000;
/** How many cells of the grid a model may be in before it is looked at from everywhere instead. */
const MOST_CELLS = 27;
/** How far from a quarter turn still counts as one: rounding alone. */
const SQUARE = 1e-5;
/** How wide a cell is, over half the usual size: a model is in few cells, and a cell holds few. */
const CELL = 5;
/** The furthest cell there is: past it a model is looked at from everywhere, before cells stop being told apart. */
const LAST_CELL = 2 ** 31;
/** How many models too big for the grid there may be before the stretch is left as it is. */
const MOST_BIG = 64;
/** How many turns of all the groups there may be for each model before the stretch is left as it is. */
const MOST_PLACES = 4;
/** How near two are taken for touching, over their size: a decal just over a floor, and rounding. */
const NEAR = 0.01;
/** How far into one another two set side by side may be by rounding alone, over `NEAR`. */
const ROUNDING = 1e-2;

/** What the models of a group are drawn with, one group for each different one. */
type TGroup = {
    id: number;
    material: TDrawMaterial;
    cull: TCullMode;
};

/** A shape as a frame finds it: whether its models may be grouped, its box, and its groups. */
type TShape = {
    seen: number;
    solid: boolean;
    groups: TGroup[];
};

/** Kept between frames, by shape. Its groups are of the stretch being looked at, by `seen`. */
const shapes = new WeakMap<TGeometry, TShape>();
let stretch = 0;

type TWrap = TTextureWrap | { readonly u: TTextureWrap; readonly v: TTextureWrap } | undefined;

const sameWrap = (a: TWrap, b: TWrap): boolean => {
    if (a === b) return true;
    const one = a ?? 'repeat';
    const other = b ?? 'repeat';
    return (typeof one === 'string' ? one : one.u) === (typeof other === 'string' ? other : other.u)
        && (typeof one === 'string' ? one : one.v) === (typeof other === 'string' ? other : other.v);
};

/** Whether two materials are the same to the card but for their numbers, which each model brings. */
const drawnAlike = (a: TDrawMaterial, b: TDrawMaterial): boolean => {
    if (a === b) return true;
    const shut = a.occlusion ?? null;
    const other = b.occlusion ?? null;
    return a.texture === b.texture && (a.emissiveTexture ?? null) === (b.emissiveTexture ?? null)
        && a.smooth === b.smooth && a.perPixel === b.perPixel && sameWrap(a.wrap, b.wrap)
        && (shut === other || (shut !== null && other !== null && shut.texture === other.texture && shut.uv === other.uv && sameWrap(shut.wrap, other.wrap)));
};

/**
 * Whether a model hides all that is behind it and stays inside its shape's box, so which of two is
 * drawn first shows only where they are at one depth. A picture, a corner or a shader that may be
 * see-through blends with what is there already, and one that bends or is drawn as many is elsewhere.
 */
const hidesAll = (mesh: TDrawMesh, shape: TShape): boolean => {
    const { material } = mesh;
    return shape.solid && mesh.skeleton === null && (mesh.instances ?? null) === null
        && material.fragment === null && material.vertex === null && material.fragmentGlsl === null && material.vertexGlsl === null
        && material.blend !== 'additive' && material.transparent !== true && material.alpha * material.tint.a >= 1
        && (material.texture === null || isSolidTexture(material.texture));
};

/** The shape's record, fresh for the stretch being looked at. */
const shapeOf = (geometry: TGeometry): TShape => {
    let shape = shapes.get(geometry);
    if (shape === undefined) {
        shape = { seen: -1, solid: false, groups: [] };
        shapes.set(geometry, shape);
    }
    if (shape.seen !== stretch) {
        shape.seen = stretch;
        shape.solid = geometry.bounds !== null && hasSolidCorners(geometry);
        shape.groups.length = 0;
    }
    return shape;
};

/**
 * Whether the faces a shape has on the sides of its box look out of it: then two of them set side by
 * side touch where one of the two faces is always away from the camera, and not drawn.
 */
const looksOut = (geometry: TGeometry): boolean => {
    const { positions, indices, bounds } = geometry;
    if (positions === null || indices === null || bounds === null) {
        return false;
    }
    let known = outward.get(positions);
    if (known !== undefined) {
        return known;
    }
    known = true;
    const low = [bounds.min.x, bounds.min.y, bounds.min.z];
    const high = [bounds.max.x, bounds.max.y, bounds.max.z];
    const reach = Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!) * NEAR;
    for (let t = 0; t + 2 < indices.length && known; t += 3) {
        const a = indices[t]! * 3;
        const b = indices[t + 1]! * 3;
        const c = indices[t + 2]! * 3;
        for (let axis = 0; axis < 3; axis++) {
            // A shape flat along an axis is never taken for thick there, so its sides are not asked about.
            if (high[axis]! - low[axis]! <= reach) continue;
            const p = positions[a + axis]!;
            const q = positions[b + axis]!;
            const r = positions[c + axis]!;
            const up = high[axis]! - Math.min(p, q, r) <= reach;
            const down = Math.max(p, q, r) - low[axis]! <= reach;
            if (!up && !down) continue;
            const u = (axis + 1) % 3;
            const v = (axis + 2) % 3;
            const facing = (positions[b + u]! - positions[a + u]!) * (positions[c + v]! - positions[a + v]!)
                - (positions[b + v]! - positions[a + v]!) * (positions[c + u]! - positions[a + u]!);
            if (up ? facing < 0 : facing > 0) known = false;
        }
    }
    outward.set(positions, known);
    return known;
};
const outward = new WeakMap<object, boolean>();

/** What is worked with, kept between frames: a number or a few for each model of the stretch. */
let room = 0;
let groupOf = new Uint32Array(0);
let levelOf = new Uint32Array(0);
/** Its middle and half its size along each axis, in the world. */
let boxes = new Float64Array(0);
/** The longest of those halves. */
let sizes = new Float64Array(0);
/** Whether it may be set against a neighbour: see `looksOut`. */
let neat = new Uint8Array(0);
/** How many models each turn has of each group, and then where the next of them goes. */
let tally = new Uint32Array(0);
/** The grid: the last link of each cell, and the links, each a model and the one before it there. */
let cells = new Int32Array(0);
let links = new Int32Array(0);
/** The last model each was measured against, so one met in two cells is measured once. */
let met = new Int32Array(0);
/** Whether it was set against a neighbour, and so may not move at all without another look. */
let held = new Uint8Array(0);
/** A shape of each group, which are all its models' shape. */
const shapeOfGroup: TGeometry[] = [];

/**
 * The turns worked out for a stretch, kept while they are right: as long as the groups come in the
 * same order and no model has gone out of the box it was given room in. By place in the frame and by
 * value, so it holds no model and nobody has to tell it that one is gone.
 */
type TPlan = {
    count: number;
    groups: number;
    group: Uint32Array;
    box: Float64Array;
    size: Float64Array;
    held: Uint8Array;
    /** Whether it was seen to move while held: it is not set against a neighbour again. */
    restless: Uint8Array;
    order: Uint32Array;
    /** The groups whose shape has to go on looking out. */
    outward: number[];
    /** How many more frames it is not looked at. */
    alone: number;
};
const plans: TPlan[] = [];
let planned = 0;

/**
 * Starts a frame: the first stretch is measured against the first of the last one.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const startGroups = (): void => {
    plans.length = Math.min(plans.length, planned);
    planned = 0;
};

const big: number[] = [];
const moved: TDrawable[] = [];
const movedCameras: number[] = [];
const modelScratch = mat.create();

const makeRoom = (count: number): void => {
    if (count <= room) return;
    room = Math.max(256, room);
    while (room < count) room *= 2;
    groupOf = new Uint32Array(room);
    levelOf = new Uint32Array(room);
    boxes = new Float64Array(room * 6);
    sizes = new Float64Array(room);
    neat = new Uint8Array(room);
    held = new Uint8Array(room);
    cells = new Int32Array(room * 4);
    links = new Int32Array(room * MOST_CELLS * 2);
    met = new Int32Array(room);
};

/** Whether a matrix turns by quarters alone: each of its axes along one of the world's. */
const squarely = (m: ArrayLike<number>): boolean => {
    for (let c = 0; c < 12; c += 4) {
        const a = Math.abs(m[c]!);
        const b = Math.abs(m[c + 1]!);
        const d = Math.abs(m[c + 2]!);
        const most = Math.max(a, b, d);
        if (a + b + d - most > most * SQUARE) return false;
    }
    return true;
};

/** Writes the box a model takes up in the world. False when it is nowhere that can be told. */
const placeBox = (mesh: TDrawMesh, at: number, flat: boolean): boolean => {
    const geometry = mesh.geometry as TGeometry;
    const { min, max } = geometry.bounds!;
    const x = (min.x + max.x) / 2;
    // Stood upright in a world whose `y` goes down: see `UPRIGHT`.
    const y = flat ? -(min.y + max.y) / 2 : (min.y + max.y) / 2;
    const z = (min.z + max.z) / 2;
    const w = (max.x - min.x) / 2;
    const h = (max.y - min.y) / 2;
    const d = (max.z - min.z) / 2;
    const t = mesh.transform as TTransform3d;
    const o = at * 6;
    const world = mesh.worldMatrix ?? ((t.pivot ?? null) === null ? null : computeModelMatrix(t, modelScratch));
    let kept = true;
    if (world !== null) {
        const m = world;
        for (let k = 0; k < 3; k++) {
            boxes[o + k] = m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]!;
            boxes[o + 3 + k] = Math.abs(m[k]!) * w + Math.abs(m[4 + k]!) * h + Math.abs(m[8 + k]!) * d;
        }
        // Turned inside out: the sides it shows are the others.
        kept = squarely(m) && m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!) > 0;
    } else {
        const sx = Math.abs(t.scaleX);
        const sy = Math.abs(t.scaleY);
        const sz = Math.abs(t.scaleZ);
        const plain = (t.quaternion ?? null) === null && t.rotation === 0 && t.rotationX === 0;
        // Turned about the upright alone, or not at all: how a level's pieces are set side by side.
        const cos = plain && t.rotationY !== 0 ? Math.cos(t.rotationY) : 1;
        const sin = plain && t.rotationY !== 0 ? Math.sin(t.rotationY) : 0;
        const square = Math.abs(sin * cos) < SQUARE;
        kept = plain && square && t.scaleX * t.scaleY * t.scaleZ > 0;
        if (plain) {
            const ox = x * t.scaleX;
            const oz = z * t.scaleZ;
            const ex = w * sx;
            const ez = d * sz;
            // Askew, as wide as it is at any turn, so one that goes round stays in its box.
            const round = square ? 0 : Math.sqrt(ex * ex + ez * ez);
            boxes[o] = t.x + cos * ox + sin * oz;
            boxes[o + 1] = t.y + y * t.scaleY;
            boxes[o + 2] = t.z - sin * ox + cos * oz;
            boxes[o + 3] = square ? Math.abs(cos) * ex + Math.abs(sin) * ez : round;
            boxes[o + 4] = h * sy;
            boxes[o + 5] = square ? Math.abs(sin) * ex + Math.abs(cos) * ez : round;
        } else {
            // Turned any other way: all it could reach by turning about its own middle point.
            const rx = (Math.abs(x) + w) * sx;
            const ry = (Math.abs(y) + h) * sy;
            const rz = (Math.abs(z) + d) * sz;
            const reach = Math.sqrt(rx * rx + ry * ry + rz * rz);
            boxes[o] = t.x;
            boxes[o + 1] = t.y;
            boxes[o + 2] = t.z;
            boxes[o + 3] = reach;
            boxes[o + 4] = reach;
            boxes[o + 5] = reach;
        }
    }
    neat[at] = kept && cullOf(mesh) === 'back' ? 1 : 0;
    const ex = boxes[o + 3]!;
    const ey = boxes[o + 4]!;
    const ez = boxes[o + 5]!;
    sizes[at] = ex > ey ? (ex > ez ? ex : ez) : ey > ez ? ey : ez;
    return Number.isFinite(boxes[o]! + boxes[o + 1]! + boxes[o + 2]! + ex + ey + ez);
};

/**
 * Whether two may be at one depth somewhere before the turns are worked out again, and so are drawn
 * in the order they are in. Near enough counts, and as far as each may go. Two set side by side do
 * not, as long as they stay: thick along the axis they meet on and facing out, the faces that meet
 * look at one another, and the camera sees only one.
 */
const mayMeet = (a: number, b: number): boolean => {
    const sizeA = sizes[a]!;
    const sizeB = sizes[b]!;
    const near = (sizeA > sizeB ? sizeA : sizeB) * NEAR;
    const apart = near + (sizeA + sizeB) * LEEWAY;
    const p = a * 6;
    const q = b * 6;
    let beside = false;
    for (let k = 0; k < 3; k++) {
        const ea = boxes[p + 3 + k]!;
        const eb = boxes[q + 3 + k]!;
        const gap = Math.abs(boxes[p + k]! - boxes[q + k]!) - ea - eb;
        if (gap > apart) return false;
        if (gap <= near && gap >= -near * ROUNDING && ea > sizeA * NEAR && eb > sizeB * NEAR) beside = true;
    }
    if (beside && neat[a] === 1 && neat[b] === 1 && looksOut(shapeOfGroup[groupOf[a]!]!) && looksOut(shapeOfGroup[groupOf[b]!]!)) {
        held[a] = 1;
        held[b] = 1;
        return false;
    }
    return true;
};

/** The turn of a model once one before it is looked at: only one that would put it later is measured. */
const turnAfter = (turn: number, at: number, other: number, own: number): number => {
    const after = groupOf[other] === own ? levelOf[other]! : levelOf[other]! + 1;
    return after > turn && mayMeet(at, other) ? after : turn;
};

/**
 * Gives each model of a stretch the turn it is drawn in: after every one before it that it may meet,
 * in the same turn as those of its own group, in a later one than the rest. Those of a turn meet no
 * one of another group in it, so they can be drawn in any order. False when it would cost too much.
 */
const giveTurns = (count: number): boolean => {
    // By the usual size, which neither a few huge ones pull up (a floor is in no cell) nor a few tiny
    // ones down: the middle of them by how many times one is another. One sized to nothing says nothing.
    let sized = 0;
    let logs = 0;
    for (let i = 0; i < count; i++) {
        if (sizes[i]! > 0) {
            sized++;
            logs += Math.log(sizes[i]!);
        }
    }
    const cell = Math.max(sized === 0 ? 1 : Math.exp(logs / sized) * CELL, 1e-6);
    let mask = 1024;
    while (mask < count * 2) mask *= 2;
    mask--;
    cells.fill(-1, 0, mask + 1);
    met.fill(-1, 0, count);
    held.fill(0, 0, count);
    big.length = 0;
    let used = 0;
    let looks = Math.max(count * MOST_LOOKS, FREE_LOOKS);
    for (let i = 0; i < count; i++) {
        const o = i * 6;
        const own = groupOf[i]!;
        let turn = 0;
        const reach = sizes[i]! * (NEAR + LEEWAY);
        const x0 = Math.floor((boxes[o]! - boxes[o + 3]! - reach) / cell);
        const x1 = Math.floor((boxes[o]! + boxes[o + 3]! + reach) / cell);
        const y0 = Math.floor((boxes[o + 1]! - boxes[o + 4]! - reach) / cell);
        const y1 = Math.floor((boxes[o + 1]! + boxes[o + 4]! + reach) / cell);
        const z0 = Math.floor((boxes[o + 2]! - boxes[o + 5]! - reach) / cell);
        const z1 = Math.floor((boxes[o + 2]! + boxes[o + 5]! + reach) / cell);
        const near = x0 > -LAST_CELL && x1 < LAST_CELL && y0 > -LAST_CELL && y1 < LAST_CELL && z0 > -LAST_CELL && z1 < LAST_CELL;
        if (!near || (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > MOST_CELLS) {
            if (big.length === MOST_BIG) return false;
            looks -= i;
            if (looks < 0) return false;
            for (let other = 0; other < i; other++) turn = turnAfter(turn, i, other, own);
            big.push(i);
        } else {
            looks -= big.length;
            for (let k = 0; k < big.length; k++) turn = turnAfter(turn, i, big[k]!, own);
            for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
                const at = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
                for (let link = cells[at]!; link !== -1; link = links[link + 1]!) {
                    const other = links[link]!;
                    if (met[other] === i) continue;
                    met[other] = i;
                    looks--;
                    if (other !== i) turn = turnAfter(turn, i, other, own);
                }
                if (looks < 0) return false;
                links[used] = i;
                links[used + 1] = cells[at]!;
                cells[at] = used;
                used += 2;
            }
        }
        levelOf[i] = turn;
    }
    return true;
};

/** Whether the turns of a plan are still right for the stretch being looked at. */
const stillRight = (plan: TPlan, count: number, groups: number): boolean => {
    if (plan.count !== count || plan.groups !== groups) {
        plan.restless.fill(0);
        return false;
    }
    const { group, box, size } = plan;
    let right = true;
    for (let i = 0; i < count; i++) {
        if (group[i] !== groupOf[i]) {
            // Others stand in these places now.
            plan.restless.fill(0);
            return false;
        }
        const o = i * 6;
        const still = plan.held[i] === 1;
        // Once one is out, only those held are looked at, to know all that moved.
        if (!right && !still) continue;
        const leeway = still ? 0 : size[i]! * LEEWAY;
        let out = still && neat[i] === 0;
        for (let k = 0; k < 3; k++) {
            out = out || Math.abs(boxes[o + k]! - box[o + k]!) + boxes[o + 3 + k]! - box[o + 3 + k]! > leeway;
        }
        if (out) {
            right = false;
            if (still) plan.restless[i] = 1;
        }
    }
    return right && plan.outward.every((id) => looksOut(shapeOfGroup[id]!));
};

/** Works the turns of a stretch out into a plan. False when it is not worth it, or costs too much. */
const makePlan = (plan: TPlan, count: number, groups: number, changes: number): boolean => {
    for (let i = 0; i < count && i < plan.restless.length; i++) if (plan.restless[i] === 1) neat[i] = 0;
    plan.count = -1;
    if (!giveTurns(count)) {
        return false;
    }
    // By turn, then by group, then as they were: each counted into its place, which keeps that order.
    let turns = 0;
    for (let i = 0; i < count; i++) if (levelOf[i]! > turns) turns = levelOf[i]!;
    const places = (turns + 1) * groups;
    if (places > MOST_PLACES * count) {
        return false;
    }
    if (tally.length <= places) tally = new Uint32Array(Math.max(1024, (places + 1) * 2));
    tally.fill(0, 0, places + 1);
    for (let i = 0; i < count; i++) tally[levelOf[i]! * groups + groupOf[i]! + 1]!++;
    let after = -1;
    for (let k = 1; k <= places; k++) {
        if (tally[k] !== 0) after++;
        tally[k]! += tally[k - 1]!;
    }
    if (!pays(changes - after, count)) {
        return false;
    }
    if (plan.group.length < count) {
        plan.group = new Uint32Array(room);
        plan.box = new Float64Array(room * 6);
        plan.size = new Float64Array(room);
        plan.held = new Uint8Array(room);
        plan.restless = new Uint8Array(room);
        plan.order = new Uint32Array(room);
    }
    plan.outward.length = 0;
    for (let i = 0; i < count; i++) {
        const own = groupOf[i]!;
        plan.order[tally[levelOf[i]! * groups + own]!++] = i;
        plan.group[i] = own;
        plan.size[i] = sizes[i]!;
        plan.held[i] = held[i]!;
        if (held[i] === 1 && !plan.outward.includes(own)) plan.outward.push(own);
    }
    for (let i = 0; i < count * 6; i++) plan.box[i] = boxes[i]!;
    plan.count = count;
    plan.groups = groups;
    return true;
};

/** Whether that many changes saved are worth working out the turns of that many models. */
const pays = (saved: number, count: number): boolean => saved >= FEWEST_CHANGES && saved * MODELS_A_CHANGE >= count;

/** Groups the models from `from`, as many as `count`, all of them hiding what is behind them. */
const groupStretch = (drawables: Array<TDrawable | TDrawSprite>, cameraIndex: number[], from: number, count: number, groups: number, changes: number, flat: boolean): void => {
    // In about as few runs as there are groups: together already.
    if (!pays(changes - (groups - 1), count)) {
        return;
    }
    const plan = plans[planned] ??= { count: -1, groups: 0, group: new Uint32Array(0), box: new Float64Array(0), size: new Float64Array(0), held: new Uint8Array(0), restless: new Uint8Array(0), order: new Uint32Array(0), outward: [], alone: 0 };
    planned++;
    if (plan.alone > 0) {
        plan.alone--;
        return;
    }
    for (let i = 0; i < count; i++) {
        if (!placeBox(drawables[from + i] as TDrawMesh, i, flat)) return;
    }
    if (!stillRight(plan, count, groups) && !makePlan(plan, count, groups, changes)) {
        plan.alone = LEFT_ALONE;
        return;
    }
    const { order } = plan;
    moved.length = count;
    movedCameras.length = count;
    for (let i = 0; i < count; i++) {
        moved[i] = drawables[from + order[i]!] as TDrawable;
        movedCameras[i] = cameraIndex[from + order[i]!]!;
    }
    for (let i = 0; i < count; i++) {
        drawables[from + i] = moved[i]!;
        cameraIndex[from + i] = movedCameras[i]!;
    }
    moved.length = 0;
};

/** From how many on a list is only sampled, and one in how many neighbours is looked at. */
const SAMPLED = 1024;
const SAMPLE = 7;

/**
 * Whether enough neighbours in a list are drawn unlike one another for it to be worth a whole look.
 * Most scenes of thousands are of one thing, or made one kind after another, and they are told from a
 * few of theirs. It may be wrong by a little: what is not grouped is drawn as it always was.
 */
const isMixed = (drawables: ReadonlyArray<TDrawable | TDrawSprite>, start: number): boolean => {
    const count = drawables.length - start;
    const step = count < SAMPLED ? 1 : SAMPLE;
    let unlike = 0;
    for (let i = start + 1; i < drawables.length; i += step) {
        const one = drawables[i - 1] as TDrawMesh;
        const next = drawables[i] as TDrawMesh;
        if (one.type === 'mesh' && next.type === 'mesh' && (one.geometry !== next.geometry || !drawnAlike(one.material, next.material) || cullOf(one) !== cullOf(next))) unlike++;
    }
    // One stretch of a scene may be mixed and the rest not, so less than a stretch of its own asks for.
    return unlike * step >= FEWEST_CHANGES && unlike * step * MODELS_A_CHANGE * 4 >= count;
};

/**
 * Puts together the models drawn alike, from `start` to the end, so the card draws many at a time
 * where a scene made its shapes by turns: a tree, a rock, a tree. The picture is the one it was.
 *
 * Which of two solid models is drawn first shows only where they are at one depth, so none is put
 * before another it may touch, and the rest go in any order. What may show what is behind it (glass, a
 * picture with an alpha, a shader), a change of `zIndex` or of mask, and anything that is no model stay
 * where they are, and nothing goes past them.
 *
 * Once sorted: see `sortSceneByZIndex`.
 *
 * @param flat - Whether they are seen through the 2D camera, which stands them upright.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const groupAlike = (drawables: Array<TDrawable | TDrawSprite>, cameraIndex: number[], start: number, levels: ReadonlyArray<TMaskLevel | null> | null, flat: boolean): void => {
    const end = drawables.length;
    if (end - start <= FEWEST_CHANGES || !isMixed(drawables, start)) {
        return;
    }
    makeRoom(end - start);
    let from = start;
    let groups = 0;
    let changes = 0;
    let last = -1;
    let lastZ = 0;
    let lastMask: TMaskLevel | null = null;
    let lastGeometry: TGeometry | null = null;
    let shape: TShape | null = null;
    stretch++;
    const close = (to: number): void => {
        if (groups > 1) groupStretch(drawables, cameraIndex, from, to - from, groups, changes, flat);
        stretch++;
        groups = 0;
        changes = 0;
        last = -1;
        lastGeometry = null;
    };
    for (let i = start; i < end; i++) {
        const mesh = drawables[i] as TDrawMesh & { zIndex?: number };
        const geometry = mesh.type === 'mesh' ? mesh.geometry as TGeometry | null : null;
        if (geometry === null) {
            close(i);
            from = i + 1;
            continue;
        }
        const z = mesh.zIndex ?? 0;
        const mask = levels === null ? null : levels[i] ?? null;
        if (i > from && (z !== lastZ || mask !== lastMask)) {
            close(i);
            from = i;
        }
        lastZ = z;
        lastMask = mask;
        if (geometry !== lastGeometry) {
            shape = shapeOf(geometry);
            lastGeometry = geometry;
        }
        if (!hidesAll(mesh, shape!)) {
            close(i);
            from = i + 1;
            continue;
        }
        const cull = cullOf(mesh);
        const made = shape!.groups;
        let id = -1;
        for (let k = 0; k < made.length; k++) {
            if (made[k]!.cull === cull && drawnAlike(made[k]!.material, mesh.material)) {
                id = made[k]!.id;
                break;
            }
        }
        if (id === -1) {
            id = groups++;
            shapeOfGroup[id] = geometry;
            made.push({ id, material: mesh.material, cull });
        }
        groupOf[i - from] = id;
        if (last !== -1 && id !== last) changes++;
        last = id;
    }
    close(end);
    shapeOfGroup.length = 0;
};
