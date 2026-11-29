import type { TGeometrySource } from '../../../geometry/types/t_geometry_source';

export type { TGeometrySource };

/**
 * One thing the scene needs loaded before it can be built, named by the key everything in the
 * document refers to it by.
 *
 * **The manifest exists so the loading can start before the tree does.** Every loader in this engine
 * registers its slot the moment it is asked and fills it in later, so walking this list first means
 * that by the time a sprite says "my texture is `hero`", `hero` is already there, possibly still
 * arriving. Without it, the first frame of a scene would be the frame that discovers what it needs.
 *
 * **A file is named, never inlined.** The pixels of an image, the text of a shader, the cells of a
 * map and the numbers of an effect all stay in their own file. A document that carried them would be
 * a document that goes stale the moment somebody edits the file, and a diff nobody can read.
 *
 * `key` is the name and `src` is where it is. They are usually the same string, and they are two
 * fields because they are two different jobs: one is what the scene calls it, the other is where it
 * is fetched from. Two scenes naming one file the same thing share one fetch.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TAssetEntry =
    | { type: 'geometry'; key: string; source: TGeometrySource }
    /**
     * An image. `mipmaps` when it was loaded with them (`useLoadTexture({ mipmaps: true })`), so the
     * scene loads it the same way; left out when it was not.
     */
    | { type: 'texture'; key: string; src: string; mipmaps?: true }
    /**
     * A bitmap font, which is **two** files and not one: the metrics and the sheet. Two fields
     * rather than one guessed from the other, because the loader takes both and guessing which
     * extension goes with which is the sort of rule that works until somebody names a file oddly.
     */
    | { type: 'bitmap-font'; key: string; json: string; atlas: string }
    /**
     * A vector font: one `.ttf` or `.woff`. `size` is how finely its letters are kept, left out when
     * it is the default of 48.
     */
    | { type: 'font'; key: string; src: string; size?: number }
    | { type: 'atlas'; key: string; src: string }
    | { type: 'shader'; key: string; src: string }
    | { type: 'particles'; key: string; src: string }
    | { type: 'audio'; key: string; src: string }
    /**
     * A song written as notes, a `.song` file.
     */
    | { type: 'song'; key: string; src: string }
    /**
     * Values moved over time by keys, a `.motion` file.
     */
    | { type: 'motion'; key: string; src: string }
    /**
     * A state machine written as a file, a `.machine`: loaded with the scene (or its pack) so the
     * machines its behaviours run from it start as soon as they can.
     */
    | { type: 'machine'; key: string; src: string }
    | { type: 'tilemap'; key: string; src: string }
    /**
     * A file of a kind a plugin taught the engine (`registerAssetType`), loaded with that kind. Without
     * the plugin it is left out, said once, and kept in the document when it is saved again.
     */
    | { type: 'plugin'; kind: string; key: string; src: string };
