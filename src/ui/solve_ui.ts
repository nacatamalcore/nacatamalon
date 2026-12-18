import type { TUiAlign, TUiLength, TUiOffset, TUiPadding, TUiStyle } from './types/t_ui';

/**
 * One box as the layout sees it: what it was given, what its own drawables need, the boxes with `ui`
 * under it, and, once solved, where it went.
 *
 * Plain data, so the layout can be solved and tested with no game, no scene and no renderer.
 *
 * @internal
 */
export type TUiLayoutNode = {
    style: TUiStyle;
    /**
     * What its own drawables (a text, a picture) need, inside its padding, given at most this width
     * (`undefined`: as wide as they like). `null` when it draws nothing that takes room.
     */
    measure: ((maxWidth: number | undefined) => { width: number; height: number }) | null;
    children: TUiLayoutNode[];
    /** Written by `solveUi`: its top-left corner in its parent's space. */
    x: number;
    y: number;
    /** Written by `solveUi`: its size. */
    width: number;
    height: number;
    /** Written by `solveUi`: its padding, each side. */
    padding: { top: number; right: number; bottom: number; left: number };
    /**
     * Room kept inside its padding for its scroll bars, at its right and its bottom: what it holds is
     * laid out clear of them. Counted in its `padding` once solved.
     */
    barRoom: { right: number; bottom: number };
    /** Whether it takes a line of its own in a grid, across all its columns: what a list shows while empty. */
    wholeLine?: boolean;
    /**
     * Written by `solveUi`: the width inside its padding its drawables were measured at, before
     * edges went on whole pixels. What a text wraps at, so it breaks where it was counted.
     */
    innerWidth: number;
};

type TSides = { top: number; right: number; bottom: number; left: number };

const sidesOf = (padding: TUiPadding | undefined): TSides => {
    if (padding === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
    // Never less than none, as a document reads it, so what runs is what is saved.
    const at = (side: number): number => Math.max(0, side);
    if (typeof padding === 'number') return { top: at(padding), right: at(padding), bottom: at(padding), left: at(padding) };
    if (padding.length === 2) return { top: at(padding[0]), right: at(padding[1]), bottom: at(padding[0]), left: at(padding[1]) };
    return { top: at(padding[0]), right: at(padding[1]), bottom: at(padding[2]), left: at(padding[3]) };
};

/**
 * A style's padding as four sides, never less than none.
 *
 * @internal
 */
export const uiPaddingOf = (style: TUiStyle): TSides => sidesOf(style.padding);

/**
 * The places of a grid's children, line by line: `columns` in each, and one that takes a whole line
 * on its own.
 *
 * @internal
 */
export const uiGridLines = <T>(items: readonly T[], columns: number, whole: (item: T) => boolean): number[][] => {
    const lines: number[][] = [];
    let line: number[] = [];
    const close = (): void => {
        if (line.length > 0) lines.push(line);
        line = [];
    };
    items.forEach((item, i) => {
        const alone = whole(item);
        if (alone || line.length === columns) close();
        line.push(i);
        if (alone) close();
    });
    close();
    return lines;
};

/** A length against the room it is a share of; `undefined` when it is `auto`, or a share of an unknown room. */
const lengthIn = (length: TUiLength | undefined, room: number | undefined): number | undefined => {
    if (typeof length === 'number') return Math.max(0, length);
    if (typeof length !== 'string' || length === 'auto') return undefined;
    if (room === undefined) return undefined;
    // Read as a file's reader reads it (`parseUiStyle`), so what runs is what is saved.
    const share = length.endsWith('%') ? Number(length.slice(0, -1)) : Number.NaN;
    return Number.isFinite(share) ? Math.max(0, (room * share) / 100) : undefined;
};

const clamp = (value: number, min: number | undefined, max: number | undefined): number => {
    let out = value;
    if (max !== undefined && out > max) out = max;
    if (min !== undefined && out < min) out = min;
    return Math.max(0, out);
};

const clampWidth = (node: TUiLayoutNode, value: number): number => clamp(value, node.style.minWidth, node.style.maxWidth);
const clampHeight = (node: TUiLayoutNode, value: number): number => clamp(value, node.style.minHeight, node.style.maxHeight);

/**
 * How much a child gives up when its parent's children do not fit: what it says, or else `1` when its
 * size along is its content's and `0` when it was written as a number. A portrait of 32 beside a long
 * text stays 32 and the text wraps, which is what someone who wrote 32 meant.
 */
const shrinkOf = (node: TUiLayoutNode, row: boolean): number => {
    if (node.style.shrink !== undefined) return Math.max(0, node.style.shrink);
    const along = row ? node.style.width : node.style.height;
    return typeof along === 'number' || typeof node.style.basis === 'number' ? 0 : 1;
};

/**
 * Every size a node was asked for in this solve and what it came to, so the same question is worked
 * out once however many times a parent asks it (its natural size, then at the size it was given, then
 * stretched). Sizes only: where its children go is written by the last pass, at its final size.
 */
type TMemo = { width: number | undefined; height: number | undefined; out: TSize };
/**
 * What a node came to, and what its content asked for before its own limits (`baseWidth`, the width
 * given or its content's): the size growing and shrinking share from, as limits come last.
 */
type TSize = { width: number; height: number; baseWidth: number; baseHeight: number };
let memos = new WeakMap<TUiLayoutNode, TMemo[]>();
/**
 * The size each child was last asked to take by its parent, as it was asked (`undefined` where the
 * parent left it to the child): the last pass asks it the same, so a share of a room that was not
 * known stays what it was measured as.
 */
let askedOf = new WeakMap<TUiLayoutNode, { width: number | undefined; height: number | undefined }>();
/** What a node's own drawables measured at each width asked, in this solve. */
let measured = new WeakMap<TUiLayoutNode, Map<number | undefined, { width: number; height: number }>>();

const remember = (node: TUiLayoutNode, width: number | undefined, height: number | undefined, out: TSize): void => {
    let list = memos.get(node);
    if (list === undefined) {
        list = [];
        memos.set(node, list);
    }
    list.push({ width, height, out });
};

const measureOf = (node: TUiLayoutNode, maxWidth: number | undefined): { width: number; height: number } => {
    let byWidth = measured.get(node);
    if (byWidth === undefined) {
        byWidth = new Map();
        measured.set(node, byWidth);
    }
    let size = byWidth.get(maxWidth);
    if (size === undefined) {
        size = node.measure!(maxWidth);
        byWidth.set(maxWidth, size);
    }
    return size;
};

/**
 * Room around a box as its style says it, each side: less than none is kept (it pulls the box over its
 * neighbours).
 *
 * @internal
 */
export const uiMarginOf = (style: TUiStyle): TSides => {
    const margin = style.margin;
    if (margin === undefined) return { top: 0, right: 0, bottom: 0, left: 0 };
    const at = (side: number): number => (Number.isFinite(side) ? side : 0);
    if (typeof margin === 'number') return { top: at(margin), right: at(margin), bottom: at(margin), left: at(margin) };
    if (margin.length === 2) return { top: at(margin[0]), right: at(margin[1]), bottom: at(margin[0]), left: at(margin[1]) };
    return { top: at(margin[0]), right: at(margin[1]), bottom: at(margin[2]), left: at(margin[3]) };
};

/** How far from an edge, against the size it is a share of; `undefined` when not given. Less than none is kept. */
const offsetIn = (offset: TUiOffset | undefined, room: number): number | undefined => {
    if (typeof offset === 'number') return Number.isFinite(offset) ? offset : undefined;
    if (typeof offset !== 'string') return undefined;
    const share = offset.endsWith('%') ? Number(offset.slice(0, -1)) : Number.NaN;
    return Number.isFinite(share) ? (room * share) / 100 : undefined;
};

/** Its width over its height, when it has one that means something. */
const ratioOf = (node: TUiLayoutNode): number | undefined => {
    const ratio = node.style.aspectRatio;
    return typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0 ? ratio : undefined;
};

/**
 * How many columns a style lays its children out in, or `undefined` for one that is no grid: a whole
 * number from 1, as a document reads it.
 *
 * @internal
 */
export const uiColumnsOf = (style: TUiStyle): number | undefined => {
    const columns = style.columns;
    return typeof columns === 'number' && Number.isFinite(columns) && columns >= 1 ? Math.floor(columns) : undefined;
};

/** Whether its parent places it by its offsets, out of turn. */
const isAbsolute = (node: TUiLayoutNode): boolean => node.style.position === 'absolute';

/**
 * Lays a node out at a width and a height (each `undefined` for "what it needs"), placing its
 * children, and gives back the size it came to. `fresh` works it out even when it was asked before,
 * for the last pass that places every child at its final size.
 */
const layout = (node: TUiLayoutNode, askedWidth: number | undefined, askedHeight: number | undefined, fresh = false): TSize => {
    if (!fresh) {
        const list = memos.get(node);
        if (list !== undefined) {
            for (const memo of list) {
                if (memo.width === askedWidth && memo.height === askedHeight) {
                    return memo.out;
                }
            }
        }
    }
    const { style } = node;
    // One size given and a ratio: the other follows from it.
    let width = askedWidth;
    let height = askedHeight;
    const ratio = ratioOf(node);
    if (ratio !== undefined) {
        if (width !== undefined && height === undefined) height = clampHeight(node, width / ratio);
        else if (height !== undefined && width === undefined) width = clampWidth(node, height * ratio);
    }
    const pad = sidesOf(style.padding);
    pad.right += node.barRoom.right;
    pad.bottom += node.barRoom.bottom;
    const padX = pad.left + pad.right;
    const padY = pad.top + pad.bottom;
    // A grid is a row that goes on to another line after so many.
    const columns = uiColumnsOf(style);
    const row = columns !== undefined || style.direction === 'row';
    const gap = Math.max(0, style.gap ?? 0);
    // Between the children along, and between its lines when it wraps.
    const mainGap = Math.max(0, (row ? style.columnGap : style.rowGap) ?? gap);
    const crossGap = Math.max(0, (row ? style.rowGap : style.columnGap) ?? gap);
    const wraps = columns !== undefined || style.wrap === true;

    const innerW = width === undefined ? undefined : Math.max(0, width - padX);
    const innerH = height === undefined ? undefined : Math.max(0, height - padY);
    const mainRoom = row ? innerW : innerH;
    const crossRoom = row ? innerH : innerW;

    // Those laid out in turn; the ones placed absolutely are placed once its size is known.
    const kids: TUiLayoutNode[] = [];
    const placed: TUiLayoutNode[] = [];
    for (const kid of node.children) (isAbsolute(kid) ? placed : kids).push(kid);
    const count = kids.length;
    const mains: number[] = new Array(count);
    /** Whether a child's size along is its own to say (`auto`), asked as such when nothing changed it. */
    const natural: boolean[] = new Array(count);
    /** Each one's size before its limits: what growing and shrinking share from. */
    const bases: number[] = new Array(count);
    /**
     * The least a child can be along a column when nothing says otherwise: its content's height, so
     * the words of a bubble never spill out of it when the column runs short (the column overflows
     * instead). A `minHeight` of its own, `0` too, says otherwise, and so does an `overflow` that clips.
     * Not across a row, where text that is narrowed wraps and grows taller rather than spilling.
     */
    const floors: number[] = new Array(count);
    const crossGiven: Array<number | undefined> = new Array(count);
    const aligns: TUiAlign[] = new Array(count);
    /** Each one's margins: before and after it along, and across. */
    const margins: TSides[] = new Array(count);
    const mainMargin: number[] = new Array(count);
    const crossMargin: number[] = new Array(count);

    /** How wide each column of a grid is: known now when its room is, or once its children are measured. */
    let cell = columns !== undefined && mainRoom !== undefined ? Math.max(0, (mainRoom - mainGap * (columns - 1)) / columns) : undefined;
    /** Whether a share (`50%`) counts from its column: not from one only as wide as its children are. */
    const cellKnown = cell !== undefined;
    /** A grid child's width in its column: what it says, or the column's, less its margins. */
    const roomIn = (i: number): number => (kids[i].wholeLine === true ? cell! * columns! + mainGap * (columns! - 1) : cell!);
    const widthInCell = (i: number): number => clampWidth(kids[i], lengthIn(kids[i].style.width, cellKnown ? roomIn(i) : undefined) ?? Math.max(0, roomIn(i) - mainMargin[i]));

    // Each child's size before growing or shrinking: what it says, or what it needs.
    for (let i = 0; i < count; i++) {
        const kid = kids[i];
        const ks = kid.style;
        const m = uiMarginOf(ks);
        margins[i] = m;
        mainMargin[i] = row ? m.left + m.right : m.top + m.bottom;
        crossMargin[i] = row ? m.top + m.bottom : m.left + m.right;
        const self = ks.alignSelf;
        aligns[i] = self !== undefined && self !== 'auto' ? self : style.alignItems ?? 'stretch';
        // The room across it can take: its parent's, less its margins.
        const crossFree = crossRoom === undefined ? undefined : Math.max(0, crossRoom - crossMargin[i]);
        const fixedCross = lengthIn(row ? ks.height : ks.width, crossRoom);
        // Stretched to its line when it wraps, once the lines are known.
        let cross = fixedCross ?? (aligns[i] === 'stretch' && !wraps ? crossFree : undefined);
        // Not stretched, in a column of a known width: as wide as it needs, but no wider than the
        // column, so a long label wraps inside it rather than spilling past both sides.
        if (cross === undefined && !row && crossFree !== undefined && layout(kid, undefined, undefined).width > crossFree) {
            cross = crossFree;
        }
        if (cross !== undefined) cross = row ? clampHeight(kid, cross) : clampWidth(kid, cross);
        crossGiven[i] = cross;
        if (cell !== undefined) {
            mains[i] = bases[i] = widthInCell(i);
            natural[i] = false;
            floors[i] = 0;
            continue;
        }
        const fixedMain = typeof ks.basis === 'number' && columns === undefined ? Math.max(0, ks.basis) : lengthIn(row ? ks.width : ks.height, mainRoom);
        let base: number;
        natural[i] = fixedMain === undefined;
        if (fixedMain !== undefined) {
            base = fixedMain;
        } else {
            const natural = row ? layout(kid, undefined, cross) : layout(kid, cross, undefined);
            base = row ? natural.baseWidth : natural.baseHeight;
        }
        bases[i] = base;
        // One that clips or scrolls what it holds can be smaller than it: that is what it is for.
        const clips = ks.overflow === 'clip' || ks.overflow === 'scroll';
        floors[i] = !row && natural[i] && ks.minHeight === undefined && !clips ? Math.min(base, ks.maxHeight ?? base) : 0;
        mains[i] = row ? clampWidth(kid, base) : clampHeight(kid, base);
    }

    if (columns !== undefined && cell === undefined) {
        // As wide as it needs: every column as wide as the widest of its children.
        cell = 0;
        for (let i = 0; i < count; i++) {
            const outer = mains[i] + mainMargin[i];
            cell = Math.max(cell, kids[i].wholeLine === true ? (outer - mainGap * (columns - 1)) / columns : outer);
        }
        for (let i = 0; i < count; i++) {
            mains[i] = bases[i] = widthInCell(i);
            natural[i] = false;
        }
    }

    // Its lines: one, or, when it wraps in a known room, as many as it takes for each to fit.
    const lines: number[][] = [];
    if (columns !== undefined) {
        lines.push(...uiGridLines(kids, columns, (kid) => kid.wholeLine === true));
    } else if (wraps && mainRoom !== undefined) {
        let line: number[] = [];
        let used = 0;
        for (let i = 0; i < count; i++) {
            const outer = mains[i] + mainMargin[i];
            if (line.length > 0 && used + mainGap + outer > mainRoom + 1e-6) {
                lines.push(line);
                line = [];
                used = 0;
            }
            used += (line.length > 0 ? mainGap : 0) + outer;
            line.push(i);
        }
        if (line.length > 0) lines.push(line);
    } else if (count > 0) {
        lines.push(kids.map((_, i) => i));
    }

    // The room left over, or missing, shared out in each line. One that reaches its limit keeps it and
    // the rest is shared again among the others, so no room is lost to a `maxWidth`.
    if (mainRoom !== undefined && columns === undefined) {
        for (const line of lines) {
            const gaps = line.length > 1 ? mainGap * (line.length - 1) : 0;
            // Whether there is room over or missing, counted with the limits; shared from the sizes
            // before them, the limits applied to what comes out (they come last).
            let hypothetical = gaps;
            for (const i of line) hypothetical += mains[i] + mainMargin[i];
            const growing = mainRoom - hypothetical > 0;
            const weightOf = (i: number): number => (growing ? Math.max(0, kids[i].style.grow ?? 0) : shrinkOf(kids[i], row) * bases[i]);
            const frozen: boolean[] = new Array(count);
            for (const i of line) frozen[i] = weightOf(i) <= 0;
            for (let pass = 0; pass < line.length; pass++) {
                let free = mainRoom - gaps;
                let weights = 0;
                for (const i of line) {
                    free -= (frozen[i] ? mains[i] : bases[i]) + mainMargin[i];
                    if (!frozen[i]) weights += weightOf(i);
                }
                if (weights <= 0) break;
                // Shared out, then, of those a limit stopped, only the ones on the side the limits pushed
                // the total to (held up by a min when they took room, held down by a max when they gave
                // it back), so what is left is shared again and the line still adds up.
                const wanted: number[] = new Array(count);
                let violation = 0;
                for (const i of line) {
                    if (frozen[i]) continue;
                    wanted[i] = bases[i] + (free * weightOf(i)) / weights;
                    mains[i] = row ? clampWidth(kids[i], wanted[i]) : Math.max(floors[i], clampHeight(kids[i], wanted[i]));
                    violation += mains[i] - wanted[i];
                }
                if (violation === 0) break;
                for (const i of line) {
                    if (frozen[i]) continue;
                    const pushed = mains[i] - wanted[i];
                    if ((violation > 0 && pushed > 0) || (violation < 0 && pushed < 0)) frozen[i] = true;
                }
            }
        }
    }

    // Each child at its size along; across, what it was given or what it needs at that size.
    const crosses: number[] = new Array(count);
    const lineCross: number[] = new Array(lines.length).fill(0);
    lines.forEach((line, l) => {
        for (const i of line) {
            // A size it chose and nobody changed stays its own to choose: given as a number, a share
            // (`50%`) inside it would count from a room its parent never set.
            const along = natural[i] && mains[i] === bases[i] ? undefined : mains[i];
            const size = row ? layout(kids[i], along, crossGiven[i]) : layout(kids[i], crossGiven[i], along);
            askedOf.set(kids[i], row ? { width: along, height: crossGiven[i] } : { width: crossGiven[i], height: along });
            crosses[i] = row ? size.height : size.width;
            if (crosses[i] + crossMargin[i] > lineCross[l]) lineCross[l] = crosses[i] + crossMargin[i];
        }
    });
    /** How long a line is along: its children, their margins and the gaps between them. */
    const lineMain = (line: number[]): number => {
        // Every column counts, those its last row leaves empty too.
        if (columns !== undefined) return cell! * columns + mainGap * (columns - 1);
        let along = line.length > 1 ? mainGap * (line.length - 1) : 0;
        for (const i of line) along += mains[i] + mainMargin[i];
        return along;
    };
    const longest = (): number => {
        let most = 0;
        for (const line of lines) most = Math.max(most, lineMain(line));
        return most;
    };
    const across = (): number => {
        let total = lines.length > 1 ? crossGap * (lines.length - 1) : 0;
        for (const size of lineCross) total += size;
        return total;
    };

    // Its own size: what it was given, or what its children and its drawables need.
    let contentMain = longest();
    const contentCross = across();
    let contentW = row ? contentMain : contentCross;
    let contentH = row ? contentCross : contentMain;
    const contentMainBefore = contentMain;
    if (node.measure !== null) {
        // At the width it was given, or as wide as it likes: its `maxWidth` comes after (laid out
        // again at that width below), so what it would need is what grows and shrinks share from.
        const widest = innerW;
        const own = measureOf(node, widest);
        if (own.width > contentW) contentW = own.width;
        if (own.height > contentH) contentH = own.height;
    }
    let outW = width ?? clampWidth(node, contentW + padX);
    let outH = height ?? clampHeight(node, contentH + padY);
    // Neither size given, and a ratio: its height follows from the width it came to, and that height,
    // before its limits, is the one growing and shrinking share from.
    let ratioBaseH: number | undefined;
    if (ratio !== undefined && width === undefined && height === undefined) {
        ratioBaseH = outW / ratio;
        outH = clampHeight(node, ratioBaseH);
    }
    // Its limits made it another size than its content's: laid out again at that size, so what is
    // inside wraps and is placed in the room it really has.
    // The width first, its height left to what it holds at that width (a text that wraps grows).
    const reW = width === undefined && outW !== contentW + padX;
    const reH = !reW && height === undefined && outH !== contentH + padY;
    if (reW || reH) {
        const again = layout(node, reW ? outW : width, reH ? outH : height, fresh);
        const out: TSize = {
            width: again.width,
            height: again.height,
            baseWidth: reW ? contentW + padX : again.baseWidth,
            baseHeight: reH ? (ratioBaseH ?? contentH + padY) : again.baseHeight,
        };
        remember(node, askedWidth, askedHeight, out);
        return out;
    }
    let finalInnerW = Math.max(0, outW - padX);
    let finalInnerH = Math.max(0, outH - padY);
    let finalMain = row ? finalInnerW : finalInnerH;
    const finalCross = row ? finalInnerH : finalInnerW;

    // The room across its lines: one line has all of it; lines of one that wraps share what is left
    // over when they `stretch`.
    if (!wraps) {
        if (lines.length === 1) lineCross[0] = finalCross;
    } else if (style.alignContent === 'stretch' && lines.length > 0) {
        const spare = finalCross - across();
        if (spare > 0) for (let l = 0; l < lines.length; l++) lineCross[l] += spare / lines.length;
    }

    // Stretched children whose room was not known until now take their line's.
    let alongChanged = false;
    lines.forEach((line, l) => {
        for (const i of line) {
            if (aligns[i] !== 'stretch' || crossGiven[i] !== undefined) continue;
            const ks = kids[i].style;
            if (lengthIn(row ? ks.height : ks.width, undefined) !== undefined) continue;
            const room = Math.max(0, lineCross[l] - crossMargin[i]);
            const cross = row ? clampHeight(kids[i], room) : clampWidth(kids[i], room);
            if (cross === crosses[i]) continue;
            // In lines already shared out, one whose shape follows its size across (`aspectRatio`)
            // keeps the room it was given along: grown with its line, it would reach past it.
            const kept = wraps && ratioOf(kids[i]) !== undefined;
            const along = natural[i] && mains[i] === bases[i] && !kept ? undefined : mains[i];
            const size = row ? layout(kids[i], along, cross) : layout(kids[i], cross, along);
            askedOf.set(kids[i], row ? { width: along, height: cross } : { width: cross, height: along });
            // Stretched across, it may need another size along (a column's text wrapping wider).
            if (along === undefined && (row ? size.width : size.height) !== mains[i]) {
                mains[i] = row ? size.width : size.height;
                alongChanged = true;
            }
            crosses[i] = row ? size.height : size.width;
        }
    });
    // One of them came out another size along at that room (a text wrapping less once wider): what
    // they need along is counted again, and its own size along with it when that is its content's,
    // so every place adds up. The room across stays as it was asked, so a share in another child is
    // not made to count from it.
    if (alongChanged) {
        const along = longest();
        contentMain = along;
        if (row) contentW = Math.max(contentW === contentMainBefore ? 0 : contentW, along);
        else contentH = Math.max(contentH === contentMainBefore ? 0 : contentH, along);
        if (row && width === undefined) outW = clampWidth(node, contentW + padX);
        if (!row && height === undefined) outH = clampHeight(node, contentH + padY);
        finalInnerW = Math.max(0, outW - padX);
        finalInnerH = Math.max(0, outH - padY);
        finalMain = row ? finalInnerW : finalInnerH;
    }

    // The lines placed across by `alignContent`; in each, its children along by `justifyContent` and
    // across by their alignment.
    let lineAt = 0;
    let lineBetween = crossGap;
    if (wraps && lines.length > 0) {
        const spare = Math.max(0, finalCross - across());
        const n = lines.length;
        switch (style.alignContent) {
            case 'center': lineAt = spare / 2; break;
            case 'end': lineAt = spare; break;
            case 'space-between': if (n > 1) lineBetween = crossGap + spare / (n - 1); break;
            case 'space-around': lineAt = spare / n / 2; lineBetween = crossGap + spare / n; break;
            case 'space-evenly': lineAt = spare / (n + 1); lineBetween = crossGap + spare / (n + 1); break;
            default: break;
        }
    }
    lines.forEach((line, l) => {
        let leftover = finalMain - lineMain(line);
        if (leftover < 0) leftover = 0;
        let at = 0;
        let between = mainGap;
        const n = line.length;
        switch (style.justifyContent) {
            case 'center': at = leftover / 2; break;
            case 'end': at = leftover; break;
            case 'space-between': if (n > 1) between = mainGap + leftover / (n - 1); break;
            case 'space-around': if (n > 0) { at = leftover / n / 2; between = mainGap + leftover / n; } break;
            case 'space-evenly': if (n > 0) { at = leftover / (n + 1); between = mainGap + leftover / (n + 1); } break;
            default: break;
        }
        for (const [column, i] of line.entries()) {
            const kid = kids[i];
            const m = margins[i];
            if (columns !== undefined) {
                // At its column, and in it where `justifyContent` says when it is narrower.
                const spareInCell = Math.max(0, roomIn(i) - mains[i] - mainMargin[i]);
                at = (column * (cell! + mainGap)) + (style.justifyContent === 'center' ? spareInCell / 2 : style.justifyContent === 'end' ? spareInCell : 0);
            }
            const spare = lineCross[l] - crosses[i] - crossMargin[i];
            const offset = aligns[i] === 'center' ? spare / 2 : aligns[i] === 'end' ? spare : 0;
            if (row) {
                kid.x = pad.left + at + m.left;
                kid.y = pad.top + lineAt + offset + m.top;
                kid.width = mains[i];
                kid.height = crosses[i];
            } else {
                kid.x = pad.left + lineAt + offset + m.left;
                kid.y = pad.top + at + m.top;
                kid.width = crosses[i];
                kid.height = mains[i];
            }
            at += mains[i] + mainMargin[i] + between;
        }
        lineAt += lineCross[l] + lineBetween;
    });

    // Those placed absolutely: by their offsets from its edges, at the size they say, or stretched
    // between two offsets, or what they need. They take no room from the others.
    for (const kid of placed) {
        const ks = kid.style;
        const m = uiMarginOf(ks);
        const left = offsetIn(ks.left, outW);
        const right = offsetIn(ks.right, outW);
        const top = offsetIn(ks.top, outH);
        const bottom = offsetIn(ks.bottom, outH);
        let w = lengthIn(ks.width, outW);
        let h = lengthIn(ks.height, outH);
        if (w === undefined && left !== undefined && right !== undefined) w = Math.max(0, outW - left - right - m.left - m.right);
        if (h === undefined && top !== undefined && bottom !== undefined) h = Math.max(0, outH - top - bottom - m.top - m.bottom);
        if (w !== undefined) w = clampWidth(kid, w);
        if (h !== undefined) h = clampHeight(kid, h);
        const size = layout(kid, w, h);
        askedOf.set(kid, { width: w, height: h });
        kid.width = size.width;
        kid.height = size.height;
        kid.x = left !== undefined ? left + m.left : right !== undefined ? outW - right - m.right - size.width : pad.left + m.left;
        kid.y = top !== undefined ? top + m.top : bottom !== undefined ? outH - bottom - m.bottom - size.height : pad.top + m.top;
    }

    node.width = outW;
    node.height = outH;
    node.padding = pad;
    node.innerWidth = finalInnerW;
    const out: TSize = { width: outW, height: outH, baseWidth: width ?? contentW + padX, baseHeight: height ?? contentH + padY };
    remember(node, askedWidth, askedHeight, out);
    return out;
};

/**
 * Each child laid out once more at the size its parent gave it, top down, so where its own children
 * go is for that size and not for the last size it was asked about. Its sizes are already known: this
 * only places.
 */
const place = (node: TUiLayoutNode): void => {
    for (const kid of node.children) {
        const asked = askedOf.get(kid);
        // As it was asked: a size left to it (`undefined`) stays left to it.
        layout(kid, asked === undefined ? kid.width : asked.width, asked === undefined ? kid.height : asked.height, true);
        place(kid);
    }
};

/**
 * Puts every edge on a whole pixel, where it is shared: a node's two edges are rounded where they
 * fall on the screen, so three thirds of 100 come out 33, 34 and 33 and fill it with nothing between.
 */
const snap = (node: TUiLayoutNode, parentX: number, parentY: number, parentSnappedX: number, parentSnappedY: number): void => {
    const left = parentX + node.x;
    const top = parentY + node.y;
    const l = Math.round(left);
    const t = Math.round(top);
    const r = Math.round(left + node.width);
    const b = Math.round(top + node.height);
    for (const kid of node.children) {
        snap(kid, left, top, l, t);
    }
    node.x = l - parentSnappedX;
    node.y = t - parentSnappedY;
    node.width = r - l;
    node.height = b - t;
};

/**
 * Lays out a UI from its root: every node's place in its parent's space and its size.
 *
 * @param root The top of the UI. Its own `x` and `y` are left at `0`: where it goes is its box's.
 * @param room The room it is given, the screen for one pinned to it; `null` for none.
 * @param whole Whether to put edges on whole pixels.
 *
 * @internal
 */
export const solveUi = (root: TUiLayoutNode, room: { width: number; height: number } | null, whole: boolean): void => {
    memos = new WeakMap();
    measured = new WeakMap();
    askedOf = new WeakMap();
    const width = lengthIn(root.style.width, room?.width);
    const height = lengthIn(root.style.height, room?.height);
    const w = width === undefined ? undefined : clampWidth(root, width);
    const h = height === undefined ? undefined : clampHeight(root, height);
    layout(root, w, h);
    layout(root, w, h, true);
    place(root);
    root.x = 0;
    root.y = 0;
    if (whole) {
        snap(root, 0, 0, 0, 0);
        root.x = 0;
        root.y = 0;
    }
};

/**
 * A node with nothing in it yet, for a test or a tool.
 *
 * @internal
 */
export const uiLayoutNode = (style: TUiStyle, children: TUiLayoutNode[] = [], measure: TUiLayoutNode['measure'] = null): TUiLayoutNode => ({
    style,
    measure,
    children,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    barRoom: { right: 0, bottom: 0 },
    innerWidth: 0,
});
