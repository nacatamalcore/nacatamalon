import { describe, expect, it } from 'bun:test';
import { solveUi, uiLayoutNode } from '../src/ui/solve_ui';

const box = (width: number, height: number) => () => ({ width, height });
const rect = (n: { x: number; y: number; width: number; height: number }) => [n.x, n.y, n.width, n.height];

/** Words of a natural width that wrap into lines of 10 at a narrower one. */
const words = (natural: number) => (maxWidth: number | undefined) =>
    maxWidth === undefined || maxWidth >= natural ? { width: natural, height: 10 } : { width: maxWidth, height: Math.ceil(natural / Math.max(1, maxWidth)) * 10 };

describe('solveUi', () => {
    it('wraps a text inside a column held by its maxWidth, and stacks the next one below it', () => {
        const long = uiLayoutNode({}, [], words(300));
        const short = uiLayoutNode({}, [], words(20));
        const column = uiLayoutNode({ maxWidth: 100 }, [long, short]);
        solveUi(column, null, true);
        expect(rect(long)).toEqual([0, 0, 100, 30]);
        expect(rect(short)).toEqual([0, 30, 100, 10]);
        expect(column.height).toBe(40);
    });

    it('keeps a centred label no wider than its column, wrapped', () => {
        const label = uiLayoutNode({}, [], words(400));
        const column = uiLayoutNode({ width: 160, alignItems: 'center' }, [label]);
        solveUi(column, null, true);
        expect(rect(label)).toEqual([0, 0, 160, 30]);
    });

    it('measures a deep UI in a handful of steps, not one per way of asking', () => {
        let calls = 0;
        const leaf = () => uiLayoutNode({}, [], (maxWidth) => {
            calls += 1;
            return maxWidth !== undefined && maxWidth < 300 ? { width: maxWidth, height: 20 * Math.ceil(300 / Math.max(1, maxWidth)) } : { width: 300, height: 20 };
        });
        let node = leaf();
        for (let depth = 0; depth < 10; depth++) {
            node = uiLayoutNode({ direction: depth % 2 ? 'row' : 'column', alignItems: 'center', maxWidth: 200 - depth }, [node, leaf()]);
        }
        solveUi(uiLayoutNode({ width: 400 }, [node]), { width: 800, height: 600 }, true);
        expect(calls).toBeLessThan(200);
    });

    it('shares from the sizes before the limits, which apply to what comes out', () => {
        const a = uiLayoutNode({ width: 0, grow: 1, minWidth: 40 });
        const b = uiLayoutNode({ width: 0, grow: 1 });
        solveUi(uiLayoutNode({ width: 100, height: 10, direction: 'row' }, [a, b]), null, true);
        expect([a.width, b.width]).toEqual([50, 50]);
        const c = uiLayoutNode({ width: 100, shrink: 1, maxWidth: 80 });
        const d = uiLayoutNode({ width: 100, shrink: 1 });
        solveUi(uiLayoutNode({ width: 100, height: 10, direction: 'row' }, [c, d]), null, true);
        expect([c.width, d.width]).toEqual([50, 50]);
    });

    it('lets a box held by maxWidth grow as tall as its wrapped words, over its minHeight', () => {
        const label = uiLayoutNode({}, [], words(120));
        const column = uiLayoutNode({ maxWidth: 35, minHeight: 12 }, [label]);
        solveUi(column, null, true);
        expect(column.height).toBe(40);
        expect(label.height).toBe(40);
    });

    it('freezes only the limits on the side the total went, so a row still adds up', () => {
        const a = uiLayoutNode({ width: 0, grow: 1, maxWidth: 30 });
        const b = uiLayoutNode({ width: 0, grow: 1, minWidth: 80 });
        solveUi(uiLayoutNode({ width: 100, height: 10, direction: 'row' }, [a, b]), null, false);
        expect([a.width, b.width]).toEqual([20, 80]);
    });

    it('leaves a share of an unknown room as auto in the last pass too', () => {
        const label = uiLayoutNode({ width: '50%' }, [], words(80));
        const fixed = uiLayoutNode({ width: 100, height: 10 });
        const column = uiLayoutNode({}, [label, fixed]);
        const root = uiLayoutNode({ width: 200, height: 100, alignItems: 'center' }, [column]);
        solveUi(root, null, true);
        expect(rect(label)).toEqual([0, 0, 100, 10]);
        expect(fixed.y).toBe(10);
    });

    it('leaves a share auto inside a row whose own width is its content\'s, nested or not', () => {
        const fixed = () => uiLayoutNode({ width: 20, height: 8 });
        const label = () => uiLayoutNode({ width: '50%' }, [], words(89));
        const alone = uiLayoutNode({ direction: 'row', alignItems: 'start' }, [fixed(), label()]);
        solveUi(alone, null, false);
        const inner = uiLayoutNode({ direction: 'row', alignItems: 'start' }, [fixed(), label()]);
        solveUi(uiLayoutNode({ direction: 'row', alignItems: 'start' }, [inner]), null, false);
        expect(inner.children[1].width).toBe(alone.children[1].width);
        expect(inner.children[1].width).toBe(89);
    });

    it('shares from what auto children need before their limits', () => {
        const a = uiLayoutNode({ grow: 1, minWidth: 40 });
        const b = uiLayoutNode({ grow: 1 });
        solveUi(uiLayoutNode({ width: 100, height: 10, direction: 'row' }, [a, b]), null, false);
        expect([a.width, b.width]).toEqual([50, 50]);
    });

    it('lays a column out again when a stretched child wraps to another height', () => {
        const a = uiLayoutNode({ width: 300, height: 10 });
        const c = uiLayoutNode({ width: '50%' }, [], words(200));
        const b = uiLayoutNode({}, [c]);
        const d = uiLayoutNode({ height: 10 });
        const root = uiLayoutNode({}, [a, b, d]);
        solveUi(root, null, true);
        expect(d.y + d.height).toBeLessThanOrEqual(root.height);
        expect(d.y).toBe(b.y + b.height);
    });

    it('shrinks two alike texts alike when one has a maxWidth it never reaches', () => {
        const a = uiLayoutNode({ maxWidth: 80 }, [], words(89));
        const b = uiLayoutNode({}, [], words(89));
        solveUi(uiLayoutNode({ width: 100, height: 40, direction: 'row' }, [a, b]), null, false);
        expect([a.width, b.width]).toEqual([50, 50]);
    });

    it('reads a padding of less than none as none', () => {
        const kid = uiLayoutNode({}, [], () => ({ width: 10, height: 10 }));
        const root = uiLayoutNode({ padding: -2 }, [kid]);
        solveUi(root, null, true);
        expect(rect(root)).toEqual([0, 0, 10, 10]);
    });

    it('gives the room a grown child cannot take to the others', () => {
        const capped = uiLayoutNode({ grow: 1, maxWidth: 20 });
        const free = uiLayoutNode({ grow: 1 });
        const row = uiLayoutNode({ width: 100, height: 10, direction: 'row' }, [capped, free]);
        solveUi(row, null, true);
        expect([capped.width, free.width]).toEqual([20, 80]);
    });

    it('stacks children in a column by default, stretched across', () => {
        const a = uiLayoutNode({}, [], box(20, 10));
        const b = uiLayoutNode({}, [], box(30, 8));
        const root = uiLayoutNode({ padding: 4, gap: 2 }, [a, b]);
        solveUi(root, null, true);
        expect(rect(root)).toEqual([0, 0, 38, 28]);
        expect(rect(a)).toEqual([4, 4, 30, 10]);
        expect(rect(b)).toEqual([4, 16, 30, 8]);
    });

    it('pushes a row to both ends with space-between, in a root as wide as the screen', () => {
        const hp = uiLayoutNode({}, [], box(24, 8));
        const score = uiLayoutNode({}, [], box(40, 8));
        const hud = uiLayoutNode({ width: '100%', height: '100%', direction: 'row', justifyContent: 'space-between', alignItems: 'start', padding: 8 }, [hp, score]);
        solveUi(hud, { width: 320, height: 180 }, true);
        expect(rect(hud)).toEqual([0, 0, 320, 180]);
        expect(rect(hp)).toEqual([8, 8, 24, 8]);
        expect(rect(score)).toEqual([272, 8, 40, 8]);
    });

    it('centres a fixed window in the screen', () => {
        const win = uiLayoutNode({ width: 120, height: 60 });
        const screen = uiLayoutNode({ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center' }, [win]);
        solveUi(screen, { width: 320, height: 180 }, true);
        expect(rect(win)).toEqual([100, 60, 120, 60]);
    });

    it('shares the room left over by grow, with edges on whole pixels', () => {
        const kids = [0, 1, 2].map(() => uiLayoutNode({ grow: 1 }));
        const row = uiLayoutNode({ width: 100, height: 10, direction: 'row' }, kids);
        solveUi(row, null, true);
        expect(kids.map((k) => k.width)).toEqual([33, 34, 33]);
        expect(kids.map((k) => k.x)).toEqual([0, 33, 67]);
    });

    it('takes a percentage of the parent room, and treats it as auto when the room is unknown', () => {
        const half = uiLayoutNode({ width: '50%' }, [], box(10, 10));
        const fixed = uiLayoutNode({ width: 200, direction: 'row', alignItems: 'start' }, [half]);
        solveUi(fixed, null, true);
        expect(half.width).toBe(100);

        const loose = uiLayoutNode({ width: '50%' }, [], box(10, 10));
        const auto = uiLayoutNode({ direction: 'row' }, [loose]);
        solveUi(auto, null, true);
        expect(loose.width).toBe(10);
    });

    it('never shrinks a box in a column below its content: the column overflows instead', () => {
        // Bubbles of words, as tall as their lines, in a column too short for them all.
        const a = uiLayoutNode({}, [], words(30));
        const b = uiLayoutNode({}, [], words(300));
        const column = uiLayoutNode({ width: 100, height: 30 }, [a, b]);
        solveUi(column, null, true);
        expect([a.height, b.height]).toEqual([10, 30]);
        expect(b.y).toBe(10);
        // Unless told it may be smaller: a minHeight of its own, 0 too.
        const c = uiLayoutNode({ minHeight: 0 }, [], words(30));
        const d = uiLayoutNode({ minHeight: 0 }, [], words(300));
        solveUi(uiLayoutNode({ width: 100, height: 30 }, [c, d]), null, true);
        expect(c.height + d.height).toBe(30);
        // And a box that clips what it holds: it can be smaller than it, that is what it is for.
        const e = uiLayoutNode({}, [], words(30));
        const f = uiLayoutNode({ overflow: 'scroll' }, [], words(300));
        solveUi(uiLayoutNode({ width: 100, height: 30 }, [e, f]), null, true);
        expect([e.height, f.height]).toEqual([10, 20]);
    });

    it('shrinks children that do not fit, by their size', () => {
        const a = uiLayoutNode({ width: 100, shrink: 1 });
        const b = uiLayoutNode({}, [], box(50, 10));
        const row = uiLayoutNode({ width: 120, height: 10, direction: 'row' }, [a, b]);
        solveUi(row, null, true);
        expect([a.width, b.width]).toEqual([80, 40]);
    });

    it('keeps a size written as a number when the others do not fit, unless told to shrink', () => {
        const a = uiLayoutNode({ width: 100 });
        const b = uiLayoutNode({}, [], box(50, 10));
        const row = uiLayoutNode({ width: 120, height: 10, direction: 'row' }, [a, b]);
        solveUi(row, null, true);
        expect([a.width, b.width]).toEqual([100, 20]);
    });

    it('keeps min and max', () => {
        const a = uiLayoutNode({ grow: 1, maxWidth: 30 });
        const b = uiLayoutNode({ grow: 1 });
        const row = uiLayoutNode({ width: 100, height: 10, direction: 'row' }, [a, b]);
        solveUi(row, null, true);
        expect(a.width).toBe(30);
        const tiny = uiLayoutNode({ minWidth: 40, minHeight: 12 });
        solveUi(tiny, null, true);
        expect([tiny.width, tiny.height]).toEqual([40, 12]);
    });

    it('wraps a text at the room it is given, which makes it taller', () => {
        // 6 pixels a letter, 8 a line, 60 letters.
        const words = (max: number | undefined) => {
            const perLine = max === undefined ? 60 : Math.max(1, Math.floor(max / 6));
            return { width: Math.min(60, perLine) * 6, height: Math.ceil(60 / perLine) * 8 };
        };
        const text = uiLayoutNode({ grow: 1 }, [], words);
        const portrait = uiLayoutNode({ width: 32, height: 32 });
        const dialog = uiLayoutNode({ width: 200, direction: 'row', gap: 8, padding: 8, alignItems: 'start' }, [portrait, text]);
        solveUi(dialog, null, true);
        expect(text.width).toBe(144);
        expect(text.height).toBe(24);
        expect(dialog.height).toBe(48);
    });

    it('reads padding as [vertical, horizontal] and [top, right, bottom, left]', () => {
        const a = uiLayoutNode({ padding: [2, 6] }, [], box(10, 10));
        solveUi(a, null, true);
        expect([a.width, a.height]).toEqual([22, 14]);
        const b = uiLayoutNode({ padding: [1, 2, 3, 4] }, [], box(10, 10));
        solveUi(b, null, true);
        expect([b.width, b.height]).toEqual([16, 14]);
    });

    it('spreads children evenly and around', () => {
        const kids = () => [uiLayoutNode({ width: 10, height: 10 }), uiLayoutNode({ width: 10, height: 10 })];
        const evenly = kids();
        solveUi(uiLayoutNode({ width: 50, height: 10, direction: 'row', justifyContent: 'space-evenly' }, evenly), null, true);
        expect(evenly.map((k) => k.x)).toEqual([10, 30]);
        const around = kids();
        solveUi(uiLayoutNode({ width: 60, height: 10, direction: 'row', justifyContent: 'space-around' }, around), null, true);
        expect(around.map((k) => k.x)).toEqual([10, 40]);
    });

    it('stretches children of an auto row to the tallest one', () => {
        const tall = uiLayoutNode({ width: 10, height: 30 });
        const short = uiLayoutNode({ width: 10 });
        const row = uiLayoutNode({ direction: 'row' }, [tall, short]);
        solveUi(row, null, true);
        expect(short.height).toBe(30);
    });

    it('leaves fractions alone when not snapping', () => {
        const kids = [0, 1, 2].map(() => uiLayoutNode({ grow: 1 }));
        solveUi(uiLayoutNode({ width: 100, height: 10, direction: 'row' }, kids), null, false);
        expect(kids[1].x).toBeCloseTo(33.333, 2);
    });
});

describe('solveUi, phase 2: wrap, margins, absolute, aspect ratio', () => {
    const slot = () => uiLayoutNode({}, [], box(30, 20));

    it('wraps a row onto lines that fit, with its gaps across and between lines', () => {
        const slots = [0, 1, 2, 3, 4].map(slot);
        const grid = uiLayoutNode({ direction: 'row', wrap: true, width: 100, columnGap: 4, rowGap: 6 }, slots);
        solveUi(grid, null, true);
        // 30 + 4 + 30 + 4 + 30 = 98 fits; the fourth goes underneath.
        expect(slots.map(rect)).toEqual([[0, 0, 30, 20], [34, 0, 30, 20], [68, 0, 30, 20], [0, 26, 30, 20], [34, 26, 30, 20]]);
        expect(grid.height).toBe(46);
    });

    it('stays one line when it does not wrap, however long', () => {
        const slots = [0, 1, 2, 3, 4].map(slot);
        const row = uiLayoutNode({ direction: 'row', width: 100 }, slots);
        solveUi(row, null, true);
        expect(slots.every((each) => each.y === 0)).toBe(true);
    });

    it('places its lines with alignContent, and stretches them to share the room', () => {
        const centred = [0, 1, 2].map(slot);
        solveUi(uiLayoutNode({ direction: 'row', wrap: true, width: 60, height: 100, alignContent: 'center' }, centred), null, true);
        // Two lines of 20: 40 tall, 60 over, 30 above.
        expect(centred.map((each) => each.y)).toEqual([30, 30, 50]);
        const stretched = [0, 1, 2].map(() => uiLayoutNode({}, [], box(30, 20)));
        solveUi(uiLayoutNode({ direction: 'row', wrap: true, width: 60, height: 100, alignContent: 'stretch' }, stretched), null, true);
        // Each line 50 tall, and the slots (stretched by alignItems) fill it.
        expect(stretched.map(rect)).toEqual([[0, 0, 30, 50], [30, 0, 30, 50], [0, 50, 30, 50]]);
    });

    it('puts room around a child with its margin, along and across, and counts it in its parent\'s size', () => {
        const a = uiLayoutNode({ margin: [2, 4] }, [], box(10, 10));
        const b = uiLayoutNode({ margin: 3 }, [], box(10, 10));
        const row = uiLayoutNode({ direction: 'row', alignItems: 'start' }, [a, b]);
        solveUi(row, null, true);
        expect(rect(a)).toEqual([4, 2, 10, 10]);
        expect(rect(b)).toEqual([4 + 10 + 4 + 3, 3, 10, 10]);
        expect([row.width, row.height]).toEqual([4 + 10 + 4 + 3 + 10 + 3, 16]);
    });

    it('stretches a child across less its margins, and lets one less than none pull it over', () => {
        const a = uiLayoutNode({ margin: [0, 5] }, [], box(10, 10));
        const b = uiLayoutNode({ margin: [-4, 0, 0, 0] }, [], box(10, 10));
        const column = uiLayoutNode({ width: 50 }, [a, b]);
        solveUi(column, null, true);
        expect(rect(a)).toEqual([5, 0, 40, 10]);
        expect(rect(b)).toEqual([0, 6, 50, 10]);
    });

    it('places an absolute child by its offsets, taking no room from the others', () => {
        const label = uiLayoutNode({}, [], box(40, 10));
        const badge = uiLayoutNode({ position: 'absolute', top: -3, right: -3 }, [], box(8, 8));
        const button = uiLayoutNode({ padding: 4 }, [label, badge]);
        solveUi(button, null, true);
        // Its size is the label's and its padding only.
        expect([button.width, button.height]).toEqual([48, 18]);
        expect(rect(label)).toEqual([4, 4, 40, 10]);
        expect(rect(badge)).toEqual([48 + 3 - 8, -3, 8, 8]);
    });

    it('stretches an absolute child between two offsets, and reads shares of its parent\'s size', () => {
        const bar = uiLayoutNode({ position: 'absolute', left: 10, right: 10, bottom: 0, height: 4 });
        const dot = uiLayoutNode({ position: 'absolute', left: '50%', top: '25%', margin: [0, 0, 0, -2] }, [], box(4, 4));
        const panel = uiLayoutNode({ width: 100, height: 40 }, [bar, dot]);
        solveUi(panel, null, true);
        expect(rect(bar)).toEqual([10, 36, 80, 4]);
        expect(rect(dot)).toEqual([48, 10, 4, 4]);
    });

    it('works the height out from the width with aspectRatio, given, stretched, or from its content', () => {
        const given = uiLayoutNode({ width: 32, aspectRatio: 1 });
        const stretched = uiLayoutNode({ aspectRatio: 16 / 9 });
        const column = uiLayoutNode({ width: 160 }, [given, stretched]);
        solveUi(column, null, true);
        // Given 32 wide but stretched across too: the width written wins, then its height follows.
        expect([given.width, given.height]).toEqual([32, 32]);
        expect([stretched.width, stretched.height]).toEqual([160, 90]);
        const content = uiLayoutNode({ aspectRatio: 2 }, [], box(40, 5));
        solveUi(uiLayoutNode({ alignItems: 'start' }, [content]), null, true);
        expect([content.width, content.height]).toEqual([40, 20]);
    });

    it('keeps the room an aspectRatio height takes, for the ones after it and its parent', () => {
        const pictured = uiLayoutNode({ aspectRatio: 2 }, [], box(40, 5));
        const after = uiLayoutNode({}, [], box(10, 10));
        const column = uiLayoutNode({ alignItems: 'start' }, [pictured, after]);
        solveUi(column, null, true);
        expect(rect(pictured)).toEqual([0, 0, 40, 20]);
        expect(rect(after)).toEqual([0, 20, 10, 10]);
        expect(column.height).toBe(30);
    });

    it('keeps the shape of an aspectRatio box whose height its limits change: the width follows', () => {
        const capped = uiLayoutNode({ aspectRatio: 2, maxHeight: 10 }, [], box(40, 5));
        const raised = uiLayoutNode({ aspectRatio: 2, minHeight: 30 }, [], box(40, 5));
        solveUi(uiLayoutNode({ alignItems: 'start' }, [capped, raised]), null, true);
        expect([capped.width, capped.height]).toEqual([20, 10]);
        expect([raised.width, raised.height]).toEqual([60, 30]);
    });

    it('keeps the room along of an aspectRatio child stretched across a wrapped line', () => {
        const pictured = uiLayoutNode({ aspectRatio: 2 }, [], box(40, 5));
        const after = uiLayoutNode({}, [], box(10, 10));
        const row = uiLayoutNode({ direction: 'row', wrap: true, alignContent: 'stretch', width: 100, height: 100 }, [pictured, after]);
        solveUi(row, null, true);
        expect(rect(pictured)).toEqual([0, 0, 40, 100]);
        expect(rect(after)).toEqual([40, 0, 10, 100]);
    });

    it('works the width out from the height with aspectRatio, and keeps both when both are written', () => {
        const tall = uiLayoutNode({ height: 30, aspectRatio: 2 });
        const both = uiLayoutNode({ width: 10, height: 10, aspectRatio: 4 });
        const row = uiLayoutNode({ direction: 'row', alignItems: 'start' }, [tall, both]);
        solveUi(row, null, true);
        expect([tall.width, tall.height]).toEqual([60, 30]);
        expect([both.width, both.height]).toEqual([10, 10]);
    });
});

describe('parseUiStyle', () => {
    it('reads what a file or a form writes, and drops what means nothing', async () => {
        const { parseUiStyle } = await import('../src/ui/parse_ui_style');
        expect(parseUiStyle({ width: '120', height: '50%', padding: '2 6', gap: '4', direction: 'row', alignItems: 'nope', basis: 'auto' }))
            .toEqual({ width: 120, height: '50%', padding: [2, 6], gap: 4, direction: 'row', basis: 'auto' });
        expect(parseUiStyle({ padding: [1, 2, 3, 4], width: 'wide', grow: -2 })).toEqual({ padding: [1, 2, 3, 4], grow: 0 });
        expect(parseUiStyle({ padding: '1 2 3' })).toEqual({});
    });

    it('reads wrapping, margins, absolute places and a ratio, keeping margins and offsets below none', async () => {
        const { parseUiStyle } = await import('../src/ui/parse_ui_style');
        expect(parseUiStyle({
            wrap: true, alignContent: 'space-between', rowGap: '3', columnGap: 2, margin: '-2 4', position: 'absolute', top: '-3', left: '50%', right: 'x', aspectRatio: '1.5',
        })).toEqual({ wrap: true, alignContent: 'space-between', rowGap: 3, columnGap: 2, margin: [-2, 4], position: 'absolute', top: -3, left: '50%', aspectRatio: 1.5 });
        expect(parseUiStyle({ wrap: 'yes', alignContent: 'middle', position: 'fixed', aspectRatio: 0, margin: [1, 2, 3] })).toEqual({});
    });

    it('reads how its pictures fit and whether it keeps clear of the notch', async () => {
        const { parseUiStyle } = await import('../src/ui/parse_ui_style');
        expect(parseUiStyle({ fit: 'cover', fitScale: 'whole', safeArea: true })).toEqual({ fit: 'cover', fitScale: 'whole', safeArea: true });
        expect(parseUiStyle({ fit: 'stretch', fitScale: 2, safeArea: 'yes' })).toEqual({});
    });

    it('reads how a box that scrolls feels, kept in range', async () => {
        const { parseUiStyle } = await import('../src/ui/parse_ui_style');
        expect(parseUiStyle({
            scrollbarSpace: 'keep', scrollInertia: false, scrollDeceleration: '2', scrollBounce: true, scrollWheelSpeed: '-1', pictureDrag: 'across',
        })).toEqual({ scrollbarSpace: 'keep', scrollInertia: false, scrollDeceleration: 1, scrollBounce: true, scrollWheelSpeed: 0, pictureDrag: 'across' });
        expect(parseUiStyle({ scrollbarSpace: 'side', scrollInertia: 'yes', pictureDrag: 'both', scrollDeceleration: 'slow' })).toEqual({});
    });

    it('reads a share as the layout does, and writes it plainly', async () => {
        const { parseUiStyle } = await import('../src/ui/parse_ui_style');
        expect(parseUiStyle({ width: '.5%', height: '1e1%', minWidth: '12abc%' })).toEqual({ width: '0.5%', height: '10%' });
    });
});

describe('solveUi, columns', () => {
    const slot = (style = {}) => uiLayoutNode(style, [], box(10, 20));

    it('shares its width in equal columns, filled left to right and on to the next row', () => {
        const slots = [0, 1, 2, 3].map(() => slot());
        const grid = uiLayoutNode({ columns: 3, width: 100, gap: 5 }, slots);
        solveUi(grid, null, true);
        expect(slots.map(rect)).toEqual([[0, 0, 30, 20], [35, 0, 30, 20], [70, 0, 30, 20], [0, 25, 30, 20]]);
        expect(grid.height).toBe(45);
    });

    it('is as wide as its widest child in every column when it has no width, its last row short or not', () => {
        const slots = [slot(), uiLayoutNode({}, [], box(24, 20))];
        const grid = uiLayoutNode({ columns: 3, gap: 2 }, slots);
        solveUi(uiLayoutNode({ alignItems: 'start' }, [grid]), null, true);
        expect(grid.width).toBe(24 * 3 + 4);
        expect(slots.map(rect)).toEqual([[0, 0, 24, 20], [26, 0, 24, 20]]);
    });

    it('makes each row as tall as its tallest, and a square child as tall as its column is wide', () => {
        const slots = [slot(), uiLayoutNode({}, [], box(10, 50)), slot()];
        solveUi(uiLayoutNode({ columns: 2, width: 100 }, slots), null, true);
        expect(slots.map(rect)).toEqual([[0, 0, 50, 50], [50, 0, 50, 50], [0, 50, 50, 20]]);
        const square = uiLayoutNode({ aspectRatio: 1 });
        solveUi(uiLayoutNode({ columns: 4, width: 100 }, [square]), null, true);
        expect(rect(square)).toEqual([0, 0, 25, 25]);
    });

    it('keeps a width of its own in its column, placed by justifyContent, with margins and shares', () => {
        const own = [slot({ width: 20 }), slot({ width: '50%' }), slot({ margin: 5 })];
        solveUi(uiLayoutNode({ columns: 3, width: 120, justifyContent: 'center' }, own), null, true);
        expect(own.map(rect)).toEqual([[10, 0, 20, 30], [50, 0, 20, 30], [85, 5, 30, 20]]);
    });

    it('never shares by grow nor breaks on no child, and wraps words at the column', () => {
        const grown = [slot({ grow: 3 }), slot()];
        solveUi(uiLayoutNode({ columns: 2, width: 100 }, grown), null, true);
        expect(grown.map((each) => each.width)).toEqual([50, 50]);
        const empty = uiLayoutNode({ columns: 2, padding: 3 });
        solveUi(uiLayoutNode({ alignItems: 'start' }, [empty]), null, true);
        expect([empty.width, empty.height]).toEqual([6, 6]);
        const label = uiLayoutNode({}, [], words(100));
        solveUi(uiLayoutNode({ columns: 2, width: 100 }, [label]), null, true);
        expect(rect(label)).toEqual([0, 0, 50, 20]);
    });

    it('is as wide as its children need whatever their basis, a share counting from no column made of them', () => {
        const based = uiLayoutNode({ width: 20, height: 5, basis: 100 });
        const byBasis = uiLayoutNode({ columns: 2 }, [based]);
        solveUi(byBasis, null, true);
        expect([byBasis.width, based.width]).toEqual([40, 20]);
        const share = uiLayoutNode({ width: '50%' }, [uiLayoutNode({ width: 20, height: 5 })]);
        const byShare = uiLayoutNode({ columns: 2 }, [share]);
        solveUi(byShare, null, true);
        expect([byShare.width, share.width]).toEqual([40, 20]);
    });

    it('reads columns whole, from one up', async () => {
        const { parseUiStyle } = await import('../src/ui/parse_ui_style');
        expect(parseUiStyle({ columns: '4' })).toEqual({ columns: 4 });
        expect(parseUiStyle({ columns: 2.7 })).toEqual({ columns: 2 });
        expect(parseUiStyle({ columns: 0 })).toEqual({});
    });
});
