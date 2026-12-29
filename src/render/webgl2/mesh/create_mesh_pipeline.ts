import { BATCH_SIZES, newMeshRun } from './draw_meshes';
import { compileProgram } from '../utils/compile_program';
import { createMeshMaterials } from '../material/mesh_materials';
import { LIGHT_UNIFORM_FLOATS, MESH_UNIFORM_FLOATS } from '../../shared';
import { MESH_FRAGMENT_GLSL, MESH_VERTEX_GLSL, meshFragmentGlsl, meshVertexGlsl } from './mesh_shader';
import { SKINNED_VERTEX_GLSL, skinnedVertexGlsl } from './skinned_shader';
import { instancedVertexGlsl } from './instanced_shader';
import { createJointTextures } from './joint_texture';
import { newKeptSights } from '../../shared/kept_sight';
import { newSentSlots } from '../../shared/sent_slots';
import { TEXTURE_WRAPS, wrapKey } from '../../shared/texture_wrap';
import type { TMeshPipeline } from './types/t_mesh_pipeline';
import { MESH_EMISSIVE_UNIT, MESH_OCCLUSION_UNIT, MESH_JOINTS_UNIT, MESH_LIGHTS_BINDING, MESH_SHADOW_UNIT, MESH_TEXTURE_UNIT, MESH_UNIFORMS_BINDING } from '../bindings';

/**
 * Creates the program that draws models, its vertex array and the two blocks it reads.
 *
 * Both blocks are `std140`, which lays out a matrix and a group of four numbers exactly the way the
 * other card does. That is what lets one packer on the engine's side fill the numbers for both, and
 * what a test can check without a card at all.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
/**
 * One step of depth, bound whenever a scene casts no shadow.
 *
 * Four bytes, and what they buy is that a model is drawn by one program either way. A comparing
 * sampler with nothing bound is not a blank answer on this card: it is undefined, which in practice
 * means a scene that looks right on the machine it was written on.
 *
 * It is set up exactly like the real map, comparison and all, so what comes back is an honest "yes,
 * lit" rather than something the shader has to know to ignore.
 */
const createBlankShadow = (gl: WebGL2RenderingContext): WebGLTexture | null => {
    const texture = gl.createTexture();
    if (texture === null) {
        return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT32F, 1, 1, 0, gl.DEPTH_COMPONENT, gl.FLOAT, new Float32Array([1]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return texture;
};

/** Room for this many models in a pass to begin with: it doubles when a pass needs more. */
const FIRST_SLOTS = 64;

export const createMeshPipeline = (gl: WebGL2RenderingContext, samplers: { nearest: WebGLSampler; linear: WebGLSampler }, defaultSmooth: boolean, whiteTexture: WebGLTexture): TMeshPipeline => {
    const program = compileProgram(gl, MESH_VERTEX_GLSL, MESH_FRAGMENT_GLSL, 'mesh');
    // Its own program rather than a branch inside the other: what a corner carries differs, and a
    // card is told that once, when the program is built.
    const skinnedProgram = compileProgram(gl, SKINNED_VERTEX_GLSL, MESH_FRAGMENT_GLSL, 'skinned mesh');

    // Where each program finds its two blocks and its pictures, said once when it is built.
    const prepare = (p: WebGLProgram, skinned: boolean): void => {
        gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Uniforms'), MESH_UNIFORMS_BINDING);
        gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Lights'), MESH_LIGHTS_BINDING);
        gl.useProgram(p);
        // The picture goes in unit 0, which is where the 2D puts its own: nothing else is bound while
        // a model draws, so they cannot tread on each other.
        gl.uniform1i(gl.getUniformLocation(p, 'meshTexture'), MESH_TEXTURE_UNIT);
        if (skinned) {
            gl.uniform1i(gl.getUniformLocation(p, 'uJoints'), MESH_JOINTS_UNIT);
        }
        gl.uniform1i(gl.getUniformLocation(p, 'shadowMap'), MESH_SHADOW_UNIT);
        gl.uniform1i(gl.getUniformLocation(p, 'meshEmissive'), MESH_EMISSIVE_UNIT);
        gl.uniform1i(gl.getUniformLocation(p, 'meshOcclusion'), MESH_OCCLUSION_UNIT);
        gl.useProgram(null);
    };
    prepare(program, false);
    prepare(skinnedProgram, true);

    // The other sides, built the first time a model asks for one: one seen from inside is lit from
    // inside, and one seen from both sides is lit on both.
    const sides = new Map<'front' | 'none', { program: WebGLProgram; skinnedProgram: WebGLProgram }>();
    const sided = (cull: 'front' | 'none'): { program: WebGLProgram; skinnedProgram: WebGLProgram } => {
        let made = sides.get(cull);
        if (made === undefined) {
            made = {
                program: compileProgram(gl, meshVertexGlsl(cull), meshFragmentGlsl(cull), `mesh, cull ${cull}`),
                skinnedProgram: compileProgram(gl, skinnedVertexGlsl(cull), meshFragmentGlsl(cull), `skinned mesh, cull ${cull}`),
            };
            prepare(made.program, false);
            prepare(made.skinnedProgram, true);
            sides.set(cull, made);
        }
        return made;
    };

    // And the same two again for a model whose occlusion is laid out by its second picture
    // coordinate, which they read at attribute 7, from the detail run its vertex array already
    // points at. Built the first time one is drawn.
    const secondUvSides = new Map<'back' | 'front' | 'none', { program: WebGLProgram; skinnedProgram: WebGLProgram }>();
    const secondUv = (cull: 'back' | 'front' | 'none'): { program: WebGLProgram; skinnedProgram: WebGLProgram } => {
        let made = secondUvSides.get(cull);
        if (made === undefined) {
            made = {
                program: compileProgram(gl, meshVertexGlsl(cull, true), meshFragmentGlsl(cull, true), `mesh, cull ${cull}, second uv`),
                skinnedProgram: compileProgram(gl, skinnedVertexGlsl(cull, true), meshFragmentGlsl(cull, true), `skinned mesh, cull ${cull}, second uv`),
            };
            prepare(made.program, false);
            prepare(made.skinnedProgram, true);
            secondUvSides.set(cull, made);
        }
        return made;
    };

    // And one for a model drawn as many instances of its shape, by the side thrown away and whether
    // its occlusion is laid out by the second picture coordinate. Built the first time one is drawn.
    const instancedPrograms = new Map<string, WebGLProgram>();
    const instanced = (cull: 'back' | 'front' | 'none', bySecondUv: boolean): WebGLProgram => {
        const key = `${cull}${bySecondUv ? ' second uv' : ''}`;
        let made = instancedPrograms.get(key);
        if (made === undefined) {
            made = compileProgram(gl, instancedVertexGlsl(cull, bySecondUv), meshFragmentGlsl(cull, bySecondUv), `instanced mesh, cull ${key}`);
            prepare(made, false);
            instancedPrograms.set(key, made);
        }
        return made;
    };

    // And one for a run of models alike drawn together, each reading its own slot by its instance.
    const batchedPrograms = new Map<string, WebGLProgram>();
    const batched = (cull: 'back' | 'front' | 'none', bySecondUv: boolean, size: number): WebGLProgram => {
        const key = `${cull}${bySecondUv ? ' second uv' : ''} ${size}`;
        let made = batchedPrograms.get(key);
        if (made === undefined) {
            made = compileProgram(gl, meshVertexGlsl(cull, bySecondUv, size), meshFragmentGlsl(cull, bySecondUv, size), `batched mesh, cull ${key}`);
            prepare(made, false);
            batchedPrograms.set(key, made);
        }
        return made;
    };

    // Every model of a pass in one block, each in a slot of its own read through `bindBufferRange`:
    // a slot starts where the card lets a range start, asked once here.
    const align = Math.max(1, gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number);
    const slotBytes = Math.ceil((MESH_UNIFORM_FLOATS * 4) / align) * align;
    // A run drawn together reads its slots as one list, which has no gaps: only where a slot is
    // exactly one model's numbers. The largest of the sizes a run comes in that one block holds.
    const blockHolds = Math.floor((gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) as number) / slotBytes);
    const batchSize = slotBytes === MESH_UNIFORM_FLOATS * 4
        ? BATCH_SIZES.filter((size) => size <= blockHolds).at(-1) ?? 0
        : 0;
    const uniforms = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, uniforms);
    gl.bufferData(gl.UNIFORM_BUFFER, slotBytes * (FIRST_SLOTS + batchSize), gl.DYNAMIC_DRAW);

    const lights = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, lights);
    gl.bufferData(gl.UNIFORM_BUFFER, LIGHT_UNIFORM_FLOATS * 4, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);

    // Every way a model's picture can be read, made now rather than in the middle of a frame. A
    // picture with mipmaps is read from the copy its size on the screen asks for, blended between
    // two when smooth, as the WebGPU backend's are; one without ends at its first level (see
    // uploadTexture), so it reads only itself.
    const wrapSamplers = new Map<string, WebGLSampler>();
    const address = { repeat: gl.REPEAT, clamp: gl.CLAMP_TO_EDGE, mirror: gl.MIRRORED_REPEAT };
    for (const filter of ['nearest', 'linear'] as const) {
        const mode = filter === 'linear' ? gl.LINEAR : gl.NEAREST;
        const shrink = filter === 'linear' ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST_MIPMAP_NEAREST;
        for (const u of TEXTURE_WRAPS) {
            for (const v of TEXTURE_WRAPS) {
                const sampler = gl.createSampler();
                gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, shrink);
                gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, mode);
                gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, address[u]);
                gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, address[v]);
                wrapSamplers.set(wrapKey(filter, u, v), sampler);
            }
        }
    }

    return {
        materials: createMeshMaterials(gl),
        program,
        skinnedProgram,
        sided,
        secondUv,
        instanced,
        batched,
        batchSize,
        joints: createJointTextures(gl),
        skinnedVertexArrays: new WeakMap(),
        vertexArrays: new WeakMap(),
        instancedVertexArrays: new WeakMap(),
        uniforms,
        lights,
        uniformData: new Float32Array(slotBytes / 4 * FIRST_SLOTS),
        slotBytes,
        slotsHeld: FIRST_SLOTS,
        sent: newSentSlots(FIRST_SLOTS),
        sights: newKeptSights(),
        slotsOnCard: FIRST_SLOTS,
        slots: new Int32Array(FIRST_SLOTS),
        lightData: new Float32Array(LIGHT_UNIFORM_FLOATS),
        samplers,
        wrapSamplers,
        defaultSmooth,
        whiteTexture,
        blankShadow: createBlankShadow(gl),
        run: newMeshRun(),
        arraysMade: 0,
    };
};
