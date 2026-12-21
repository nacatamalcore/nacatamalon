import { traceShapes } from '../../gameobjects/shapes/shapes_state';
import type { TPolygon } from '../../gameobjects/polygon/types/t_polygon';
import type { TShapes } from '../../gameobjects/shapes/types/t_shapes';

/** The corners a drawing lies between, in its own space, before its `transform`. */
export type TFlatBounds = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * How big curves are taken to be drawn, always the same: with as many sides as they have now, a shape
 * that grows and shrinks would measure a little different each time.
 */
const SCALE = 4;

const noPaint = (): void => {};

/**
 * The corners a set of shapes or a polygon lies between, `null` when it draws nothing. A set of shapes
 * by the triangles it is drawn with, so the corners and ends of its lines are in.
 *
 * @internal
 */
export const flatBoundsOf = (drawing: TShapes | TPolygon): TFlatBounds | null => {
    const into = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const add = (x: number, y: number): void => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        into.minX = Math.min(into.minX, x); into.maxX = Math.max(into.maxX, x);
        into.minY = Math.min(into.minY, y); into.maxY = Math.max(into.maxY, y);
    };
    if (drawing.type === 'polygon') {
        for (const { x, y } of drawing.points) add(x, y);
    } else {
        traceShapes(drawing, noPaint, (ax, ay, bx, by, cx, cy) => { add(ax, ay); add(bx, by); add(cx, cy); }, SCALE);
    }
    return into.minX <= into.maxX ? into : null;
};
