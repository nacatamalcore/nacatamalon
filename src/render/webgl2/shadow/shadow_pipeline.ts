import { compileProgram } from '../utils/compile_program';
import { cullOf } from '../../shared/cull_of';
import { MESH_JOINTS_UNIT } from '../bindings';
import { SHADOW_DEPTH_BIAS, SHADOW_SLOPE_BIAS, SHADOW_MAP_SIZE } from '../../shared/light_space';
import {
    SHADOW_CUT_FRAGMENT_GLSL, SHADOW_CUT_INSTANCED_VERTEX_GLSL, SHADOW_CUT_SKINNED_VERTEX_GLSL, SHADOW_CUT_VERTEX_GLSL, SHADOW_FRAGMENT_GLSL,
    SHADOW_INSTANCED_VERTEX_GLSL, SHADOW_SKINNED_VERTEX_GLSL, SHADOW_VERTEX_GLSL, shadowTogetherVertexGlsl,
} from './shadow_shader';
import { instancesOf } from '../../shared/mesh_instances';
import { NO_EYE } from '../../shared/eye';
import { textureWrapOf, wrapKey } from '../../shared/texture_wrap';
import { toGlTexture } from '../texture';
import { toGlClip } from '../mesh/depth_range';
import { bindMaterialMaps, FEWEST_TOGETHER, vertexArrayFor } from '../mesh/draw_meshes';
import type { TDrawMesh } from '../../interface';
import type { TMeshPipeline } from '../mesh/types/t_mesh_pipeline';
import type { TShadowMap } from './shadow_map';
import type { TEye } from '../../shared/eye';

/**
 * The most casters drawn in one go: the same limit as the models' (see `BATCH_SIZES`), and what fits
 * in the numbers every card gives a corner stage.
 *
 * @internal
 */
export const MOST_CASTERS_TOGETHER = 48;

/**
 * One compiled program and the three places numbers go into it.
 */
type TShadowProgram = {
    program: WebGLProgram;
    lightViewProj: WebGLUniformLocation | null;
    model: WebGLUniformLocation | null;
    joints: WebGLUniformLocation | null;
    /** Only in a program that cuts a caster out of its picture. */
    texture: WebGLUniformLocation | null;
    cut: WebGLUniformLocation | null;
};

/**
 * Everything the shadow pass draws with on this card: two programs, and the light's matrix in this
 * card's own depth range.
 *
 * Built the first time a frame has a light asking to cast, next to the map itself. Two programs and
 * not one because a model that bends has to cast **the pose it is in**, and the bone blend happens
 * in the corner stage.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createShadowPipeline = (gl: WebGL2RenderingContext) => {
    const locate = (program: WebGLProgram): TShadowProgram => ({
        program,
        lightViewProj: gl.getUniformLocation(program, 'uLightViewProj'),
        model: gl.getUniformLocation(program, 'uModel'),
        joints: gl.getUniformLocation(program, 'uJoints'),
        texture: gl.getUniformLocation(program, 'uTexture'),
        cut: gl.getUniformLocation(program, 'uCut'),
    });

    const plain = locate(compileProgram(gl, SHADOW_VERTEX_GLSL, SHADOW_FRAGMENT_GLSL, 'shadow'));
    const bending = locate(compileProgram(gl, SHADOW_SKINNED_VERTEX_GLSL, SHADOW_FRAGMENT_GLSL, 'shadow skinned'));

    // A caster cut out of its picture (`alphaCutoff`) reads that picture too: two more programs,
    // made the first time one casts.
    let cutting: { plain: TShadowProgram; bending: TShadowProgram } | null = null;
    const cutPrograms = (): { plain: TShadowProgram; bending: TShadowProgram } => {
        cutting ??= {
            plain: locate(compileProgram(gl, SHADOW_CUT_VERTEX_GLSL, SHADOW_CUT_FRAGMENT_GLSL, 'shadow cut')),
            bending: locate(compileProgram(gl, SHADOW_CUT_SKINNED_VERTEX_GLSL, SHADOW_CUT_FRAGMENT_GLSL, 'shadow cut skinned')),
        };
        return cutting;
    };

    // A model drawn as many instances of its shape casts every one of them: two more programs, made
    // the first time one casts, whole and cut out of its picture.
    const many: { plain: TShadowProgram | null; cut: TShadowProgram | null } = { plain: null, cut: null };
    const instancedProgram = (cuts: boolean): TShadowProgram => {
        if (cuts) {
            return many.cut ??= locate(compileProgram(gl, SHADOW_CUT_INSTANCED_VERTEX_GLSL, SHADOW_CUT_FRAGMENT_GLSL, 'shadow cut instanced'));
        }
        return many.plain ??= locate(compileProgram(gl, SHADOW_INSTANCED_VERTEX_GLSL, SHADOW_FRAGMENT_GLSL, 'shadow instanced'));
    };

    // The light's matrix in this card's range, kept between frames: one matrix for the whole frame,
    // however many models cast into it.
    const lightClip = new Float32Array(16);
    // What the map being drawn already has set, so a caster like the one before it sets only what
    // differs: a frame of thousands of casters spent most of its shadows sending the same light
    // matrix again. A program keeps the numbers it was given, so the light's is sent to each
    // program once a map (`sentFor` holds the map it was sent for).
    let mapNumber = 0;
    const sentFor = new WeakMap<WebGLProgram, number>();
    let cullNow: 'back' | 'front' | 'none' = 'back';
    let vaoNow: WebGLVertexArrayObject | null = null;

    // The run of casters alike being gathered to be drawn in one go: the same shape and the same side
    // thrown away, each with its own matrix in `models`. A shadow has no colour, so nothing else can
    // tell two apart. Nothing is set on the card while it gathers.
    const run = { count: 0, vao: null as WebGLVertexArrayObject | null, cull: 'back' as 'back' | 'front' | 'none', indexCount: 0, indexType: 0 };
    const models = new Float32Array(MOST_CASTERS_TOGETHER * 16);
    // `null` until a run long enough is drawn, and `false` on a card that could not build it, where
    // every caster is drawn alone from then on.
    let together: TShadowProgram | false | null = null;
    const togetherProgram = (): TShadowProgram | null => {
        if (together === null) {
            try {
                const program = compileProgram(gl, shadowTogetherVertexGlsl(MOST_CASTERS_TOGETHER), SHADOW_FRAGMENT_GLSL, 'shadow together');
                together = { ...locate(program), model: gl.getUniformLocation(program, 'uModels') };
            } catch (error) {
                console.warn('[NacatamalOn] WebGL2: shadows alike are drawn one by one on this card.', error);
                together = false;
            }
        }
        return together === false ? null : together;
    };

    const setCull = (cull: 'back' | 'front' | 'none'): void => {
        if (cull === cullNow) {
            return;
        }
        if (cull === 'none') {
            gl.disable(gl.CULL_FACE);
        } else {
            if (cullNow === 'none') {
                gl.enable(gl.CULL_FACE);
            }
            gl.cullFace(cull === 'front' ? gl.FRONT : gl.BACK);
        }
        cullNow = cull;
    };
    const setVertexArray = (vao: WebGLVertexArrayObject): void => {
        if (vaoNow !== vao) {
            gl.bindVertexArray(vao);
            vaoNow = vao;
        }
    };
    const setProgram = (shader: { program: WebGLProgram; lightViewProj: WebGLUniformLocation | null }): void => {
        gl.useProgram(shader.program);
        if (sentFor.get(shader.program) !== mapNumber) {
            gl.uniformMatrix4fv(shader.lightViewProj, false, lightClip);
            sentFor.set(shader.program, mapNumber);
        }
    };

    /**
     * Draws the run gathered, if there is one, and leaves none: fewer than `FEWEST_TOGETHER` one
     * after another, and more in one go.
     */
    const drawRun = (): void => {
        const count = run.count;
        if (count === 0) {
            return;
        }
        run.count = 0;
        const shared = count < FEWEST_TOGETHER ? null : togetherProgram();
        setCull(run.cull);
        setProgram(shared ?? plain);
        setVertexArray(run.vao!);
        if (shared !== null) {
            gl.uniformMatrix4fv(shared.model, false, models, 0, count * 16);
            gl.drawElementsInstanced(gl.TRIANGLES, run.indexCount, run.indexType, 0, count);
            return;
        }
        for (let k = 0; k < count; k++) {
            gl.uniformMatrix4fv(plain.model, false, models, k * 16, 16);
            gl.drawElements(gl.TRIANGLES, run.indexCount, run.indexType, 0);
        }
    };

    return {
        /**
         * Points everything at the map and clears it, ready for casters.
         *
         * The bias is the same pair of numbers the other card is given and means the same thing by
         * them. Core never calls this at all on this card, so the same scene stripes itself here and
         * not there, with nothing in the game to blame.
         */
        begin: (map: TShadowMap, lightViewProj: Float32Array): void => {
            lightClip.set(lightViewProj);
            toGlClip(lightClip);
            mapNumber++;
            cullNow = 'back';
            vaoNow = null;
            // A run left by a frame that stopped half way (it threw) belonged to that frame.
            run.count = 0;

            gl.bindFramebuffer(gl.FRAMEBUFFER, map.framebuffer);
            gl.viewport(0, 0, SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LESS);
            gl.depthMask(true);
            // Everything that would be drawn casts what it shows, which is the same word the pass
            // that lights the scene uses.
            gl.enable(gl.CULL_FACE);
            gl.cullFace(gl.BACK);
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(SHADOW_SLOPE_BIAS, SHADOW_DEPTH_BIAS);
            // Cleared to the far plane: nothing has been seen along any line out of the light yet.
            gl.clearDepth(1);
            gl.clear(gl.DEPTH_BUFFER_BIT);
        },

        /**
         * Draws one caster into the map, and says whether it drew.
         *
         * One with nothing of its own but where it stands is not drawn at once: it joins the run of
         * casters alike before it, or opens one, drawn by `rest` or `end` if nothing draws it before.
         *
         * `time`, `width` and `height` are what a material's corner hook is told, as in the pass that
         * lights the scene.
         */
        draw: (meshes: TMeshPipeline, mesh: TDrawMesh, model: Float32Array, time = 0, width = 0, height = 0, eye: TEye = NO_EYE): boolean => {
            const made = meshes.arraysMade;
            const vao = vertexArrayFor(gl, meshes, mesh);
            // Making one left none bound.
            if (meshes.arraysMade !== made) {
                vaoNow = null;
            }
            if (vao === null || mesh.geometry === null || mesh.geometry.indexCount === 0) {
                return false;
            }
            // Drawn as many: every instance casts, from the run its vertex array already points at.
            const instances = instancesOf(mesh);
            if (instances !== null && instances.count <= 0) {
                return false;
            }

            // The side its material throws away, here as in the pass that lights the scene: a leaf
            // drawn on both sides casts from both.
            const cull = cullOf(mesh);
            const indexType = mesh.geometry.indexType === 'uint32' ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;

            const bends = instances === null && mesh.skeleton !== null && mesh.geometry.skinBuffer !== null;
            const surface = mesh.material;
            // Cut out of its picture, by the same alpha and cutoff the model is drawn with.
            const cuts = (surface.alphaCutoff ?? 0) > 0;
            // A hook that moves the corners moves them here too, or the map holds the shape the file
            // made and that flat ghost shadows the model wherever the hook takes it behind. Cut out,
            // a colour hook casts through its own shader too: what it leaves out is left out here.
            const effect = (surface.vertexGlsl !== null || (cuts && surface.fragmentGlsl !== null)) && mesh.geometry.detailBuffer !== null
                ? meshes.materials.get(surface, bends, cull, instances !== null)
                : null;
            const hooked = effect !== null && !effect.failed ? meshes.materials.shadow(surface, bends, cuts, instances !== null) : null;
            // Whole, and with no bones: drawn with the ones alike beside it.
            if (hooked === null && !cuts && !bends && instances === null) {
                if (run.count === MOST_CASTERS_TOGETHER || run.vao !== vao || run.cull !== cull
                    || run.indexCount !== mesh.geometry.indexCount || run.indexType !== indexType) {
                    drawRun();
                    run.vao = vao;
                    run.cull = cull;
                    run.indexCount = mesh.geometry.indexCount;
                    run.indexType = indexType;
                }
                models.set(model, run.count * 16);
                run.count++;
                return true;
            }
            drawRun();
            setCull(cull);
            // Cut by its picture alone: a material with no hooks, or one whose shadow the card refused.
            const cutters = cuts && hooked === null && instances === null ? cutPrograms() : null;
            const shader = hooked
                ?? (instances !== null ? instancedProgram(cuts) : cutters !== null ? (bends ? cutters.bending : cutters.plain) : bends ? bending : plain);
            setProgram(shader);
            gl.uniformMatrix4fv(shader.model, false, model);
            if (hooked !== null) {
                meshes.materials.bind(effect!, surface.uniforms ?? {}, null, time, width, height, surface.uvTransform);
                // Read by the cut, or by a corner hook that moves the corners by a map. A shadow that
                // only moves its corners by numbers binds none, as before.
                if (hooked.bindsMaps) {
                    bindMaterialMaps(gl, meshes, surface, hooked.mapNames);
                }
            }
            if (cuts) {
                const picture = surface.texture;
                const ready = picture !== null && picture.status === 'ready' && picture.gpu !== null;
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, ready ? toGlTexture(picture.gpu!) : meshes.whiteTexture);
                // Read the way the model reads it, so the edge it casts is the edge it shows.
                const { u, v } = textureWrapOf(surface);
                gl.bindSampler(0, meshes.wrapSamplers.get(wrapKey((surface.smooth ?? meshes.defaultSmooth) ? 'linear' : 'nearest', u, v))!);
                // The material's own program was told its picture's unit when it was built.
                if (hooked === null) {
                    gl.uniform1i((shader as TShadowProgram).texture, 0);
                }
                gl.uniform2f(shader.cut, surface.alphaCutoff!, surface.alpha * surface.tint.a);
                // Where the camera stands, which a material's colour hook is told: the built-in cut has no hook.
                if (hooked !== null) {
                    gl.uniform3f(hooked.eye, eye.x, eye.y, eye.z);
                }
            }

            if (bends) {
                gl.activeTexture(gl.TEXTURE0 + MESH_JOINTS_UNIT);
                // The bones the scene's own pass uploaded: the same picture, named again here.
                gl.bindTexture(gl.TEXTURE_2D, meshes.joints.upload(mesh.skeleton!));
                gl.bindSampler(MESH_JOINTS_UNIT, null);
                if (hooked === null) {
                    gl.uniform1i((shader as TShadowProgram).joints, MESH_JOINTS_UNIT);
                }
            }

            setVertexArray(vao);
            if (instances !== null) {
                gl.drawElementsInstanced(gl.TRIANGLES, mesh.geometry.indexCount, indexType, 0, instances.count);
            } else {
                gl.drawElements(gl.TRIANGLES, mesh.geometry.indexCount, indexType, 0);
            }
            return true;
        },

        /**
         * Draws the casters still gathered and lets go of the vertex array they left bound, as each
         * caster used to: before a plugin's kind draws into the map, and when the map is done.
         */
        rest: (): void => {
            drawRun();
            if (vaoNow !== null) {
                gl.bindVertexArray(null);
                vaoNow = null;
            }
        },

        /**
         * Puts back everything the pass switched on.
         *
         * Everything else in this backend draws with these off, and a setting left behind here would
         * show up somewhere else entirely, as a sprite that vanished or a map drawn half missing.
         * The viewport is not put back here: the frame sets it per pass, which is the next thing it
         * does.
         */
        end: (): void => {
            drawRun();
            if (vaoNow !== null) {
                gl.bindVertexArray(null);
                vaoNow = null;
            }
            gl.disable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(0, 0);
            gl.disable(gl.CULL_FACE);
            // Depth too: a sprite or a map drawn before the first model would be tested against the
            // depth its pass cleared, and one drawn over another at the same depth would vanish.
            gl.disable(gl.DEPTH_TEST);
            gl.depthMask(false);
            // A cut-out caster left its picture's sampler on the first unit.
            gl.bindSampler(0, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        },

        destroy: (): void => {
            gl.deleteProgram(plain.program);
            gl.deleteProgram(bending.program);
            if (cutting !== null) {
                gl.deleteProgram(cutting.plain.program);
                gl.deleteProgram(cutting.bending.program);
            }
            if (together !== null && together !== false) gl.deleteProgram(together.program);
            if (many.plain !== null) gl.deleteProgram(many.plain.program);
            if (many.cut !== null) gl.deleteProgram(many.cut.program);
        },
    };
};

/**
 * The shadow pass, as this backend holds it.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TShadowPipeline = ReturnType<typeof createShadowPipeline>;
