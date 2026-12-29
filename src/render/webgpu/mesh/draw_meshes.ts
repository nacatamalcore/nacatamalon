import { fillLightUniforms, fillMeshUniforms, LIGHT_UNIFORM_FLOATS, MESH_UNIFORM_FLOATS } from '../../shared';
import { cullOf } from '../../shared/cull_of';
import { isTransparentMesh } from '../../shared/is_transparent_mesh';
import { addingTwinOf } from './pipeline_state';
import { instancesOf } from '../../shared/mesh_instances';
import { occlusionWrap, wrapKeyOf } from '../../shared/texture_wrap';
import { toGpuBuffer } from '../resources';
import { groupSetElsewhere, setGroupOnce, setIndexOnce, setPipelineOnce, setVertexOnce } from '../frame/pass_state';
import { toGpuTexture } from '../texture';
import { isAway } from '../../../loaders/texture/is_away';
import { LIGHT_STRIDE, meshSlotsUsage, MESH_STRIDE } from './create_mesh_pipeline';
import { flushMeshBatch, slotGroupOf } from './mesh_batch';
import { wayJustJudged } from '../../shared/mesh_in_view';
import { newSentSlots, noteWhole, writeMeshSlot } from '../../shared/sent_slots';
import { lightsIdOf } from '../../shared/kept_sight';
import type { TCameraSpace } from '../../shared/compute_mvp_3d';
import type { TDrawLight, TDrawMesh, TDrawView3d } from '../../interface';
import { shadowOf } from '../../shared/fill_light_uniforms';
import type { TDrawnShadow } from '../../shared/fill_light_uniforms';
import type { TMeshPipeline } from './types/t_mesh_pipeline';

/**
 * The card's copy of a picture, or `null` while it is missing or still on the way.
 */
const gpuOf = (texture: TDrawMesh['material']['texture'] | undefined): GPUTexture | null =>
    texture !== null && texture !== undefined && texture.status === 'ready' && texture.gpu !== null ? toGpuTexture(texture.gpu) : null;

/**
 * The pictures of a model, its colour, its glow and its occlusion, read the way it asked (its
 * filter, and what they do past their edge), made the first time that set is drawn. The shadow pass
 * reads the same group to cut a caster out of its picture.
 *
 * @internal
 */
export const textureBindGroup = (device: GPUDevice, meshes: TMeshPipeline, mesh: TDrawMesh): GPUBindGroup => {
    const filter = (mesh.material.smooth ?? meshes.defaultSmooth) ? 'linear' : 'nearest';
    const picture = gpuOf(mesh.material.texture);
    const glow = gpuOf(mesh.material.emissiveTexture);
    const crease = gpuOf(mesh.material.occlusion?.texture);
    if (picture === null && glow === null && crease === null) {
        // One white pixel reads the same whatever it does past its edge.
        return meshes.whiteBindGroups[filter];
    }

    const color = picture ?? meshes.whiteTexture;
    const lit = glow ?? meshes.whiteTexture;
    const shut = crease ?? meshes.whiteTexture;
    const ownKey = wrapKeyOf(filter, mesh.material.wrap);
    const shutKey = wrapKeyOf(filter, occlusionWrap(mesh.material));
    // Both ways of reading: the colour's and the occlusion's, which may differ past the edge.
    const key = ownKey === shutKey ? ownKey : `${ownKey}|${shutKey}`;
    let byGlow = meshes.textureBindGroups.get(color);
    if (byGlow === undefined) {
        byGlow = new WeakMap();
        meshes.textureBindGroups.set(color, byGlow);
    }
    let byCrease = byGlow.get(lit);
    if (byCrease === undefined) {
        byCrease = new WeakMap();
        byGlow.set(lit, byCrease);
    }
    let cached = byCrease.get(shut);
    if (cached === undefined) {
        cached = new Map();
        byCrease.set(shut, cached);
    }
    let group = cached.get(key);
    if (group === undefined) {
        group = device.createBindGroup({
            layout: meshes.layouts.texture,
            entries: [
                { binding: 0, resource: meshes.wrapSamplers.get(ownKey)! },
                { binding: 1, resource: color.createView() },
                { binding: 2, resource: lit.createView() },
                { binding: 3, resource: shut.createView() },
                { binding: 4, resource: meshes.wrapSamplers.get(shutKey)! },
            ],
        });
        cached.set(key, group);
    }
    return group;
};

/**
 * Whether a model's occlusion is laid out by its second picture coordinate and it has one to read:
 * a picture to read it from, and a detail run to read the coordinate from.
 *
 * @internal
 */
export const laidOutBySecondUv = (mesh: TDrawMesh): boolean =>
    mesh.material.occlusion?.uv === 'uv2' && gpuOf(mesh.material.occlusion.texture) !== null && mesh.geometry?.detailBuffer !== null && mesh.geometry?.detailBuffer !== undefined;

/**
 * Makes room for more of something than the buffer holds, doubling so it settles after a frame or two.
 */
const grow = (
    device: GPUDevice,
    slots: { buffer: GPUBuffer; data: Float32Array; capacity: number; bindGroups: GPUBindGroup[]; slotsGroup?: GPUBindGroup | null },
    needed: number,
    stride: number,
    label: string,
    usage: number = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
): void => {
    let capacity = slots.capacity;
    while (capacity < needed) {
        capacity *= 2;
    }
    slots.buffer.destroy();
    slots.buffer = device.createBuffer({ label, size: capacity * stride, usage });
    slots.data = new Float32Array(capacity * stride / 4);
    slots.capacity = capacity;
    // The groups that are gone pointed at the buffer that just went.
    slots.bindGroups = [];
    if (slots.slotsGroup !== undefined) {
        slots.slotsGroup = null;
    }
};

/**
 * Writes each scene's lights into their own slot, once for the whole frame.
 *
 * Per scene and not per frame because scenes stack, and per frame and not per model because every
 * model in a scene is lit by the same lamps: that is the whole reason the lights are a block of
 * their own.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const writeMeshLights = (
    device: GPUDevice,
    meshes: TMeshPipeline,
    views: readonly TDrawView3d[],
    shadows: readonly TDrawnShadow<GPUTextureView>[] = [],
): void => {
    if (views.length === 0) {
        return;
    }
    if (views.length > meshes.lights.capacity) {
        grow(device, meshes.lights, views.length, LIGHT_STRIDE, 'mesh lights');
        // Every group kept pointed at the buffer that just went.
        meshes.lights.groupsByMap.clear();
    }

    const floats = meshes.lights.data;
    views.forEach((view, index) => {
        const at = index * LIGHT_STRIDE / 4;
        // Each view is told about its own shadow and no other's. Another scene stacked over it has
        // its own lights and its own numbering, so the index would point at a different lamp.
        const its = shadowOf(shadows, view);
        fillLightUniforms(floats.subarray(at, at + LIGHT_UNIFORM_FLOATS), view.lights, view.ambient, its?.uniforms ?? null, view.fog ?? null, view.camera, view.ground ?? null);

        // The group for this slot and this map, made the first time the two meet and kept: the
        // same slot reads one half's map in one pass and the other's in the next.
        const map = its?.map ?? meshes.lights.blankShadow;
        let groups = meshes.lights.groupsByMap.get(map);
        if (groups === undefined) {
            groups = [];
            meshes.lights.groupsByMap.set(map, groups);
        }
        if (groups[index] === undefined) {
            groups[index] = device.createBindGroup({
                label: `mesh lights ${index}`,
                layout: meshes.layouts.lights,
                entries: [
                    { binding: 0, resource: { buffer: meshes.lights.buffer, offset: index * LIGHT_STRIDE, size: LIGHT_UNIFORM_FLOATS * 4 } },
                    { binding: 1, resource: map },
                    { binding: 2, resource: meshes.lights.shadowSampler },
                ],
            });
        }
        meshes.lights.bindGroups[index] = groups[index]!;
    });

    device.queue.writeBuffer(meshes.lights.buffer, 0, floats, 0, views.length * LIGHT_STRIDE / 4);
};

/**
 * Makes room for this frame's models, before any of them is written.
 *
 * Counted first and grown once, because growing throws away the buffer the slots already written
 * were pointing at.
 *
 * @internal
 */
export const reserveMeshSlots = (device: GPUDevice, meshes: TMeshPipeline, needed: number): void => {
    if (needed > meshes.meshes.capacity) {
        grow(device, meshes.meshes, needed, MESH_STRIDE, 'mesh uniforms', meshSlotsUsage());
        // A buffer just made has none of them.
        meshes.meshes.sent = newSentSlots(meshes.meshes.capacity);
    }
};

/**
 * Sends the models' numbers that changed since the last send, and nothing when none did. Called
 * before the pass that reads them is submitted: the queue runs a write before any submit made after
 * it, so the card reads exactly what a write per model would have left there.
 *
 * @param used - How many slots the pass has used so far.
 *
 * @internal
 */
export const flushMeshSlots = (device: GPUDevice, meshes: TMeshPipeline, used: number): void => {
    if (meshes.sights.asleep > 0) {
        noteWhole(meshes.meshes.sent, used);
    }
    const { from, to } = meshes.meshes.sent;
    const floats = MESH_STRIDE / 4;
    for (let i = 0; i < from.length; i++) {
        const first = from[i]!;
        device.queue.writeBuffer(meshes.meshes.buffer, first * MESH_STRIDE, meshes.meshes.data, first * floats, (to[i]! - first - 1) * floats + MESH_UNIFORM_FLOATS);
    }
    from.length = 0;
    to.length = 0;
};

/**
 * The group pointing at one skeleton's bones, made the first time they are drawn.
 *
 * Remade when the run of bones is a different one, which happens when a rig changed size: the group
 * would otherwise still point at a buffer nobody writes to any more.
 */
const jointBindGroup = (device: GPUDevice, meshes: TMeshPipeline, skeleton: NonNullable<TDrawMesh['skeleton']>): GPUBindGroup => {
    const buffer = meshes.joints.upload(skeleton);
    const held = meshes.jointBindGroups.get(skeleton.key);
    if (held !== undefined && held.buffer === buffer) {
        return held.group;
    }

    const group = device.createBindGroup({
        label: `skeleton ${skeleton.key}`,
        layout: meshes.layouts.joints,
        entries: [{ binding: 0, resource: { buffer } }],
    });
    meshes.jointBindGroups.set(skeleton.key, { group, buffer });
    return group;
};

/**
 * Draws one model: its numbers into its own slot, then the shape.
 *
 * A slot per **draw** and not per model: a model drawn in two passes is two sets of numbers, and
 * one slot would have the second overwrite the first before either had been sent.
 *
 * One with nothing of its own but its numbers is not drawn at once: it joins the run of models alike
 * before it, or opens one (`TMeshBatch`), and the run is drawn in one go. Whoever draws anything
 * else in the pass, or ends it, draws the run first (`flushMeshBatch`).
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const drawMesh = (
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    meshes: TMeshPipeline,
    mesh: TDrawMesh,
    space: TCameraSpace,
    lights: readonly TDrawLight[],
    viewSlot: number,
    slot: number,
    width: number,
    height: number,
    time: number,
): boolean => {
    const geometry = mesh.geometry;
    if (geometry === null || geometry.vertexBuffer === null || geometry.colorBuffer === null || geometry.indexBuffer === null || geometry.indexCount === 0) {
        return false;
    }
    // A picture that has not arrived: nothing is drawn, rather than a shape in a colour it will
    // stop being a moment later.
    if (isAway(mesh.material.texture)) {
        return false;
    }

    // None of its instances to draw, or none on the card yet: nothing, and no slot taken.
    const drawnAsMany = instancesOf(mesh);
    if (drawnAsMany !== null && (drawnAsMany.buffer === null || drawnAsMany.count <= 0)) {
        return false;
    }

    const at = slot * MESH_STRIDE / 4;
    // Written at an offset rather than through a slice of it: a slice is an object, and one per
    // model per frame is the last thing this path was still making.
    // Only filled here, and only what changed: the pass sends the slots that did together
    // (`flushMeshSlots`), before it is submitted. A write per model was the most expensive thing a
    // scene of many models did.
    if (meshes.sights.asleep > 0) {
        fillMeshUniforms(meshes.meshes.data, at, mesh, space, lights, wayJustJudged());
    } else {
        writeMeshSlot(meshes.meshes.sent, meshes.sights, meshes.meshes.data, slot, at, mesh, space, lights, lightsIdOf(meshes.sights, viewSlot));
    }

    // Drawn as many: the run of its instances, which is the last thing its pipeline reads.
    const many = drawnAsMany;

    // Bones and the corners that name them have to arrive together: a model with one and not the
    // other would read whichever corners happened to be bound and scatter. One drawn as many never
    // bends.
    const bends = many === null && mesh.skeleton !== null && geometry.skinBuffer !== null;

    // A model that bends takes the effect's skinned twin: the same hooks, with the bones bending the
    // corner after the corner hook has moved it. One drawn as many, the twin that places each
    // instance before the corner hook runs.
    const surface = mesh.material;
    // One that works its light out at every pixel takes this way too, with no shader of its own: the
    // engine's hooks stand in for the ones it does not have, and this way carries the facing and the
    // place to every pixel, which the built-in one leaves out on purpose.
    const hooked = surface.fragment !== null || surface.vertex !== null;
    const custom = hooked || (surface.perPixel ?? space.style?.perPixel) === true
        ? meshes.materials.get(surface, bends, cullOf(mesh), many !== null)
        : null;
    // A shape with no detail run cannot feed a material's pipeline, which reads one: it is drawn
    // the built-in way instead.
    // One still being compiled is not drawn yet: with the built-in shader it would show a frame of
    // the wrong look, and the shader it is waiting for is not known to be good. One that only works
    // its light out at every pixel has no look of its own to get wrong, only where the light is
    // worked out, so it is drawn the built-in way meanwhile rather than vanishing the first time.
    if (custom !== null && custom.pending && hooked && geometry.detailBuffer !== null) {
        return false;
    }
    const effect = custom !== null && !custom.failed && custom.pipeline !== null && geometry.detailBuffer !== null ? custom : null;

    // A see-through model takes the twin that writes no depth. The frame already put it after the
    // solid ones, furthest first; this is the half of that only the card can do.
    const glass = isTransparentMesh(mesh);
    // Which side of its triangles is thrown away. The usual one is the set made at the start.
    const cull = cullOf(mesh);
    // An occlusion laid out by the second picture coordinate takes the set that reads it, from the
    // detail run. A shape with no detail run has no second coordinate of its own, and its first
    // stands in, as it does for a material's `ctx.uv2`.
    const secondUv = effect === null && laidOutBySecondUv(mesh);
    // Drawn together with the models alike beside it: one with nothing of its own on the card but its
    // numbers, which its slot holds. One that bends, is drawn as many already, or has a material of its
    // own, alone. So is every model of a pass with more slots than a list the card can read at once,
    // which only half a million models in one pass reach.
    const together = effect === null && many === null && !bends
        && meshes.meshes.capacity * MESH_STRIDE <= device.limits.maxStorageBufferBindingSize;
    // One that adds its colour takes the see-through one's twin that adds, made the first time.
    const adds = surface.blend === 'additive';
    // Its own scene's lights. A model always belongs to one: a scene with models had its lighting
    // worked out when the frame was put together.
    const lit = meshes.lights.bindGroups[Math.max(viewSlot, 0)]!;
    const pictures = textureBindGroup(device, meshes, mesh);
    const corners = toGpuBuffer(geometry.vertexBuffer);
    const colors = toGpuBuffer(geometry.colorBuffer);
    const points = toGpuBuffer(geometry.indexBuffer);
    // The built-in set for its side and coordinate, made the first time it is asked for.
    const setOf = () => secondUv ? meshes.secondUv(cull) : cull === 'back' ? meshes : meshes.sided(cull);
    if (together) {
        const set = setOf();
        let alone = glass ? set.transparentPipeline : set.pipeline;
        if (adds) {
            alone = addingTwinOf(device, alone);
        }
        const detail = secondUv ? toGpuBuffer(geometry.detailBuffer!) : null;
        const batch = meshes.batch;
        // The run open is drawn with exactly this, and this model's slot is the next one: it joins. The
        // pipeline alone stands for the way of drawing: its side, its coordinate, see-through, adding.
        if (batch.pass === pass && batch.first + batch.count === slot && batch.alone === alone && batch.lights === lit
            && batch.pictures === pictures && batch.corners === corners && batch.colors === colors && batch.detail === detail
            && batch.points === points && batch.indexFormat === geometry.indexType && batch.indexCount === geometry.indexCount) {
            batch.count++;
            return true;
        }
        flushMeshBatch(meshes);
        batch.device = device;
        batch.pass = pass;
        batch.first = slot;
        batch.count = 1;
        batch.indexCount = geometry.indexCount;
        batch.alone = alone;
        batch.cull = cull;
        batch.secondUv = secondUv;
        batch.glass = glass;
        batch.adds = adds;
        batch.lights = lit;
        batch.pictures = pictures;
        batch.corners = corners;
        batch.colors = colors;
        batch.detail = detail;
        batch.points = points;
        batch.indexFormat = geometry.indexType;
        return true;
    }

    let pipeline: GPURenderPipeline;
    if (effect !== null) {
        pipeline = (glass ? effect.transparentPipeline : effect.pipeline)!;
    } else if (many !== null) {
        const pair = meshes.instanced(cull, secondUv);
        pipeline = glass ? pair.transparentPipeline : pair.pipeline;
    } else {
        const set = setOf();
        pipeline = bends
            ? (glass ? set.transparentSkinnedPipeline : set.skinnedPipeline)
            : (glass ? set.transparentPipeline : set.pipeline);
    }
    if (adds) {
        pipeline = addingTwinOf(device, pipeline);
    }

    // Drawn alone: the run gathered so far goes first.
    flushMeshBatch(meshes);
    const state = meshes.drawState;
    setPipelineOnce(state, pass, pipeline);
    setGroupOnce(state, pass, 0, lit);
    setGroupOnce(state, pass, 1, pictures);
    setGroupOnce(state, pass, 2, slotGroupOf(device, meshes, slot));
    setVertexOnce(state, pass, 0, corners);
    setVertexOnce(state, pass, 1, colors);

    if (bends) {
        setVertexOnce(state, pass, 2, toGpuBuffer(geometry.skinBuffer!));
    }
    if (secondUv) {
        setVertexOnce(state, pass, bends ? 3 : 2, toGpuBuffer(geometry.detailBuffer!));
    }
    if (effect !== null) {
        // The detail run, which only a material's pipeline reads: after the bones when it bends.
        setVertexOnce(state, pass, bends ? 3 : 2, toGpuBuffer(geometry.detailBuffer!));
        // The same group number the built-in pipeline keeps the bones in. A material on a model
        // that bends carries the bones in this group of its own, beside its uniforms and maps.
        const joints = bends ? meshes.joints.upload(mesh.skeleton!) : null;
        const bound = meshes.materials.bind(effect, surface, meshes.defaultSmooth, null, time, width, height, joints);
        // Set every time, with its offset: not remembered.
        pass.setBindGroup(meshes.materials.group, bound.group, [bound.offset]);
        groupSetElsewhere(state, meshes.materials.group);
    } else if (bends) {
        setGroupOnce(state, pass, 3, jointBindGroup(device, meshes, mesh.skeleton!));
    }

    setIndexOnce(state, pass, points, geometry.indexType);
    if (many !== null) {
        // After everything its corners have: the detail run when a material or a second picture
        // coordinate reads it.
        setVertexOnce(state, pass, effect !== null || secondUv ? 3 : 2, toGpuBuffer(many.buffer!));
        pass.drawIndexed(geometry.indexCount, many.count);
        return true;
    }
    pass.drawIndexed(geometry.indexCount);
    return true;
};
