import type { TGeometry } from '../../geometry';
import type { TGltfModel, TGltfPart } from '../../loaders';
import type { TRuntimeStore } from '../../store';

/**
 * A shape from a model file is not like the others: it only exists once the file is here, and the
 * scene is built before that. So the manifest notes which file and which piece each key means, and
 * whatever names one of these keys (a mesh, a collider) is given its pieces when the file lands.
 *
 * @internal
 */
export type TModelShape = { model: TGltfModel; node: string | undefined; occurrence: number };

const modelShapes = new WeakMap<TRuntimeStore, Map<string, TModelShape>>();

/**
 * The model shapes a game's scenes named, by the key their manifests gave them.
 *
 * @param store The game.
 * @returns Its shapes by key, to read or to add to.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const modelShapesOf = (store: TRuntimeStore): Map<string, TModelShape> => {
    let shapes = modelShapes.get(store);
    if (shapes === undefined) {
        shapes = new Map();
        modelShapes.set(store, shapes);
    }
    return shapes;
};

/** Which of the pieces of its name a piece is, from 0, as the file was read. */
export const occurrenceOf = (source: TGeometry['source']): number =>
    source?.kind === 'gltf' ? source.occurrence ?? 0 : 0;

/**
 * The pieces a model shape means, once its file is here: every piece for the whole file (no `node`),
 * or the one piece named. None when the one named is not in the file.
 *
 * @param shape The shape, as a manifest named it.
 * @returns Its pieces, in the file's order.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const piecesOf = ({ model, node, occurrence }: TModelShape): TGltfPart[] => {
    if (node === undefined) return model.parts;
    const part = model.parts.find((one) => one.name === node && occurrenceOf(one.geometry.source) === occurrence);
    return part === undefined ? [] : [part];
};
