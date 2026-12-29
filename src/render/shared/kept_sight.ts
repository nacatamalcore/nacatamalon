import type { Mat4 } from '../../math/mat4';
import type { TCameraSpace } from './compute_mvp_3d';
import type { TDrawLight } from '../interface/draw/t_draw_light';
import type { TDrawMesh } from '../interface/draw/t_draw_mesh';
import { meshInView, wayJustJudged } from './mesh_in_view';

/**
 * Whether each model is on the screen, kept from one frame to the next.
 *
 * As with where things end up (`kept_placement.ts`), nobody is told when a game moves something, so
 * nothing here is ever marked as changed: an answer is kept beside every number it came from, and is
 * used again only while all of them are the same. And as there, it is kept by place in the walk of the
 * frame and not by model, which is what makes looking it up cheaper than working it out.
 *
 * What it also gives is a stamp: a number that stands for a model seen from where it was seen, new
 * every time either changes. A slot written for a stamp still holds the right placement while the
 * stamp is the same (`writeMeshSlot`), without looking at its matrices again.
 *
 * One of these for each game, since two on a page would keep writing over each other's.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TKeptSights = {
    /** The next place of the walk, and how many there is room for. */
    next: number;
    room: number;
    /** For each place, the twelve numbers of the model's placement that say anything. */
    models: Float32Array;
    /** For each place, the rest it was judged by, then the answer: see `BOX` and those after it. */
    rest: Float64Array;
    /** For each place, how many frames it is still left alone, and how many the next time. */
    waits: Uint8Array;
    patience: Uint8Array;
    /** The next view of the frame, and the first one of the pass being drawn. */
    nextView: number;
    firstView: number;
    views: TKeptView[];
    /** The last stamp given. One is never given twice, so an old one never matches by chance. */
    last: number;
    /** Of the model just asked about: its stamp, 0 for one nothing is kept of. */
    stamp: number;
    /** And the way onto the screen just worked out for it, or `null` when it was not. */
    way: Mat4 | null;
    /**
     * How many frames it is still asleep, nothing kept nor asked. A frame where nearly everything
     * moves, or the camera does, gets nothing from this, and asking thousands of models cost it a
     * twentieth of its time: it is only tried now and then until it is worth it.
     */
    asleep: number;
    /** How many frames in a row it has been awake to little use, and how many models it answered in this one. */
    idle: number;
    answered: number;
};

type TKeptView = {
    numbers: Float64Array;
    /** Stands for how the view looks at things. */
    id: number;
    /** Whether that is new in this frame: a view that moves has nothing worth keeping. */
    moved: boolean;
    lights: Float64Array;
    lightCount: number;
    /** Stands for the lights of the view, as far as which of them reach a model goes. */
    lightsId: number;
};

const MODEL = 12;
/** Six numbers of its box, how it snaps, the view's id, its stamp, and whether it is seen. */
const REST = 10;
const SNAP = 6;
const VIEW = 7;
const STAMP = 8;
const SEEN = 9;
/** The most frames a place is left alone: a quarter of a second or so. */
const LONGEST = 15;
/** One model in these many has to be still for the rest to be asked. */
const WORTH_IT = 6;
/** The frames it takes to know: one that notes the camera, one the models, and the one that answers. */
const TRIES = 4;
const VIEW_NUMBERS = 38;
const LIGHT_NUMBERS = 11;

const newKeptView = (): TKeptView => ({
    numbers: new Float64Array(VIEW_NUMBERS).fill(NaN), id: 0, moved: true, lights: new Float64Array(0), lightCount: -1, lightsId: 0,
});

/**
 * @internal
 */
export const newKeptSights = (): TKeptSights => ({
    next: 0, room: 256, models: new Float32Array(256 * MODEL), rest: new Float64Array(256 * REST), waits: new Uint8Array(256), patience: new Uint8Array(256), nextView: 0, firstView: 0, views: [], last: 0, stamp: 0, way: null, asleep: 0, idle: 0, answered: 0,
});

/**
 * Starts the walk again, once for each frame.
 *
 * @internal
 */
export const startSights = (kept: TKeptSights): void => {
    if (kept.asleep > 0) {
        kept.asleep--;
        if (kept.asleep === 0) {
            // Everything kept is old: none of it counts against the model that is there now.
            for (const view of kept.views) {
                view.id = ++kept.last;
            }
            kept.waits.fill(0);
            kept.patience.fill(0);
            kept.idle = 0;
        }
    } else if (kept.answered * WORTH_IT >= kept.next) {
        kept.idle = 0;
    } else if (++kept.idle >= TRIES) {
        kept.asleep = LONGEST;
    }
    kept.answered = 0;
    kept.next = 0;
    kept.nextView = 0;
};

const seenFrom = new Float64Array(VIEW_NUMBERS);
let shone = new Float64Array(8 * LIGHT_NUMBERS);

const TYPES = { directional: 0, point: 1, spot: 2, rect: 3 } as const;

/** Everything `pickMeshLights` reads of a light. */
const noteLights = (kept: TKeptSights, view: TKeptView, lights: readonly TDrawLight[]): void => {
    const size = lights.length * LIGHT_NUMBERS;
    if (shone.length < size) {
        shone = new Float64Array(size * 2);
    }
    for (let i = 0; i < lights.length; i++) {
        const light = lights[i]!;
        const at = i * LIGHT_NUMBERS;
        shone[at] = TYPES[light.type];
        shone[at + 1] = light.color.r;
        shone[at + 2] = light.color.g;
        shone[at + 3] = light.color.b;
        shone[at + 4] = light.intensity;
        shone[at + 5] = light.range ?? 0;
        shone[at + 6] = light.transform.x;
        shone[at + 7] = light.transform.y;
        shone[at + 8] = light.transform.z;
        shone[at + 9] = light.width ?? 1;
        shone[at + 10] = light.height ?? 1;
    }
    let same = view.lightCount === lights.length;
    for (let i = 0; same && i < size; i++) {
        same = view.lights[i] === shone[i];
    }
    if (same) {
        return;
    }
    if (view.lights.length < size) {
        view.lights = new Float64Array(size);
    }
    for (let i = 0; i < size; i++) {
        view.lights[i] = shone[i]!;
    }
    view.lightCount = lights.length;
    view.lightsId = ++kept.last;
};

/**
 * Looks at the views of a pass before any of its models is asked about.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteViews = (kept: TKeptSights, views: readonly { readonly lights: readonly TDrawLight[] }[], spaces: readonly TCameraSpace[], judges: readonly Mat4[]): void => {
    if (kept.asleep > 0) {
        return;
    }
    kept.firstView = kept.nextView;
    for (let v = 0; v < views.length; v++) {
        const view = kept.views[kept.nextView] ??= newKeptView();
        kept.nextView++;
        const space = spaces[v]!;
        const judge = judges[v]!;
        for (let i = 0; i < 16; i++) {
            seenFrom[i] = space.viewProjection[i]!;
            seenFrom[16 + i] = judge[i]!;
        }
        seenFrom[32] = space.x;
        seenFrom[33] = space.y;
        seenFrom[34] = space.z;
        seenFrom[35] = space.width;
        seenFrom[36] = space.height;
        seenFrom[37] = space.flat ? 1 : 0;
        view.moved = false;
        for (let i = 0; i < VIEW_NUMBERS; i++) {
            if (view.numbers[i] !== seenFrom[i]) {
                view.moved = true;
                view.numbers[i] = seenFrom[i]!;
            }
        }
        if (view.moved) {
            view.id = ++kept.last;
        }
        noteLights(kept, view, views[v]!.lights);
    }
};

/**
 * What stands for the lights of a view of the pass, or 0 for a view it does not have.
 *
 * @internal
 */
export const lightsIdOf = (kept: TKeptSights, view: number): number => (view < 0 ? 0 : kept.views[kept.firstView + view]?.lightsId ?? 0);

const grow = (kept: TKeptSights): void => {
    const models = new Float32Array(kept.room * 2 * MODEL);
    models.set(kept.models);
    const rest = new Float64Array(kept.room * 2 * REST);
    rest.set(kept.rest);
    const waits = new Uint8Array(kept.room * 2);
    waits.set(kept.waits);
    const patience = new Uint8Array(kept.room * 2);
    patience.set(kept.patience);
    kept.waits = waits;
    kept.patience = patience;
    kept.models = models;
    kept.rest = rest;
    kept.room *= 2;
};

/**
 * `meshInView`, answered from the last frame when nothing it depends on has changed. Leaves in `kept`
 * the model's stamp and, when it had to be worked out, its way onto the screen: read them before
 * asking about another.
 *
 * Nothing is kept of a model whose answer comes from more than its placement and its box: one that
 * bends, one drawn as many, one whose shader moves its corners, one with a margin of its own or that
 * is always drawn. They are judged every time, as before.
 *
 * Not to be asked while `asleep`: `meshInView` is, straight, and the slots written with
 * `fillMeshUniforms` and noted all at once (`noteWhole`).
 *
 * @param view - Which view of the pass it is in, `-1` for none.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const meshStillInView = (kept: TKeptSights, mesh: TDrawMesh, view: number, judge: Mat4, space: TCameraSpace): boolean => {
    // Taken by every model, kept or not, so one that stops being kept does not move those after it.
    if (kept.next === kept.room) {
        grow(kept);
    }
    const place = kept.next++;
    kept.stamp = 0;
    const waiting = kept.waits[place]!;
    if (waiting > 0) {
        kept.waits[place] = waiting - 1;
        const seen = meshInView(mesh, judge, space);
        kept.way = wayJustJudged();
        return seen;
    }
    const from = view < 0 ? undefined : kept.views[kept.firstView + view];
    const model = mesh.worldMatrix;
    const bounds = mesh.geometry?.bounds ?? null;
    const material = mesh.material;
    if (from === undefined || from.moved || model === undefined || bounds === null || mesh.skeleton !== null || (mesh.instances ?? null) !== null
        || mesh.alwaysDrawn === true || mesh.boundsMargin !== undefined || material.vertex !== null || material.vertexGlsl !== null) {
        const seen = meshInView(mesh, judge, space);
        kept.way = wayJustJudged();
        return seen;
    }

    const { models, rest } = kept;
    const m = place * MODEL;
    const r = place * REST;
    const { min, max } = bounds;
    const asked = material.vertexSnap ?? space.style?.vertexSnap;
    const snap = asked === true ? -1 : typeof asked === 'number' && asked > 0 ? asked : 0;
    // Where it is first: something moving is found out at once.
    if (models[m + 9] === model[12] && models[m + 10] === model[13] && models[m + 11] === model[14] && rest[r + VIEW] === from.id
        && models[m] === model[0] && models[m + 1] === model[1] && models[m + 2] === model[2]
        && models[m + 3] === model[4] && models[m + 4] === model[5] && models[m + 5] === model[6]
        && models[m + 6] === model[8] && models[m + 7] === model[9] && models[m + 8] === model[10]
        && rest[r] === min.x && rest[r + 1] === min.y && rest[r + 2] === min.z
        && rest[r + 3] === max.x && rest[r + 4] === max.y && rest[r + 5] === max.z && rest[r + SNAP] === snap) {
        kept.answered++;
        kept.patience[place] = 0;
        kept.stamp = rest[r + STAMP]!;
        kept.way = null;
        return rest[r + SEEN] === 1;
    }

    const seen = meshInView(mesh, judge, space);
    kept.way = wayJustJudged();
    // What was kept of the last one was no use: this one moves, or everything has gone up a place
    // because something was added. Left alone for a while, twice as long each time in a row, so what
    // moves all the time costs next to nothing, and what only moved once is kept again straight away.
    if (rest[r + VIEW] === from.id) {
        rest[r + VIEW] = 0;
        const patience = kept.patience[place]!;
        kept.waits[place] = patience;
        kept.patience[place] = Math.min(patience * 2 + 1, LONGEST);
        return seen;
    }
    models[m] = model[0]!;
    models[m + 1] = model[1]!;
    models[m + 2] = model[2]!;
    models[m + 3] = model[4]!;
    models[m + 4] = model[5]!;
    models[m + 5] = model[6]!;
    models[m + 6] = model[8]!;
    models[m + 7] = model[9]!;
    models[m + 8] = model[10]!;
    models[m + 9] = model[12]!;
    models[m + 10] = model[13]!;
    models[m + 11] = model[14]!;
    rest[r] = min.x;
    rest[r + 1] = min.y;
    rest[r + 2] = min.z;
    rest[r + 3] = max.x;
    rest[r + 4] = max.y;
    rest[r + 5] = max.z;
    rest[r + SNAP] = snap;
    rest[r + VIEW] = from.id;
    kept.stamp = ++kept.last;
    rest[r + STAMP] = kept.stamp;
    rest[r + SEEN] = seen ? 1 : 0;
    return seen;
};
