import type { TColor } from '../../../color';
import type { TSkeletalClip, TSkeleton } from '../../../animation';
import type { TGeometry } from '../../../geometry';
import type { TLoadStatus } from '../../types/t_load_status';
import type { TTexture } from '../../texture/types/t_texture';
import type { TMaterialOcclusion, TMaterialUvTransformRecord, TTextureWrap } from '../../../materials';

/**
 * One drawable piece of a model: a shape and the surface it wears.
 *
 * A model file is one piece surprisingly rarely. A vehicle is a body, glass and tyres; a character
 * is skin, hair and clothes. Each of those is a piece here because each wears a different surface,
 * and a surface is the thing that cannot be shared: merging them would mean choosing one picture
 * for all of it.
 *
 * @category Assets & loading
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TGltfPart = {
    /**
     * The name of the piece it came from, or `''` when it was never given one.
     */
    name: string;
    /**
     * The name of the surface it wears, or `''`. It is often the only thing telling two pieces of
     * one model apart: a windscreen and the body around it are usually the same piece of the file
     * and differ only in this.
     */
    material: string;
    geometry: TGeometry;
    /**
     * The picture on it, or `null` for a plain coloured surface.
     */
    texture: TTexture | null;
    tint: TColor;
    emissive: TColor;
    /**
     * The picture its glow comes through, or `null` when the glow is the same all over.
     */
    emissiveTexture: TTexture | null;
    /**
     * Where the light from all around is kept out of its creases, as the file says, or `null` when
     * it says nothing.
     */
    occlusion: TMaterialOcclusion | null;
    /**
     * Whether the file says it is seen through, whatever its colour's alpha: a picture with
     * see-through parts is the usual reason, and nothing else would tell.
     */
    transparent: boolean;
    /**
     * Whether the file says both sides of it are seen. Drawn with `cull: 'none'` unless the game
     * says otherwise.
     */
    doubleSided: boolean;
    /**
     * The alpha below which its picture is cut out, when the file says it is (`alphaMode: 'MASK'`):
     * a leaf, a fence. Drawn with that `alphaCutoff` unless the game says otherwise; `null` when the
     * file cuts nothing.
     */
    alphaCutoff: number | null;
    /**
     * What its picture does past its edge, as the file says: repeating, unless it says otherwise.
     */
    wrap: { u: TTextureWrap; v: TTextureWrap };
    /**
     * How its pictures are laid moved, as the file says (`KHR_texture_transform` on its colour
     * picture), or `null` when it does not move them. Laid so unless the game says otherwise.
     */
    uvTransform: TMaterialUvTransformRecord | null;
    /**
     * The bones that move it, or `null` when nothing does.
     */
    skeleton: TSkeleton | null;
    /**
     * Whether its light is painted on its corners: colours on them and no facings in the file, the
     * way a level lit ahead of time is kept. Drawn unlit, in those colours, unless the game says how
     * it is lit: the engine's light on top would darken it twice, and facings it had to guess would
     * speckle it.
     */
    bakedLight: boolean;
};

/**
 * A model loaded from a file, and everything it takes to draw it.
 *
 * You get it back at once, still loading, and the pieces appear in `parts` when the file arrives.
 * Hand it to `createModel` straight away: what it shows turns up by itself.
 *
 * @category Assets & loading
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TGltfModel = {
    readonly type: 'gltf';
    /**
     * What it is kept under in this game. The `src` unless a `key` was given.
     */
    key: string;
    src: string;
    status: TLoadStatus;
    /**
     * Its drawable pieces, in the order the file lists them. Empty until it arrives.
     */
    parts: TGltfPart[];
    /**
     * The rigs it holds. Nearly always none or one, but a file is allowed more and a few do.
     *
     * A model holds them rather than a part, because a clip is free to move bones of several at
     * once and playing it has to reach all of them.
     */
    skeletons: TSkeleton[];
    /**
     * The movements it came with, by name. Empty for a model nobody animated.
     */
    clips: Record<string, TSkeletalClip>;
};
