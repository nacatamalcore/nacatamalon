import type { TLut } from '../../loaders/lut/types/t_lut';
import type { TPalette } from '../../loaders/palette/types/t_palette';
import type { TShader } from '../../loaders/shader/types/t_shader';
import type { TUniformSignature, TUniformValues } from '../../materials/types/t_uniforms';
import type { TPostPass } from './t_post_effect';

/**
 * What `usePostProcess` is asked for.
 *
 * There are three ways to say what the effect is, and they are the same three a material has: write
 * it here, name a file, or spread one of the engine's own.
 *
 * @example
 * ```ts
 * declare const CRT_WGSL: string;
 * declare const CRT_GLSL: string;
 *
 * usePostProcess({ fragment: CRT_WGSL, fragmentGlsl: CRT_GLSL, uniforms: { curve: 0.3 } });
 * usePostProcess({ effect: useLoadShader({ src: '/shaders/crt.wgsl' }) });
 * usePostProcess({ ...dither({ levels: POST_EFFECTS.COLOR_LEVELS.genesis }) });
 * ```
 *
 * @typeParam U The uniforms by name, worked out from `uniforms`: the effect `usePostProcess` returns
 *     keeps them, so `effect.uniforms.curve` is read back as a number.
 *
 * @category Post-processing
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPostProcessOptions<U extends TUniformValues = TUniformValues> = {
    /**
     * A name, which is what a warning about this effect will call it, and what an editor lists.
     */
    name?: string;
    /**
     * The hook, in WGSL: `fn effect(color: vec4<f32>, uv: vec2<f32>) -> vec4<f32>`.
     */
    fragment?: string;
    /**
     * The same hook in GLSL, without which the effect is WebGPU only.
     */
    fragmentGlsl?: string;
    /**
     * A file from `useLoadShader`, or the name one was loaded under. Wins over `fragment`.
     */
    effect?: TShader | string;
    /**
     * The uniforms, and what they start at. Laid **over** whatever a file or a built-in says.
     */
    uniforms?: U;
    /**
     * What kind each uniform is, when it is already known.
     *
     * Left out, it is worked out from the values, which is what a hand-written effect wants. The
     * engine's own effects pass it because they already know, and because spreading one of them in is
     * meant to be a whole effect rather than a starting point.
     */
    uniformSig?: TUniformSignature;
    /**
     * Steps run before `fragment`, for an effect that needs more than one read of the frame. Ignored
     * when `effect` names a file: a file holds one hook.
     */
    passes?: readonly TPostPass[];
    /**
     * Whether the effect reads what it showed last frame, through `sampleHistory`. Default `false`.
     */
    history?: boolean;
    /**
     * The colours to match against, from `useLoadPalette`.
     */
    palette?: TPalette | null;
    /**
     * The grading table, from `useLoadLut`. Never set alongside `palette`.
     */
    lut?: TLut | null;
    /**
     * How many pixels beyond what it is handed it draws, for its uniforms as they are: a glow its radius,
     * a shadow how far it falls. Only a filter reads it (`useFilter`), to leave that much room around
     * the object; the engine's own effects say it themselves.
     */
    reach?(uniforms: U): number;
    /**
     * For an effect that moves the picture rather than only colouring it (a curved screen): which
     * point of the picture it was handed shows at a point of the one it gives back. Both go from `-1`
     * to `1` across and down, `0` the middle. The pointer reads it, so a press lands on what is seen
     * under it and not on what would be there without the effect. Absent: nothing moves.
     */
    bend?(uniforms: U, point: { x: number; y: number }): { x: number; y: number };
    /**
     * Whether it runs at all. Default `true`.
     */
    enabled?: boolean;
};
