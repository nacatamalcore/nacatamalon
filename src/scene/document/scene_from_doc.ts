import { attachButton, attachFocusScope } from '../../ui/focus';
import { parseButtonOptions, parseFocusScopeOptions } from '../../ui/parse_button';
import { attachUi } from '../../ui/layout_ui';
import { parseUiStyle } from '../../ui/parse_ui_style';
import { attachUiFollow, parseUiFollow } from '../../ui/follow/ui_follow';
import { attachUiBind, parseUiBind } from '../../ui/bind/ui_bind';
import { attachUiList, parseUiList, previewUiList, syncUiList } from '../../ui/list/ui_list';
import type { TUiListOptions } from '../../ui/list/types/t_ui_list';
import { gameOfBox } from '../../box/box_game';
import { attachProgress, attachSelector, attachSlider } from '../../ui/controls/controls';
import { parseProgressOptions, parseSelectorOptions, parseSliderOptions } from '../../ui/controls/parse_controls';
import { useLight2d, useAmbientLight2d, useUnlit2d } from '../../hooks/light';
import { noteAssetEntries } from './asset_entries';
import { builtFrom } from './built_from';
import { useRules } from '../../rules';
import { ownPictures } from './own_pictures';
import { relinkIds } from './relink_ids';
import { cutReflection, lightAsPainted, moveUv } from '../../materials/new_material';
import { createMaterial } from '../../gameobjects/material';
import { createFilter, releaseFilter } from '../../filter/create_filter';
import { effectFromEntry } from '../../post/install_post_chain';
import { createMesh } from '../../gameobjects/mesh/create_mesh';
import { createParticles } from '../../gameobjects/particles/create_particles';
import { createParticles3d } from '../../gameobjects/particles/create_particles_3d';
import { createScene } from '../create_scene';
import { createSprite } from '../../gameobjects/sprite/create_sprite';
import { createText } from '../../gameobjects/text/create_text';
import { createShapes } from '../../gameobjects/shapes/create_shapes';
import { createNineSlice } from '../../gameobjects/nine_slice/create_nine_slice';
import { isBuiltinFont } from '../../gameobjects/text/default_font';
import { createTilemap } from '../../gameobjects/tilemap/create_tilemap';
import { getActiveBox, getActiveGame, withActiveBox, withActiveGame } from '../../store';
import { addExtraSurface } from './extra_surfaces';
import { modelShapesOf, occurrenceOf } from './model_shapes';
import type { TModelShape } from './model_shapes';
import { isSceneStopped } from '../stopped_scenes';
import { rememberBoxExtra } from './serialize_scene';
import { spawnBox } from '../../box';
import { useAmbientLight, useDirectionalLight, usePointLight, useRectLight, useSpotLight } from '../../hooks/light';
import { useCamera2d } from '../../hooks/camera/use_camera_2d';
import { offerSavedData, keepUnclaimedData } from '../../hooks/state/use_data';
import { useScript } from '../../hooks/script';
import { useAudioListener, useMusic, useSong, useSound } from '../../hooks/audio';
import { useStoreLink } from '../../hooks/store';
import { declareCharacter3d } from '../../hooks/physics/declare_character_3d';
import { useCollisionShape2d, useCollisionShape3d, usePhysicsBody2d, usePhysicsBody3d, usePhysicsWorld2d, usePhysicsWorld3d, useRetroBody2d, useRetroWorld2d } from '../../hooks/physics';
import { useCamera3d } from '../../hooks/camera/use_camera_3d';
import { useFog } from '../../hooks/fog/use_fog';
import { useSpriteAnimation } from '../../hooks/animation/use_sprite_animation';
import { useParticleCollider2d, useParticleCollider3d } from '../../hooks/particles';
import { attachPicture, newSpriteTexture } from '../../gameobjects/sprite_texture';
import type { TSpriteTexture } from '../../gameobjects/sprite_texture';
import {
    useCircleGeometry, useConeGeometry, useCubeGeometry, useCylinderGeometry,
    useIcoSphereGeometry, useLatheGeometry, useExtrudeGeometry, usePlaneGeometry, useTorusGeometry, useSphereGeometry,
} from '../../hooks/geometry';
import { useLoadAtlas, useLoadAudio, useLoadBitmapFont, useLoadFont, useLoadModel, useLoadParticles, useLoadShader, useLoadSong, useLoadMotion, useLoadMachine, useLoadTexture } from '../../hooks/loaders';
import { useMotion } from '../../hooks/motion';
import { useScreenSpace } from '../../hooks/camera/use_screen_space';
import { useOverlay } from '../../hooks/post/use_overlay';
import { useWorldOffScreen } from '../../hooks/camera/use_world_off_screen';
import type { TViewFilter } from '../../gameobjects/sprite_texture/types';
import { useTransform } from '../../hooks/transform/use_transform';
import { whenLoaded } from '../../loaders';
import { createRecord } from '../../gameobjects/create_record';
import { nanoId } from '../../utils/nano_id';
import type { TGltfPart, TTexture } from '../../loaders';
import type { TMesh } from '../../gameobjects/mesh/types/t_mesh';
import type { TGeometry } from '../../geometry';
import type { TAssetEntry } from './types/t_asset_entry';
import type { TBox } from '../../box';
import { rootOf } from '../../box/root_of';
import { markShownOnly } from '../../game_systems/game_systems';
import { createMask, releaseMask } from '../../mask/create_mask';
import type { TMask } from '../../mask/types/t_mask';
import type { TBoxNode, TSceneDoc } from './types/t_scene_doc';
import type { TMaterialUvTransform } from '../../materials/types/t_material';
import { UV_MATRIX, UV_OFFSET } from '../../materials/material_uv_transform';
import { parseUvTransform } from './parse_scene_doc';
import { rememberStatedUv } from './stated_uv';
import type { TStatedUv } from './stated_uv';
import type { TUniformValues } from '../../materials/types/t_uniforms';
import type { TComponentDoc, TMaterialDoc, TMeshMaterialDoc, TSpriteTextureComponent, TTilemapComponent } from './types/t_component_doc';
import type { TMaterialMap, TMeshMaterial, TSpriteMaterial } from '../../materials';
import { loadPluginEntry } from '../../loaders/plugin/asset_types';
import type { TRuntimeStore } from '../../store';
import type { TSprite } from '../../gameobjects/sprite/types/t_sprite';
import type { TScene } from '../types/t_scene';
import type { TScriptProps } from '../../scripts/types/t_script';

/**
 * Asks for everything the manifest names, and nothing else.
 *
 * Walked **before** a single box is built, which is the whole reason the manifest exists. Every
 * loader in this engine registers its slot the moment it is asked and fills it in later, so once
 * this has run, a sprite saying "my texture is `hero`" finds `hero` waiting, possibly still
 * arriving. Without it, the first frame of a scene would be the frame that discovers what it needs.
 *
 * `useLoadScene` walks it too, as soon as the document lands, so a loading scene counts them.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const loadAssets = (assets: readonly TAssetEntry[], src: string): void => {
    const game = getActiveGame();
    if (game !== null) noteAssetEntries(game, assets);
    for (const asset of assets) {
        switch (asset.type) {
            case 'texture': useLoadTexture({ src: asset.src, key: asset.key, mipmaps: asset.mipmaps === true }); break;
            case 'atlas': useLoadAtlas({ src: asset.src, key: asset.key }); break;
            case 'shader': useLoadShader({ src: asset.src, key: asset.key }); break;
            case 'particles': useLoadParticles({ src: asset.src, key: asset.key }); break;
            case 'audio': useLoadAudio({ src: asset.src, key: asset.key }); break;
            case 'song': useLoadSong({ src: asset.src, key: asset.key }); break;
            case 'motion': useLoadMotion({ src: asset.src, key: asset.key }); break;
            case 'machine': useLoadMachine({ src: asset.src, key: asset.key }); break;
            case 'bitmap-font': useLoadBitmapFont({ json: asset.json, atlas: asset.atlas, key: asset.key }); break;
            case 'font': useLoadFont({ src: asset.src, key: asset.key, ...(asset.size !== undefined ? { size: asset.size } : {}) }); break;
            // A map is asked for by the thing that shows it, because `createTilemap` is what puts
            // its layers on a box. The entry is here so the manifest still lists the file.
            case 'tilemap': break;
            case 'geometry': loadGeometry(asset, src); break;
            case 'plugin': loadPluginEntry(asset, src); break;
            default: {
                const never: never = asset;
                return never;
            }
        }
    }
};

/**
 * Makes a shape again from the recipe that made it the first time.
 *
 * The key is forced to the one the document used, so two meshes naming one shape share it, exactly
 * as they did before the scene was written down.
 */
/**
 * A shape that is not here yet: nothing to draw, which the renderer already skips.
 */
const pendingShape = (key: string, source: TGeometry['source']): TGeometry => createRecord('geometry', {
    key,
    status: 'loading' as const,
    source,
    vertexCount: 0,
    indexCount: 0,
    bounds: null,
    positions: null,
    uvs: null,
    indices: null,
    vertexBuffer: null,
    indexBuffer: null,
    indexType: 'uint16' as const,
    skinBuffer: null,
    colorBuffer: null,
    detailBuffer: null,
});

/**
 * A shape the document asks for that cannot be made (an outline that crosses itself, a bevel too
 * wide for its box) is the document's word and not a mistake in the game's code: said, and the
 * meshes that want it go without, as for a shape not in the manifest, rather than the whole scene
 * not opening.
 */
const madeOrSaid = (make: () => void, key: string, src: string): void => {
    try {
        make();
    } catch (error) {
        console.warn(`[NacatamalOn] scene "${src}": the shape "${key}" is not made: ${error instanceof Error ? error.message.replace(/^\[NacatamalOn\] /, '') : String(error)}`);
    }
};

const loadGeometry = (asset: Extract<TAssetEntry, { type: 'geometry' }>, src: string): void => {
    const { key, source } = asset;
    switch (source.kind) {
        case 'cube': madeOrSaid(() => useCubeGeometry({ key, ...source }), key, src); break;
        case 'plane': usePlaneGeometry({ key, ...source }); break;
        case 'circle': useCircleGeometry({ key, ...source }); break;
        case 'uvSphere': useSphereGeometry({ key, ...source }); break;
        case 'icoSphere': useIcoSphereGeometry({ key, ...source }); break;
        case 'cylinder': useCylinderGeometry({ key, ...source }); break;
        case 'cone': useConeGeometry({ key, ...source }); break;
        case 'torus': useTorusGeometry({ key, ...source }); break;
        case 'lathe': madeOrSaid(() => useLatheGeometry({ key, ...source }), key, src); break;
        case 'extrude': madeOrSaid(() => useExtrudeGeometry({ key, ...source }), key, src); break;
        case 'gltf': {
            // The whole file, as one call: its parts land in the model cache under keys of their
            // own, and a mesh names the one it wants.
            //
            // By the key the document gave it, which is how a mesh names it: the piece called
            // `node`, the `occurrence`-th of that name, or every piece when there is no `node`
            // (the mesh wears the first and the others are drawn beside it, `buildModelMesh`).
            const model = useLoadModel({ src: source.src });
            const store = getActiveGame();
            if (store !== null) modelShapesOf(store).set(key, { model, node: source.node, occurrence: source.occurrence ?? 0 });
            break;
        }
        default: {
            const never: never = source;
            console.warn(`[NacatamalOn] scene "${src}": the shape "${key}" is made a way this version does not know. Anything showing it draws nothing.`);
            return never;
        }
    }
};

/**
 * A material's maps from the keys of their pictures. One whose picture is not there is left out, and
 * reads as white.
 */
const mapsFrom = (written: TMaterialDoc['maps'], assets: { textures: Map<string, TTexture> }, src: string): Record<string, TMaterialMap> => {
    const maps: Record<string, TMaterialMap> = {};
    for (const [name, map] of Object.entries(written ?? {})) {
        const picture = found(assets.textures, map.texture, 'material', src);
        if (picture !== undefined) {
            maps[name] = {
                texture: picture,
                ...(map.wrap !== undefined ? { wrap: map.wrap } : {}),
                ...(map.smooth !== undefined ? { smooth: map.smooth } : {}),
            };
        }
    }
    return maps;
};

/**
 * A material as the engine holds one, from a material as the file wrote one.
 */
const buildMaterial = (doc: TMaterialDoc, assets: { textures: Map<string, TTexture> }, src: string): TSpriteMaterial => {
    const maps = mapsFrom(doc.maps, assets, src);
    return createMaterial({
        ...(doc.name !== null ? { name: doc.name } : {}),
        ...(doc.effect !== null ? { effect: doc.effect } : {}),
        ...(doc.fragment !== null ? { fragment: doc.fragment } : {}),
        ...(doc.fragmentGlsl !== null ? { fragmentGlsl: doc.fragmentGlsl } : {}),
        ...(doc.vertex !== null ? { vertex: doc.vertex } : {}),
        ...(doc.vertexGlsl !== null ? { vertexGlsl: doc.vertexGlsl } : {}),
        ...(doc.uniforms !== null ? { uniforms: doc.uniforms } : {}),
        ...(Object.keys(maps).length > 0 ? { maps } : {}),
    }) as TSpriteMaterial;
};

/**
 * Anything a scene asked to load, found again by the key the document used.
 */
const found = <T>(cache: Map<string, T>, key: string, what: string, src: string): T | undefined => {
    const asset = cache.get(key);
    if (asset === undefined && key !== '') {
        console.warn(`[NacatamalOn] scene "${src}": nothing in the manifest is called "${key}", so a ${what} that wanted it goes without.`);
    }
    return asset;
};

/**
 * A map, which is one component and as many drawables as the file has layers.
 *
 * `createTilemap` does all of it, so what is left is the handful of things this scene changed about
 * individual layers. They are applied when the file lands, not now: a map comes back empty and fills
 * itself in, so writing into its layers at this moment would be writing into an empty list.
 */
const buildTilemap = (doc: TTilemapComponent, assets: { textures: Map<string, TTexture> }, src: string): void => {
    const map = createTilemap({
        src: doc.map,
        key: doc.map,
        ...(doc.transform !== undefined ? { transform: doc.transform } : {}),
        ...(doc.tint !== undefined ? { tint: doc.tint } : {}),
        ...(doc.smooth !== undefined ? { smooth: doc.smooth } : {}),
    });

    const changes = doc.layers;
    if (changes === undefined || changes.length === 0) {
        return;
    }
    // `whenLoaded` and not a poll: a loop that re-queues itself as a microtask never yields, and
    // microtasks run to exhaustion before any I/O does, so the very fetch it was waiting on could
    // never complete.
    void whenLoaded(map).then(() => {
        for (const change of changes) {
            const layer = map.layers.find((one) => one.name === change.name);
            if (layer === undefined) {
                continue;
            }
            if (change.tint !== undefined) layer.tint = change.tint;
            if (change.visible !== undefined) layer.visible = change.visible;
            if (change.zIndex !== undefined) layer.zIndex = change.zIndex;
            if (change.material !== undefined) layer.material = buildMaterial(change.material, assets, src);
            if (change.uniforms !== undefined) layer.uniforms = change.uniforms;
        }
    });
};

/**
 * Which of the pieces of its name a piece of a model file is.
 */
/**
 * How a document lays a material's picture, as `createMaterial` takes it. Beside an effect from a
 * file, which the engine cannot move, it is said and left out, so the scene still opens: a document
 * edited by hand, or by a tool that did not know.
 */
const toldEffect = new Set<string>();

const laidOf = (surface: TMeshMaterialDoc, src: string): { uvTransform?: TMaterialUvTransform } => {
    if (surface.uvTransform === undefined) {
        return {};
    }
    if (typeof surface.effect === 'string') {
        // Said once a scene, not each time it starts again.
        if (!toldEffect.has(src)) {
            toldEffect.add(src);
            console.warn(`[NacatamalOn] scene "${src}": a material drawn by the effect "${surface.effect}" says how its picture is laid (uvTransform), and an effect from a file cannot move it. It is laid as its shape puts it.`);
        }
        return {};
    }
    // Read by the document's rules again: a copy an editor hands in was never parsed.
    const own = parseUvTransform(surface.uvTransform).uvTransform;
    if (own === undefined) {
        return {};
    }
    const scale = typeof own.scale === 'number' ? { x: own.scale, y: own.scale } : own.scale;
    return {
        uvTransform: {
            ...(scale !== undefined ? { scale: { x: scale.x ?? 1, y: scale.y ?? 1 } } : {}),
            ...(own.rotation !== undefined ? { rotation: own.rotation } : {}),
            ...(own.offset !== undefined ? { offset: { x: own.offset.x ?? 0, y: own.offset.y ?? 0 } } : {}),
        },
    };
};

/**
 * A material's own uniforms as a document writes them, a copy, so building the scene again never
 * writes into the document. The two a uvTransform keeps its numbers in are the engine's, written as
 * it draws: one a document names (a shader file's defaults copied in by a tool, or a hand edit) is
 * said and left out, so the scene still opens.
 */
const toldTaken = new Set<string>();

const ownUniformsOf = (surface: TMaterialDoc, src: string): { uniforms?: TUniformValues } => {
    // Nothing that is not a bag of uniforms, from a copy that was never parsed.
    if (typeof surface.uniforms !== 'object' || surface.uniforms === null || Array.isArray(surface.uniforms)) {
        return {};
    }
    const own = structuredClone(surface.uniforms);
    const taken = [UV_MATRIX, UV_OFFSET].filter((name) => Object.hasOwn(own, name));
    // Said once a scene, not each time it starts again.
    if (taken.length > 0 && !toldTaken.has(src)) {
        toldTaken.add(src);
        console.warn(`[NacatamalOn] scene "${src}": a material names the uniform ${taken.map((name) => `'${name}'`).join(' and ')}, where a uvTransform keeps its numbers. Left out: give it another name.`);
    }
    for (const name of taken) delete own[name];
    return { uniforms: own };
};

/**
 * A mesh whose shape is a piece of a model file, built at once and given its piece when the file lands.
 *
 * **The file decides how it looks**: its picture, its colour, its glow and its bones all come from the
 * piece. From the document only a shader of its own and what it reflects are taken, because neither
 * exists anywhere in the file and both can only have been authored. It is the old engine's rule, kept so a scene it wrote looks
 * the same here.
 *
 * The mesh is on its box from the start, with its identity, so a tool that selected it or a link that
 * names it finds it before the file has arrived. It simply draws nothing until then.
 */
const buildModelMesh = (
    component: Extract<TComponentDoc, { type: 'mesh' }>,
    { model, node, occurrence }: TModelShape,
    store: TRuntimeStore,
    assets: { textures: Map<string, TTexture> },
    src: string,
): void => {
    const surface = component.material;
    // Its surroundings exist nowhere in the file either: authored, so taken, by their key.
    const reflectionTexture = surface.reflection === undefined ? undefined : found(assets.textures, surface.reflection.texture, 'model', src);
    const bumpTexture = surface.normalMap === undefined ? undefined : found(assets.textures, surface.normalMap.texture, 'model', src);
    // One mesh per piece it draws, each wearing a material of its own, all made the same way.
    const meshFor = (geometry: TGeometry): TMesh => createMesh({
        ...(component.transform !== undefined ? { transform: component.transform } : {}),
        geometry,
        material: createMaterial({
            shader: 'mesh3d',
            ...(surface.effect !== null ? { effect: surface.effect } : {}),
            ...(surface.fragment !== null ? { fragment: surface.fragment } : {}),
            ...(surface.fragmentGlsl !== null ? { fragmentGlsl: surface.fragmentGlsl } : {}),
            ...(surface.vertex !== null ? { vertex: surface.vertex } : {}),
            ...(surface.vertexGlsl !== null ? { vertexGlsl: surface.vertexGlsl } : {}),
            ...ownUniformsOf(surface, src),
            ...(surface.wrap !== undefined ? { wrap: surface.wrap } : {}),
            ...(surface.vertexSnap !== undefined ? { vertexSnap: surface.vertexSnap } : {}),
            ...(surface.affine !== undefined ? { affine: surface.affine } : {}),
            ...(surface.perPixel !== undefined ? { perPixel: surface.perPixel } : {}),
            ...(reflectionTexture !== undefined && surface.reflection !== undefined
                ? {
                    reflection: {
                        texture: reflectionTexture,
                        ...(surface.reflection.front !== undefined ? { front: surface.reflection.front } : {}),
                        ...(surface.reflection.edge !== undefined ? { edge: surface.reflection.edge } : {}),
                        ...(surface.reflection.metal !== undefined ? { metal: surface.reflection.metal } : {}),
                    },
                }
                : {}),
            ...(bumpTexture !== undefined && surface.normalMap !== undefined
                ? { normalMap: { texture: bumpTexture, ...(surface.normalMap.strength !== undefined ? { strength: surface.normalMap.strength } : {}) } }
                : {}),
            ...laidOf(surface, src),
            ...(surface.cull !== undefined ? { cull: surface.cull } : {}),
            ...(surface.alphaCutoff !== undefined ? { alphaCutoff: surface.alphaCutoff } : {}),
            ...(surface.transparent !== undefined ? { transparent: surface.transparent } : {}),
            ...(surface.blend === 'additive' ? { blend: 'additive' as const } : {}),
            // The looks as written, which make the colour again: a document keeps the recipe, not the shader.
            ...(surface.lighting !== undefined ? { lighting: surface.lighting } : {}),
            ...(surface.steps !== undefined ? { steps: surface.steps } : {}),
        }) as TMeshMaterial,
        ...(component.visible !== undefined ? { visible: component.visible } : {}),
        ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
        ...(component.castShadow !== undefined ? { castShadow: component.castShadow } : {}),
        ...(component.alwaysDrawn !== undefined ? { alwaysDrawn: component.alwaysDrawn } : {}),
        ...(component.boundsMargin !== undefined ? { boundsMargin: component.boundsMargin } : {}),
    });
    // The box it is on, for the meshes of the other pieces, made once the file is here.
    const box = getActiveBox();
    const mesh = meshFor(pendingShape(component.geometry, {
        kind: 'gltf',
        src: model.src,
        ...(node !== undefined ? { node } : {}),
        ...(occurrence > 0 ? { occurrence } : {}),
    }));
    mesh.id = component.id;
    // What the document said of its picture, way by way, for a save before its file lands.
    const said = typeof surface.effect === 'string' ? undefined : parseUvTransform(surface.uvTransform).uvTransform;
    if (said !== undefined) {
        // Read by the document's rules, a scale of one number is already both ways.
        rememberStatedUv(mesh.material, said as TStatedUv);
    }

    /** A mesh made to look as a piece of the file says, except what the scene says itself. */
    const wear = (target: TMesh, part: TGltfPart): void => {
        target.geometry = part.geometry;
        target.skeleton = part.skeleton;
        target.material.texture = part.texture;
        target.material.tint = part.tint;
        target.material.emissive = part.emissive;
        if (part.emissiveTexture !== null) {
            target.material.emissiveTexture = part.emissiveTexture;
        }
        if (part.occlusion !== null) {
            target.material.occlusion = { ...part.occlusion };
        }
        // The file's word unless the scene has one of its own, as with the side and the cut below.
        if (surface.transparent === undefined && part.transparent) {
            target.material.transparent = true;
        }
        // The file's word unless the scene has one of its own.
        if (surface.wrap === undefined) {
            target.material.wrap = part.wrap;
        }
        // And its picture laid as the file moves it, each part the scene does not say: an inspector
        // that turned it said only the turn, and the file's repeat and slide stay.
        if (part.uvTransform !== null) {
            // Way by way: a repeat across set by the scene keeps the file's repeat down.
            const own = typeof surface.effect === 'string' ? undefined : parseUvTransform(surface.uvTransform).uvTransform;
            const scale = typeof own?.scale === 'number' ? { x: own.scale, y: own.scale } : own?.scale;
            moveUv(target.material, {
                scale: { x: scale?.x ?? part.uvTransform.scale.x, y: scale?.y ?? part.uvTransform.scale.y },
                rotation: own?.rotation ?? part.uvTransform.rotation,
                offset: { x: own?.offset?.x ?? part.uvTransform.offset.x, y: own?.offset?.y ?? part.uvTransform.offset.y },
            });
        }
        // The same: a leaf the modelling program kept both sides of is drawn on both, unless the
        // scene says which side to keep.
        if (surface.cull === undefined && part.doubleSided) {
            target.material.cull = 'none';
        }
        // And a leaf the file cuts out of its picture is cut, unless the scene says how much.
        if (surface.alphaCutoff === undefined && part.alphaCutoff !== null) {
            target.material.alphaCutoff = part.alphaCutoff;
            // One that reflects was made not knowing it would be cut: its holes stay holes.
            if (part.alphaCutoff > 0) cutReflection(target.material);
        }
        // A piece whose light is painted on its corners is drawn in them, unlit, unless the scene
        // says how it is lit or draws it with a shader of its own.
        const ownShader = surface.effect !== null || surface.fragment !== null || surface.fragmentGlsl !== null;
        if (part.bakedLight && surface.lighting === undefined && surface.steps === undefined && !ownShader) {
            lightAsPainted(target.material);
        }
    };

    void whenLoaded(model).then(() => {
        if (store.get('loop').destroyed || mesh.destroyed || model.status !== 'ready') {
            return;
        }
        // The whole file, named by no piece, is every piece of it, as a modelling program shows it:
        // a building of many surfaces, each with its own picture. One with bones is the first, which
        // carries the rig. A piece named is that one alone.
        const whole = node === undefined && model.parts.every((one) => one.skeleton === null);
        // A piece named is found by the number it was given when the file was read, which counts
        // the whole file, rather than by its place among those loaded.
        const part = node === undefined
            ? model.parts[0]
            : model.parts.find((one) => one.name === node && occurrenceOf(one.geometry.source) === occurrence);
        if (part === undefined) {
            const names = model.parts.map((one) => `"${one.name}"`).join(', ');
            const which = occurrence > 0 ? `a piece number ${occurrence} (from 0) called "${node ?? ''}"` : `a piece called "${node ?? ''}"`;
            console.warn(`[NacatamalOn] scene "${src}": the model "${model.src}" has no ${which}, so the mesh that wanted it stays empty. Its pieces are: ${names}.`);
            return;
        }
        wear(mesh, part);
        if (!whole || box === null) return;
        // A scene stopped before the file came (opened again by the editor, reloaded) has nothing to
        // draw them on.
        if (isSceneStopped(rootOf(box))) return;
        for (const other of model.parts.slice(1)) {
            const extra = withActiveGame(store, () => withActiveBox(store, box, () => meshFor(other.geometry)));
            addExtraSurface(mesh, extra);
            if (said !== undefined) rememberStatedUv(extra.material, said as TStatedUv);
            wear(extra, other);
        }
    });
};

/**
 * Builds one component on whatever box is being filled, keeping the identity the document gave it.
 *
 * The identity is put back by hand because the constructors mint a fresh one, which is right for a
 * thing being made and wrong for a thing being restored: an id is the only address anything outside
 * the engine has, so a tool's remembered selection, a link between two boxes and an undo step all
 * break quietly if it changes on every load.
 */
/**
 * The masks built so far whose shape is another object, named by its id: found once everything the
 * document describes has been built, since the shape can come later in the file than what it masks.
 */
const shapesToFind: Array<{ mask: TMask; id: string; box: TBox }> = [];

/** How many documents are being built now, one inside another: their masks are found at their end. */
let building = 0;

const findById = (box: TBox, id: string): TBox | null => {
    if (box.id === id) {
        return box;
    }
    for (const child of box.children) {
        const found = findById(child, id);
        if (found !== null) {
            return found;
        }
    }
    return null;
};

/**
 * Gives each mask built since `from` the object it names as its shape, looked for in the scene the
 * masked object is in. A shape that is not there leaves the mask with none, which keeps everything
 * out, as a shape taken away does.
 */
const findShapes = (from: number): void => {
    for (const { mask, id, box } of shapesToFind.splice(from)) {
        mask.by = findById(rootOf(box), id);
        if (mask.by === null) {
            console.warn(`[NacatamalOn] sceneFromDoc: the mask on '${box.name}' keeps to the shape of '${id}', and there is no object with that id in its scene. It keeps everything out until it is given one.`);
        }
    }
};

const buildComponent = (component: TComponentDoc, store: TRuntimeStore, src: string): void => {
    const assets = store.get('assets');

    switch (component.type) {
        case 'sprite': {
            const texture = component.texture === null ? undefined : found(assets.textures, component.texture, 'sprite', src);
            const sheet = component.atlas === undefined ? undefined : found(assets.atlases, component.atlas, 'sprite', src);
            const sprite = createSprite({
                // Its own offset within the box, which the box's placement then composes over.
                ...(component.transform !== undefined ? { transform: component.transform } : {}),
                ...(texture !== undefined ? { texture } : {}),
                ...(sheet !== undefined ? { atlas: sheet } : {}),
                ...(component.frame !== undefined ? { frame: component.frame } : {}),
                ...(component.width !== undefined ? { width: component.width } : {}),
                ...(component.height !== undefined ? { height: component.height } : {}),
                tint: component.tint,
                ...(component.anchor !== undefined ? { anchor: component.anchor } : {}),
                ...(component.pivot !== undefined ? { pivot: component.pivot } : {}),
                ...(component.uvOffset !== undefined ? { uvOffset: component.uvOffset } : {}),
                ...(component.uvScale !== undefined ? { uvScale: component.uvScale } : {}),
                ...(component.flipX !== undefined ? { flipX: component.flipX } : {}),
                ...(component.flipY !== undefined ? { flipY: component.flipY } : {}),
                ...(component.smooth !== undefined ? { smooth: component.smooth } : {}),
                ...(component.blend !== undefined ? { blend: component.blend } : {}),
                ...(component.tile !== undefined ? { tile: component.tile } : {}),
                ...(component.tileOffset !== undefined ? { tileOffset: { ...component.tileOffset } } : {}),
                ...(component.parallax !== undefined ? { parallax: { ...component.parallax } } : {}),
                ...(component.visible !== undefined ? { visible: component.visible } : {}),
                ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
                ...(component.material !== undefined ? { material: buildMaterial(component.material, assets, src) } : {}),
                ...(component.uniforms !== undefined ? { uniforms: component.uniforms } : {}),
            });
            sprite.id = component.id;
            // A run is the sheet's, so it needs one. It is kept on the record to be written back,
            // and started through the hook a game would use, from the sheet's own runs: that table
            // is filled in when the file lands, and the hook waits for the run it was asked for.
            if (component.animation !== undefined && sheet !== undefined) {
                (sprite as TSprite).animation = { ...component.animation };
                if (component.animation.autoplay !== null) {
                    useSpriteAnimation(sprite as TSprite, { clips: sheet.sequences, play: component.animation.autoplay, speed: component.animation.speed });
                }
            }
            break;
        }
        case 'nine-slice': {
            const texture = component.texture === null ? undefined : found(assets.textures, component.texture, 'panel', src);
            const sheet = component.atlas === undefined ? undefined : found(assets.atlases, component.atlas, 'panel', src);
            // A panel cuts a picture and has nothing to cut without one: said, and left out, so a
            // level with a panel whose picture went does not stop opening.
            if (texture === undefined && sheet === undefined) {
                console.warn(`[NacatamalOn] scene "${src}": a panel has no picture to cut, so it is left out. Give it a texture or an atlas.`);
                break;
            }
            const panel = createNineSlice({
                ...(component.transform !== undefined ? { transform: component.transform } : {}),
                ...(texture !== undefined ? { texture } : {}),
                ...(sheet !== undefined ? { atlas: sheet } : {}),
                ...(component.frame !== undefined ? { frame: component.frame } : {}),
                ...(component.uvOffset !== undefined ? { uvOffset: { ...component.uvOffset } } : {}),
                ...(component.uvScale !== undefined ? { uvScale: { ...component.uvScale } } : {}),
                width: component.width,
                height: component.height,
                slice: { ...component.slice },
                ...(component.mode !== undefined ? { mode: typeof component.mode === 'string' ? component.mode : { ...component.mode } } : {}),
                tint: component.tint,
                ...(component.anchor !== undefined ? { anchor: component.anchor } : {}),
                ...(component.pivot !== undefined ? { pivot: component.pivot } : {}),
                ...(component.smooth !== undefined ? { smooth: component.smooth } : {}),
                ...(component.blend !== undefined ? { blend: component.blend } : {}),
                ...(component.parallax !== undefined ? { parallax: { ...component.parallax } } : {}),
                ...(component.visible !== undefined ? { visible: component.visible } : {}),
                ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
                ...(component.material !== undefined ? { material: buildMaterial(component.material, assets, src) } : {}),
                ...(component.uniforms !== undefined ? { uniforms: component.uniforms } : {}),
            });
            panel.id = component.id;
            break;
        }
        case 'shapes': {
            const shapes = createShapes({
                ...(component.transform !== undefined ? { transform: component.transform } : {}),
                // Its own copies: what the game changes is not the document it was opened from.
                shapes: component.shapes.map((shape) => JSON.parse(JSON.stringify(shape)) as typeof shape),
                tint: component.tint,
                ...(component.parallax !== undefined ? { parallax: { ...component.parallax } } : {}),
                ...(component.visible !== undefined ? { visible: component.visible } : {}),
                ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
            });
            shapes.id = component.id;
            break;
        }
        case 'text': {
            // The engine's own fonts are in no manifest: `createText` finds them by their keys.
            const own = isBuiltinFont(component.font);
            // Either kind of font, by the one key the text names: a scene keeps one manifest.
            const font = own
                ? undefined
                : assets.fonts.get(component.font) ?? found(assets.bitmapFonts, component.font, 'text', src);
            if (font === undefined && !own) {
                break;
            }
            const label = createText({
                ...(component.transform !== undefined ? { transform: component.transform } : {}),
                text: component.text,
                ...(component.textKey !== undefined ? { textKey: component.textKey } : {}),
                ...(component.textValues !== undefined ? { textValues: { ...component.textValues } } : {}),
                font: own ? component.font : font,
                style: component.style,
                tint: component.tint,
                ...(component.anchor !== undefined ? { anchor: component.anchor } : {}),
                ...(component.pivot !== undefined ? { pivot: component.pivot } : {}),
                ...(component.smooth !== undefined ? { smooth: component.smooth } : {}),
                ...(component.blend !== undefined ? { blend: component.blend } : {}),
                ...(component.parallax !== undefined ? { parallax: { ...component.parallax } } : {}),
                ...(component.visible !== undefined ? { visible: component.visible } : {}),
                ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
                ...(component.material !== undefined ? { material: buildMaterial(component.material, assets, src) } : {}),
                ...(component.uniforms !== undefined ? { uniforms: component.uniforms } : {}),
            });
            label.id = component.id;
            if (component.reveal !== undefined) label.reveal = component.reveal;
            if (component.revealLetters !== undefined) label.revealLetters = component.revealLetters;
            if (component.rich === true) label.rich = true;
            const icons = component.icons === undefined ? undefined : found(assets.atlases, component.icons, 'text', src);
            if (icons !== undefined) label.icons = icons;
            break;
        }
        case 'mesh': {
            const fromModel = modelShapesOf(store).get(component.geometry);
            if (fromModel !== undefined) {
                buildModelMesh(component, fromModel, store, assets, src);
                break;
            }
            const geometry = found(assets.geometries, component.geometry, 'model', src);
            if (geometry === undefined) {
                break;
            }
            const surface = component.material;
            const texture = surface.texture === null ? undefined : found(assets.textures, surface.texture, 'model', src);
            const emissiveTexture = surface.emissiveTexture === undefined ? undefined : found(assets.textures, surface.emissiveTexture, 'model', src);
            // One whose picture is not there is left out, and the model is drawn wide open.
            const occlusionTexture = surface.occlusion === undefined ? undefined : found(assets.textures, surface.occlusion.texture, 'model', src);
            // Its surroundings by their key; not there, it reflects nothing rather than white.
            const reflectionTexture = surface.reflection === undefined ? undefined : found(assets.textures, surface.reflection.texture, 'model', src);
            // Its normal map the same: not there, the surface is flat.
            const bumpTexture = surface.normalMap === undefined ? undefined : found(assets.textures, surface.normalMap.texture, 'model', src);
            // Each map by its picture's key; one whose picture is not there is left out and reads white.
            const maps = mapsFrom(surface.maps, assets, src);
            const model = createMesh({
                ...(component.transform !== undefined ? { transform: component.transform } : {}),
                geometry,
                material: createMaterial({
                    shader: 'mesh3d',
                    ...(surface.name !== null ? { name: surface.name } : {}),
                    ...(surface.effect !== null ? { effect: surface.effect } : {}),
                    ...(surface.fragment !== null ? { fragment: surface.fragment } : {}),
                    ...(surface.fragmentGlsl !== null ? { fragmentGlsl: surface.fragmentGlsl } : {}),
                    ...(surface.vertex !== null ? { vertex: surface.vertex } : {}),
                    ...(surface.vertexGlsl !== null ? { vertexGlsl: surface.vertexGlsl } : {}),
                    ...ownUniformsOf(surface, src),
                    ...(texture !== undefined ? { texture } : {}),
                    tint: surface.tint,
                    emissive: surface.emissive,
                    ...(emissiveTexture !== undefined ? { emissiveTexture } : {}),
                    ...(occlusionTexture !== undefined && surface.occlusion !== undefined
                        ? {
                            occlusion: {
                                texture: occlusionTexture,
                                ...(surface.occlusion.strength !== undefined ? { strength: surface.occlusion.strength } : {}),
                                ...(surface.occlusion.uv !== undefined ? { uv: surface.occlusion.uv } : {}),
                                ...(surface.occlusion.wrap !== undefined ? { wrap: surface.occlusion.wrap } : {}),
                            },
                        }
                        : {}),
                    specular: surface.specular,
                    shininess: surface.shininess,
                    alpha: surface.alpha,
                    ...(surface.smooth !== undefined ? { smooth: surface.smooth } : {}),
                    ...(surface.wrap !== undefined ? { wrap: surface.wrap } : {}),
                    ...(Object.keys(maps).length > 0 ? { maps } : {}),
                    ...(surface.vertexSnap !== undefined ? { vertexSnap: surface.vertexSnap } : {}),
                    ...(surface.affine !== undefined ? { affine: surface.affine } : {}),
                    ...(surface.perPixel !== undefined ? { perPixel: surface.perPixel } : {}),
                    ...(reflectionTexture !== undefined && surface.reflection !== undefined
                        ? {
                            reflection: {
                                texture: reflectionTexture,
                                ...(surface.reflection.front !== undefined ? { front: surface.reflection.front } : {}),
                                ...(surface.reflection.edge !== undefined ? { edge: surface.reflection.edge } : {}),
                                ...(surface.reflection.metal !== undefined ? { metal: surface.reflection.metal } : {}),
                            },
                        }
                        : {}),
                    ...(bumpTexture !== undefined && surface.normalMap !== undefined
                        ? { normalMap: { texture: bumpTexture, ...(surface.normalMap.strength !== undefined ? { strength: surface.normalMap.strength } : {}) } }
                        : {}),
                    ...laidOf(surface, src),
                    ...(surface.cull !== undefined ? { cull: surface.cull } : {}),
                    ...(surface.alphaCutoff !== undefined ? { alphaCutoff: surface.alphaCutoff } : {}),
                    ...(surface.transparent !== undefined ? { transparent: surface.transparent } : {}),
                    ...(surface.blend === 'additive' ? { blend: 'additive' as const } : {}),
                    // The looks as written, which make the colour again: a document keeps the recipe, not the shader.
                    ...(surface.lighting !== undefined ? { lighting: surface.lighting } : {}),
                    ...(surface.steps !== undefined ? { steps: surface.steps } : {}),
                }) as TMeshMaterial,
                ...(component.visible !== undefined ? { visible: component.visible } : {}),
                ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
                ...(component.castShadow !== undefined ? { castShadow: component.castShadow } : {}),
                ...(component.alwaysDrawn !== undefined ? { alwaysDrawn: component.alwaysDrawn } : {}),
                ...(component.boundsMargin !== undefined ? { boundsMargin: component.boundsMargin } : {}),
            });
            model.id = component.id;
            break;
        }
        case 'tilemap':
            buildTilemap(component, assets, src);
            break;
        case 'particles':
        case 'particles-3d': {
            const file = found(assets.particles, component.effect, 'effect', src);
            if (file === undefined) {
                break;
            }
            const options = {
                effect: file,
                name: component.name,
                tint: component.tint,
                alpha: component.alpha,
                autoplay: component.autoplay,
                ...(component.seed !== null ? { seed: component.seed } : {}),
                ...(component.overrides !== undefined ? { overrides: component.overrides } : {}),
                ...(component.smooth !== undefined ? { smooth: component.smooth } : {}),
                ...(component.visible !== undefined ? { visible: component.visible } : {}),
                ...(component.zIndex !== undefined ? { zIndex: component.zIndex } : {}),
            };
            const emitter = component.type === 'particles-3d'
                ? createParticles3d({ ...(component.transform !== undefined ? { transform: component.transform } : {}), ...options })
                : createParticles({ ...(component.transform !== undefined ? { transform: component.transform } : {}), ...options });
            emitter.id = component.id;
            break;
        }
        case 'camera-2d':
            useCamera2d({ transform: component.transform, zoom: component.zoom, spare: component.spare }).id = component.id;
            break;
        case 'camera-3d': {
            const place = component.transform;
            useCamera3d({
                projection: component.projection,
                transform: { x: place.x, y: place.y, z: place.z, rotation: place.rotation, rotationX: place.rotationX, rotationY: place.rotationY },
                fov: component.fov, near: component.near, far: component.far, zoom: component.zoom,
                ...(component.follow2d === true ? { follow2d: true } : {}),
                ...(component.spare !== undefined ? { spare: component.spare } : {}),
            }).id = component.id;
            break;
        }
        case 'fog':
            useFog({
                color: component.color,
                near: component.near,
                far: component.far,
                distance: component.distance !== false,
                ...(component.height === undefined ? {} : {
                    height: { top: component.height.top, bottom: component.height.bottom, enabled: component.height.enabled !== false },
                }),
                enabled: component.enabled !== false,
            }).id = component.id;
            break;
        case 'light': {
            if (component.kind === 'point-2d') {
                useLight2d(component).id = component.id;
                break;
            }
            if (component.kind === 'ambient-2d') {
                useAmbientLight2d(component).id = component.id;
                break;
            }
            const shared = { color: component.color, intensity: component.intensity };
            if (component.kind === 'ambient') {
                useAmbientLight({ ...shared, ...(component.ground !== undefined ? { ground: component.ground } : {}) }).id = component.id;
                break;
            }
            // Everything the document had, put back by hand, because each of these is a decision
            // somebody took and a light that came back without them still lights the scene exactly
            // as before: the only thing missing would be every shadow in the level.
            const shadowing = {
                ...(component.castShadow !== undefined ? { castShadow: component.castShadow } : {}),
                ...(component.shadowBias !== undefined ? { shadowBias: component.shadowBias } : {}),
                ...(component.shadowStrength !== undefined ? { shadowStrength: component.shadowStrength } : {}),
            };
            const aimed = { ...shared, ...shadowing, ambient: component.ambient ?? 0, ...(component.transform !== undefined ? { transform: component.transform } : {}) };
            const lamp = component.kind === 'point' ? usePointLight({ ...aimed, range: component.range ?? 10 })
                : component.kind === 'rect' ? useRectLight({ ...aimed, range: component.range ?? 10, width: component.width ?? 1, height: component.height ?? 1 })
                : component.kind === 'spot' ? useSpotLight({ ...aimed, range: component.range ?? 10, angle: component.angle ?? Math.PI / 6, penumbra: component.penumbra ?? 0.1 })
                : useDirectionalLight({
                    ...aimed,
                    ...(component.shadowArea !== undefined ? { shadowArea: component.shadowArea } : {}),
                    ...(component.shadowDistance !== undefined ? { shadowDistance: component.shadowDistance } : {}),
                });
            lamp.id = component.id;
            break;
        }
        case 'physics-body-2d': {
            const { type, ...rest } = component;
            usePhysicsBody2d(rest);
            break;
        }
        case 'physics-body-3d': {
            const { type, ...rest } = component;
            usePhysicsBody3d(rest);
            break;
        }
        case 'collision-shape-2d': {
            const { type, ...rest } = component;
            useCollisionShape2d(rest);
            break;
        }
        case 'collision-shape-3d': {
            const { type, ...rest } = component;
            useCollisionShape3d(rest);
            break;
        }
        case 'character-body-3d': {
            const { type, ...rest } = component;
            declareCharacter3d({ _type: 'character-body-3d', ...rest });
            break;
        }
        case 'particle-collider-2d':
            useParticleCollider2d({ shape: component.shape, ...(component.enabled !== undefined ? { enabled: component.enabled } : {}) }).id = component.id;
            break;
        case 'particle-collider-3d':
            useParticleCollider3d({ shape: component.shape, ...(component.enabled !== undefined ? { enabled: component.enabled } : {}) }).id = component.id;
            break;
        case 'sprite-texture':
            // Put on the box by `buildBox`, ahead of everything else on it.
            break;
        case 'physics-world-2d': {
            usePhysicsWorld2d({ id: component.id, gravity: component.gravity });
            break;
        }
        case 'physics-world-3d': {
            usePhysicsWorld3d({ id: component.id, gravity: component.gravity });
            break;
        }
        case 'retro-body-2d': {
            const { type, ...rest } = component;
            useRetroBody2d(rest);
            break;
        }
        case 'retro-world-2d': {
            useRetroWorld2d({ id: component.id, gravity: component.gravity, bounds: component.bounds, timeScale: component.timeScale });
            break;
        }
        case 'store': {
            useStoreLink(component.ref);
            break;
        }
        case 'sound': {
            const clip = found(assets.sounds, component.audio, 'sound', src);
            if (clip === undefined) {
                break;
            }
            useSound(clip, {
                id: component.id,
                ...(component.volume !== undefined ? { volume: component.volume } : {}),
                ...(component.loop !== undefined ? { loop: component.loop } : {}),
                ...(component.loopStart !== undefined ? { loopStart: component.loopStart } : {}),
                ...(component.loopEnd !== undefined ? { loopEnd: component.loopEnd } : {}),
                ...(component.rate !== undefined ? { rate: component.rate } : {}),
                ...(component.pan !== undefined ? { pan: component.pan } : {}),
                ...(component.channel !== undefined ? { channel: component.channel } : {}),
                ...(component.autoplay !== undefined ? { autoplay: component.autoplay } : {}),
                ...(component.spatial !== undefined ? { spatial: component.spatial } : {}),
                ...(component.refDistance !== undefined ? { refDistance: component.refDistance } : {}),
                ...(component.maxDistance !== undefined ? { maxDistance: component.maxDistance } : {}),
                ...(component.cone !== undefined ? { cone: { ...component.cone } } : {}),
                ...(component.zone !== undefined ? { zone: structuredClone(component.zone) } : {}),
                ...(component.duck !== undefined ? { duck: { ...component.duck } } : {}),
            });
            break;
        }
        case 'music': {
            // A layer whose file is missing is said and left out; the rest still play in time.
            const layers: Record<string, { clip: NonNullable<ReturnType<typeof assets.sounds.get>>; volume?: number }> = {};
            for (const layer of component.layers) {
                const clip = found(assets.sounds, layer.audio, 'music', src);
                if (clip !== undefined) {
                    layers[layer.name] = { clip, ...(layer.volume !== undefined ? { volume: layer.volume } : {}) };
                }
            }
            if (Object.keys(layers).length === 0) {
                break;
            }
            useMusic({
                id: component.id,
                layers,
                ...(component.volume !== undefined ? { volume: component.volume } : {}),
                ...(component.channel !== undefined ? { channel: component.channel } : {}),
                ...(component.autoplay !== undefined ? { autoplay: component.autoplay } : {}),
                ...(component.fadeIn !== undefined ? { fadeIn: component.fadeIn } : {}),
                ...(component.fadeOut !== undefined ? { fadeOut: component.fadeOut } : {}),
                ...(component.loopStart !== undefined ? { loopStart: component.loopStart } : {}),
                ...(component.loopEnd !== undefined ? { loopEnd: component.loopEnd } : {}),
                ...(component.bpm !== undefined ? { bpm: component.bpm } : {}),
                ...(component.beatsPerBar !== undefined ? { beatsPerBar: component.beatsPerBar } : {}),
                ...(component.firstBeat !== undefined ? { firstBeat: component.firstBeat } : {}),
            });
            break;
        }
        case 'song': {
            const file = found(assets.songs, component.song, 'song', src);
            if (file === undefined) {
                break;
            }
            useSong(file, {
                id: component.id,
                ...(component.volume !== undefined ? { volume: component.volume } : {}),
                ...(component.channel !== undefined ? { channel: component.channel } : {}),
                ...(component.autoplay !== undefined ? { autoplay: component.autoplay } : {}),
                ...(component.fadeIn !== undefined ? { fadeIn: component.fadeIn } : {}),
                ...(component.fadeOut !== undefined ? { fadeOut: component.fadeOut } : {}),
                ...(component.voices !== undefined ? { voices: { ...component.voices } } : {}),
                ...(component.pan !== undefined ? { pan: { ...component.pan } } : {}),
                ...(component.tempo !== undefined ? { tempo: component.tempo } : {}),
                ...(component.transpose !== undefined ? { transpose: component.transpose } : {}),
            });
            break;
        }
        case 'motion': {
            const file = found(assets.motions, component.motion, 'motion', src);
            if (file === undefined) {
                break;
            }
            useMotion(file, {
                id: component.id,
                ...(component.autoplay !== undefined ? { autoplay: component.autoplay } : {}),
                ...(component.loop !== undefined ? { loop: component.loop } : {}),
                ...(component.speed !== undefined ? { speed: component.speed } : {}),
            });
            break;
        }
        case 'audio-listener':
            useAudioListener(component.enabled !== undefined ? { enabled: component.enabled } : {}).id = component.id;
            break;
        case 'script': {
            useScript(component.ref, component.props, { id: component.id });
            break;
        }
        case 'rules':
            useRules(component.rules, { id: component.id });
            break;
        case 'ui': {
            // Owned by its box. Its style is the component's fields, copied so the document and the
            // game never share one.
            const { type: _type, id, ...style } = component;
            attachUi(getActiveBox()!, parseUiStyle(style), id);
            break;
        }
        case 'button': {
            const { type: _type, id, ...options } = component;
            attachButton(getActiveGame()!, getActiveBox()!, parseButtonOptions(options), id);
            break;
        }
        case 'focus-scope': {
            const { type: _type, id, ...options } = component;
            attachFocusScope(getActiveGame()!, getActiveBox()!, parseFocusScopeOptions(options), id);
            break;
        }
        case 'progress': {
            const { type: _type, id, ...options } = component;
            attachProgress(getActiveGame()!, getActiveBox()!, parseProgressOptions(options), id);
            break;
        }
        case 'slider': {
            const { type: _type, id, ...options } = component;
            attachSlider(getActiveGame()!, getActiveBox()!, parseSliderOptions(options), id);
            break;
        }
        case 'selector': {
            const { type: _type, id, ...options } = component;
            attachSelector(getActiveGame()!, getActiveBox()!, parseSelectorOptions(options), id);
            break;
        }
        case 'bind': {
            const { type: _type, id, ...options } = component;
            const bind = parseUiBind(options);
            if (bind !== null) attachUiBind(getActiveGame()!, getActiveBox()!, bind, id);
            break;
        }
        case 'follow': {
            const { type: _type, id, ...options } = component;
            attachUiFollow(getActiveGame()!, getActiveBox()!, parseUiFollow(options), id);
            break;
        }
        case 'list':
            // With what its rows are made of, a child of its box: see `buildBox`.
            break;
        case 'mask': {
            // Owned by the object it masks, so it goes when that object goes. Its shape is found once
            // the whole document is built.
            const box = getActiveBox()!;
            const mask = createMask({
                ...(component.rect !== undefined ? { rect: component.rect } : {}),
                ...(component.channel !== undefined ? { channel: component.channel } : {}),
                ...(component.soft !== undefined ? { soft: component.soft } : {}),
                ...(component.invert !== undefined ? { invert: component.invert } : {}),
                ...(component.showShape !== undefined ? { showShape: component.showShape } : {}),
                ...(component.enabled !== undefined ? { enabled: component.enabled } : {}),
            }, component.id);
            box.cleanups.push(() => releaseMask(mask));
            mask.add(box);
            if (component.by !== undefined) {
                shapesToFind.push({ mask, id: component.by, box });
            }
            break;
        }
        case 'filter': {
            // Owned by the object it filters, so it goes when that object goes, letting go of the
            // files its effects were read from.
            const box = getActiveBox()!;
            const made = component.effects
                .map((entry) => effectFromEntry(getActiveGame()!, entry, 'filter'))
                .filter((one) => one !== null);
            if (made.length === 0) {
                break;
            }
            const filter = createFilter(made.map(({ effect }) => effect), {
                ...(component.rect !== undefined ? { rect: component.rect } : {}),
                ...(component.padding !== undefined ? { padding: component.padding } : {}),
                ...(component.enabled !== undefined ? { enabled: component.enabled } : {}),
            }, component.id);
            box.cleanups.push(() => {
                releaseFilter(filter);
                for (const { unbind } of made) {
                    unbind();
                }
            });
            filter.add(box);
            break;
        }
        default: {
            const never: never = component;
            return never;
        }
    }
};

/**
 * The pictures a document asks for, made before any box so a model finds the one it shows.
 */
const madePictures = new WeakMap<TSpriteTextureComponent, TSpriteTexture>();

/**
 * Makes every picture in the document and lists it in the game's textures, before a single box is
 * built. A model earlier in the file than the screen it shows would otherwise ask for a name that
 * does not exist yet, and go without.
 */
const makePictures = (node: TBoxNode, store: TRuntimeStore): void => {
    for (const component of node.components) {
        if (component.type === 'sprite-texture') {
            madePictures.set(component, newSpriteTexture(store, {
                key: component.key,
                width: component.width,
                height: component.height,
                background: component.background,
                ...(component.sees !== undefined ? { sees: component.sees } : {}),
                ...(component.sees === 'world' && component.hide !== undefined ? { hide: component.hide as TViewFilter } : {}),
                ...(component.sees === 'world' && component.only !== undefined ? { only: component.only as TViewFilter } : {}),
                // As the document is read (`parseSceneDoc`), for one changed in memory by a tool: what
                // making the picture would refuse is left out.
                ...(component.pointer === true && component.sees !== 'world' ? { pointer: true } : {}),
                ...(component.pointerThrough ? { pointerThrough: component.pointerThrough } : {}),
                ...(component.pointerDistance !== undefined && component.pointerDistance > 0 ? { pointerDistance: component.pointerDistance } : {}),
                ...(component.fps !== undefined && component.fps > 0 ? { fps: component.fps } : {}),
            }, component.id));
        }
    }
    for (const child of node.children) {
        makePictures(child, store);
    }
};

/**
 * Fills the box that is currently being built from one node, and goes down.
 *
 * Its own identity first, then its place, then what it is, then its children. The order matters for
 * one of them: the placement has to exist before anything is created on the box, because a drawable
 * made on a box with no place would be put at the origin and stay there.
 */
// The node of the document each box was built from: `built_from.ts`, where the rules read it too.

const buildBox = (node: TBoxNode, store: TRuntimeStore, src: string): void => {
    const box = getActiveBox();
    if (box === null) {
        return;
    }
    builtFrom.set(box, { node, src });

    // Kept, so a tool that remembers a selection or a link still finds what it remembered.
    box.id = node.id;
    box.name = node.name;
    if (node.tags !== undefined) box.tags = [...node.tags];
    if (node.visible === false) box.visible = false;
    if (node.screenSpace === true) useScreenSpace();
    if (node.anchorTo !== undefined) box.anchorTo = { x: node.anchorTo.x, y: node.anchorTo.y };
    if (node.overlay === true) useOverlay();
    if (node.unlit2d === true) useUnlit2d();
    if (node.worldOffScreen === true) useWorldOffScreen();
    if (node.transform !== null) useTransform(node.transform);
    if (node.extra !== undefined) rememberBoxExtra(box, node.extra);

    // Before any component, a camera above all: a camera on a box drawn into a picture belongs to the
    // picture, and it can only tell once the picture is there.
    for (const component of node.components) {
        if (component.type === 'sprite-texture') {
            const picture = madePictures.get(component);
            if (picture !== undefined) {
                attachPicture(box, picture);
            }
        }
    }

    // Before the components, so the state it was saved with is waiting for whatever on the box asks
    // for it. Each one goes back to its owner (the behaviour named by `by`, or the box's body) and,
    // among an owner's, in file order, because that order is what identifies each one. What none of
    // them asks for is kept once they have all run, so it is neither lost nor written twice.
    offerSavedData(box, node.data ?? []);

    // Behaviours are held back to the end of the box, whatever order the file lists them in: an
    // object has to **be** itself before anything can behave like it. A behaviour reaches for what
    // the object carries, its sprite or its placement, and in plain file order it could just as
    // easily run first and find an empty object, which would make correctness an invisible property
    // of the order somebody happened to add things in.
    //
    // Among themselves the file's order is kept, because that is the order they run in.
    // What none of them asked for is kept even if one of them throws: a broken behaviour must not
    // also cost the box the state it was saved with.
    try {
        // A collision shape after the rest, so a body on the same box is there for it to join, in
        // whatever order the file lists the two; a character too, so a world on the same box (the
        // root) is there for it to walk in.
        const isShape = (type: string): boolean => type === 'collision-shape-2d' || type === 'collision-shape-3d' || type === 'character-body-3d';
        for (const component of node.components) {
            if (component.type !== 'script' && component.type !== 'rules' && !isShape(component.type)) buildComponent(component, store, src);
        }
        for (const component of node.components) {
            if (isShape(component.type)) buildComponent(component, store, src);
        }
        for (const component of node.components) {
            if (component.type === 'script') buildComponent(component, store, src);
        }
        // Rules after the behaviours, whose words they use.
        for (const component of node.components) {
            if (component.type === 'rules') buildComponent(component, store, src);
        }
    } finally {
        keepUnclaimedData(box);
    }
    const list = node.components.find((component) => component.type === 'list');
    const options = list === undefined ? null : parseUiList(list as unknown as Record<string, unknown>);
    const template = options === null ? undefined : listTemplateOf(node, options);
    const runs = store.get('world').buildScripts !== 'attach';
    for (const child of node.children) {
        // What a list's rows are made of is none of them: shown only where nothing runs.
        if (child === template && runs) continue;
        spawnBox(store, box, child.name, () => buildBox(child, store, src), []);
    }
    if (options === null) return;
    if (template === undefined) {
        console.warn(`[NacatamalOn] scene '${src}': the list on '${node.name}' has no box in it to make its rows of, so it shows nothing. Put one in it.`);
    }
    attachUiList(store, box, options, template?.name ?? 'Row', () => {
        if (template === undefined) return;
        if (building === 0) {
            buildCopy(template, {}, store, src);
            return;
        }
        // With the document it is in: a mask of it may keep to a shape that comes later in it, so
        // its masks are found with the document's.
        const node = withNewIds(template);
        ownPictures(node, store);
        makePictures(node, store);
        buildBox(node, store, src);
    }, list!.id, runs ? template ?? null : null);
    syncUiList(box);
};

/** The box a list's rows are made of: the first in it, other than the one shown while it is empty. */
const listTemplateOf = (node: TBoxNode, options: TUiListOptions): TBoxNode | undefined =>
    node.children.find((child) => options.empty === undefined || child.name !== options.empty);

/** Builds another of a node on the active box, with ids of its own, its pictures and masks its own too. */
const buildCopy = (from: TBoxNode, place: { x?: number; y?: number; z?: number }, store: TRuntimeStore, src: string): void => {
    const node = withNewIds(from);
    placeNode(node, place);
    ownPictures(node, store);
    makePictures(node, store);
    const masks = shapesToFind.length;
    try {
        building++;
        try {
            buildBox(node, store, src);
        } finally {
            building--;
        }
        findShapes(masks);
    } finally {
        shapesToFind.length = Math.min(shapesToFind.length, masks);
    }
};

/**
 * Shows rows on the list of a scene only shown (an editor's), so a list is seen as the game shows it:
 * one per item, made of `template` (its box's first child as it is now in the document), after it.
 * They are none of the document's. Called again, those before go; with no items, that is all.
 *
 * @internal
 */
export const previewListRows = (box: TBox, template: TBoxNode, after: TBox, items: readonly unknown[]): TBox[] => {
    const store = gameOfBox(box);
    if (store === undefined) return [];
    const was = store.get('world').buildScripts;
    store.setState('world', { buildScripts: 'attach' });
    try {
        return previewUiList(store, box, after, items, () => buildCopy(template, {}, store, 'preview'));
    } finally {
        store.setState('world', { buildScripts: was });
    }
};

/**
 * What `sceneFromDoc` can be told besides the document.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSceneFromDocOptions = {
    /**
     * Whether the objects' behaviours **run**, or are only recorded as attached.
     *
     * `'run'` is the default and is what a game is. `'attach'` is for showing a scene rather than
     * playing it: each object still carries its behaviours and still saves them, and none of them
     * is called, so nothing walks away from where it was put. A behaviour that asked to be seen
     * while building runs in both.
     */
    scripts?: 'run' | 'attach';
};

/**
 * The file each scene function `sceneFromDoc` made was read from, as it was given.
 */
const sources = new WeakMap<object, string>();

/** `body`, remembered as read from `src`. */
const madeFrom = <T extends object>(src: string, body: T): T => {
    sources.set(body, src);
    return body;
};

/**
 * Where the scene function `body` was read from, when `sceneFromDoc` made it: what `useLoadScene`
 * reads to know a scene the game already has is the file it was asked for, added by the game's own
 * start or by an earlier load.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const sourceOfScene = (body: object): string | undefined => sources.get(body);

/**
 * Turns a scene document into an ordinary scene function.
 *
 * **That is the whole design, and it is what keeps this to one code path.** A scene from a file is
 * handed to `createGame` like any other, and from then on `change`, a transition, a pause and a
 * destroy all work on it without knowing where it came from. The body it
 * returns calls the same `createSprite`, `createText` and `createMesh` a person would have written,
 * so **the format cannot express anything the engine's own API cannot build**. A second path that
 * assembled records by hand would be a second path free to drift from the first.
 *
 * Nothing is thrown. A missing asset costs you that asset and not the scene, because a level that
 * refused to open over one broken path is a level nobody can fix.
 *
 * @example
 * ```ts
 * const response = await fetch('/scenes/level1.scene');
 * const doc = parseSceneDoc(await response.json(), '/scenes/level1.scene');
 *
 * createGame('#app', { width: 320, height: 240 })({ Level1: sceneFromDoc(doc) });
 * ```
 *
 * It takes props as a scene written by hand does, `change('Level1', { props: { level: 3 } })`: they are laid
 * over the settings of the behaviours on the scene's own top box, this time it is opened, as a pack's
 * are on the thing it places. The document stays as it is, and a restart gives them again.
 *
 * @param doc The document, as `parseSceneDoc` gave it back.
 * @param src Where it came from, named in any warning it causes later.
 * @param options How its behaviours are treated: see {@link TSceneFromDocOptions}.
 * @returns A scene function, to give to `createGame` or to change to by name.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const sceneFromDoc = (doc: TSceneDoc, src = doc.name, options: TSceneFromDocOptions = {}): ((props?: object) => TScene) => madeFrom(src, (props: object = {}) => {
    const store = getActiveGame();
    if (store === null) {
        throw new Error('[NacatamalOn] sceneFromDoc: the body it returns is a scene body, and only the engine may run it.');
    }

    // Put back in a `finally` and never handed out, so it cannot be left turned on: the two ends
    // are both here, and building a scene is one unbroken run with nothing awaited in the middle.
    const before = store.get('world').buildScripts;
    store.setState('world', { buildScripts: options.scripts ?? 'run' });
    // A scene shown and not played (a tool laying it out) says so for as long as it runs: the game's
    // systems wait while every scene is one of these. Only when this document IS the scene: one built
    // inside a scene being played (a preview in a menu) leaves that scene played.
    const active = getActiveBox();
    if (options.scripts === 'attach' && active !== null && active.parent === null) markShownOnly(active);
    const masks = shapesToFind.length;
    try {
        // Everything the scene needs fetched, before anything that will want it exists.
        loadAssets(doc.assets, src);
        // Built in a scene being played, there may be another of it there: its pictures are its own.
        let root = openedWith(doc.root, props);
        if (active !== null && active.parent !== null && drawsPictures(root)) {
            root = structuredClone(root);
            ownPictures(root, store);
        }
        makePictures(root, store);
        building++;
        try {
            buildBox(root, store, src);
        } finally {
            building--;
        }
        findShapes(masks);
    } finally {
        // A build that threw leaves its masks unfound, not waiting for the next build to find them.
        shapesToFind.length = Math.min(shapesToFind.length, masks);
        store.setState('world', { buildScripts: before });
    }

    return createScene();
});

/** The top box of a document with what its scene is opened with laid over its behaviours' settings. */
const openedWith = (root: TBoxNode, props: object): TBoxNode => {
    const given: TScriptProps = {};
    for (const [key, value] of Object.entries(props)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') given[key] = value;
    }
    if (Object.keys(given).length === 0) return root;
    return {
        ...root,
        components: root.components.map((component) => (component.type === 'script' ? { ...component, props: { ...component.props, ...given } } : component)),
    };
};

/** Whether a node, or anything under it, draws a picture of its own. */
const drawsPictures = (node: TBoxNode): boolean =>
    node.components.some((component) => component.type === 'sprite-texture') || node.children.some(drawsPictures);

/** A node put somewhere other than its document says, on the axes given. */
const placeNode = (node: TBoxNode, place: { x?: number; y?: number; z?: number }): void => {
    if (place.x === undefined && place.y === undefined && place.z === undefined) return;
    node.transform = {
        x: 0, y: 0, z: 0, rotation: 0, rotationX: 0, rotationY: 0, scaleX: 1, scaleY: 1, scaleZ: 1,
        ...node.transform,
        ...(place.x !== undefined ? { x: place.x } : {}),
        ...(place.y !== undefined ? { y: place.y } : {}),
        ...(place.z !== undefined ? { z: place.z } : {}),
    };
};

/**
 * A node and everything under it, with ids of their own: a copy must not answer to the ids of the
 * box it was copied from, or a tool remembering one would find two.
 */
const withNewIds = (node: TBoxNode): TBoxNode => {
    const copy = structuredClone(node);
    const renewed = new Map<string, string>();
    const renew = (box: TBoxNode): void => {
        const id = nanoId();
        renewed.set(box.id, id);
        box.id = id;
        box.children.forEach(renew);
    };
    renew(copy);
    // A mask keeping to a shape inside the copy keeps to the copy's shape, not the first one's; a
    // behaviour's setting and a rule naming a piece of it, the copy's piece.
    relinkIds(copy, renewed);
    return copy;
};

/**
 * Builds the object a document describes, while the game runs: one saved to be used again (a `.box`
 * file, whose document holds the one object) made again and again, a coin a level drops, an enemy a
 * door lets out. Give it to `useSpawn`, which says where it goes and builds it at the moment it is
 * called.
 *
 * Built exactly as a scene builds what is in it: its pictures and sounds loaded, its components and
 * its children made, and its behaviours running. Each copy gets ids of its own, and `place` puts it
 * somewhere other than where the document says.
 *
 * @example
 * ```ts
 * registerScript('coin-shower', () => {
 *     const spawn = useSpawn(objectFromDoc, { parent: 'scene' });
 *     const timer = useTimer();
 *     void fetch('boxes/Coin.box').then(async (response) => {
 *         const coin = parseSceneDoc(await response.json(), 'boxes/Coin.box');
 *         timer.every(1, () => spawn(coin, { x: Math.random() * 320, y: 0 }));
 *     });
 * });
 * ```
 *
 * @param doc The document, as `parseSceneDoc` gave it back: of a `.box` file (its root holding the
 * one object), or any whose root is the object to make.
 * @param place Where it goes instead (`x`, `y`, `z`), each one left out staying as the document says.
 * @param src Where the document came from, named in any warning it causes.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const objectFromDoc = (doc: TSceneDoc, place: { x?: number; y?: number; z?: number } = {}, src = doc.name): void => {
    const store = getActiveGame();
    if (store === null || getActiveBox() === null) {
        throw new Error('[NacatamalOn] objectFromDoc: hand it to useSpawn, which builds what it describes: useSpawn(objectFromDoc)(doc).');
    }
    // A reusable box's document holds the box as the only thing in its root.
    const node = withNewIds(doc.root.children.length === 1 ? doc.root.children[0]! : doc.root);
    placeNode(node, place);
    loadAssets(doc.assets, src);
    ownPictures(node, store);
    makePictures(node, store);
    const masks = shapesToFind.length;
    try {
        building++;
        try {
            buildBox(node, store, src);
        } finally {
            building--;
        }
        findShapes(masks);
    } finally {
        shapesToFind.length = Math.min(shapesToFind.length, masks);
    }
};

/**
 * Makes a copy of an object of the scene while the game runs, as the document described it: the
 * same components, children and behaviours, with ids of its own, where `place` says (or where the
 * document put the first). Give it to `useSpawn`, as `objectFromDoc`: `useSpawn(copyObject)(enemy)`.
 * What the first has done since (moved, been hit) is not copied: the copy starts as it was written.
 *
 * Only an object a scene document built can be copied this way; one made in code is made again by
 * calling what made it.
 *
 * @example
 * ```ts
 * registerScript('door', (self) => {
 *     const spawn = useSpawn(copyObject, { parent: 'scene' });
 *     const enemy = findObject(self.parent!, 'Enemy');
 *     useTimer().every(3, () => { if (enemy !== null) spawn(enemy, { x: self.transform!.x }); });
 * });
 * ```
 *
 * @param object The object to copy.
 * @param place Where it goes instead (`x`, `y`, `z`), each one left out staying as the document says.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const copyObject = (object: TBox, place: { x?: number; y?: number; z?: number } = {}): void => {
    const from = builtFrom.get(object);
    if (from === undefined) {
        throw new Error(`[NacatamalOn] copyObject: '${object.name}' was not built from a scene document, so there is nothing to make another of. Call again what made it.`);
    }
    const store = getActiveGame();
    if (store === null || getActiveBox() === null) {
        throw new Error('[NacatamalOn] copyObject: hand it to useSpawn, which builds the copy: useSpawn(copyObject)(object).');
    }
    buildCopy(from.node, place, store, from.src);
};

export type { TBox };
