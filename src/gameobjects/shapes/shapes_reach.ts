import { MITER_LIMIT } from './stroke';
import type { TShapes } from './types/t_shapes';

type TReach = { x: number; y: number; width: number; height: number };

/** Written over set by set: a frame allocates nothing. */
const reach: TReach = { x: 0, y: 0, width: 0, height: 0 };

/**
 * The rectangle round everything a set of shapes draws, in its own space, or `null` when it is not
 * known without working out its corners: a polygon, a line, a slice, a turned rectangle, or a number
 * that is none. A little more than they reach at most, never less. Good until the next call.
 *
 * @internal
 */
export const shapesReach = (shapes: TShapes): TReach | null => {
    const list = shapes.shapes;
    if (!Array.isArray(list)) {
        return null;
    }
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const shape of list) {
        if (shape === null || typeof shape !== 'object') {
            return null;
        }
        if (shape.visible === false) {
            continue;
        }
        let x: number;
        let y: number;
        let halfW: number;
        let halfH: number;
        if (shape.type === 'rect') {
            if ((shape.rotation ?? 0) !== 0) {
                return null;
            }
            halfW = Math.abs(shape.width) / 2;
            halfH = Math.abs(shape.height) / 2;
            x = shape.x + shape.width / 2;
            y = shape.y + shape.height / 2;
        } else if (shape.type === 'circle' || shape.type === 'ellipse') {
            if (shape.start !== undefined || shape.end !== undefined) {
                return null;
            }
            x = shape.x;
            y = shape.y;
            // Turned, an ellipse reaches no farther than its longest radius any way.
            halfW = shape.type === 'circle' ? shape.radius : Math.max(shape.radiusX, shape.radiusY);
            halfH = halfW;
        } else {
            return null;
        }
        // All of a line's width, as one drawn outside the edge takes: past a square corner, as much
        // each way. A curve of few sides has sharper ones, whose points reach up to the limit. A line
        // of no width, or less, is not drawn.
        const line = Math.max(0, shape.stroke?.width ?? 0);
        const pad = shape.type === 'rect' && !shape.radius ? line : line * MITER_LIMIT;
        if (!Number.isFinite(x + y + halfW + halfH + pad)) {
            return null;
        }
        if (x - halfW - pad < left) left = x - halfW - pad;
        if (y - halfH - pad < top) top = y - halfH - pad;
        if (x + halfW + pad > right) right = x + halfW + pad;
        if (y + halfH + pad > bottom) bottom = y + halfH + pad;
    }
    if (left > right) {
        return null;
    }
    reach.x = left;
    reach.y = top;
    reach.width = right - left;
    reach.height = bottom - top;
    return reach;
};
