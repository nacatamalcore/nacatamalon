import { destroyCustomsGl, newCustomsOnGl } from './custom/customs';
import { attachGpuPassAccess } from '../extensions/gpu_pass_bridge';
import { getColor } from '../../color';
import type { IRenderer, TRendererOptions } from '../interface';
import { watchContextLoss } from './context/watch_context_loss';
import { createGpuResources } from './create_gpu_resources';
import { renderFrame } from './frame';
import { FRAME_UNIFORM_FLOATS } from './frame/write_frame_uniforms';
import { uploadTexture, type TWebGL2Texture } from './texture';
import { createWebGL2Buffer, createWebGL2DataTexture, createWebGL2RenderTexture, destroyWebGL2Texture, readWebGL2Texture, toGlBuffer, updateWebGL2Buffer, updateWebGL2DataTexture, type TWebGL2Buffer } from './resources';
import type { TWebGL2State } from './types/t_webgl2_state';
import { createContext } from './utils';

/**
 * The WebGL2 backend. Same contract, older API: this is what makes `IRenderer` an interface
 * rather than a habit.
 *
 * MSAA here is the context attribute, not a sample count to choose, so `capabilities` reports
 * what `getContextAttributes()` actually gave.
 *
 * The trap this backend exists to expose: WebGL2 is a **state machine** and WebGPU is not. Any
 * `IRenderer` method whose contract only makes sense with a command encoder has leaked WebGPU
 * into the interface, and this file is where that shows up.
 *
 * @category Render
 * @since 1.0.0
 */
export const createWebGL2Renderer = async (
    canvas: HTMLCanvasElement,
    options: TRendererOptions = {},
): Promise<IRenderer> => {
    const gl = createContext(canvas, options.transparent === true);

    // Black when nobody said, like the WebGPU backend: `createGame` always passes one.
    const clearColor = options.background ?? getColor('black');
    const { frameUniformBuffer, sprites, tilemaps, meshes } = createGpuResources(gl, options.smooth === true);

    const state: TWebGL2State = {
        gl,
        clearColor,
        transparent: options.transparent === true,
        frameUniforms: { data: new Float32Array(FRAME_UNIFORM_FLOATS), buffer: frameUniformBuffer },
        sprites,
        tilemaps,
        meshes,
        // Built on the first frame that has an effect, never before: see `TWebGL2State.post`.
        post: null,
        // Same promise, same reason: see `TWebGL2State.shadows`.
        shadows: [],
        shadowPipeline: null,
        shadowsSpareFor: 0,
        // The same, for the first frame that draws an emitter.
        particles: null,
        lines: null,
        customs: newCustomsOnGl(),
        masks: null,
        filterDepth: null,
        framebuffers: new Map(),
        upright: new Map(),
        uprightUsed: new Set(),
        canvases: new Map(),
        canvasesUsed: new Set(),
        // What was asked for, as far as this card goes. 4 is the most `msaa` asks, and every WebGL2 card
        // offers at least 4.
        samples: options.msaa === 4 ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number) : 1,
        multisampled: new Map(),
        multisampledUsed: new Set(),
        textures: new Set(),
        buffers: new Set(),
        lost: gl.isContextLost(),
        restored: new Set(),
    };
    const unwatchContext = watchContextLoss(canvas, state);

    return attachGpuPassAccess({
        capabilities: {
            backend: 'WEBGL2',
            // What was obtained. The context itself has no antialiasing: the samples are the passes'
            // own (see `bindMultisampled`), so a picture drawn into gets them as well as the screen.
            msaa: state.samples,
        },
        frame: (ctx) => renderFrame(state, ctx),
        createTexture: (image, mipmaps = false) => {
            // The image stays with the handle: it is what a restore uploads again. A texture made
            // while the context is lost is uploaded by that restore, like every other.
            const texture: TWebGL2Texture = {
                resourceType: 'texture',
                source: { kind: 'image', image },
                glTexture: state.lost ? null : uploadTexture(gl, image, mipmaps),
                mipmaps,
            };
            state.textures.add(texture);
            return texture;
        },
        createBuffer: (data, usage) => {
            // Kept like a texture: what a restore uploads again.
            const buffer = createWebGL2Buffer(gl, state.lost, data, usage);
            state.buffers.add(buffer);
            return buffer;
        },
        updateBuffer: (buffer, data, at) => updateWebGL2Buffer(gl, state.lost, buffer, data, at),
        destroyBuffer: (buffer) => {
            state.buffers.delete(buffer as TWebGL2Buffer);
            // A shape's bindings are kept by its corners' buffer, and go with it: a shape that grows
            // past its room, or goes with its object, would otherwise leave them on the card.
            for (const held of [state.meshes.vertexArrays, state.meshes.skinnedVertexArrays]) {
                const vao = held.get(buffer);
                if (vao !== undefined) {
                    gl.deleteVertexArray(vao);
                    held.delete(buffer);
                }
            }
            // And a run of instances keeps the bindings of the shape it is drawn with.
            const many = state.meshes.instancedVertexArrays.get(buffer);
            if (many !== undefined) {
                gl.deleteVertexArray(many.vao);
                state.meshes.instancedVertexArrays.delete(buffer);
            }
            gl.deleteBuffer(toGlBuffer(buffer));
        },
        createDataTexture: (data, width, height, mipmaps) => {
            const texture = createWebGL2DataTexture(gl, data, width, height, mipmaps) as TWebGL2Texture;
            state.textures.add(texture);
            return texture;
        },
        updateDataTexture: (texture, data, width, height, region) =>
            updateWebGL2DataTexture(gl, state.lost, texture, data, width, height, region),
        createRenderTexture: (width, height) => {
            const texture = createWebGL2RenderTexture(gl, width, height) as TWebGL2Texture;
            state.textures.add(texture);
            return texture;
        },
        readTexture: (texture) => readWebGL2Texture(gl, texture),
        onRestored: (listener) => {
            state.restored.add(listener);
            return () => { state.restored.delete(listener); };
        },
        destroyTexture: (texture) => destroyWebGL2Texture(state, texture),
        // Read again on the next frame, so it costs nothing until something is drawn.
        setSmooth: (smooth) => {
            state.sprites.defaultSmooth = smooth;
            state.tilemaps.defaultSmooth = smooth;
            state.meshes.defaultSmooth = smooth;
        },
        destroy: () => {
            state.gpuPasses?.destroy();
            unwatchContext();
            state.post?.destroy();
            for (const map of state.shadows) map?.destroy();
            state.shadowPipeline?.destroy();
            state.particles?.destroy();
            state.lines?.destroy();
            destroyCustomsGl(state.customs);
            state.filterDepth?.destroy();
            for (const texture of state.textures) {
                if (texture.source.kind === 'image') {
                    texture.source.image.close();
                }
            }
            state.textures.clear();
            state.buffers.clear();
            state.lost = true;
            gl.getExtension('WEBGL_lose_context')?.loseContext();
        },
    }, { backend: 'WEBGL2', state: state });
};
