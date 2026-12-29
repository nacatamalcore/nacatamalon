import type { TDrawMaterial } from '../interface';
import type { TTextureWrap } from '../../materials/types/t_material';

/**
 * What a model's picture does past its edge, each way, with the default filled in.
 *
 * One place for it, because both backends turn it into a sampler of their own and they have to
 * agree on what nothing written means: repeating, which is what a model's file almost always asks.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const textureWrapOf = (material: Pick<TDrawMaterial, 'wrap'>): { u: TTextureWrap; v: TTextureWrap } => {
    const wrap = material.wrap ?? 'repeat';
    return typeof wrap === 'string' ? { u: wrap, v: wrap } : { u: wrap.u, v: wrap.v };
};

/** The wrap a model's occlusion picture was given, or the colour picture's. */
export const occlusionWrap = (material: Pick<TDrawMaterial, 'wrap' | 'occlusion'>): TDrawMaterial['wrap'] => material.occlusion?.wrap ?? material.wrap;

/**
 * What a model's occlusion picture does past its edge: its own, or the colour picture's when it
 * says nothing.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const occlusionWrapOf = (material: Pick<TDrawMaterial, 'wrap' | 'occlusion'>): { u: TTextureWrap; v: TTextureWrap } =>
    textureWrapOf({ wrap: occlusionWrap(material) });

/**
 * Every thing a model's picture can do past its edge, for a backend making one sampler for each.
 *
 * @internal
 */
export const TEXTURE_WRAPS: readonly TTextureWrap[] = ['repeat', 'clamp', 'mirror'];

/**
 * The name a way of reading a picture is kept under: its filter, and its edge each way. The same in
 * both backends, so the two tables of samplers are keyed alike.
 *
 * @internal
 */
export const wrapKey = (filter: 'nearest' | 'linear', u: TTextureWrap, v: TTextureWrap): string => `${filter} ${u} ${v}`;

/** The names already made, by filter and by edge: a scene asks for the same few for every model. */
const keys = { nearest: new Map<TTextureWrap, Map<TTextureWrap, string>>(), linear: new Map<TTextureWrap, Map<TTextureWrap, string>>() };

/**
 * The name for a material's picture, as `wrapKey` of `textureWrapOf` gives it, making nothing once it
 * has been made: it is asked for every model of every frame.
 *
 * @internal
 */
export const wrapKeyOf = (filter: 'nearest' | 'linear', given: TDrawMaterial['wrap']): string => {
    const wrap = given ?? 'repeat';
    const u = typeof wrap === 'string' ? wrap : wrap.u;
    const v = typeof wrap === 'string' ? wrap : wrap.v;
    let across = keys[filter].get(u);
    if (across === undefined) {
        across = new Map();
        keys[filter].set(u, across);
    }
    let key = across.get(v);
    if (key === undefined) {
        key = wrapKey(filter, u, v);
        across.set(v, key);
    }
    return key;
};
