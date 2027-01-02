import {
    createMaterial, createMesh, createMeshInstances, createPolygon, createScene, createSprite, createView, destroy, getColor,
    useCamera3d, useConeGeometry, useCubeGeometry, useCylinderGeometry, useDirectionalLight, useIcoSphereGeometry, useLines, useMask, useOverlay,
    usePlaneGeometry, usePointLight, useScreenSpace, useSelf, useSphereGeometry, useSpawn, useSpotLight, useTransform,
} from '@engine/src/index';
import { createPixels, createPixelTexture, fillCircle, fillRect } from '@engine/src/doors/pixels';
import { bloom, blur, colorAdjust, dither, dropShadow, glow, mosaic, outline, useFilter, usePostProcess, wave } from '@engine/src/doors/effects';
import type { TSceneFn } from '@engine/src/scene';

/**
 * What the captures draw: one small scene for each thing both backends do on their own (shadows,
 * masks, filters, the cuts of the effects, the order of 2D and 3D), and the ones that move, for what is
 * kept from one frame to the next. Nothing is loaded and what moves goes by the number of the frame, so
 * a scene draws the same pictures every time on the same card.
 *
 * A scene that came with a change draws on the engine before it too, or there is nothing to compare:
 * only what the public API already had is used here.
 */
export type TCaptureScene = {
    body: TSceneFn;
    msaa?: 1 | 4;
    /** The frames looked at, from 1 and in order, for one that moves. */
    seenAt?: readonly number[];
};

/** What the scene being captured does before each frame, which its body leaves here when it moves. */
export const eachFrame: { move: ((frame: number) => void) | null } = { move: null };

const COLORS = ['#ff6b1a', '#ffd23f', '#3bceac', '#0ead69', '#4d9de0', '#7768ae', '#e15554', '#f4a7bb'];

/** In many pieces: a light is worked out at the corners, and a spot falls between those of a single one. */
const Floor = (size = 40) => {
    createMesh({ geometry: usePlaneGeometry({ width: size, depth: size, widthSegments: 40, depthSegments: 40 }), tint: '#8a8a96', castShadow: false });
};

/** Something to read, painted: a font is a file, and nothing here is loaded. */
const Word = (color: string, x: number, y: number, scale: number, zIndex = 0) => {
    const rows = ['#..#.###.#.#', '####.#.#.##.', '#..#.###.#.#'];
    const word = createPixels(12, 3);
    rows.forEach((row, v) => [...row].forEach((dot, u) => { if (dot === '#') fillRect(word, u, v, 1, 1, getColor(color)); }));
    createSprite({ texture: createPixelTexture(word), transform: { x, y, scaleX: scale, scaleY: scale }, zIndex });
};

const Above = (y = 12, z = 14) => {
    useCamera3d({ projection: 'perspective', fov: 50, near: 0.1, far: 200, transform: { y, z, rotationX: -Math.atan2(y, z) } });
};

const Sun = () => {
    useDirectionalLight({ intensity: 1.1, ambient: 0.25, castShadow: true, shadowArea: 34, shadowDistance: 60, transform: { rotationX: -0.8, rotationY: 0.6 } });
};

/** Where the `i`th of a crowd stands, and how it is turned: no two alike. */
const standing = (i: number, across: number, apart: number) => ({
    x: (i % across - (across - 1) / 2) * apart,
    y: 0.6 + (i * 7 % 5) * 0.15,
    z: (Math.floor(i / across) - (across - 1) / 2) * apart,
    rotationX: i * 0.37,
    rotationY: i * 0.71,
    scaleX: 0.5 + (i % 3) * 0.2,
    scaleY: 0.6 + (i % 4) * 0.25,
    scaleZ: 0.5 + (i % 5) * 0.1,
});

/** A crowd of one shape: many more than one draw of WebGL2 takes (48), and not a round number of them. */
const Crowd: TSceneFn = () => {
    Above();
    Sun();
    Floor();
    const cube = useCubeGeometry();
    for (let i = 0; i < 169; i++) {
        createMesh({ geometry: cube, tint: getColor(COLORS[i % 8]!), transform: standing(i, 13, 1.3) });
    }
    return createScene();
};

/** Shapes by turns, every side thrown away, and runs of one, three and four: where a run ends. */
const Mixed: TSceneFn = () => {
    Above();
    Sun();
    Floor();
    const shapes = [useCubeGeometry(), useSphereGeometry({ radius: 0.5 }), useCylinderGeometry({ radius: 0.4, height: 1.2 }), useConeGeometry({ radius: 0.5, height: 1.2 })];
    const sides = (['back', 'front', 'none'] as const).map((cull) => createMaterial({ shader: 'mesh3d', cull, tint: getColor(cull === 'back' ? '#e06a4a' : cull === 'front' ? '#4a8ae0' : '#7ac74f') }));
    let n = 0;
    const put = (shape: number, side: number, count: number) => {
        for (let i = 0; i < count; i++) {
            createMesh({ geometry: shapes[shape]!, material: sides[side]!, transform: standing(n++, 9, 1.7) });
        }
    };
    for (let shape = 0; shape < 4; shape++) {
        put(shape, 0, 4);
        put(shape, 1, 1);
        put((shape + 1) % 4, 2, 5);
        put(shape, 2, 3);
        put(shape, 0, 2);
    }
    return createScene();
};

/** A spot light's shadow, whose map is in perspective. */
const Spot: TSceneFn = () => {
    Above(9, 11);
    useSpotLight({ transform: { x: -3, y: 11, z: 6, rotationX: -1.05, rotationY: -0.45 }, angle: Math.PI / 4.5, penumbra: 0.3, color: '#ffe9b0', intensity: 2, ambient: 0.15, range: 40, castShadow: true });
    Floor();
    const cube = useCubeGeometry();
    const ball = useSphereGeometry({ radius: 0.5 });
    for (let i = 0; i < 81; i++) {
        createMesh({ geometry: i % 27 < 20 ? cube : ball, tint: getColor(COLORS[i % 8]!), transform: standing(i, 9, 1.5) });
    }
    return createScene();
};

/** What casts on its own, with crowds before and after: cut out, many instances, a corner hook. */
const Alone: TSceneFn = () => {
    Above();
    Sun();
    Floor();
    const cube = useCubeGeometry();
    let n = 0;
    const row = (count: number) => {
        for (let i = 0; i < count; i++) createMesh({ geometry: cube, tint: getColor(COLORS[n % 8]!), transform: standing(n++, 8, 2) });
    };
    const bars = createPixels(16, 16);
    for (let x = 0; x < 16; x += 4) fillRect(bars, x, 0, 2, 16, getColor('#efe3c4'));
    const fence = createMaterial({ shader: 'mesh3d', texture: createPixelTexture(bars), alphaCutoff: 0.5, cull: 'none' });
    const bent = createMaterial({
        shader: 'mesh3d', tint: getColor('#ff66cc'),
        vertex: 'fn vertex(pos: vec3<f32>, ctx: VertContext) -> vec3<f32> { return pos + vec3<f32>(sin(pos.y * 3.0 + mu.time) * 0.4, 0.0, 0.0); }',
        vertexGlsl: 'vec3 vertex(vec3 pos, VertContext ctx) { return pos + vec3(sin(pos.y * 3.0 + mu.time) * 0.4, 0.0, 0.0); }',
    });
    row(6);
    createMesh({ geometry: cube, material: fence, transform: { x: -3, y: 1.2, z: 5, scaleX: 3, scaleY: 2.4, scaleZ: 0.2 } });
    row(7);
    createMesh({ geometry: useCylinderGeometry({ radius: 0.5, height: 3 }), material: bent, transform: { x: 3, y: 1.5, z: 5 } });
    row(5);
    const many = createMeshInstances({ geometry: useConeGeometry({ radius: 0.4, height: 1.4 }), capacity: 30, tint: '#66dd99' });
    for (let i = 0; i < 30; i++) many.set(i, { x: -9 + i * 0.6, y: 0.7, z: 7.5, rotationY: i, scaleX: 1, scaleY: 1 + (i % 3) * 0.3, scaleZ: 1 });
    row(9);
    return createScene();
};

/** A rectangle, a turned one, a shape, an inverted word and a soft spot. */
const Masks: TSceneFn = () => {
    const stripes = (height = 100) => {
        for (let i = 0; i < 14; i++) createSprite({ width: 8, height, tint: COLORS[i % 8]!, transform: { x: i * 8 - 52 } });
    };
    const cut = (x: number, y: number, rotation = 0) => useSpawn(() => { useTransform({ x, y, rotation }); stripes(); })();
    useMask({ rect: { x: -30, y: -20, width: 60, height: 40 } }).add(cut(55, 50));
    useMask({ rect: { x: -30, y: -20, width: 60, height: 40 } }).add(cut(160, 50, 0.5));
    const star = useSpawn(() => {
        useTransform({ x: 265, y: 55 });
        createPolygon({ points: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 18 : 44; const t = i / 5 * Math.PI; return { x: Math.cos(t) * r, y: Math.sin(t) * r }; }) });
    })();
    useMask({ by: star }).add(cut(265, 55));
    const word = useSpawn(() => { Word('#ffffff', 70, 165, 8); })();
    useMask({ by: word, invert: true }).add(cut(70, 165));
    const light = createPixels(80, 80, getColor('#000000'));
    for (let r = 39; r > 0; r--) { const l = 1 - r / 39; fillCircle(light, 40, 40, r, { r: l, g: l, b: l, a: 1 }); }
    const spot = useSpawn(() => { useTransform({ x: 230, y: 165 }); createSprite({ texture: createPixelTexture(light) }); })();
    useMask({ by: spot, soft: true, channel: 'luminance' }).add(cut(230, 165));
    return createScene();
};

/** Filters on 2D objects: one alone, two together, one inside another, one kept to its rectangle. */
const Filters: TSceneFn = () => {
    const disc = createPixels(40, 40);
    fillCircle(disc, 20, 20, 17, getColor('#ffd23f'));
    fillCircle(disc, 20, 20, 8, { r: 0, g: 0, b: 0, a: 0 });
    const ring = (x: number, y: number) => useSpawn(() => { useTransform({ x, y }); createSprite({ texture: createPixelTexture(disc) }); })();
    createSprite({ width: 320, height: 70, tint: '#243247', transform: { x: 160, y: 120 } });
    useFilter({ effects: [glow({ color: '#ffd23f', radius: 6 })] }).add(ring(50, 60));
    useFilter({ effects: [outline({ color: '#ffffff' }), dropShadow({ offset: { x: 4, y: 4 }, radius: 2 })] }).add(ring(130, 60));
    useFilter({ effects: [blur({ radius: 4 })] }).add(ring(210, 60));
    useFilter({ effects: [dither({ levels: 3 })] }).add(ring(280, 60));
    const outer = useSpawn(() => {
        const inner = ring(90, 170);
        createSprite({ width: 20, height: 20, tint: '#3bceac', transform: { x: 125, y: 170 } });
        useFilter({ effects: [glow({ color: '#4d9de0', radius: 5 })] }).add(inner);
    })();
    useFilter({ effects: [outline({ color: '#e15554', thickness: 2 })] }).add(outer);
    useFilter({ effects: [mosaic({ size: 6 })], rect: { x: -20, y: -20, width: 40, height: 40 } }).add(ring(230, 170));
    return createScene();
};

/** Filters on models among models, laid with their depth, with a shadow too. */
const DeepFilters: TSceneFn = () => {
    Above(6, 9);
    Sun();
    Floor();
    const cube = useCubeGeometry();
    for (let i = 0; i < 12; i++) createMesh({ geometry: cube, tint: getColor(COLORS[i % 8]!), transform: { x: (i % 6) * 1.8 - 4.5, y: 0.5, z: i < 6 ? 2 : -2 } });
    const gem = useIcoSphereGeometry({ radius: 0.9, subdivisions: 1 });
    for (const [x, color] of [[-3, '#ff4d6d'], [0, '#4cc9ff'], [3, '#9dff70']] as const) {
        useSpawn(() => {
            useTransform({ x, y: 1, z: 0 });
            createMesh({ geometry: gem, tint: getColor(color) });
            useFilter({ effects: [glow({ color, radius: 9 })] }).add(useSelf());
        })();
    }
    return createScene();
};

/** Effects over the whole picture, and a HUD drawn over them: the chain is cut there. */
const Effects: TSceneFn = () => {
    Above(6, 9);
    Sun();
    Floor();
    const cube = useCubeGeometry();
    for (let i = 0; i < 25; i++) createMesh({ geometry: cube, tint: getColor(COLORS[i % 8]!), transform: standing(i, 5, 1.6) });
    usePostProcess(wave());
    usePostProcess(bloom({ threshold: 0.6, intensity: 1 }));
    usePostProcess(colorAdjust({ saturation: 0.6, contrast: 1.2 }));
    useSpawn(() => {
        useScreenSpace();
        useOverlay();
        createSprite({ width: 120, height: 24, tint: '#101020', anchor: { x: 0, y: 0 }, transform: { x: 10, y: 10 }, zIndex: 50 });
        Word('#ffffff', 70, 22, 5, 51);
    })();
    return createScene();
};

/** Sprites behind and in front of models, glass, and lines in space: who is over whom. */
const Order: TSceneFn = () => {
    Above(5, 9);
    Sun();
    createSprite({ tint: '#12203a', width: 320, height: 90, anchor: { x: 0, y: 0 }, transform: { y: 20 }, zIndex: -10 });
    Floor(14);
    const cube = useCubeGeometry();
    for (let i = 0; i < 8; i++) createMesh({ geometry: cube, tint: getColor(COLORS[i]!), transform: { x: i * 1.5 - 5.2, y: 0.5, z: -1 } });
    const glass = createMaterial({ shader: 'mesh3d', alpha: 0.45, tint: getColor('#9fe8ff') });
    for (let i = 0; i < 5; i++) createMesh({ geometry: cube, material: glass, transform: { x: i * 2 - 4, y: 1, z: 1 + i * 0.4, scaleY: 2 } });
    useLines({ lines: [{ from: { x: -5, y: 2.4, z: 0 }, to: { x: 0, y: 3.2, z: 1 }, color: '#ffee55' }, { from: { x: 0, y: 3.2, z: 1 }, to: { x: 5, y: 2.4, z: 0 }, color: '#ffee55' }] });
    createSprite({ tint: '#e15554', width: 90, height: 40, transform: { x: 60, y: 190 }, zIndex: 5 });
    createSprite({ tint: '#ffd23f', width: 40, height: 40, transform: { x: 90, y: 200 }, zIndex: 6 });
    Word('#ffffff', 230, 200, 8, 7);
    return createScene();
};

/**
 * A wood that keeps still while one thing after another changes in it, each in its own way, and is
 * looked at straight after: what was kept of the frame before must not be drawn.
 */
const StillThenNot: TSceneFn = () => {
    const camera = useCamera3d({ projection: 'perspective', fov: 50, near: 0.1, far: 200, transform: { y: 12, z: 14, rotationX: -Math.atan2(12, 14) } });
    Sun();
    Floor();
    const lamp = usePointLight({ transform: { x: -4, y: 2, z: 3 }, color: '#ffb060', intensity: 3, range: 6 });
    const shapes = [useCubeGeometry(), useConeGeometry({ radius: 0.5, height: 1.2 }), useSphereGeometry({ radius: 0.5 })];
    const put = (i: number) => createMesh({ geometry: shapes[i % 3]!, tint: getColor(COLORS[i % 8]!), transform: standing(i, 12, 1.4) });
    const wood = Array.from({ length: 96 }, (_, i) => put(i));
    const cart = useSpawn(() => {
        useTransform({ x: 0, y: 2, z: 6 });
        for (let i = 0; i < 5; i++) createMesh({ geometry: shapes[i % 3]!, tint: getColor(COLORS[i]!), transform: { x: i * 1.1 - 2.2 } });
    })();
    // In the same pass as the models: a pass with no sprites has the next one send all of its own.
    const dots = Array.from({ length: 200 }, (_, i) => createSprite({ width: 5, height: 5, tint: COLORS[i % 8]!, transform: { x: 8 + (i % 50) * 6.2, y: 185 + Math.floor(i / 50) * 9 }, zIndex: 5 }));
    const more = useSpawn(() => { for (let i = 96; i < 108; i++) put(i); });
    eachFrame.move = (frame) => {
        if (frame === 8) wood[40]!.transform.y += 2;
        // So little that it is drawn in the same place of the order, where what was kept of it is.
        if (frame === 10) wood[44]!.transform.y += 0.15;
        if (frame === 11) dots[120]!.transform.y -= 14;
        if (frame === 12) cart.transform!.x = 3;
        if (frame === 16) wood[41]!.material.tint = getColor('#ffffff');
        if (frame === 20) { wood[10]!.visible = false; destroy(wood[50]!); }
        if (frame === 24) { lamp.transform.x = 5; wood[10]!.visible = true; }
        if (frame === 28) more();
        if (frame === 32) wood[60]!.geometry = shapes[1]!;
        if (frame === 36) camera.transform.x = 2;
        if (frame > 40) for (const [i, one] of wood.entries()) one.transform.rotationY! += 0.05 * (i % 4);
        if (frame > 60 && frame <= 64) camera.transform.x -= 0.5;
    };
    return createScene();
};

/**
 * Shapes by turns that slide into one another with their tops at one height, sink into the floor, and
 * shrink to nothing and back: which of two at one depth is seen is the order they are drawn in.
 */
const Touching: TSceneFn = () => {
    Above(10, 9);
    Sun();
    Floor();
    const cube = useCubeGeometry();
    const shapes = [cube, useCylinderGeometry({ radius: 0.5, height: 1 }), cube];
    const both = createMaterial({ shader: 'mesh3d', cull: 'none', tint: getColor('#ffd23f') });
    const made = Array.from({ length: 120 }, (_, i) => createMesh({
        geometry: shapes[i % 3]!, ...(i % 3 === 2 ? { material: both } : { tint: getColor(COLORS[i % 7]!) }),
        transform: { x: (i % 15) * 1.25 - 8.75, y: 0.5, z: Math.floor(i / 15) * 1.3 - 4.5 },
    }));
    const from = made.map(({ transform }) => transform.x);
    eachFrame.move = (frame) => {
        made.forEach(({ transform }, i) => {
            transform.x = from[i]! + Math.sin(frame * 0.08 + Math.floor(i / 15)) * 0.6 * (i % 2);
            if (i % 11 === 0) transform.scaleX = transform.scaleY = transform.scaleZ = Math.max(0, Math.cos(frame * 0.1 + i));
        });
    };
    return createScene();
};

/** One world seen by two cameras, one still and one going round, under sprites that start and stop. */
const TwoViews: TSceneFn = () => {
    Above();
    Sun();
    Floor();
    const shapes = [useCubeGeometry(), useConeGeometry({ radius: 0.5, height: 1.2 })];
    const made = Array.from({ length: 80 }, (_, i) => createMesh({ geometry: shapes[i % 2]!, tint: getColor(COLORS[i % 8]!), transform: standing(i, 10, 1.5) }));
    let turning: ReturnType<typeof useCamera3d> | null = null;
    createView({ x: 10, y: 10, width: 120, height: 80 }, () => { useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 200, transform: { y: 6, z: 12, rotationX: -0.45 } }); });
    createView({ x: 190, y: 10, width: 120, height: 80 }, () => { turning = useCamera3d({ projection: 'perspective', fov: 60, near: 0.1, far: 200, transform: { y: 6, z: 12, rotationX: -0.45 } }); });
    const dots = Array.from({ length: 200 }, (_, i) => createSprite({ width: 5, height: 5, tint: COLORS[i % 8]!, transform: { x: 8 + (i % 50) * 6.2, y: 185 + Math.floor(i / 50) * 9 }, zIndex: 5 }));
    eachFrame.move = (frame) => {
        if (frame > 6 && frame < 24) turning!.transform.x += 0.3;
        if (frame === 14) made[35]!.transform.y += 3;
        if (frame === 18) dots[120]!.transform.y -= 14;
        if (frame >= 22) for (let i = 0; i < 50; i++) dots[i]!.transform.y = 180 + Math.sin(i * 0.3 + frame * 0.2) * 6;
        if (frame === 30) destroy(dots[60]!);
    };
    return createScene();
};

/**
 * Every scene captured, by the name its pictures are saved under.
 */
export const SCENES: Record<string, TCaptureScene> = {
    'shadows-crowd': { body: Crowd },
    'shadows-crowd-msaa': { body: Crowd, msaa: 4 },
    'shadows-mixed': { body: Mixed },
    'shadows-spot': { body: Spot },
    'shadows-alone': { body: Alone },
    masks: { body: Masks },
    filters: { body: Filters },
    'filters-3d': { body: DeepFilters },
    effects: { body: Effects },
    order: { body: Order },
    'moving-still': { body: StillThenNot, seenAt: [7, 8, 9, 10, 11, 12, 16, 20, 24, 28, 32, 36, 37, 50, 64, 70] },
    'moving-touching': { body: Touching, seenAt: [4, 5, 12, 20, 28, 36, 52, 68] },
    'moving-views': { body: TwoViews, seenAt: [6, 7, 14, 15, 18, 22, 30, 36] },
};
