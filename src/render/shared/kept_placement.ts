import * as mat from '../../math/mat4';
import { computeModelMatrix } from './compute_mvp_3d';
import type { Mat4 } from '../../math/mat4';
import type { TTransform3d } from '../../gameobjects/types/t_transform_3d';

/**
 * Where things end up, kept from one frame to the next.
 *
 * Turning a transform into a matrix, and that into its parent's, costs several times what looking at
 * its numbers does, and most of a scene keeps still. But a transform is plain data that a game writes
 * to whenever it likes, and nobody is told. So nothing here is ever marked as changed: each answer is
 * kept beside every number it was worked out from, and is used again only where all of them are the
 * same. Whatever way something is moved (another object in its place, a quaternion written in place, a
 * box far above it), it comes to a number that differs.
 *
 * Kept by place in the walk and not by object: the tree is walked in the same order every frame, so
 * the first thing placed finds its own numbers first, one after another in memory. Looking each one
 * up by object, for thousands of them, cost more than the matrices did. And nothing depends on it
 * being the same object: the same numbers make the same matrix whoever they belong to, so one more
 * thing in the middle of the tree costs those after it one frame of working theirs out, and is never
 * a wrong answer. Nor is anything held on to that a game has thrown away.
 */

/** A transform's nine numbers, its kind, its quaternion, its pivot, and the placement above it. */
const FROM = 29;
const KIND = 9;
const TURN = 10;
const PIVOT = 14;
const ABOVE = 17;
/** What `KIND` adds up: with a quaternion, with a pivot, inside something placed. */
const BY_QUATERNION = 1;
const PIVOTED = 2;
const INSIDE = 4;

/** `NaN` where nothing has been placed yet, which is the same as nothing, not even itself. */
const roomFor = (places: number): Float64Array => new Float64Array(places * FROM).fill(NaN);

let room = 256;
let from = roomFor(room);
let answers = new Float32Array(room * 16);
let next = 0;

/**
 * Starts the walk again from its first place. Once for each frame: every walk of the frame (the
 * screen, each view, each picture) goes on from where the one before ended.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const startPlaces = (): void => {
    next = 0;
};

const local = mat.create();

const grow = (): void => {
    const moreFrom = roomFor(room * 2);
    moreFrom.set(from);
    const moreAnswers = new Float32Array(room * 2 * 16);
    moreAnswers.set(answers);
    room *= 2;
    from = moreFrom;
    answers = moreAnswers;
};

/**
 * Where something ends up: its transform, inside `above` when something above it has a placement.
 * Exactly the matrix `computeModelMatrix` gives, multiplied into `above`, and worked out again only
 * when a number of either is not the one it was the last time this place in the walk was reached.
 *
 * @param out - Where to write it. Written every time, so it is right whoever else wrote there.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const placeIn = (above: Mat4 | null, transform: TTransform3d, out: Mat4): Mat4 => {
    if (next === room) {
        grow();
    }
    const place = next++;
    const f = place * FROM;
    const a = place * 16;
    const turn = transform.quaternion ?? null;
    const pivot = transform.pivot ?? null;
    const kind = (turn === null ? 0 : BY_QUATERNION) + (pivot === null ? 0 : PIVOTED) + (above === null ? 0 : INSIDE);

    // The three that move most often first: something moving is found out at once. The last row of a
    // placement is always 0, 0, 0, 1, so twelve numbers are all there is to the one above.
    if (from[f] === transform.x && from[f + 1] === transform.y && from[f + 2] === transform.z
        && from[f + 3] === transform.rotation && from[f + 4] === transform.rotationX && from[f + 5] === transform.rotationY
        && from[f + 6] === transform.scaleX && from[f + 7] === transform.scaleY && from[f + 8] === transform.scaleZ
        && from[f + KIND] === kind
        && (turn === null || (from[f + TURN] === turn[0] && from[f + TURN + 1] === turn[1] && from[f + TURN + 2] === turn[2] && from[f + TURN + 3] === turn[3]))
        && (pivot === null || (from[f + PIVOT] === pivot.x && from[f + PIVOT + 1] === pivot.y && from[f + PIVOT + 2] === pivot.z))
        && (above === null || (
            from[f + ABOVE] === above[0] && from[f + ABOVE + 1] === above[1] && from[f + ABOVE + 2] === above[2]
            && from[f + ABOVE + 3] === above[4] && from[f + ABOVE + 4] === above[5] && from[f + ABOVE + 5] === above[6]
            && from[f + ABOVE + 6] === above[8] && from[f + ABOVE + 7] === above[9] && from[f + ABOVE + 8] === above[10]
            && from[f + ABOVE + 9] === above[12] && from[f + ABOVE + 10] === above[13] && from[f + ABOVE + 11] === above[14]))) {
        for (let i = 0; i < 16; i++) {
            out[i] = answers[a + i]!;
        }
        return out;
    }

    // Noted before anything is written: `out` may be the very matrix `above` is.
    from[f] = transform.x;
    from[f + 1] = transform.y;
    from[f + 2] = transform.z;
    from[f + 3] = transform.rotation;
    from[f + 4] = transform.rotationX;
    from[f + 5] = transform.rotationY;
    from[f + 6] = transform.scaleX;
    from[f + 7] = transform.scaleY;
    from[f + 8] = transform.scaleZ;
    from[f + KIND] = kind;
    if (turn !== null) {
        from[f + TURN] = turn[0];
        from[f + TURN + 1] = turn[1];
        from[f + TURN + 2] = turn[2];
        from[f + TURN + 3] = turn[3];
    }
    if (pivot !== null) {
        from[f + PIVOT] = pivot.x;
        from[f + PIVOT + 1] = pivot.y;
        from[f + PIVOT + 2] = pivot.z;
    }
    if (above === null) {
        computeModelMatrix(transform, out);
    } else {
        for (let column = 0; column < 4; column++) {
            from[f + ABOVE + column * 3] = above[column * 4]!;
            from[f + ABOVE + column * 3 + 1] = above[column * 4 + 1]!;
            from[f + ABOVE + column * 3 + 2] = above[column * 4 + 2]!;
        }
        computeModelMatrix(transform, local);
        mat.multiply(above, local, out);
    }
    for (let i = 0; i < 16; i++) {
        answers[a + i] = out[i]!;
    }
    return out;
};
