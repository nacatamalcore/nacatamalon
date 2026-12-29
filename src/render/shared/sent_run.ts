/**
 * A run of numbers written again every frame, of which only what changed is sent.
 *
 * Two copies: the one being written, and the one with what the card was sent the last time, which
 * change places every time. So nothing is copied from one to the other, and whoever fills it does so
 * as if there were one.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSentRun = {
    data: Float32Array;
    /**
     * The same bits, two numbers in each, which is half the comparing. Two pairs compare equal only
     * when their bits are, but for the sign of a zero, which moves and paints nothing. Some pairs are
     * a `NaN` when read as one, and never equal: those are sent again.
     */
    pairs: Float64Array;
    sent: Float32Array;
    sentPairs: Float64Array;
    /** How many of the first numbers of `sent` are what the card holds. */
    known: number;
};

/**
 * @param length - How many numbers it holds, an even one.
 *
 * @internal
 */
export const newSentRun = (length: number): TSentRun => {
    const data = new Float32Array(length);
    const sent = new Float32Array(length);
    return { data, pairs: new Float64Array(data.buffer), sent, sentPairs: new Float64Array(sent.buffer), known: 0 };
};

/** What was last written, kept while the run is written again: a run cut short knows nothing. */
let knownBefore = 0;

/**
 * Turns the copies round and gives the one to write. What it holds is of two frames ago: every number
 * that is sent has to be written.
 *
 * @internal
 */
export const beginSentRun = (run: TSentRun): Float32Array => {
    const { data, pairs } = run;
    run.data = run.sent;
    run.pairs = run.sentPairs;
    run.sent = data;
    run.sentPairs = pairs;
    knownBefore = run.known;
    // Until it is sent: one that is never finished (it threw) leaves nothing known.
    run.known = 0;
    return run.data;
};

/** Numbers looked at together. What moves is found out in the first few of each. */
const PIECE = 1408;

/**
 * Sends what of the first `length` numbers is not what the card has, as few runs: pieces side by side
 * go together. A piece is looked at only as far as its first difference.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const sendRun = (run: TSentRun, length: number, send: (data: Float32Array, from: number, length: number) => void): void => {
    const { pairs, sentPairs } = run;
    let open = -1;
    for (let from = 0; from < length; from += PIECE) {
        const end = Math.min(from + PIECE, length);
        let same = end <= knownBefore;
        for (let i = from / 2, last = Math.ceil(end / 2); same && i < last; i++) {
            same = pairs[i] === sentPairs[i];
        }
        if (same) {
            if (open >= 0) {
                send(run.data, open, from - open);
                open = -1;
            }
        } else if (open < 0) {
            open = from;
        }
    }
    if (open >= 0) {
        send(run.data, open, length - open);
    }
    run.known = length;
};
