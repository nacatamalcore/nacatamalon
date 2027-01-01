import { flatSlotOf } from '../../shared/flat_cameras';
import { beginSprites, drawSpriteRun } from '../sprite/draw_sprites';
import { drawTilemapLayer, reserveLayerSlots } from '../tilemap/draw_tilemaps';
import { toGpuTexture } from '../texture';
import { endSpriteFrame, writeSpriteInstances } from '../sprite/write_sprite_instance';
import { writeFrameUniforms } from './write_frame_uniforms';
import { anyLit2d } from '../../shared/lighting_2d';
import { drawParticles, drawParticles3d } from '../particles/draw_particles';
import { countDrawn } from '../../shared/count_drawn';
import { createParticlesPipeline } from '../particles/create_particles_pipeline';
import { drawLines } from '../lines/draw_lines';
import { createLinesPipeline } from '../lines/create_lines_pipeline';
import { beginCustomPass, beginCustomShadows, drawCustom, drawCustomShadows } from '../custom/customs';
import { createPostPipelines } from '../post/post_pipeline';
import { countPostSteps } from '../../shared/post_steps';
import { depthViewFor, multisampledViewFor, readableDepthFor, releaseUnusedDepths } from './depth';
import { createFilterDepth } from '../mask/filter_depth';
import { LAYER_PARTS, LAYER_PARTS_IN_PLACE, LAYER_PARTS_LATER } from '../../shared/layer_parts';
import { deepLayerOrder } from '../../shared/deep_layer_order';
import { canvasContextFor } from './canvas_context';
import { createShadowMap } from '../shadow/shadow_map';
import { castsThroughHook, createShadowPipeline } from '../shadow/shadow_pipeline';
import { computeModelMatrix } from '../../shared/compute_mvp_3d';
import { findShadowSources, lightSpaceMatrix, reportCastersOutside, SPARE_SHADOW_FRAMES } from '../../shared/light_space';
import { NO_EYE } from '../../shared/eye';
import { cameraSpacesFor, fillCameraSpace, newCameraSpace } from '../../shared/compute_mvp_3d';
import { cullingMatricesFor, meshInView } from '../../shared/mesh_in_view';
import { meshStillInView, noteViews, startSights } from '../../shared/kept_sight';
import { drawMesh, flushMeshSlots, reserveMeshSlots, writeMeshLights } from '../mesh/draw_meshes';
import { flushMeshBatch } from '../mesh/mesh_batch';
import { forgetPassState } from './pass_state';
import { createMaskPipelines } from '../mask/mask_pipelines';
import { applyStencil, drawFilterLayer, drawMaskLayer, drawMaskRun } from '../mask/draw_masks';
import type { TDrawStencil } from '../../interface/draw/t_draw_stencil';
import type { TDrawFilterLayer } from '../../interface/draw/t_draw_filter_layer';
import type { TFrameContext, TRenderPass } from '../../interface';
import type { TDrawnShadow } from '../../shared/fill_light_uniforms';
import type { TWebGPUState } from '../types/t_webgpu_state';

/**
 * Where a pass draws and how big that is: the screen, a picture it was told to draw into, or another
 * canvas. `null` for a canvas that will not draw with this device, whose pass is left out.
 *
 * The screen's picture has to be asked for **every frame** and never kept, which is why this is
 * worked out per pass rather than once. Another canvas's too.
 */
const targetOf = (gpu: TWebGPUState, pass: TRenderPass): { view: GPUTextureView; width: number; height: number } | null => {
    if (pass.renderTarget !== undefined) {
        const texture = toGpuTexture(pass.renderTarget);
        return { view: texture.createView(), width: texture.width, height: texture.height };
    }
    const context = pass.targetCanvas === undefined ? gpu.context : canvasContextFor(gpu, pass.targetCanvas);
    if (context === null) {
        return null;
    }
    const texture = context.getCurrentTexture();
    return { view: texture.createView(), width: texture.width, height: texture.height };
};

/**
 * Draws one frame: for each pass, clears what it draws on, draws what it holds, and submits once.
 *
 * Sprites and maps are drawn **interleaved**, in the order they were given: the ground layer, the
 * characters, the treetops. Each batch of sprites knows where it started in that list, so the two
 * lists are walked together instead of drawing every sprite and then every layer, which would put
 * the whole map either behind or in front of everything.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
/**
 * Where each shadow's light matrix is worked out, once a frame and into the same place every time,
 * one for each map.
 *
 * At module level rather than inside the frame because it is one matrix per map however many models
 * cast into it: what changes per model is its own placement, and that is multiplied in by the
 * shader.
 */
const lightMatrices: Float32Array[] = [];

/**
 * The filter layers of a pass whose halo waits to be laid after a later entry, and the slot each was
 * given among the pass's filter layers: kept from pass to pass.
 */
const waiting: number[] = [];
const waitingSlots: number[] = [];

/**
 * Lets go of the maps past the `used` ones once they have gone unused for `SPARE_SHADOW_FRAMES`
 * frames in a row, with the groups made against them.
 */
const letGoOfSpareShadows = (gpu: TWebGPUState, used: number): void => {
    gpu.shadowsSpareFor = gpu.shadows.length > used ? gpu.shadowsSpareFor + 1 : 0;
    if (gpu.shadowsSpareFor < SPARE_SHADOW_FRAMES) {
        return;
    }
    for (const map of gpu.shadows.splice(used)) {
        gpu.meshes.lights.groupsByMap.delete(map.view);
        map.destroy();
    }
    gpu.shadowsSpareFor = 0;
};

/**
 * What a model belonging to no scene is looked at through: flat on, in the game's own pixels.
 *
 * **It is filled again every pass, from that pass's own size**, and that is not a detail. Drawn flat
 * on means drawn in the pixels of whatever is being drawn on, so a fixed one would put those models
 * at the scale of some other frame. Nothing would report it: they would simply be the wrong size.
 */
const flatSpace = newCameraSpace();

export const renderFrame = (gpu: TWebGPUState, ctx: TFrameContext): void => {
    let encoder = gpu.device.createCommandEncoder();
    const screenSize = gpu.context.canvas as { width: number; height: number };
    gpu.gpuPasses?.run('before', ctx.time, ctx.delta ?? 0, screenSize.width, screenSize.height, encoder);
    // Said once here rather than by each draw: a set of bones is written once however many pieces
    // wear it and however many passes they are drawn in. The groups pointing at bones let go of go
    // with them.
    for (const key of gpu.meshes.joints.beginFrame()) {
        gpu.meshes.jointBindGroups.delete(key);
    }

    // Nothing below this line happens for a frame with no effects, which is the promise
    // `TFrameContext.post` makes. Every pass draws where it always did.
    const chain = ctx.post ?? null;
    // A filter's chain runs through the same pipelines, in a pass of its own, so the slots it needs
    // are the most any one chain of the frame needs. A frame with neither makes nothing.
    let steps = chain === null ? 0 : countPostSteps(chain);
    for (const pass of ctx.passes) {
        if (pass.filter !== undefined) {
            steps = Math.max(steps, countPostSteps(pass.filter.chain));
        }
    }
    if (steps > 0) {
        gpu.post ??= createPostPipelines(gpu.device, gpu.format, gpu.transparent);
        gpu.post.beginFrame(steps);
    }

    // Drawn before anything that reads them, once for the whole frame, a map for each view that
    // casts. Empty is the ordinary answer and costs one walk of the passes: no map is made, no pass
    // is recorded, and a game that never asks for a shadow never pays for one.
    const sources = findShadowSources(ctx);
    const shadows: TDrawnShadow<GPUTextureView>[] = [];
    letGoOfSpareShadows(gpu, sources.length);
    if (sources.length > 0) {
        const pipeline = gpu.shadowPipeline ??= createShadowPipeline(gpu.device);
        pipeline.beginFrame(sources.reduce((n, source) => n + source.casters.length, 0));
        // A material whose hook moves its corners, or whose colour hook cuts it out, casts with its own
        // numbers, written into the slots the passes below write theirs into: so the shadows are sent
        // on their own before they do.
        let hooked = 0;
        for (const source of sources) {
            hooked += source.casters.reduce((n, caster) => n + (castsThroughHook(caster.material) ? 1 : 0), 0);
        }
        if (hooked > 0) {
            gpu.meshes.materials.beginFrame(hooked);
        }
        // What a material's corner hook is told about the screen: the screen's size, in the game's
        // pixels, as its twin tells it.
        const screenRatio = ctx.pixelRatio ?? 1;
        const screen = gpu.context.canvas as { width: number; height: number };

        // Every light's matrix first, so a plugin's kind told about all the maps at once is told
        // them already worked out.
        for (let s = 0; s < sources.length; s++) {
            lightSpaceMatrix(sources[s].light, sources[s].camera, lightMatrices[s] ??= new Float32Array(16));
        }
        const casting = beginCustomShadows(gpu, sources, lightMatrices, ctx.time);

        let casterSlot = 0;
        sources.forEach((source, s) => {
            const map = gpu.shadows[s] ??= createShadowMap(gpu.device);
            const lightMatrix = lightMatrices[s]!;
            reportCastersOutside(source.casters, source.light, lightMatrix, gpu, source.camera, screen.width, screen.height);
            // Where the camera stands, for a cut-out caster's colour hook, as the lit pass tells it.
            const eye = source.camera?.transform ?? NO_EYE;

            const shadowPass = encoder.beginRenderPass({
                label: 'shadow',
                colorAttachments: [],
                depthStencilAttachment: {
                    view: map.view,
                    depthClearValue: 1,
                    depthLoadOp: 'clear',
                    depthStoreOp: 'store',
                },
            });
            for (const caster of source.casters) {
                // Judged by what the light sees, not the camera: one out of the picture can still throw
                // a shadow into it.
                if (!meshInView(caster, lightMatrix)) {
                    continue;
                }
                const model = caster.worldMatrix ?? computeModelMatrix(caster.transform);
                if (pipeline.draw(shadowPass, gpu.meshes, caster, lightMatrix, model, casterSlot, ctx.time, screen.width / screenRatio, screen.height / screenRatio, eye)) {
                    casterSlot++;
                }
            }
            pipeline.endRun();
            // And whatever a plugin's kind casts into it.
            if (casting.length > 0) {
                drawCustomShadows(casting, shadowPass, s);
            }
            shadowPass.end();

            shadows.push({
                uniforms: { view: source.view, matrix: lightMatrix, light: source.light, lightIndex: source.lightIndex, mapSize: map.size },
                map: map.view,
            });
        });
        pipeline.flush(casterSlot);
        if (hooked > 0) {
            gpu.device.queue.submit([encoder.finish()]);
            encoder = gpu.device.createCommandEncoder();
        }
    }

    // The filters holding a model keep its depth, each in pictures of its own, made before the
    // passes that need them so none moves under a draw already recorded.
    let deepFilters = 0;
    for (const pass of ctx.passes) {
        if (pass.filter?.depth !== undefined) {
            deepFilters++;
        }
    }
    if (deepFilters > 0) {
        gpu.masks ??= createMaskPipelines(gpu.device, gpu.format, gpu.samples, gpu.sprites, gpu.tilemaps);
        gpu.filterDepth ??= createFilterDepth(gpu.device, gpu.format, gpu.samples, gpu.masks.filterPictureLayout);
    }
    gpu.filterDepth?.beginFrame(deepFilters);

    let spritePassCount = 0;
    startSights(gpu.meshes.sights);
    for (let p = 0; p < ctx.passes.length; p++) {
        const pass = ctx.passes[p];
        // The pass a person looks at is sent into a picture instead, and the chain takes it from
        // there. Its own copy, so redirecting it is not something the caller can see. The screen's
        // pass, or a capture of it: `destination` is where the chain writes at the end.
        const destination = chain !== null && pass.postProcess === true ? targetOf(gpu, pass) : null;
        if (chain !== null && pass.postProcess === true && destination === null) {
            continue;
        }
        const drawn = destination !== null
            ? { ...pass, renderTarget: gpu.post!.sceneTarget(destination.width, destination.height) }
            : pass;
        const target = targetOf(gpu, drawn);
        if (target === null) {
            continue;
        }
        // With a `pixelRatio` the screen's buffer holds more real pixels than the game has. The
        // depth, the samples and the effects' pictures are the buffer's size; everything placed in
        // it (cameras, sprites, maps, a material's `resolution`) measures in the game's. Only the
        // screen's pass: a texture or another canvas is its own size.
        // A soft mask's picture is drawn as large as the screen's buffer, so it says its own.
        const ratio = pass.pixelRatio ?? (pass.renderTarget === undefined && pass.targetCanvas === undefined ? ctx.pixelRatio ?? 1 : 1);
        const width = target.width / ratio;
        const height = target.height / ratio;
        // With `msaa`, drawn into a picture with several samples per pixel and resolved into the
        // target as the pass ends. The samples themselves are not kept: only the resolved pixel is.
        const multisampled = multisampledViewFor(gpu, target.width, target.height);
        // What a filter holding a model draws is drawn with a depth that is read afterwards.
        const keptDepth = drawn.filter?.depth !== undefined && drawn.renderTarget !== undefined
            ? readableDepthFor(gpu, target.width, target.height)
            : null;
        // Where the chain runs partway, for what is drawn over some of its effects: the pass ends
        // there and starts again, keeping its depth and its stencil.
        const cuts = destination !== null ? drawn.postCuts ?? null : null;
        let ran = 0;
        let nextCut = 0;
        const depthView = keptDepth?.createView() ?? depthViewFor(gpu, target.width, target.height);
        // `again` for one started again after a cut: what was drawn is drawn back in by the effects,
        // and the depth and the stencil are taken up where they were.
        const beginPass = (again: boolean): GPURenderPassEncoder => encoder.beginRenderPass({
            colorAttachments: [multisampled === null ? {
                view: target.view,
                loadOp: again ? 'load' : 'clear',
                storeOp: 'store',
                clearValue: drawn.clearColor ?? gpu.clearColor,
            } : {
                view: multisampled,
                resolveTarget: target.view,
                loadOp: 'clear',
                storeOp: 'discard',
                clearValue: drawn.clearColor ?? gpu.clearColor,
            }],
            // Cleared to the far plane: everything is in front of nothing.
            // The depth is kept only for what reads it after: a filter's layer laid with it, or the
            // pass started again after a cut. Otherwise it is let go, which spares the card writing
            // it out to memory at the end of every pass.
            // The stencil, which only masks write, starts at 0 and is not kept unless the pass is
            // started again after a cut: nothing else reads it after.
            depthStencilAttachment: {
                view: depthView,
                depthClearValue: 1,
                depthLoadOp: again ? 'load' : 'clear',
                depthStoreOp: keptDepth !== null || cuts !== null ? 'store' : 'discard',
                stencilClearValue: 0,
                stencilLoadOp: again ? 'load' : 'clear',
                stencilStoreOp: cuts !== null ? 'store' : 'discard',
            },
        });
        let gpuPass = beginPass(false);

        // The game's size, which is the resolution (the buffer's only at a `pixelRatio` of 1).
        // One uniform buffer for every pass: fine while a frame has a single pass, and the first
        // thing to split when a second one (split screen, a capture) needs its own cameras.
        // Not split: each pass is submitted on its own instead, at the end of this loop.
        writeFrameUniforms(gpu, width, height, drawn.cameras ?? []);
        // With no 2D lights in any of its views, the pass draws with the shaders that do not read them.
        const lit = anyLit2d(drawn.cameras ?? []);

        const drawables = drawn.drawables ?? [];
        const cameraIndex = drawn.cameraIndex ?? [];
        const views3d = drawn.views3d ?? [];
        const viewIndex = drawn.viewIndex ?? [];
        // Once for the whole pass, not once per model: the view and the projection are the same
        // for everything in a scene, and working them out per model was the same arithmetic done
        // as many times as there were models.
        const spaces = cameraSpacesFor(views3d, width, height);
        fillCameraSpace(flatSpace, null, width, height);
        const judges = cullingMatricesFor(views3d, spaces, width, height);
        noteViews(gpu.meshes.sights, views3d, spaces, judges);
        const asleep = gpu.meshes.sights.asleep > 0;
        // Only a pass with something masked in it carries these, and only then is anything set.
        const stencil = drawn.stencil ?? null;
        if (stencil !== null) {
            gpu.masks ??= createMaskPipelines(gpu.device, gpu.format, gpu.samples, gpu.sprites, gpu.tilemaps);
        }
        let state: TDrawStencil | null = null;
        const spriteCount = writeSpriteInstances(gpu.device, gpu.sprites, drawables, cameraIndex, stencil, spritePassCount++, cuts);
        // Each filter's picture says where it goes in a slot of its own, so the room for all of them
        // is made before the first is drawn.
        let filterLayers = 0;
        if (stencil !== null) {
            for (const item of drawables) {
                if (item.type === 'filter-layer') {
                    filterLayers++;
                }
            }
            if (filterLayers > 0) {
                gpu.masks!.beginFilterLayers(filterLayers);
            }
        }
        let filterSlot = 0;

        // All of these before anything is drawn: growing any of these buffers throws away the slots
        // already written, so the room has to be there first.
        writeMeshLights(gpu.device, gpu.meshes, views3d, shadows);
        // One walk for all of them, before anything is drawn.
        const { meshes: meshCount, layers: layerCount, particles: particleCount, lineCorners, customs: customCount } = countDrawn(drawables);
        reserveMeshSlots(gpu.device, gpu.meshes, meshCount);
        gpu.meshes.materials.beginFrame(meshCount);
        let withEffect = 0;
        let fieldsWithEffect = 0;
        for (let r = 0; r < gpu.sprites.runCount; r++) {
            if (gpu.sprites.runs[r].material !== null) {
                if (gpu.sprites.runs[r].distanceField) {
                    fieldsWithEffect++;
                } else {
                    withEffect++;
                }
            }
        }
        gpu.sprites.materials.beginFrame(withEffect);
        gpu.sprites.distanceFieldMaterials.beginFrame(fieldsWithEffect);
        reserveLayerSlots(gpu.device, gpu.tilemaps, layerCount);
        gpu.tilemaps.materials.beginFrame(layerCount);

        // Counted and reserved before a single draw is recorded, or a buffer that grew in the middle
        // would leave the draws already recorded pointing at nothing.
        if (particleCount > 0) {
            gpu.particles ??= createParticlesPipeline(gpu.device, gpu.format, gpu.samples, gpu.sprites.layouts);
            gpu.particles.beginFrame(particleCount);
            gpu.particles.writeViews(spaces);
        }

        // The same for lines, and for the same reason.
        if (lineCorners > 0) {
            gpu.lines ??= createLinesPipeline(gpu.device, gpu.format, gpu.samples);
            gpu.lines.beginFrame(lineCorners);
            gpu.lines.writeViews(spaces);
        }

        // And each kind a plugin registered, told about the pass with everything a model is drawn
        // with, so it makes its room before anything is recorded.
        if (customCount > 0) {
            beginCustomPass(gpu, drawables, viewIndex, cameraIndex, drawn.cameras ?? [], spaces, judges, views3d, shadows, ctx.time, width, height);
        }

        let run = 0;
        let layerSlot = 0;
        let meshSlot = 0;
        let spritesReady = false;
        // The halo of a filter laid with depth may wait until the solid models straight after it are
        // drawn: see `deepLayerOrder`. The layers waiting, in the order they are laid, with the
        // slot each was given, and how many are laid.
        const order = filterLayers > 0 && deepFilters > 0 ? deepLayerOrder(drawables, stencil, (layer) => gpu.filterDepth!.layerGroup(layer.picture) !== null) : null;
        waiting.length = 0;
        waitingSlots.length = 0;
        let laid = 0;
        // Lays the halo of each one that waits for entry `last`, inside its own masks; every one still
        // waiting, with no `last`.
        const layWaiting = order === null ? null : (last?: number): void => {
            while (laid < waiting.length && (last === undefined || order[waiting[laid]!] === last)) {
                const j = waiting[laid]!;
                const slot = waitingSlots[laid++]!;
                const layer = drawables[j] as TDrawFilterLayer;
                flushMeshBatch(gpu.meshes);
                state = applyStencil(gpuPass, stencil![j]!, state, ratio, target.width, target.height);
                drawFilterLayer(gpuPass, gpu.masks!, layer, slot, target.width, target.height, gpu.filterDepth, gpu.filterDepth!.layerGroup(layer.picture), LAYER_PARTS_LATER);
                forgetPassState(gpu.meshes.drawState);
                spritesReady = false;
            }
        };
        forgetPassState(gpu.meshes.drawState);
        // A run left by a frame that stopped half way (it threw) belonged to a pass that is gone.
        gpu.meshes.batch.pass = null;
        gpu.meshes.batch.count = 0;
        for (let i = 0; i < drawables.length; i++) {
            const item = drawables[i];
            // Anything else drawn in this pass sets state of its own the models do not know of.
            // And the run of models gathered is drawn before it (see `TMeshBatch`).
            if (item.type !== 'mesh') {
                flushMeshBatch(gpu.meshes);
                forgetPassState(gpu.meshes.drawState);
            }
            if (layWaiting !== null && i > 0) {
                layWaiting(i - 1);
            }
            // What follows is drawn over some of the effects: the pass ends, they run over what it
            // drew, and it starts again with what they made drawn back in. Sent at once, since every
            // run of the chain writes its parameters from the first slot.
            while (cuts !== null && nextCut < cuts.length && cuts[nextCut]!.at === i) {
                flushMeshBatch(gpu.meshes);
                layWaiting?.();
                gpuPass.end();
                const through = cuts[nextCut++]!.through;
                gpu.post!.runPart(encoder, chain!, ran, through, ctx.time, ctx.progress, ctx.phase, ratio);
                ran = through + 1;
                flushMeshSlots(gpu.device, gpu.meshes, meshSlot);
                gpu.device.queue.submit([encoder.finish()]);
                encoder = gpu.device.createCommandEncoder();
                gpuPass = beginPass(true);
                gpu.post!.drawBack(gpuPass, multisampled === null ? 1 : gpu.samples);
                state = null;
                spritesReady = false;
            }
            if (stencil !== null) {
                // A run gathered under other masks is drawn under them.
                if (stencil[i] !== state) {
                    flushMeshBatch(gpu.meshes);
                }
                state = applyStencil(gpuPass, stencil[i]!, state, ratio, target.width, target.height);
            }
            if (item.type === 'mask-layer') {
                drawMaskLayer(gpuPass, gpu.masks!, item);
                spritesReady = false;
                continue;
            }
            if (item.type === 'filter-layer') {
                const kept = item.depth === true ? gpu.filterDepth?.layerGroup(item.picture) ?? null : null;
                // Its halo waits only when its depth was kept: one laid flat is laid in its place.
                const later = kept !== null && order !== null && order[i] !== i;
                if (later) {
                    waiting.push(i);
                    waitingSlots.push(filterSlot);
                }
                drawFilterLayer(gpuPass, gpu.masks!, item, filterSlot++, target.width, target.height, gpu.filterDepth, kept,
                    later ? LAYER_PARTS_IN_PLACE : LAYER_PARTS);
                spritesReady = false;
                continue;
            }
            if (item.type === 'mesh') {
                const view = viewIndex[i] ?? -1;
                // Nothing of it on this view's screen: skipped before it costs a thing. Per view,
                // because what one camera leaves out another can see.
                const judge = judges[view] ?? flatSpace.viewProjection;
                const space = spaces[view] ?? flatSpace;
                if (!(asleep ? meshInView(item, judge, space) : meshStillInView(gpu.meshes.sights, item, view, judge, space))) {
                    continue;
                }
                if (drawMesh(gpu.device, gpuPass, gpu.meshes, item, space, views3d[view]?.lights ?? [], view, meshSlot, width, height, ctx.time)) {
                    meshSlot++;
                }
                // Its pipeline left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'particles') {
                drawParticles(gpu.device, gpuPass, gpu.particles!, gpu.sprites, item, lit);
                // Its pipeline left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'particles-3d') {
                drawParticles3d(gpu.device, gpuPass, gpu.particles!, gpu.sprites, item, viewIndex[i] ?? -1);
                spritesReady = false;
                continue;
            }
            if (item.type === 'lines') {
                drawLines(gpuPass, gpu.lines!, item, viewIndex[i] ?? -1);
                // Its pipeline left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'custom') {
                drawCustom(gpu, gpuPass, i, item, item.space === '2d' ? flatSlotOf(cameraIndex[i]) : viewIndex[i] ?? -1);
                // Its pipeline left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'tilemap') {
                // A mask's shape drawn as a layer writes the stencil instead of colour.
                const writes = state !== null && state.write !== 'none' && state.write !== 'reset' ? state : null;
                drawTilemapLayer(gpu.device, gpuPass, gpu.tilemaps, item, cameraIndex[i] ?? -1, layerSlot, ctx.time, width, height,
                    writes === null ? null : gpu.masks!.tilemap(writes.channel, writes.write as 'add' | 'sub'), drawn.cameras ?? [], lit);
                layerSlot++;
                // The layer's pipeline left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            // Only the sprite that opens a batch draws it; the rest of the batch went with it.
            if (run >= gpu.sprites.runCount || gpu.sprites.runs[run].firstDrawable !== i) {
                continue;
            }
            const opened = gpu.sprites.runs[run];
            // A batch is a run of sprites side by side in the list, nothing between them and under one
            // mask, so the walk goes on from the first thing after it rather than past each of them:
            // a frame of thousands of sprites in a few batches looks at a few, not thousands.
            i = opened.firstDrawable + opened.count - 1;
            if (opened.stencil !== null && opened.stencil.write !== 'none') {
                drawMaskRun(gpuPass, gpu.sprites, gpu.masks!, opened);
                spritesReady = false;
                run++;
                continue;
            }
            if (!spritesReady) {
                beginSprites(gpuPass, gpu.sprites, lit);
                spritesReady = true;
            }
            spritesReady = drawSpriteRun(
                gpuPass, gpu.sprites, opened, ctx.time, width, height, lit,
            );
            run++;
        }
        flushMeshBatch(gpu.meshes);
        if (layWaiting !== null && drawables.length > 0) {
            layWaiting(drawables.length - 1);
        }
        // Nothing in the list and something written can only mean a bug upstream, but a frame that
        // draws nothing is better than one that draws rubbish.
        void spriteCount;

        gpuPass.end();
        flushMeshSlots(gpu.device, gpu.meshes, meshSlot);

        // Recorded before this pass is sent, so it reads the picture this pass drew. Each effect
        // writes its parameters into a slot of its own, so two of them inside one submit cannot run
        // against each other's numbers: the reason the slots exist rather than a buffer per effect.
        if (destination !== null) {
            gpu.post!.run(encoder, chain!, destination.view, ctx.time, ctx.progress, ctx.phase, ratio, ran);
        }
        // What a filter filters, drawn: its part run through its effects, into its own picture.
        if (drawn.filter !== undefined && drawn.renderTarget !== undefined) {
            gpu.post!.runFilter(encoder, drawn.filter.chain, drawn.renderTarget, drawn.filter.region, drawn.filter.into, ctx.time, ratio);
            if (keptDepth !== null) {
                gpu.filterDepth!.keep(encoder, keptDepth, drawn.filter.region, drawn.filter.depth!.reach, drawn.filter.into);
            }
        }

        // Every buffer this pass read (the frame's numbers, the sprites, the models' slots, the
        // particles) is written again by the next one from the start. The queue runs writes and
        // submits in the order they were made, so sending this pass now is what lets the next one
        // write over them: in a single submit every pass would draw with the last one's numbers.
        // The screen is the last pass and goes out below.
        if (p < ctx.passes.length - 1) {
            gpu.device.queue.submit([encoder.finish()]);
            encoder = gpu.device.createCommandEncoder();
        }
    }

    gpu.gpuPasses?.run('after', ctx.time, ctx.delta ?? 0, screenSize.width, screenSize.height, encoder);
    endSpriteFrame(gpu.sprites, spritePassCount);
    gpu.device.queue.submit([encoder.finish()]);
    gpu.gpuPasses?.endFrame();
    gpu.post?.endFrame();
    gpu.filterDepth?.endFrame();
    releaseUnusedDepths(gpu);
};
