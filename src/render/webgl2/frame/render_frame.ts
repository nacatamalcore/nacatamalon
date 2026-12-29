import { beginCustomPassGl, beginCustomShadowsGl, drawCustomsGl, drawCustomShadowsGl } from '../custom/customs';
import { beginSprites, drawSpriteRun } from '../sprite/draw_sprites';
import { drawTilemapLayer } from '../tilemap/draw_tilemaps';
import { toGlTexture, textureSize } from '../texture';
import { writeSpriteInstances } from '../sprite/write_sprite_instances';
import { drawParticles, drawParticles3d } from '../particles/draw_particles';
import { countDrawn } from '../../shared/count_drawn';
import { createParticlesPipeline } from '../particles/create_particles_pipeline';
import { drawLines } from '../lines/draw_lines';
import { createLinesPipeline } from '../lines/create_lines_pipeline';
import { createPostPipelines } from '../post/post_pipeline';
import { canvasTargetFor, presentToCanvas, releaseUnusedCanvasTargets } from './canvas_target';
import { bindMultisampled, releaseUnusedMultisampled, resolveMultisampled } from './multisample';
import { writeFrameUniforms } from './write_frame_uniforms';
import { anyLit2d } from '../../shared/lighting_2d';
import { drawMesh, endMeshRun, flushMeshBatch, prepareMeshSlots, writeMeshLights } from '../mesh/draw_meshes';
import { applyStencil, beginStencil, createMaskPrograms, drawFilterLayer, drawMaskLayer, drawMaskRun, endStencil } from '../mask/mask_programs';
import { createFilterDepth } from '../mask/filter_depth';
import { deepLayerOrder } from '../../shared/deep_layer_order';
import { LAYER_PARTS, LAYER_PARTS_IN_PLACE, LAYER_PARTS_LATER } from '../../shared/layer_parts';
import type { TDrawFilterLayer } from '../../interface/draw/t_draw_filter_layer';
import type { TDrawStencil } from '../../interface/draw/t_draw_stencil';
import { createShadowMap } from '../shadow/shadow_map';
import { createShadowPipeline } from '../shadow/shadow_pipeline';
import { computeModelMatrix } from '../../shared/compute_mvp_3d';
import { startSights } from '../../shared/kept_sight';
import { cullingMatricesFor, meshInView } from '../../shared/mesh_in_view';
import { findShadowSources, lightSpaceMatrix, reportCastersOutside, SPARE_SHADOW_FRAMES } from '../../shared/light_space';
import { NO_EYE } from '../../shared/eye';
import { cameraSpacesFor, fillCameraSpace, newCameraSpace } from '../../shared/compute_mvp_3d';
import { toGlClip } from '../mesh/depth_range';
import type { TFrameContext, TRenderPass } from '../../interface';
import { shadowOf } from '../../shared/fill_light_uniforms';
import type { TDrawnShadow } from '../../shared/fill_light_uniforms';
import type { TWebGL2State } from '../types/t_webgl2_state';
import type { TWebGL2Texture } from '../texture';

/**
 * Points the context at what this pass draws on: the canvas, or a picture it was told to draw into.
 *
 * A picture is drawn into by hanging it off a framebuffer, which is WebGL2's whole answer to render
 * targets. The framebuffer is kept with the texture handle so a game that draws into the same one
 * every frame does not make one per frame.
 */
const bindTarget = (state: TWebGL2State, pass: TRenderPass): { width: number; height: number } => {
    const { gl } = state;
    if (pass.renderTarget === undefined) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
    }

    const handle = pass.renderTarget as TWebGL2Texture;
    const size = textureSize(handle);
    let framebuffer = state.framebuffers.get(handle);
    const glTexture = toGlTexture(handle);
    if (framebuffer === undefined && glTexture !== null) {
        framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, glTexture, 0);
        // Its own depth, because the canvas's belongs to the canvas: a picture drawn into without
        // one would draw meshes in whatever order they happened to come in.
        const depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, size.width, size.height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        state.framebuffers.set(handle, framebuffer);
    } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer ?? null);
    }
    return size;
};

/**
 * Points the context at a place of `width` by `height` to draw a picture in first, made once per size
 * and kept, with a depth of its own for the same reason a picture has one.
 */
const bindUpright = (state: TWebGL2State, width: number, height: number): void => {
    const { gl } = state;
    const key = `${width}x${height}`;
    state.uprightUsed.add(key);
    let framebuffer = state.upright.get(key);
    if (framebuffer === undefined) {
        framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        const color = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, color);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
        const depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        state.upright.set(key, framebuffer);
        return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
};

/**
 * Lets go of every place of that kind this frame did not draw at, with the two buffers it is made
 * of, and starts counting the next frame. The screen's size and the pictures drawn every frame are
 * never touched; a capture of an odd size, or the old size after a resize, would otherwise stay.
 */
export const releaseUnusedUpright = (state: TWebGL2State): void => {
    const { gl } = state;
    for (const [key, framebuffer] of state.upright) {
        if (state.uprightUsed.has(key)) {
            continue;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        const color = gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME) as WebGLRenderbuffer | null;
        const depth = gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME) as WebGLRenderbuffer | null;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.deleteRenderbuffer(color);
        gl.deleteRenderbuffer(depth);
        gl.deleteFramebuffer(framebuffer);
        state.upright.delete(key);
    }
    state.uprightUsed.clear();
};

/**
 * Copies what was drawn into the place above into the picture itself, turned over on the way.
 *
 * **Why a picture needs this and the screen does not.** GL keeps a framebuffer's bottom row first, so
 * a picture drawn straight into its texture is stored upside down next to a loaded image, and a model
 * showing it shows it upside down: the interface promises a picture anything can show like any other
 * image, and WebGPU keeps it the right way round without being asked. Turning it over here, once,
 * keeps every shader that reads a texture exactly as it is. The copy is one small blit per picture.
 */
const copyUpright = (state: TWebGL2State, pass: TRenderPass, width: number, height: number): void => {
    const { gl } = state;
    const source = state.upright.get(`${width}x${height}`) ?? null;
    bindTarget(state, pass);
    const destination = state.framebuffers.get(pass.renderTarget as TWebGL2Texture) ?? null;
    if (source === null || destination === null) {
        return;
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, destination);
    // The destination's rows given top to bottom, which is what turns it over.
    gl.blitFramebuffer(0, 0, width, height, 0, height, width, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
};

/**
 * Draws one frame: for each pass, clears what it draws on and draws what it holds.
 *
 * Sprites and maps come out **interleaved**, in the order they were given, so a ground layer is under
 * the characters and the treetops over them. Each batch of sprites remembers where it started in
 * that list, which is what lets the two be walked together.
 *
 * There is no encoder and no submit: every call acts at once, and the browser shows the canvas when
 * the frame's work ends. A lost context draws nothing until it is restored.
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
 * cast into it: what changes per model is its own placement.
 */
const lightMatrices: Float32Array[] = [];

/** The filter layers of a pass waiting to be laid after a later entry, kept from pass to pass. */
const waiting: number[] = [];

/**
 * Lets go of the maps past the `used` ones once they have gone unused for `SPARE_SHADOW_FRAMES`
 * frames in a row.
 */
const letGoOfSpareShadows = (state: TWebGL2State, used: number): void => {
    state.shadowsSpareFor = state.shadows.length > used ? state.shadowsSpareFor + 1 : 0;
    if (state.shadowsSpareFor < SPARE_SHADOW_FRAMES) {
        return;
    }
    for (const map of state.shadows.splice(used)) {
        map?.destroy();
    }
    state.shadowsSpareFor = 0;
};

/**
 * What a model belonging to no scene is looked at through: flat on, in the game's own pixels.
 *
 * Filled again every pass from that pass's own size, because drawn flat on means drawn in the
 * pixels of whatever is being drawn on.
 */
const flatSpace = newCameraSpace();

export const renderFrame = (state: TWebGL2State, ctx: TFrameContext): void => {
    if (state.lost) {
        return;
    }
    const { gl } = state;
    // A frame that stopped half way through a run of models (it threw) left its state set, and maybe
    // models gathered to draw together: they belonged to that frame and are dropped, not drawn here.
    state.meshes.run.batch.count = 0;
    endMeshRun(gl, state.meshes);
    state.gpuPasses?.run('before', ctx.time, ctx.delta ?? 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    // Said once here rather than by each draw: a set of bones is filled once however many models
    // wear it and however many passes they are drawn in.
    state.meshes.joints.beginFrame();
    state.filterDepth?.beginFrame();

    // None of this happens for a frame with no effects: see `TFrameContext.post`.
    const chain = ctx.post ?? null;
    // A filter's chain runs through the same programs.
    if (chain !== null || ctx.passes.some((pass) => pass.filter !== undefined)) {
        state.post ??= createPostPipelines(gl, state.transparent);
    }

    startSights(state.meshes.sights);

    // Drawn before anything that reads them, once for the whole frame, a map for each view that
    // casts. Empty is the ordinary answer and costs one walk of the passes: no map is made, no pass
    // is drawn, and a game that never asks for a shadow never pays for one.
    const sources = findShadowSources(ctx);
    letGoOfSpareShadows(state, sources.length);
    const shadows: TDrawnShadow<WebGLTexture>[] = [];
    // What a material's corner hook is told about the screen: the screen's size, in the game's
    // pixels, as its twin tells it.
    const screenRatio = ctx.pixelRatio ?? 1;
    // Every light's matrix first, so a plugin's kind told about all the maps at once is told them
    // already worked out.
    for (let s = 0; s < sources.length; s++) {
        lightSpaceMatrix(sources[s]!.light, sources[s]!.camera, lightMatrices[s] ??= new Float32Array(16));
    }
    const casting = sources.length > 0 ? beginCustomShadowsGl(state, sources, lightMatrices, ctx.time) : null;
    for (let s = 0; s < sources.length; s++) {
        const source = sources[s]!;
        // A card that would not give a depth picture said so when it was asked. The scene is lit
        // without shadows rather than not lit at all.
        const map = state.shadows[s] ??= createShadowMap(gl);
        if (map === null) {
            break;
        }
        state.shadowPipeline ??= createShadowPipeline(gl);
        const lightMatrix = lightMatrices[s]!;
        reportCastersOutside(source.casters, source.light, lightMatrix, state, source.camera, gl.drawingBufferWidth, gl.drawingBufferHeight);
        // Where the camera stands, for a cut-out caster's colour hook, as the lit pass tells it.
        const eye = source.camera?.transform ?? NO_EYE;
        state.shadowPipeline.begin(map, lightMatrix);
        for (const caster of source.casters) {
            // Judged by what the light sees, not the camera: one out of the picture can still
            // throw a shadow into it.
            if (!meshInView(caster, lightMatrix)) {
                continue;
            }
            state.shadowPipeline.draw(
                state.meshes, caster, caster.worldMatrix ?? computeModelMatrix(caster.transform),
                ctx.time, gl.drawingBufferWidth / screenRatio, gl.drawingBufferHeight / screenRatio, eye,
            );
        }
        // And whatever a plugin's kind casts into it, into the map still bound.
        if (casting !== null && casting.length > 0) {
            state.shadowPipeline.rest();
            drawCustomShadowsGl(state, casting, s);
        }
        state.shadowPipeline.end();

        shadows.push({
            uniforms: { view: source.view, matrix: lightMatrix, light: source.light, lightIndex: source.lightIndex, mapSize: map.size },
            map: map.texture,
        });
    }

    // Whether any filter keeps its depth this frame: only then can a layer be laid with it.
    let deepFilters = false;
    for (const pass of ctx.passes) {
        deepFilters ||= pass.filter?.depth !== undefined;
    }

    for (const asked of ctx.passes) {
        // A pass for another canvas is a pass into a picture here, carried over at the end.
        const canvas = asked.renderTarget === undefined ? asked.targetCanvas ?? null : null;
        const own = canvas === null ? null : canvasTargetFor(state, canvas);
        if (canvas !== null && own === null) {
            continue;
        }
        const pass = own === null ? asked : { ...asked, renderTarget: own };
        // The pass a person looks at goes into a picture instead. Its own copy, so redirecting it
        // is not something the caller can see, and it goes through the ordinary render-target path
        // so it gets a depth buffer of its own: without one a 3D scene would fall back to draw
        // order the moment a single effect was switched on.
        //
        // A capture asks for the effects too, and is drawn into a picture of its own size.
        const redirected = chain !== null && pass.postProcess === true;
        const size = pass.renderTarget === undefined
            ? { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight }
            : textureSize(pass.renderTarget as TWebGL2Texture);
        const drawn = redirected
            ? { ...pass, renderTarget: state.post!.sceneTarget(size.width, size.height) }
            : pass;
        // A picture the game asked for is drawn somewhere else first, and copied in the right way up
        // at the end of the pass. The effects' own picture is not: they read it knowing which way up
        // GL keeps it.
        const upright = drawn === pass && pass.renderTarget !== undefined;
        const target = bindTarget(state, drawn);
        if (upright) {
            bindUpright(state, target.width, target.height);
        }
        // With `msaa`, drawn in a place with several samples per pixel and resolved into whatever was
        // bound above when the drawing is done.
        const into = state.samples > 1 ? bindMultisampled(state, target.width, target.height) : null;
        // Where the chain runs partway, for what is drawn over some of its effects, and the
        // framebuffer drawn into, which what they made is drawn back into.
        const cuts = redirected ? drawn.postCuts ?? null : null;
        const drawing = cuts === null ? null : gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        let ran = 0;
        let nextCut = 0;
        gl.viewport(0, 0, target.width, target.height);
        // With a `pixelRatio` the screen's buffer holds more real pixels than the game has. The
        // viewport, depth, samples and pictures above are the buffer's size; everything placed in
        // it (cameras, sprites, maps, a material's `resolution`) measures in the game's. Only the
        // screen's pass: a texture or another canvas is its own size.
        // A soft mask's picture is drawn as large as the screen's buffer, so it says its own.
        const ratio = asked.pixelRatio ?? (asked.renderTarget === undefined && canvas === null ? ctx.pixelRatio ?? 1 : 1);
        const width = target.width / ratio;
        const height = target.height / ratio;

        const clear = drawn.clearColor ?? state.clearColor;
        gl.clearColor(clear.r, clear.g, clear.b, clear.a);
        // Depth clears to the far plane, and writing has to be on for a clear to reach it: a mesh
        // draw turns it off again when it is done, and a clear with it off does nothing at all.
        gl.clearDepth(1);
        gl.depthMask(true);
        // The stencil too, which only masks write: back to 0, with nothing keeping the clear out.
        gl.clearStencil(0);
        gl.stencilMask(0xff);
        gl.disable(gl.SCISSOR_TEST);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

        writeFrameUniforms(state, width, height, drawn.cameras ?? []);
        // With no 2D lights in any of its views, the pass draws with the programs that do not read them.
        const lit = anyLit2d(drawn.cameras ?? []);

        const drawables = drawn.drawables ?? [];
        const cameraIndex = drawn.cameraIndex ?? [];
        const views3d = drawn.views3d ?? [];
        const viewIndex = drawn.viewIndex ?? [];
        // Once for the whole pass, not once per model. The depth fix goes in here too: it is a
        // multiplication from the left, so folding it into the camera gives the same matrix as
        // applying it to every model afterwards, which is what used to happen.
        const spaces = cameraSpacesFor(views3d, width, height);
        for (const space of spaces) {
            toGlClip(space.viewProjection);
        }
        fillCameraSpace(flatSpace, null, width, height);
        toGlClip(flatSpace.viewProjection);
        // After the fix on purpose: what is skipped is judged by edges the fix leaves where they are.
        const judges = cullingMatricesFor(views3d, spaces, width, height);

        // Only a pass with something masked in it carries these, and only then is the stencil on.
        const stencil = drawn.stencil ?? null;
        if (stencil !== null) {
            state.masks ??= createMaskPrograms(gl);
            beginStencil(gl);
        }
        let masking: TDrawStencil | null = null;
        writeSpriteInstances(gl, state.sprites, drawables, cameraIndex, stencil, cuts);
        // And every model's numbers, in one write, before any of them is drawn.
        prepareMeshSlots(gl, state.meshes, drawables, viewIndex, spaces, judges, views3d, flatSpace);

        // Counted and reserved before anything is drawn, so the buffer cannot be swapped out from
        // under a draw that was already pointed at it.
        const { particles: particleCount, lineCorners, customs: customCount } = countDrawn(drawables);
        if (particleCount > 0) {
            state.particles ??= createParticlesPipeline(gl, state.sprites.quad);
            state.particles.beginFrame(particleCount);
        }

        // The same for lines, and for the same reason.
        if (lineCorners > 0) {
            state.lines ??= createLinesPipeline(gl);
            state.lines.beginFrame(lineCorners);
        }

        // And each kind a plugin registered, told about the pass before anything in it is drawn.
        if (customCount > 0) {
            beginCustomPassGl(state, drawables, viewIndex, cameraIndex, drawn.cameras ?? [], spaces, judges, views3d, shadows, ctx.time, width, height);
        }

        let run = 0;
        let spritesReady = false;
        // Which scene's lights are on the card right now, so a frame of one scene sends them once.
        let litView = -1;
        // The map the view being drawn reads its shadow from, found when that view changes.
        let litShadow: WebGLTexture | null = null;
        // The halo of a filter laid with depth may wait until the solid models straight after it are
        // drawn: see `deepLayerOrder`. The layers waiting, in the order they are laid, and how many
        // are laid.
        const order = deepFilters && stencil !== null ? deepLayerOrder(drawables, stencil, (layer) => state.filterDepth?.kept(layer.picture) === true) : null;
        waiting.length = 0;
        let laid = 0;
        // Lays the halo of each one that waits for entry `last`, inside its own masks; every one still
        // waiting, with no `last`.
        const layWaiting = order === null ? null : (last?: number): void => {
            while (laid < waiting.length && (last === undefined || order[waiting[laid]!] === last)) {
                const j = waiting[laid++]!;
                if (spritesReady) {
                    gl.bindVertexArray(null);
                    spritesReady = false;
                }
                masking = applyStencil(gl, stencil![j]!, masking, ratio, target.width, target.height);
                state.filterDepth!.drawLayer(drawables[j] as TDrawFilterLayer, target.width, target.height, state.masks!.layer.vao, LAYER_PARTS_LATER);
            }
        };
        for (let i = 0; i < drawables.length; i++) {
            const item = drawables[i];
            // Models drawn one after another set only what changes (`TMeshRun`): anything else drawn
            // now, a layer that waited or effects cut in included, finds the card as it expects.
            if (item.type !== 'mesh' || layWaiting !== null || (cuts !== null && nextCut < cuts.length && cuts[nextCut]!.at === i)) {
                endMeshRun(gl, state.meshes);
            }
            if (layWaiting !== null && i > 0) {
                layWaiting(i - 1);
            }
            // What follows is drawn over some of the effects: they run now over what is drawn so far,
            // and what they made goes back where the pass draws, keeping its depth and its stencil.
            while (cuts !== null && nextCut < cuts.length && cuts[nextCut]!.at === i) {
                layWaiting?.();
                if (spritesReady) {
                    gl.bindVertexArray(null);
                    spritesReady = false;
                }
                gl.disable(gl.STENCIL_TEST);
                gl.disable(gl.SCISSOR_TEST);
                gl.colorMask(true, true, true, true);
                if (state.samples > 1) {
                    resolveMultisampled(state, into, target.width, target.height);
                }
                const through = cuts[nextCut++]!.through;
                state.post!.runPart(chain!, ran, through, drawing, ctx.time, ctx.progress, ctx.phase, ratio);
                ran = through + 1;
                gl.bindFramebuffer(gl.FRAMEBUFFER, drawing);
                gl.viewport(0, 0, target.width, target.height);
                if (stencil !== null) {
                    beginStencil(gl);
                }
                masking = null;
                litView = -1;
            }
            if (stencil !== null) {
                // A run of models gathered under other masks is drawn under them.
                if (stencil[i] !== masking) {
                    flushMeshBatch(gl, state.meshes);
                }
                masking = applyStencil(gl, stencil[i]!, masking, ratio, target.width, target.height);
            }
            if (item.type === 'mask-layer') {
                if (spritesReady) {
                    gl.bindVertexArray(null);
                }
                drawMaskLayer(gl, state.sprites, state.masks!, item);
                spritesReady = false;
                continue;
            }
            if (item.type === 'filter-layer') {
                if (spritesReady) {
                    gl.bindVertexArray(null);
                }
                // With the depth of what it holds, when that was kept; otherwise over what is there,
                // in its place. Only one laid with depth has its halo wait.
                const deep = item.depth === true && state.filterDepth !== null && state.filterDepth.kept(item.picture);
                const later = deep && order !== null && order[i] !== i;
                if (later) {
                    waiting.push(i);
                }
                if (deep) {
                    state.filterDepth!.drawLayer(item, target.width, target.height, state.masks!.layer.vao, later ? LAYER_PARTS_IN_PLACE : LAYER_PARTS);
                } else {
                    drawFilterLayer(gl, state.sprites, state.masks!, item, target.width, target.height);
                }
                spritesReady = false;
                continue;
            }
            if (item.type === 'mesh') {
                const index = viewIndex[i] ?? -1;
                // Not in its view: given no slot (`prepareMeshSlots`), and skipped.
                const slot = state.meshes.slots[i]!;
                if (slot < 0) {
                    continue;
                }
                const view = views3d[index] ?? null;
                if (view !== null && index !== litView) {
                    const its = shadowOf(shadows, view);
                    // The run of models gathered is lit by the lights about to be replaced.
                    flushMeshBatch(gl, state.meshes);
                    writeMeshLights(gl, state.meshes, view, its?.uniforms ?? null);
                    litShadow = its?.map ?? null;
                    litView = index;
                }
                drawMesh(gl, state.meshes, item, spaces[index] ?? flatSpace, width, height, ctx.time, view !== null ? litShadow : null, slot);
                // Its program left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'particles') {
                drawParticles(gl, state.particles!, state.sprites, item, lit);
                // Its program left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'particles-3d') {
                drawParticles3d(gl, state.particles!, state.sprites, item, spaces[viewIndex[i] ?? -1] ?? null);
                spritesReady = false;
                continue;
            }
            if (item.type === 'custom') {
                // Drawn by its kind inside a guard that puts every binding back, so what was ready
                // for the sprites still is: one guard for the drawings of the same kind that follow
                // under the same mask, with no halo waiting to be laid between them.
                let last = i;
                while (order === null && last + 1 < drawables.length) {
                    const next = drawables[last + 1];
                    if (next.type !== 'custom' || next.kind !== item.kind || (stencil !== null && stencil[last + 1] !== stencil[i])
                        || (cuts !== null && nextCut < cuts.length && cuts[nextCut]!.at === last + 1)) {
                        break;
                    }
                    last++;
                }
                drawCustomsGl(state, drawables, i, last, viewIndex, cameraIndex);
                i = last;
                continue;
            }
            if (item.type === 'lines') {
                drawLines(gl, state.lines!, item, spaces[viewIndex[i] ?? -1] ?? null);
                // Its program left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            if (item.type === 'tilemap') {
                // A mask's shape drawn as a layer writes the stencil instead of colour.
                const writes = masking !== null && masking.write !== 'none' ? masking : null;
                if (writes !== null) {
                    gl.useProgram(state.masks!.tilemap.program);
                    gl.uniform1i(state.masks!.tilemap.reading, writes.channel === 'luminance' ? 1 : 0);
                }
                drawTilemapLayer(gl, state.tilemaps, item, cameraIndex[i] ?? -1, ctx.time, width, height, writes === null ? null : state.masks!.tilemap, drawn.cameras ?? [], lit);
                // The layer's program left none of the sprite state set.
                spritesReady = false;
                continue;
            }
            // Only the sprite that opens a batch draws it; the rest of the batch went with it.
            if (run >= state.sprites.runCount || state.sprites.runs[run].firstDrawable !== i) {
                continue;
            }
            const opened = state.sprites.runs[run];
            // A batch is a run of sprites side by side in the list, nothing between them and under one
            // mask, so the walk goes on from the first thing after it rather than past each of them:
            // a frame of thousands of sprites in a few batches looks at a few, not thousands.
            i = opened.firstDrawable + opened.count - 1;
            if (opened.stencil !== null && opened.stencil.write !== 'none') {
                drawMaskRun(gl, state.sprites, state.masks!, opened);
                spritesReady = false;
                run++;
                continue;
            }
            if (!spritesReady) {
                beginSprites(gl, state.sprites, lit);
                spritesReady = true;
            }
            spritesReady = drawSpriteRun(
                gl, state.sprites, opened, ctx.time, width, height, lit,
            );
            run++;
        }

        endMeshRun(gl, state.meshes);
        if (layWaiting !== null && drawables.length > 0) {
            layWaiting(drawables.length - 1);
        }
        if (spritesReady) {
            gl.bindVertexArray(null);
        }
        // Before anything copies the picture: a box left on would keep the copy inside it.
        if (stencil !== null) {
            endStencil(gl);
        }
        // What a filter holding a model draws keeps its depth, copied out before the samples go.
        const keepsDepth = drawn.filter?.depth !== undefined && drawn.renderTarget !== undefined;
        if (keepsDepth) {
            state.filterDepth ??= createFilterDepth(gl);
            state.filterDepth.grab(target.width, target.height);
        }
        if (state.samples > 1) {
            resolveMultisampled(state, into, target.width, target.height);
        }
        if (upright) {
            copyUpright(state, drawn, target.width, target.height);
        }

        // What a filter filters, drawn and the right way up: its part run through its effects, into
        // its own picture.
        if (drawn.filter !== undefined && drawn.renderTarget !== undefined) {
            const content = state.framebuffers.get(drawn.renderTarget as TWebGL2Texture) ?? null;
            bindTarget(state, { renderTarget: drawn.filter.into });
            const result = state.framebuffers.get(drawn.filter.into as TWebGL2Texture) ?? null;
            if (content !== null && result !== null) {
                state.post!.runFilter(drawn.filter.chain, content, target.width, target.height, drawn.filter.region, result, ctx.time, ratio);
            }
            if (keepsDepth) {
                state.filterDepth!.keep(drawn.filter.region, target.height, drawn.filter.depth!.reach, drawn.filter.into);
            }
        }

        // The chain, straight after the pass it reads. To the canvas for the screen; for a capture,
        // into the place a picture is drawn in first, and turned over from there like any other.
        if (redirected && pass.renderTarget === undefined) {
            state.post!.run(chain!, null, ctx.time, ctx.progress, ctx.phase, ratio, ran);
        } else if (redirected) {
            bindUpright(state, size.width, size.height);
            state.post!.run(chain!, state.upright.get(`${size.width}x${size.height}`) ?? null, ctx.time, ctx.progress, ctx.phase, 1, ran);
            copyUpright(state, pass, size.width, size.height);
        }

        if (canvas !== null) {
            presentToCanvas(state, canvas);
        }
    }

    state.post?.endFrame();
    state.filterDepth?.endFrame();
    state.gpuPasses?.run('after', ctx.time, ctx.delta ?? 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    releaseUnusedUpright(state);
    releaseUnusedCanvasTargets(state);
    releaseUnusedMultisampled(state);

    // Back to the canvas, so anything asking questions afterwards (a readback, a resize) is not
    // looking at whatever the last pass drew into.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    state.gpuPasses?.endFrame();
};
