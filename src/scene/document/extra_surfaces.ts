import type { TMesh } from '../../gameobjects/mesh/types/t_mesh';

/**
 * The meshes a scene made for the other pieces of a whole model: one mesh of the document names the
 * file, and each piece after the first is drawn by a mesh of its own on the same box, made when the
 * file lands. They are the document's one mesh: nothing writes them down as more, they sit where it
 * sits, show when it shows and go when it goes.
 */
const extrasByMesh = new WeakMap<TMesh, TMesh[]>();
const extras = new WeakSet<TMesh>();

/**
 * Makes a mesh one more piece of a whole model drawn by `main`: placed by the very same placement
 * (one object, so nothing to keep in step), shown when `main` is, and gone with it.
 *
 * @param main The mesh the document wrote, wearing the first piece.
 * @param extra The mesh made for another piece.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const addExtraSurface = (main: TMesh, extra: TMesh): void => {
    extra.transform = main.transform;
    Object.defineProperty(extra, 'visible', {
        get: () => main.visible,
        set: (shown: boolean) => { main.visible = shown; },
        enumerable: true,
        configurable: true,
    });
    extras.add(extra);
    extrasByMesh.set(main, [...(extrasByMesh.get(main) ?? []), extra]);
};

/**
 * The meshes drawing the other pieces of the whole model `main` draws, or none.
 *
 * @param main A mesh.
 * @returns Its other pieces, in the file's order.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const extrasOf = (main: TMesh): readonly TMesh[] => extrasByMesh.get(main) ?? [];

/**
 * Whether a mesh was made for another piece of a whole model, rather than written in a document.
 *
 * @param mesh The mesh.
 * @returns `true` for one a scene made for a piece after the first.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const isExtraSurface = (mesh: TMesh): boolean => extras.has(mesh);
