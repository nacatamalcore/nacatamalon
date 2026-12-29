import { fillLightUniforms, fillMeshUniforms, MESH_UNIFORM_FLOATS } from '../../shared';
import { lightsIdOf, meshStillInView, noteViews } from '../../shared/kept_sight';
import { meshInView, wayJustJudged } from '../../shared/mesh_in_view';
import { newSentSlots, noteWhole, writeMeshSlot } from '../../shared/sent_slots';
import { cullOf } from '../../shared/cull_of';
import { isTransparentMesh } from '../../shared/is_transparent_mesh';
import { INSTANCE_BYTES, INSTANCE_LOCATION, instancesOf } from '../../shared/mesh_instances';
import { occlusionWrap, textureWrapOf, wrapKey, wrapKeyOf } from '../../shared/texture_wrap';
import { toGlBuffer } from '../resources';
import { toGlTexture } from '../texture';
import { isAway } from '../../../loaders/texture/is_away';
import { MESH_EMISSIVE_UNIT, MESH_OCCLUSION_UNIT, MESH_JOINTS_UNIT, MESH_LIGHTS_BINDING, MESH_MAP_UNITS, MESH_SHADOW_UNIT, MESH_TEXTURE_UNIT, MESH_UNIFORMS_BINDING } from '../bindings';
import type { TCameraSpace } from '../../shared/compute_mvp_3d';
import type { IBuffer, TDrawMesh, TDrawView3d } from '../../interface';
import type { TDrawItem } from '../../interface/draw/t_draw_item';
import type { Mat4 } from '../../../math/mat4';
import type { TShadowUniforms } from '../../shared/fill_light_uniforms';
import type { TMeshBatch, TMeshPipeline, TMeshRun } from './types/t_mesh_pipeline';

/**
 * The vertex array for a shape, made the first time it is drawn.
 *
 * It remembers which buffer each of the attributes comes from and which list of triangles to
 * read, so every later draw of that shape is one call instead of five.
 *
 * Shared with the shadow pass, which draws the same shapes from somewhere else: a second set of
 * these keyed the same way would be a second copy of every shape's bindings, and they would drift
 * the first time the corner layout changed.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const vertexArrayFor = (gl: WebGL2RenderingContext, meshes: TMeshPipeline, mesh: TDrawMesh): WebGLVertexArrayObject | null => {
    const geometry = mesh.geometry;
    if (geometry === null || geometry.vertexBuffer === null || geometry.colorBuffer === null || geometry.indexBuffer === null) {
        return null;
    }

    // Drawn as many: the shape's corners and the run of its instances, kept by that run. Made again
    // when the shape was (its corners are another buffer), and none while the run is not on the card.
    const many = instancesOf(mesh);
    if (many !== null) {
        if (many.buffer === null) {
            return null;
        }
        const kept = meshes.instancedVertexArrays.get(many.buffer);
        if (kept !== undefined && kept.corners === geometry.vertexBuffer) {
            return kept.vao;
        }
        if (kept !== undefined) {
            gl.deleteVertexArray(kept.vao);
        }
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        bindCorners(gl, geometry as TShape, false);
        // Its three rows, its colour and its four numbers: read once an instance, not once a corner.
        gl.bindBuffer(gl.ARRAY_BUFFER, toGlBuffer(many.buffer));
        for (let i = 0; i < 5; i++) {
            gl.enableVertexAttribArray(INSTANCE_LOCATION + i);
            gl.vertexAttribPointer(INSTANCE_LOCATION + i, 4, gl.FLOAT, false, INSTANCE_BYTES, i * 16);
            gl.vertexAttribDivisor(INSTANCE_LOCATION + i, 1);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, toGlBuffer(geometry.indexBuffer));
        gl.bindVertexArray(null);
        meshes.arraysMade++;
        meshes.instancedVertexArrays.set(many.buffer, { vao, corners: geometry.vertexBuffer });
        return vao;
    }

    // Two sets, keyed the same way: the same shape could be drawn either way, and one set keyed
    // only by its corners would hand back whichever was built first.
    const bends = geometry.skinBuffer !== null;
    const held = bends ? meshes.skinnedVertexArrays : meshes.vertexArrays;
    const existing = held.get(geometry.vertexBuffer);
    if (existing !== undefined) {
        return existing;
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    bindCorners(gl, geometry as TShape, bends);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, toGlBuffer(geometry.indexBuffer));
    gl.bindVertexArray(null);
    meshes.arraysMade++;

    held.set(geometry.vertexBuffer, vao);
    return vao;
};

/**
 * A shape with the runs every draw of it needs on the card.
 */
type TShape = NonNullable<TDrawMesh['geometry']> & { vertexBuffer: IBuffer; colorBuffer: IBuffer; indexBuffer: IBuffer };

/**
 * Points the vertex array being built at a shape's corners: where each is, which way it faces and
 * what it shows, its colour, its detail when it has one, and its bones when it bends.
 */
const bindCorners = (gl: WebGL2RenderingContext, geometry: TShape, bends: boolean): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, toGlBuffer(geometry.vertexBuffer));
    // Where the corner is, which way its surface faces, and what it shows: 32 bytes in all.
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);

    // The colour painted on each corner, from a run of its own: four bytes, read as 0 to 1.
    gl.bindBuffer(gl.ARRAY_BUFFER, toGlBuffer(geometry.colorBuffer));
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, 4, 0);

    // Each corner's tangent and second picture coordinate, from a run of their own: 24 bytes. A
    // material's program reads them, and the built-in one only the second coordinate, and only for an
    // occlusion laid out by it; the others declare nothing at 6 and 7, and an attribute nobody reads
    // costs nothing.
    if (geometry.detailBuffer !== null) {
        gl.bindBuffer(gl.ARRAY_BUFFER, toGlBuffer(geometry.detailBuffer));
        gl.enableVertexAttribArray(6);
        gl.vertexAttribPointer(6, 4, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(7);
        gl.vertexAttribPointer(7, 2, gl.FLOAT, false, 24, 16);
    }

    if (bends) {
        // A second run beside the first: which four bones carry the corner, and how much of it
        // each one owns. Its own run so a shape that does not bend pays nothing for this.
        gl.bindBuffer(gl.ARRAY_BUFFER, toGlBuffer(geometry.skinBuffer!));
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(4);
        gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, 16);
    }
};

/**
 * Sends a scene's lights up. Called when the scene being drawn changes, which in a frame of one
 * scene is once.
 *
 * @internal
 */
export const writeMeshLights = (
    gl: WebGL2RenderingContext,
    meshes: TMeshPipeline,
    view: TDrawView3d,
    shadow: TShadowUniforms | null = null,
): void => {
    // Only the scene the shadow was drawn for is told about it. Another scene stacked over it has
    // its own lights and its own numbering, so the index would point at a different lamp.
    fillLightUniforms(meshes.lightData, view.lights, view.ambient, shadow !== null && shadow.view === view ? shadow : null, view.fog ?? null, view.camera, view.ground ?? null);
    gl.bindBuffer(gl.UNIFORM_BUFFER, meshes.lights);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, meshes.lightData);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
};

/**
 * A material's extra maps, on their own units, in the order its shader reads them. A map the
 * material does not carry, or one still loading, reads as white and the model is drawn anyway. The
 * shadow pass binds them the same way, for a shadow cut by what a hook reads of them or moved by a
 * map its corner hook reads.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const bindMaterialMaps = (gl: WebGL2RenderingContext, meshes: TMeshPipeline, surface: TDrawMesh['material'], mapNames: readonly string[]): void => {
    MESH_MAP_UNITS.forEach((unit, i) => {
        const name = mapNames[i];
        const map = name === undefined ? undefined : surface.maps?.[name];
        if (name !== undefined && map === undefined) {
            meshes.materials.warnIfMapMissing(surface, name);
        }
        const ready = map !== undefined && map.texture.status === 'ready' && map.texture.gpu !== null;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, ready ? toGlTexture(map.texture.gpu!) : meshes.whiteTexture);
        const { u, v } = textureWrapOf(map ?? {});
        const filter = (map?.smooth ?? surface.smooth ?? meshes.defaultSmooth) ? 'linear' : 'nearest';
        gl.bindSampler(unit, meshes.wrapSamplers.get(wrapKey(filter, u, v))!);
    });
};

/** The units a model reads, the last one included: textures and samplers are kept for each. */
const UNITS = MESH_OCCLUSION_UNIT + 1;

/**
 * A run with nothing open.
 *
 * @internal
 */
export const newMeshRun = (): TMeshRun => ({
    open: false,
    active: -1,
    textures: new Array(UNITS).fill(undefined),
    samplers: new Array(UNITS).fill(undefined),
    vao: undefined,
    cull: undefined,
    depthWrite: undefined,
    additive: undefined,
    blocks: false,
    batch: {
        count: 0, first: 0, program: null, secondUv: false, vao: null, texture: null, sampler: null, glow: null, crease: null, creaseSampler: null,
        shadow: null, depthWrite: true, cull: 'back', additive: false, indexCount: 0, indexType: 0,
    },
});

/**
 * The fewest models a run is drawn together for, as on the other card (see
 * webgpu/mesh/mesh_batch.ts): below it each is drawn alone with what they share set once.
 *
 * @internal
 */
export const FEWEST_TOGETHER = 4;

/**
 * The sizes a run drawn together comes in: the smallest that holds it is used, because the card is
 * pointed at a whole block of that many slots, and on some cards that costs as much as its size.
 *
 * **None may reach 50.** On Windows the browser draws WebGL2 through D3D11 (ANGLE), and there a block
 * that is one list of 50 or more is read another way (a structured buffer). D3D's compiler fails on
 * this shader read that way, seconds after the first draw, and the browser takes the whole context:
 * a blank game, with nothing thrown for `batchedProgramOf` to catch. Measured: 49 draws, 50 does not.
 *
 * @internal
 */
export const BATCH_SIZES = [4, 16, 48] as const;

/**
 * The program for a run of `size` models, or `null` when the card cannot build one. Built the first
 * time a run that size is drawn; a card that refuses (it says it holds a block that big and then
 * cannot link one indexed by instance) draws every model alone from then on, rather than nothing.
 */
const batchedProgramOf = (meshes: TMeshPipeline, cull: TMeshBatch['cull'], secondUv: boolean, size: number): WebGLProgram | null => {
    try {
        return meshes.batched(cull, secondUv, size);
    } catch (error) {
        console.warn('[NacatamalOn] WebGL2: models alike are drawn one by one on this card.', error);
        meshes.batchSize = 0;
        return null;
    }
};

/**
 * Draws the run of models alike gathered, if there is one, and leaves none (see `TMeshBatch`): fewer
 * than `FEWEST_TOGETHER` the way a model alone always was, more in one go from a block the smallest
 * size that holds them.
 *
 * Its program and its slots are set here, now that it is known how many it holds; the rest of its
 * state is still the card's, but for the vertex array, which making one for a model that joined
 * leaves unbound, and is bound again.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const flushMeshBatch = (gl: WebGL2RenderingContext, meshes: TMeshPipeline): void => {
    const run = meshes.run;
    const batch = run.batch;
    const count = batch.count;
    if (count === 0) {
        return;
    }
    // Left with none before anything that can throw, so a frame that stops here does not leave it
    // to the next.
    batch.count = 0;
    const size = count < FEWEST_TOGETHER ? 1 : BATCH_SIZES.find((held) => held >= count)!;
    const together = size === 1 ? null : batchedProgramOf(meshes, batch.cull, batch.secondUv, size);
    const alone = together === null;
    gl.useProgram(alone ? batch.program : together);
    if (run.vao !== batch.vao) {
        gl.bindVertexArray(batch.vao);
        run.vao = batch.vao;
    }
    if (alone) {
        for (let k = 0; k < count; k++) {
            gl.bindBufferRange(gl.UNIFORM_BUFFER, MESH_UNIFORMS_BINDING, meshes.uniforms, (batch.first + k) * meshes.slotBytes, MESH_UNIFORM_FLOATS * 4);
            gl.drawElements(gl.TRIANGLES, batch.indexCount, batch.indexType, 0);
        }
    } else {
        gl.bindBufferRange(gl.UNIFORM_BUFFER, MESH_UNIFORMS_BINDING, meshes.uniforms, batch.first * meshes.slotBytes, size * meshes.slotBytes);
        gl.drawElementsInstanced(gl.TRIANGLES, batch.indexCount, batch.indexType, 0, count);
    }
};

/**
 * Opens a run of models: what every model draws with, set once, and nothing of the rest known.
 */
const openRun = (gl: WebGL2RenderingContext, run: TMeshRun): void => {
    if (run.open) {
        return;
    }
    run.open = true;
    run.active = -1;
    run.textures.fill(undefined);
    run.samplers.fill(undefined);
    run.vao = undefined;
    run.cull = undefined;
    run.depthWrite = undefined;
    run.additive = undefined;
    run.blocks = false;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    // Straight alpha, the same blend the WebGPU pipeline is built with and the same one sprites,
    // maps and particles switch on here.
    //
    // A model is the only thing in this backend that was drawing without it, which made every model
    // opaque on this card and blended on the other: `alpha` on a material did nothing, a shader
    // that returned anything but 1 was ignored, and a blob shadow's disc came out as a hard black
    // ellipse instead of a soft one. None of that looks like a missing state, which is why it
    // survived: it looks like the alpha being wrong.
    gl.enable(gl.BLEND);
};

/**
 * Ends a run of models, leaving the card as each model used to leave it for whatever is drawn next:
 * depth, culling and blending off, straight alpha, nothing written to depth, no vertex array, and
 * the first unit active. Everything else in this backend is drawn without them, and a leftover
 * setting would show up somewhere else entirely. Nothing to do when no run is open.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const endMeshRun = (gl: WebGL2RenderingContext, meshes: TMeshPipeline): void => {
    // The run of models alike gathered is drawn first, with the state it set.
    flushMeshBatch(gl, meshes);
    const run = meshes.run;
    if (!run.open) {
        return;
    }
    run.open = false;
    // Left as straight alpha, so a plugin's drawing after a model that adds does not add too.
    if (run.additive !== false) {
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
    // Pointing a model at its slot binds the block here too.
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
};

const useUnit = (gl: WebGL2RenderingContext, run: TMeshRun, unit: number): void => {
    if (run.active !== unit) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        run.active = unit;
    }
};

const bindUnit = (gl: WebGL2RenderingContext, run: TMeshRun, unit: number, texture: WebGLTexture | null): void => {
    if (run.textures[unit] !== texture) {
        useUnit(gl, run, unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        run.textures[unit] = texture;
    }
};

const bindUnitSampler = (gl: WebGL2RenderingContext, run: TMeshRun, unit: number, sampler: WebGLSampler | null): void => {
    if (run.samplers[unit] !== sampler) {
        gl.bindSampler(unit, sampler);
        run.samplers[unit] = sampler;
    }
};

/**
 * Works out the numbers of every model of a pass the pass will draw, each into a slot of its own,
 * and sends those that changed before anything of the pass is drawn: a model then only points at its
 * slot (`drawMesh`). One left out by its view is given no slot (-1 in `meshes.slots`), and the pass
 * skips it as it used to, by the same test.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const prepareMeshSlots = (
    gl: WebGL2RenderingContext,
    meshes: TMeshPipeline,
    drawables: readonly TDrawItem[],
    viewIndex: readonly number[],
    spaces: readonly TCameraSpace[],
    judges: readonly Mat4[],
    views3d: readonly TDrawView3d[],
    flat: TCameraSpace,
): void => {
    if (meshes.slots.length < drawables.length) {
        let room = meshes.slots.length;
        while (room < drawables.length) room *= 2;
        meshes.slots = new Int32Array(room);
    }
    noteViews(meshes.sights, views3d, spaces, judges);
    const asleep = meshes.sights.asleep > 0;
    const stride = meshes.slotBytes / 4;
    let count = 0;
    for (let i = 0; i < drawables.length; i++) {
        const item = drawables[i]!;
        if (item.type !== 'mesh') {
            meshes.slots[i] = -1;
            continue;
        }
        // Nothing of it on this view's screen: skipped before it costs a thing. Per view, because
        // what one camera leaves out another can see.
        const index = viewIndex[i] ?? -1;
        const space = spaces[index] ?? flat;
        const judge = judges[index] ?? flat.viewProjection;
        if (!(asleep ? meshInView(item, judge, space) : meshStillInView(meshes.sights, item, index, judge, space))) {
            meshes.slots[i] = -1;
            continue;
        }
        if (count === meshes.slotsHeld) {
            const grown = new Float32Array(meshes.uniformData.length * 2);
            grown.set(meshes.uniformData);
            meshes.uniformData = grown;
            meshes.slotsHeld *= 2;
            const { stamps, lights } = meshes.sent;
            meshes.sent.stamps = new Float64Array(meshes.slotsHeld);
            meshes.sent.stamps.set(stamps);
            meshes.sent.lights = new Float64Array(meshes.slotsHeld);
            meshes.sent.lights.set(lights);
        }
        // The depth range is already dealt with: this card's runs from -1 to 1 where the other's runs
        // from 0 to 1, and the fix is a multiplication from the left, so it was folded into the
        // camera once for the whole pass instead of being applied to every model's matrix in turn.
        if (asleep) {
            fillMeshUniforms(meshes.uniformData, count * stride, item, space, views3d[index]?.lights ?? [], wayJustJudged());
        } else {
            writeMeshSlot(meshes.sent, meshes.sights, meshes.uniformData, count, count * stride, item, space, views3d[index]?.lights ?? [], lightsIdOf(meshes.sights, index));
        }
        meshes.slots[i] = count++;
    }
    if (asleep) {
        noteWhole(meshes.sent, count);
    }
    if (count === 0 || (meshes.sent.from.length === 0 && meshes.slotsOnCard >= meshes.slotsHeld)) {
        return;
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, meshes.uniforms);
    if (meshes.slotsOnCard < meshes.slotsHeld) {
        // And a whole block more, so a run that starts at the last slot has one to point at.
        gl.bufferData(gl.UNIFORM_BUFFER, (meshes.slotsHeld + meshes.batchSize) * meshes.slotBytes, gl.DYNAMIC_DRAW);
        meshes.slotsOnCard = meshes.slotsHeld;
        // The card gave a new one, with nothing in it: all of this pass's are sent, and any past them
        // is written whole when it is used again.
        meshes.sent = newSentSlots(meshes.slotsHeld);
        noteWhole(meshes.sent, count);
    }
    const { from, to } = meshes.sent;
    for (let i = 0; i < from.length; i++) {
        const first = from[i]!;
        gl.bufferSubData(gl.UNIFORM_BUFFER, first * meshes.slotBytes, meshes.uniformData, first * stride, (to[i]! - first - 1) * stride + MESH_UNIFORM_FLOATS);
    }
    from.length = 0;
    to.length = 0;
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
};

/**
 * Draws one model.
 *
 * Part of a run of models (`TMeshRun`): it sets only what differs from the model before it, and the
 * run is ended (`endMeshRun`) before anything else is drawn.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const drawMesh = (
    gl: WebGL2RenderingContext,
    meshes: TMeshPipeline,
    mesh: TDrawMesh,
    space: TCameraSpace,
    width: number,
    height: number,
    time: number,
    shadowMap: WebGLTexture | null,
    slot: number,
): boolean => {
    const run = meshes.run;
    const made = meshes.arraysMade;
    const vao = vertexArrayFor(gl, meshes, mesh);
    // Making one left none bound.
    if (meshes.arraysMade !== made) {
        run.vao = null;
    }
    if (vao === null || mesh.geometry === null || mesh.geometry.indexCount === 0) {
        return false;
    }
    if (isAway(mesh.material.texture)) {
        return false;
    }
    // None of its instances to draw.
    if ((instancesOf(mesh)?.count ?? 1) <= 0) {
        return false;
    }

    // Drawn as many: its vertex array already points at the run of its instances.
    const many = instancesOf(mesh);

    // Bones and the corners that name them have to arrive together: a model with one and not the
    // other would read whichever corners happened to be bound and scatter. One drawn as many never
    // bends.
    const bends = many === null && mesh.skeleton !== null && mesh.geometry.skinBuffer !== null;

    // A model that bends takes the effect's skinned twin: the same hooks, with the bones bending the
    // corner after the corner hook has moved it. Its bones are bound below, on the same unit either way.
    const surface = mesh.material;
    // Which side of its triangles is thrown away. The usual one is the pair built at the start.
    const cull = cullOf(mesh);
    let effect: ReturnType<TMeshPipeline['materials']['get']> | null = null;
    // One that works its light out at every pixel takes this way with no shader of its own, as on the
    // other card: the engine's hooks stand in, and this way carries the facing and the place to every
    // pixel. One that has a shader written for the other card only still draws the built-in way.
    const hooked = surface.fragment !== null || surface.vertex !== null;
    const perPixelOnly = !hooked && (surface.perPixel ?? space.style?.perPixel) === true;
    if (hooked || perPixelOnly) {
        meshes.materials.warnIfWgpuOnly(surface);
        // A shape with no detail run cannot feed a material's program, which reads one.
        if ((perPixelOnly || surface.fragmentGlsl !== null || surface.vertexGlsl !== null) && mesh.geometry.detailBuffer !== null) {
            const compiled = meshes.materials.get(surface, bends, cull, many !== null);
            if (!compiled.failed && compiled.program !== null) {
                effect = compiled;
            }
        }
    }

    // An occlusion laid out by the second picture coordinate takes the pair that reads it, at the
    // attribute the detail run is already on. A shape with no detail run has no second coordinate of
    // its own, and its first stands in, as it does for a material's `ctx.uv2`.
    const crease = surface.occlusion?.texture;
    const creaseReady = crease !== undefined && crease.status === 'ready' && crease.gpu !== null;
    const secondUv = effect === null && surface.occlusion?.uv === 'uv2' && creaseReady && mesh.geometry.detailBuffer !== null;
    // Drawn together with the models alike beside it: one with nothing of its own on the card but its
    // numbers, which its slot holds. One that bends, is drawn as many already, or has a material of its
    // own, alone.
    const together = effect === null && many === null && !bends && meshes.batchSize > 0;
    let program: WebGLProgram;
    if (effect !== null) {
        program = effect.program!;
    } else if (many !== null) {
        program = meshes.instanced(cull, secondUv);
    } else {
        const set = secondUv ? meshes.secondUv(cull) : cull === 'back' ? meshes : meshes.sided(cull);
        program = bends ? set.skinnedProgram : set.program;
    }

    const ready = mesh.material.texture !== null && mesh.material.texture.status === 'ready' && mesh.material.texture.gpu !== null;
    const texture = (ready ? toGlTexture(mesh.material.texture!.gpu!) : null) ?? meshes.whiteTexture;
    // Read the way it asked: its filter, and what it does past its edge each way.
    const filter = (mesh.material.smooth ?? meshes.defaultSmooth) ? 'linear' : 'nearest';
    const sampler = meshes.wrapSamplers.get(wrapKeyOf(filter, mesh.material.wrap))!;
    // The picture its glow comes through, read the same way. White when there is none or it has
    // not arrived; in that second case the glow was already written as black with the uniforms, so
    // the white never spreads it over the whole model.
    const glow = mesh.material.emissiveTexture;
    const glowReady = glow !== null && glow !== undefined && glow.status === 'ready' && glow.gpu !== null;
    const glowTexture = glowReady ? toGlTexture(glow.gpu!) : meshes.whiteTexture;
    // Where the light from all around is kept out. White when there is none or it has not arrived,
    // which is wide open. Its own edges, which a model file may give it apart from the colour's; the
    // same filter.
    const creaseTexture = creaseReady ? toGlTexture(crease.gpu!) : meshes.whiteTexture;
    const creaseSampler = meshes.wrapSamplers.get(wrapKeyOf(filter, occlusionWrap(mesh.material)))!;
    // The map, or one step of depth when there is none. Always one of the two: a comparing sampler
    // with nothing bound is undefined on this card rather than blank.
    const shadow = shadowMap ?? meshes.blankShadow;
    // A see-through model is still hidden by what is in front of it, but writes nothing: it is drawn
    // after everything solid, and its distance would throw away whatever comes later behind it.
    const depthWrite = !isTransparentMesh(mesh);
    // One that adds its colour (`blend: 'additive'`).
    const additive = mesh.material.blend === 'additive';
    // Wide triangle points are part of WebGL2 itself: it was WebGL1 that needed an extension asked
    // for, and this backend would not be running at all without the one that has them.
    const indexType = mesh.geometry.indexType === 'uint32' ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;

    const batch = run.batch;
    if (together) {
        // The run open is drawn with exactly this, has room, and this model's slot is the next one:
        // it joins, and nothing is set.
        if (batch.count > 0 && batch.count < meshes.batchSize && batch.first + batch.count === slot && batch.program === program
            && batch.vao === vao && batch.texture === texture && batch.sampler === sampler && batch.glow === glowTexture
            && batch.crease === creaseTexture && batch.creaseSampler === creaseSampler && batch.shadow === shadow
            && batch.depthWrite === depthWrite && batch.cull === cull && batch.additive === additive
            && batch.indexCount === mesh.geometry.indexCount && batch.indexType === indexType) {
            batch.count++;
            return true;
        }
    }
    // Anything else is set from here on: the run gathered so far goes first, with the state it set.
    flushMeshBatch(gl, meshes);

    gl.useProgram(program);
    // Depth tested, blended: set once for the run.
    openRun(gl, run);
    if (!run.blocks) {
        gl.bindBufferBase(gl.UNIFORM_BUFFER, MESH_LIGHTS_BINDING, meshes.lights);
        run.blocks = true;
    }
    // Its numbers, sent with the pass's (`prepareMeshSlots`). A run's are pointed at when it is drawn.
    if (!together) {
        gl.bindBufferRange(gl.UNIFORM_BUFFER, MESH_UNIFORMS_BINDING, meshes.uniforms, slot * meshes.slotBytes, MESH_UNIFORM_FLOATS * 4);
    }

    if (effect !== null) {
        meshes.materials.bind(effect, surface.uniforms ?? {}, null, time, width, height, surface.uvTransform);
        bindMaterialMaps(gl, meshes, surface, effect.mapNames);
        // Its maps were bound on their own units, past what the run knows.
        run.active = -1;
        for (const unit of MESH_MAP_UNITS) {
            run.textures[unit] = undefined;
            run.samplers[unit] = undefined;
        }
    }

    if (bends) {
        // Filled on this unit, which leaves it bound to nothing: bound again straight after.
        useUnit(gl, run, MESH_JOINTS_UNIT);
        const bones = meshes.joints.upload(mesh.skeleton!);
        run.textures[MESH_JOINTS_UNIT] = undefined;
        bindUnit(gl, run, MESH_JOINTS_UNIT, bones);
        // Read by position, never sampled, so no sampler must be left over one of the 2D's.
        bindUnitSampler(gl, run, MESH_JOINTS_UNIT, null);
    }

    bindUnit(gl, run, MESH_SHADOW_UNIT, shadow);
    // Its own comparison lives on the texture, so no sampler object must be left over it.
    bindUnitSampler(gl, run, MESH_SHADOW_UNIT, null);
    bindUnit(gl, run, MESH_TEXTURE_UNIT, texture);
    bindUnitSampler(gl, run, MESH_TEXTURE_UNIT, sampler);
    bindUnit(gl, run, MESH_EMISSIVE_UNIT, glowTexture);
    bindUnitSampler(gl, run, MESH_EMISSIVE_UNIT, sampler);
    bindUnit(gl, run, MESH_OCCLUSION_UNIT, creaseTexture);
    bindUnitSampler(gl, run, MESH_OCCLUSION_UNIT, creaseSampler);

    if (run.depthWrite !== depthWrite) {
        gl.depthMask(depthWrite);
        run.depthWrite = depthWrite;
    }
    // The side the material throws away, or neither.
    if (run.cull !== cull) {
        if (cull === 'none') {
            gl.disable(gl.CULL_FACE);
        } else {
            if (run.cull === undefined || run.cull === 'none') {
                gl.enable(gl.CULL_FACE);
            }
            gl.cullFace(cull === 'front' ? gl.FRONT : gl.BACK);
        }
        run.cull = cull;
    }
    // One that adds its colour adds it as far as its alpha says and leaves the alpha behind it alone,
    // as additive sprites and particles do; it is already drawn see-through.
    if (run.additive !== additive) {
        if (additive) {
            gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
        } else {
            gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
        run.additive = additive;
    }

    if (run.vao !== vao) {
        gl.bindVertexArray(vao);
        run.vao = vao;
    }
    if (together) {
        // Opened, not drawn: the models alike after it join it (see `TMeshBatch`).
        batch.count = 1;
        batch.first = slot;
        batch.program = program;
        batch.secondUv = secondUv;
        batch.vao = vao;
        batch.texture = texture;
        batch.sampler = sampler;
        batch.glow = glowTexture;
        batch.crease = creaseTexture;
        batch.creaseSampler = creaseSampler;
        batch.shadow = shadow;
        batch.depthWrite = depthWrite;
        batch.cull = cull;
        batch.additive = additive;
        batch.indexCount = mesh.geometry.indexCount;
        batch.indexType = indexType;
        return true;
    }
    if (many !== null) {
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.geometry.indexCount, indexType, 0, many.count);
    } else {
        gl.drawElements(gl.TRIANGLES, mesh.geometry.indexCount, indexType, 0);
    }
    return true;
};
