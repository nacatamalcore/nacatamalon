import { debugMarks } from './debug_marks';
import { createRecord } from '../gameobjects/create_record';
import { trackDrawableOwner, worldPlacementOf } from '../box';
import { worldPlacement3dOf } from '../box/world_placement_3d_of';
import { writeLineList } from '../gameobjects/lines/lines_state';
import { getColor } from '../color';
import { getPhysicsProviders } from '../physics/physics_provider';
import { rectsOf } from '../hitbox/collision_between';
import { sceneTilemaps } from '../gameobjects/tilemap/scene_tilemaps';
import { cellOf, eachCell, gridsOf, slopeSurfaceAt, solidAtCell } from '../physics/character/tile_cells';
import { DEBUG_COLORS } from './t_debug_draw';
import type { TDebugDraw } from './t_debug_draw';
import type { TBox } from '../box/types/t_box';
import type { TRuntimeStore } from '../store/types/t_runtime_store';
import type { TShape, TShapes } from '../gameobjects/shapes/types/t_shapes';
import type { TLine } from '../gameobjects/lines/lines_state';
import type { TLines } from '../gameobjects/lines/types/t_lines';
import type { TDrawable } from '../gameobjects/types';
import type { TCollider2d, TCollider3d } from '../physics/types/t_physics';
import { shapeOwnerOf } from '../physics/shape_owner';
import { isBehindSplash } from '../splash/behind_splash';
import { modelShapesOf, piecesOf } from '../scene/document/model_shapes';
import { meshEdgesOf } from './mesh_edges';
import { fromEuler } from '../math/quat';
import { LINE_VERTEX_FLOATS } from '../render/shared/line_vertex';
import type { TGeometry } from '../geometry';

/**
 * What the debug mode draws in each scene: one set of flat shapes and one of lines in space, on the
 * scene's root, made the first time and kept.
 */
type TOverlay = { shapes: TShapes; lines: TLines | null };

const overlays = new WeakMap<TBox, TOverlay>();

/** What the debug mode added to a scene, which a scene written down leaves out. */
const ours = debugMarks;

/**
 * Whether a drawable is the debug mode's, which is no part of what the scene is.
 *
 * @internal
 */
export const isDebugDrawable = (drawable: TDrawable): boolean => ours.has(drawable);

/** Where the debug drawing sits among what a scene draws: above all of it. */
const ON_TOP = 1_000_000;

const overlayOf = (store: TRuntimeStore, scene: TBox): TOverlay => {
    let overlay = overlays.get(scene);
    if (overlay === undefined) {
        const shapes: TShapes = createRecord('shapes', {
            name: 'debug',
            transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
            shapes: [],
            tint: getColor('white'),
            zIndex: ON_TOP,
            destroyed: false,
        });
        ours.add(shapes);
        scene.drawables.push(shapes);
        trackDrawableOwner(shapes, scene, store);
        overlay = { shapes, lines: null };
        overlays.set(scene, overlay);
    }
    return overlay;
};

/** Lines in space for a scene, made the first time something three-dimensional is drawn. */
const linesOf = (store: TRuntimeStore, scene: TBox, overlay: TOverlay): TLines => {
    if (overlay.lines === null) {
        const lines: TLines = createRecord('lines', {
            name: 'debug',
            transform: { x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 },
            zIndex: ON_TOP,
            visible: true,
            destroyed: false,
        }) as TLines;
        writeLineList(lines, []);
        ours.add(lines);
        scene.drawables.push(lines);
        trackDrawableOwner(lines, scene, store);
        overlay.lines = lines;
    }
    return overlay.lines;
};

/** A thin outline in a colour. */
const stroke = (color: string) => ({ width: 1, color });

/**
 * A pen for one scene and one frame: what is drawn with it is collected, and handed to the scene's
 * overlay at the end.
 */
const penFor = (): { draw: TDebugDraw; shapes: TShape[]; lines: TLine[]; runs: Float32Array[] } => {
    const shapes: TShape[] = [];
    const lines: TLine[] = [];
    // Lines in space already written as numbers: a level's triangles (`meshLinesOf`).
    const runs: Float32Array[] = [];
    const draw: TDebugDraw = {
        rect: (x, y, width, height, color, rotation = 0) => {
            shapes.push({ type: 'rect', x: x - width / 2, y: y - height / 2, width, height, rotation, stroke: stroke(color) });
        },
        circle: (x, y, radius, color) => {
            shapes.push({ type: 'circle', x, y, radius, stroke: stroke(color) });
        },
        line: (x1, y1, x2, y2, color) => {
            shapes.push({ type: 'line', points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], stroke: stroke(color) });
        },
        polygon: (points, color) => {
            if (points.length < 2) return;
            shapes.push({ type: 'line', points: points.map((point) => ({ x: point.x, y: point.y })), closed: true, stroke: stroke(color) });
        },
        line3d: (from, to, color) => {
            lines.push({ from: { ...from }, to: { ...to }, color });
        },
    };
    return { draw, shapes, lines, runs };
};

/** The colour of a body by how it moves, or as a sensor. */
const colorOf = (body: { body: string; sensor: boolean }): string =>
    body.sensor ? DEBUG_COLORS.sensor : body.body === 'dynamic' ? DEBUG_COLORS.moving : body.body === 'kinematic' ? DEBUG_COLORS.driven : DEBUG_COLORS.still;

/** A flat collider of the full simulation, from what the object keeps, where the object is. */
const drawBody2d = (box: TBox, collider: TCollider2d, color: string, draw: TDebugDraw): void => {
    const at = worldPlacementOf(box);
    if (collider.shape === 'rect') {
        draw.rect(at.x, at.y, collider.width * Math.abs(at.scaleX), collider.height * Math.abs(at.scaleY), color, at.rotation);
    } else if (collider.shape === 'circle') {
        const radius = collider.radius * Math.max(Math.abs(at.scaleX), Math.abs(at.scaleY));
        draw.circle(at.x, at.y, radius, color);
        // A spoke, so a turning wheel is seen to turn.
        draw.line(at.x, at.y, at.x + Math.cos(at.rotation) * radius, at.y + Math.sin(at.rotation) * radius, color);
    } else {
        const cos = Math.cos(at.rotation);
        const sin = Math.sin(at.rotation);
        draw.polygon(collider.vertices.map(([vx, vy]) => {
            const x = vx * at.scaleX;
            const y = vy * at.scaleY;
            return { x: at.x + x * cos - y * sin, y: at.y + x * sin + y * cos };
        }), color);
    }
};

/** A shape's own turn inside its object, or `null` for none. */
const shapeTurnOf = (turn: readonly [number, number, number] | undefined): readonly [number, number, number, number] | null =>
    turn === undefined || turn.every((angle) => angle === 0) ? null : fromEuler(turn[0], turn[1], turn[2]);

/** Turns a point by a quaternion. */
const rotate = (q: readonly [number, number, number, number], v: { x: number; y: number; z: number }) => {
    const [qx, qy, qz, qw] = q;
    const tx = 2 * (qy * v.z - qz * v.y);
    const ty = 2 * (qz * v.x - qx * v.z);
    const tz = 2 * (qx * v.y - qy * v.x);
    return {
        x: v.x + qw * tx + (qy * tz - qz * ty),
        y: v.y + qw * ty + (qz * tx - qx * tz),
        z: v.z + qw * tz + (qx * ty - qy * tx),
    };
};

/** A shape's points measured once: the smallest box about them, as `[minX, minY, minZ, maxX, maxY, maxZ]`. */
const boundsOfPoints = new WeakMap<Float32Array, readonly number[]>();

const boundsOf = (positions: Float32Array): readonly number[] => {
    let bounds = boundsOfPoints.get(positions);
    if (bounds === undefined) {
        const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (let i = 0; i + 2 < positions.length; i += 3) {
            for (let a = 0; a < 3; a++) {
                b[a] = Math.min(b[a]!, positions[i + a]!);
                b[a + 3] = Math.max(b[a + 3]!, positions[i + a]!);
            }
        }
        bounds = b;
        boundsOfPoints.set(positions, bounds);
    }
    return bounds;
};

/**
 * The shapes a hull or a mesh collider is made of, by its shape's key: the shape the game loaded, or
 * every piece of a model file (the one its key names) once the file is here. None while there is
 * nothing of it yet.
 */
const shapePiecesOf = (store: TRuntimeStore, key: string): TGeometry[] => {
    const geometry = store.get('assets').geometries.get(key);
    if (geometry?.positions != null) return [geometry];
    const shape = modelShapesOf(store).get(key);
    return shape === undefined || shape.model.status !== 'ready' ? [] : piecesOf(shape).map((part) => part.geometry);
};

/** The box about the points a hull is made of, by its shape's key. `null` while there is nothing of it yet. */
const pointsBoundsOf = (store: TRuntimeStore, key: string): readonly number[] | null => {
    const all = shapePiecesOf(store, key).flatMap((piece) => piece.positions ?? []).filter((points) => points.length >= 3).map(boundsOf);
    if (all.length === 0) return null;
    return [0, 1, 2].map((a) => Math.min(...all.map((b) => b[a]!))).concat([3, 4, 5].map((a) => Math.max(...all.map((b) => b[a]!))));
};

/** A mesh collider's lines as last placed, and the place and colour they were placed for. */
const meshLines = new WeakMap<TBox, { made: string; edges: readonly Float32Array[]; vertices: Float32Array }>();

/**
 * A mesh collider's triangles as lines in space, written as numbers: every edge of every piece
 * (`meshEdgesOf`), placed as the physics places the shape (`toWorld`). Placed again only when its
 * object moves or its colour changes: a level stays put.
 */
const meshLinesOf = (
    store: TRuntimeStore,
    box: TBox,
    key: string,
    toWorld: (x: number, y: number, z: number) => { x: number; y: number; z: number },
    color: string,
): Float32Array | null => {
    const edges = shapePiecesOf(store, key).map(meshEdgesOf);
    if (edges.length === 0) return null;
    // Where three of its points land says where all of them do: placed again only when they move.
    const marks = [toWorld(0, 0, 0), toWorld(1, 0, 0), toWorld(0, 1, 0), toWorld(0, 0, 1)];
    const made = [...marks.flatMap((p) => [p.x, p.y, p.z]), color].join(',');
    const kept = meshLines.get(box);
    if (kept !== undefined && kept.made === made && kept.edges.length === edges.length && kept.edges.every((one, i) => one === edges[i])) return kept.vertices;
    const { r, g, b, a } = getColor(color);
    const vertices = new Float32Array((edges.reduce((sum, one) => sum + one.length, 0) / 3) * LINE_VERTEX_FLOATS);
    let at = 0;
    for (const run of edges) {
        for (let i = 0; i < run.length; i += 3) {
            const p = toWorld(run[i]!, run[i + 1]!, run[i + 2]!);
            vertices[at] = p.x;
            vertices[at + 1] = p.y;
            vertices[at + 2] = p.z;
            vertices[at + 3] = r;
            vertices[at + 4] = g;
            vertices[at + 5] = b;
            vertices[at + 6] = a;
            at += LINE_VERTEX_FLOATS;
        }
    }
    meshLines.set(box, { made, edges, vertices });
    return vertices;
};

/**
 * A collider in space, as lines: a box's edges, a ball's three rings, a capsule's rings and sides,
 * a mesh its triangles (into `runs`, already numbers: a level is thousands of them), and a hull the
 * box about its points.
 */
const drawBody3d = (store: TRuntimeStore, box: TBox, collider: TCollider3d, offset: readonly [number, number, number], turn: readonly [number, number, number] | undefined, color: string, draw: TDebugDraw, runs: Float32Array[]): void => {
    const pose = worldPlacement3dOf(box);
    const s = pose.scale;
    const own = shapeTurnOf(turn);
    // As the physics places it: grown along its own sides, turned about its middle, its middle where
    // its offset is (grown with the object), then the object's place and turn.
    const toWorld = (x: number, y: number, z: number) => {
        const shape = own === null ? { x: x * s.x, y: y * s.y, z: z * s.z } : rotate(own, { x: x * s.x, y: y * s.y, z: z * s.z });
        const local = { x: offset[0] * s.x + shape.x, y: offset[1] * s.y + shape.y, z: offset[2] * s.z + shape.z };
        const turned = rotate(pose.quaternion, local);
        return { x: pose.position.x + turned.x, y: pose.position.y + turned.y, z: pose.position.z + turned.z };
    };
    const ring = (radius: number, y: number, plane: 'xz' | 'xy' | 'yz') => {
        const steps = 16;
        for (let i = 0; i < steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            const b = ((i + 1) / steps) * Math.PI * 2;
            const at = (angle: number) => plane === 'xz'
                ? toWorld(Math.cos(angle) * radius, y, Math.sin(angle) * radius)
                : plane === 'xy' ? toWorld(Math.cos(angle) * radius, y + Math.sin(angle) * radius, 0) : toWorld(0, y + Math.cos(angle) * radius, Math.sin(angle) * radius);
            draw.line3d(at(a), at(b), color);
        }
    };
    // The twelve edges of a box, from its least corner to its greatest: corners that differ in one coordinate.
    const edges = (lo: readonly number[], hi: readonly number[]) => {
        const corners = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => [x, y, z] as const)));
        const at = ([x, y, z]: readonly [number, number, number]) => toWorld(x ? hi[0]! : lo[0]!, y ? hi[1]! : lo[1]!, z ? hi[2]! : lo[2]!);
        for (const a of corners) {
            for (const b of corners) {
                const differ = Number(a[0] !== b[0]) + Number(a[1] !== b[1]) + Number(a[2] !== b[2]);
                if (differ === 1 && (a[0] < b[0] || a[1] < b[1] || a[2] < b[2])) draw.line3d(at(a), at(b), color);
            }
        }
    };
    if (collider.shape === 'box') {
        const half = collider.size.map((size) => size / 2);
        edges(half.map((h) => -h), half);
    } else if (collider.shape === 'mesh') {
        const lines = meshLinesOf(store, box, collider.geometry, toWorld, color);
        if (lines !== null) runs.push(lines);
    } else if (collider.shape === 'hull') {
        const bounds = pointsBoundsOf(store, collider.geometry);
        if (bounds !== null) edges(bounds.slice(0, 3), bounds.slice(3));
    } else if (collider.shape === 'sphere') {
        ring(collider.radius, 0, 'xz');
        ring(collider.radius, 0, 'xy');
        ring(collider.radius, 0, 'yz');
    } else if (collider.shape === 'capsule') {
        const half = Math.max(0, collider.height / 2 - collider.radius);
        const r = collider.radius;
        // Its two ends' rings and four sides, along its axis: Y unless it lies along X or Z.
        const axis = collider.axis ?? 'y';
        const lay = (a: number, along: number, b: number) => axis === 'x' ? toWorld(along, a, b) : axis === 'z' ? toWorld(a, b, along) : toWorld(a, along, b);
        const steps = 16;
        for (const end of [half, -half]) {
            for (let i = 0; i < steps; i++) {
                const from = (i / steps) * Math.PI * 2;
                const to = ((i + 1) / steps) * Math.PI * 2;
                draw.line3d(lay(Math.cos(from) * r, end, Math.sin(from) * r), lay(Math.cos(to) * r, end, Math.sin(to) * r), color);
            }
        }
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            draw.line3d(lay(a * r, -half, b * r), lay(a * r, half, b * r), color);
        }
    }
};

/**
 * The tiles of a scene's maps that stop things: the edges of the solid regions (only where a solid
 * cell meets one that is not, so a wall of tiles is one outline and not a grid), the tops of ledges,
 * and the surfaces of slopes.
 */
const drawTiles = (store: TRuntimeStore, scene: TBox, draw: TDebugDraw): void => {
    for (const grid of gridsOf(sceneTilemaps(store, scene), () => {})) {
        eachCell([grid], grid.x, grid.y, grid.x + grid.map.width * grid.w, grid.y + grid.map.height * grid.h, (_grid, column, row, left, top) => {
            const cell = cellOf(grid.map, column, row);
            const right = left + grid.w;
            const bottom = top + grid.h;
            if (cell.solid) {
                if (!solidAtCell(grid, column, row - 1)) draw.line(left, top, right, top, DEBUG_COLORS.tile);
                if (!solidAtCell(grid, column, row + 1)) draw.line(left, bottom, right, bottom, DEBUG_COLORS.tile);
                if (!solidAtCell(grid, column - 1, row)) draw.line(left, top, left, bottom, DEBUG_COLORS.tile);
                if (!solidAtCell(grid, column + 1, row)) draw.line(right, top, right, bottom, DEBUG_COLORS.tile);
            } else if (cell.slope !== undefined) {
                draw.line(left, slopeSurfaceAt(cell.slope, left, top, grid.w, grid.h, left), right, slopeSurfaceAt(cell.slope, left, top, grid.w, grid.h, right), DEBUG_COLORS.tile);
            } else if (cell.oneWay) {
                draw.line(left, top, right, top, DEBUG_COLORS.ledge);
            }
        });
    }
};

/**
 * What the engine itself knows to draw in a scene: the colliders of the full simulation, flat and in
 * space, from what each object keeps; every hitbox; and the tiles that stop things. A physics draws
 * the rest from its provider.
 */
const drawScene = (store: TRuntimeStore, scene: TBox, draw: TDebugDraw, runs: Float32Array[]): void => {
    const visit = (box: TBox): void => {
        if (box.destroyed) return;
        const body = box.physics;
        if (body?._type === 'physics-body-2d' && body.collider !== null) drawBody2d(box, body.collider, colorOf(body), draw);
        if (body?._type === 'physics-body-3d' && body.collider !== null) drawBody3d(store, box, body.collider, body.offset, body.rotation, colorOf(body), draw, runs);
        // A collision shape, where its own object is, in its body's colour (a sensor of its own
        // shows as one); one with no body is nothing, and is not drawn as if it were.
        const shape = box.collisionShape;
        if (shape !== null) {
            const owner = shapeOwnerOf(box, shape._type === 'collision-shape-2d' ? '2d' : '3d')?.physics;
            if (owner !== undefined && owner !== null && owner._type !== 'retro-body-2d') {
                const color = colorOf({ body: owner.body, sensor: shape.sensor ?? owner.sensor });
                if (shape._type === 'collision-shape-2d') drawBody2d(box, shape.collider, color, draw);
                else drawBody3d(store, box, shape.collider, shape.offset, shape.rotation, color, draw, runs);
            }
        }
        if (box.hitboxes.length > 0) {
            for (const rect of rectsOf(box)) draw.rect(rect.cx, rect.cy, rect.hx * 2, rect.hy * 2, DEBUG_COLORS.hitbox, rect.rotation);
        }
        for (const child of box.children) visit(child);
    };
    visit(scene);
    drawTiles(store, scene, draw);
    for (const provider of getPhysicsProviders()) provider.drawDebug?.(scene, draw);
};

/**
 * Draws, or stops drawing, what every scene is made of, for the frame about to be shown: called once
 * the updates are over. Off, the overlays already made are hidden and cost nothing more.
 *
 * @internal
 */
export const updateDebug = (store: TRuntimeStore): void => {
    const on = store.get('config').debug;
    for (const scene of store.get('world').scenes) {
        if (!on) {
            const overlay = overlays.get(scene);
            if (overlay !== undefined) {
                overlay.shapes.visible = false;
                if (overlay.lines !== null) overlay.lines.visible = false;
            }
            continue;
        }
        if (scene.held || isBehindSplash(store, scene)) continue;
        const overlay = overlayOf(store, scene);
        const pen = penFor();
        drawScene(store, scene, pen.draw, pen.runs);
        overlay.shapes.shapes = pen.shapes;
        overlay.shapes.visible = true;
        const drawn = pen.lines.length > 0 || pen.runs.some((run) => run.length > 0);
        if (drawn || overlay.lines !== null) {
            const lines = linesOf(store, scene, overlay);
            writeLineList(lines, pen.lines, pen.runs);
            lines.visible = drawn;
        }
    }
};
