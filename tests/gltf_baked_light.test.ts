import { afterEach, describe, expect, it } from 'bun:test';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { createTestGame, startTestScene } from './helpers/test_game';
import { asGltf, serveGltf, TEST_QUAD } from './helpers/test_gltf';
import type { TMesh } from '../src/gameobjects/mesh/types/t_mesh';

/**
 * A model whose light is painted on its corners: colours on them and no facings in the file, the way
 * a level lit ahead of time is kept. Drawn in those colours, unlit, unless the scene says how it is
 * lit; one with facings is lit as any other.
 */

let served: { restore: () => void } | null = null;
afterEach(() => {
    served?.restore();
    served = null;
});

/** A quad with its corners painted, with or without the file's facings. */
const serveQuad = (facings: boolean): void => {
    const { normals: _, ...bare } = TEST_QUAD;
    const { json, bin } = asGltf({
        nodes: [{ name: 'Floor', primitives: [{ ...(facings ? TEST_QUAD : bare), colors: Array(16).fill(200), material: 0 }] }],
        materials: [{ baseColorFactor: [1, 1, 1, 1] }],
    });
    served = serveGltf({ '/models/floor.gltf': json, '/models/model.bin': bin });
};

const scene = (material: Record<string, unknown> = {}) => parseSceneDoc({
    format: SCENE_FORMAT,
    version: 1,
    name: 'Yard',
    assets: [{ type: 'geometry', key: 'floor', source: { kind: 'gltf', src: '/models/floor.gltf' } }],
    root: { id: 'root', name: 'Yard', transform: null, components: [{ type: 'mesh', id: 'floor-mesh', geometry: 'floor', material }], children: [] },
}, '/scenes/yard.scene');

const arrive = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const floorOf = (store: ReturnType<typeof createTestGame>['store']): TMesh =>
    store.get('world').scenes[0]!.drawables.find((one): one is TMesh => one.type === 'mesh')!;

describe('a model whose light is painted on its corners', () => {
    it('is drawn unlit, in its own colours', async () => {
        serveQuad(false);
        const { store } = createTestGame();
        startTestScene(store, 'Yard', sceneFromDoc(scene()));
        await arrive();
        expect(floorOf(store).material.lighting).toEqual({ look: 'unlit' });
    });

    it('is lit as any other when the file gives its facings', async () => {
        serveQuad(true);
        const { store } = createTestGame();
        startTestScene(store, 'Yard', sceneFromDoc(scene()));
        await arrive();
        expect(floorOf(store).material.lighting).toBeUndefined();
    });

    it('is lit as the scene says, when it says', async () => {
        serveQuad(false);
        const { store } = createTestGame();
        startTestScene(store, 'Yard', sceneFromDoc(scene({ lighting: { look: 'toon' } })));
        await arrive();
        expect(floorOf(store).material.lighting?.look).toBe('toon');
    });

    it('is saved without a lighting nobody chose, so the file says it again', async () => {
        serveQuad(false);
        const { store } = createTestGame();
        startTestScene(store, 'Yard', sceneFromDoc(scene()));
        await arrive();
        const doc = serializeScene(store.get('world').scenes[0]!);
        const written = doc.root.components[0] as { material: { lighting?: unknown } };
        expect(written.material.lighting).toBeUndefined();
    });
});
