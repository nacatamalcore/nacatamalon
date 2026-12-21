import { gameOfBox } from '../../box/box_game';
import { buttonOf, focusScopeOf, isUiControlButton } from '../../ui/focus';
import { gameFontOf } from '../../gameobjects/text/text_wrap';
import { authoredWords } from '../../language/keyed_texts';
import { parseButtonOptions, parseFocusScopeOptions } from '../../ui/parse_button';
import { parseUiStyle } from '../../ui/parse_ui_style';
import { uiFollowToDoc, uiFollowOf } from '../../ui/follow/ui_follow';
import { parseUiBind, uiBindsOf } from '../../ui/bind/ui_bind';
import { parseUiList, uiListOf } from '../../ui/list/ui_list';
import { uiControlOf, uiSelectorIndex } from '../../ui/controls/controls';
import type { TSelectorOptions } from '../../ui/controls/types/t_controls';
import { parseProgressOptions, parseSelectorOptions, parseSliderOptions } from '../../ui/controls/parse_controls';
import { authoredNineSize, authoredRect, authoredSpriteSize, isUiClipMask } from '../../ui/layout_ui';
import { dataOwnerOf, machineOfRecord } from '../../hooks/state/use_data';
import { rulesOf } from '../../rules/use_rules';
import { pluginEntriesOf } from '../../loaders/plugin/asset_types';
import { assetEntriesIn } from './asset_entries';
import { isExtraSurface } from './extra_surfaces';
import { isLitAsPainted } from '../../materials/new_material';
import type { TMachineFile } from '../../loaders/machine/types/t_machine_file';
import { isDebugDrawable } from '../../debug/draw_debug';
import { SCENE_FORMAT, SCENE_VERSION } from './types/t_scene_doc';
import { builtinKeyOf, entryExtrasOf } from '../../post/install_post_chain';
import type { TPostEffect } from '../../post/types/t_post_effect';
import type { TPostChainEntry } from '../../post/types/t_post_chain';
import { isEffectFromCode } from '../../loaders/particles/file_from_effect';
import { isBuiltinFont } from '../../gameobjects/text/default_font';
import { UNSUPPORTED_COMPONENTS } from './parse_scene_doc';
import { DEFAULT_FONT_ATLAS_SIZE, isMadeTexture, isMipmapped } from '../../loaders';
import type { TFog } from '../../fog/types/t_fog';
import type { TTexture } from '../../loaders';
import type { TColor } from '../../color';
import { uniformsAsNumbers } from '../../materials/uniform_numbers';
import { hookWithoutNormalMap, NORMAL_MAP, NORMAL_STRENGTH } from '../../materials/new_material';
import type { TMaterialUvTransformRecord } from '../../materials/types/t_material';
import { statedUvOf } from './stated_uv';
import type { TStatedUv } from './stated_uv';
import { DEFAULT_CHANNEL } from '../../audio';
import { lookUniforms, REFLECTION_BLUR, REFLECTION_EDGE, REFLECTION_FRONT, REFLECTION_MAP, REFLECTION_METAL } from '../../shader_composer/surface/compose_surface';
import type { TAssetEntry } from './types/t_asset_entry';
import type { TMusicAttachment, TSongAttachment, TSoundAttachment } from '../../audio';
import type { TBox } from '../../box';
import type { TBoxNode, TSceneDoc } from './types/t_scene_doc';
import type { TCamera2d } from '../../camera';
import type { TCamera3d } from '../../camera/types/t_camera_3d';
import type { TDrawable } from '../../gameobjects/types';
import type { TLight } from '../../light';
import type { TMaterial, TMeshMaterial, TSpriteMaterial } from '../../materials';
import type { TComponentDoc, TMaterialDoc, TMeshMaterialDoc, TTilemapLayerOverride } from './types/t_component_doc';
import type { TMesh } from '../../gameobjects/mesh/types/t_mesh';
import type { TParticles } from '../../gameobjects/particles/types/t_particles';
import type { TParticles3d } from '../../gameobjects/particles/types/t_particles_3d';
import type { TSprite } from '../../gameobjects/sprite/types/t_sprite';
import type { TLoadedAtlas } from '../../loaders';
import type { TNineSlice } from '../../gameobjects/nine_slice/types/t_nine_slice';
import type { TShape, TShapes } from '../../gameobjects/shapes/types/t_shapes';
import { writeShape } from '../../gameobjects/shapes/shape_doc';
import { windowOf } from '../../gameobjects/nine_slice/expand_nine_slice';
import type { TText } from '../../gameobjects/text/types/t_text';
import type { TTilemapLayer } from '../../gameobjects/tilemap';
import type { TTransform2d } from '../../gameobjects/types/t_transform_2d';
import type { TTransform3d } from '../../gameobjects/types/t_transform_3d';
import type { TViewFilter } from '../../gameobjects/sprite_texture/types';
import type { TViewFilterDoc } from './types/t_component_doc';

/**
 * Everything the walk collects on its way down, so a document comes out of one pass.
 */
type TWriting = {
    /**
     * By type and key, so two sprites sharing a sheet name it once, and a picture and a sound that go
     * by the same key are both named.
     */
    assets: Map<string, TAssetEntry>;
};

const noteAsset = (writing: TWriting, entry: TAssetEntry): void => {
    writing.assets.set(`${entry.type === 'plugin' ? `plugin ${entry.kind}` : entry.type} ${entry.key}`, entry);
};

/** One nothing here was built from, kept as its document listed it: what was written already stays. */
const keepAsset = (writing: TWriting, entry: TAssetEntry): void => {
    for (const each of writing.assets.values()) {
        if (each.key === entry.key && each.type === entry.type && !(each.type === 'plugin' && entry.type === 'plugin' && each.kind !== entry.kind)) return;
    }
    noteAsset(writing, entry);
};

const isDefaultColor = (color: TColor, r: number, g: number, b: number, a: number): boolean =>
    color.r === r && color.g === g && color.b === b && color.a === a;

/**
 * Only writes the key when the value is not what it would have been anyway.
 */
const unless = <K extends string, V>(key: K, value: V, fallback: V): Partial<Record<K, V>> =>
    (value === undefined || value === fallback ? {} : { [key]: value } as Record<K, V>);

const writeTransform = (transform: TTransform3d | null): TTransform3d | null => {
    if (transform === null) {
        return null;
    }
    // Field by field rather than spread, so `worldTransform` and anything else the frame leaves on a
    // record never reaches the file. What is derived is worked out again, never written down.
    return {
        x: transform.x,
        y: transform.y,
        z: transform.z,
        rotation: transform.rotation,
        rotationX: transform.rotationX,
        rotationY: transform.rotationY,
        scaleX: transform.scaleX,
        scaleY: transform.scaleY,
        scaleZ: transform.scaleZ,
        ...(transform.pivot !== undefined && transform.pivot !== null
            ? { pivot: { x: transform.pivot.x, y: transform.pivot.y, z: transform.pivot.z } }
            : {}),
    };
};

/**
 * Nothing to say about where something is: the same answer as never having been placed.
 */
const isOrigin = (place: { x: number; y: number; rotation: number; scaleX: number; scaleY: number }): boolean =>
    place.x === 0 && place.y === 0 && place.rotation === 0 && place.scaleX === 1 && place.scaleY === 1;

/**
 * Where a drawable sits **on its box**, and nothing when that is the box's own corner.
 *
 * A box places the whole object and a drawable places itself within it. Both are real: one box can
 * carry a picture and the shadow under it, each at its own offset, and `createSprite({ transform })`
 * is how almost every scene in this engine is written. So the format has to be able to say both, or
 * a room written down from a running game comes back with everything piled at the origin and
 * nothing whatsoever having failed.
 *
 * Field by field rather than spread, so `worldTransform` and anything else the frame leaves on the
 * record never reaches the file. Left out at the origin, by the rule the whole format keeps: an
 * absent field is its default.
 */
const writeFlatPlace = (place: TTransform2d): TTransform2d | undefined => (isOrigin(place) ? undefined : {
    x: place.x,
    y: place.y,
    rotation: place.rotation,
    scaleX: place.scaleX,
    scaleY: place.scaleY,
});

/**
 * The same for something placed in three dimensions, which today is a model.
 */
const writeDeepPlace = (place: TTransform3d): TTransform3d | undefined => (
    isOrigin(place) && place.z === 0 && place.rotationX === 0 && place.rotationY === 0 && place.scaleZ === 1 && (place.pivot ?? null) === null
        ? undefined
        : writeTransform(place) ?? undefined
);

const point = (value: { x: number; y: number } | undefined): { x: number; y: number } | undefined =>
    (value === undefined ? undefined : { x: value.x, y: value.y });

/**
 * A material as a file name where there is one, and as its own text where there is not.
 *
 * The file wins, and when it does the four hooks come out empty: a copy of a shader's source living
 * in a scene is a copy that goes stale the moment somebody edits the file. The text is only written
 * for a material built in code with its shader typed at the call site, which has no file to name and
 * would otherwise be lost entirely.
 */
const writeMaterial = (material: TMaterial, writing: TWriting): TMaterialDoc => {
    const file = material.effect;
    if (file !== null) {
        noteAsset(writing, { type: 'shader', key: file.key, src: file.src });
    }
    return {
        name: material.name,
        effect: file === null ? null : file.key,
        fragment: file === null ? material.fragment : null,
        fragmentGlsl: file === null ? material.fragmentGlsl : null,
        vertex: file === null ? material.vertex : null,
        vertexGlsl: file === null ? material.vertexGlsl : null,
        uniforms: material.uniforms === null || Object.keys(material.uniforms).length === 0 ? null : uniformsAsNumbers(material.uniforms, material.uniformSig),
        // A model's are written with its surface, further down its own document.
        ...(material.shader === 'sprite2d' ? writeMaps(material.maps, writing) : {}),
    };
};

/**
 * Lists an image the scene shows among what it has to load, unless the game made it: a picture drawn
 * into by a component (written by its own object) or one painted in code (which the game makes again
 * before loading the document). Neither has a file to fetch. Listed, the scene would try to load it
 * from nowhere when opened, and take its name before the picture is made.
 *
 * One loaded with mipmaps says so: the manifest is loaded before anything else, so a script asking
 * for it with mipmaps would otherwise be handed the one the scene loaded without.
 */
const listTexture = (texture: TTexture, writing: TWriting): void => {
    if (!isMadeTexture(texture)) {
        noteAsset(writing, { type: 'texture', key: texture.key, src: texture.src, ...(isMipmapped(texture) ? { mipmaps: true as const } : {}) });
    }
};

/**
 * A picture laid moved, as a document writes it: only the parts that move it, as they are now. Written
 * even with none of them, as `{}`: a material made to be moved by a script (a river that starts
 * still) has to be one again when the scene is opened.
 */
const writtenUvTransform = (moved: TMaterialUvTransformRecord | null, whole: boolean, said?: TStatedUv): { uvTransform?: NonNullable<TMeshMaterialDoc['uvTransform']> } => {
    if (moved === null) {
        return {};
    }
    // A piece of a model file lays what the scene leaves out as its file does: every part written,
    // so a repeat of 1 the game set over the file's 2 stays 1 when the scene is opened. Only once
    // its file has landed: before, it holds the defaults the document's own were filled in with,
    // and written whole they would be taken over the file's; then only what moves it, as a plain
    // mesh's, way by way, so a repeat across said by the scene leaves the file's repeat down to it.
    if (whole) {
        return { uvTransform: { scale: { ...moved.scale }, rotation: moved.rotation, offset: { ...moved.offset } } };
    }
    // A way is written when it moves the picture, or when the scene's document said it (a piece still
    // waiting for its file: a turn of 0 said over the file's turn is a word, not a default).
    const ways = (point: { x: number; y: number }, still: number, stated: { x?: number; y?: number } | undefined): { x?: number; y?: number } | null => {
        const written = {
            ...(point.x !== still || stated?.x !== undefined ? { x: point.x } : {}),
            ...(point.y !== still || stated?.y !== undefined ? { y: point.y } : {}),
        };
        return Object.keys(written).length === 0 ? null : written;
    };
    const scale = ways(moved.scale, 1, said?.scale);
    const offset = ways(moved.offset, 0, said?.offset);
    const parts = {
        ...(scale !== null ? { scale } : {}),
        ...(moved.rotation !== 0 || said?.rotation !== undefined ? { rotation: moved.rotation } : {}),
        ...(offset !== null ? { offset } : {}),
    };
    return { uvTransform: parts };
};

/**
 * What a picture does past its edge, written only when it does not repeat, which is the default
 * however it is spelled.
 */
const writtenWrap = (wrap: TMeshMaterial['wrap']): Pick<TMeshMaterialDoc, 'wrap'> =>
    (wrap === undefined || wrap === 'repeat' || (typeof wrap === 'object' && wrap.u === 'repeat' && wrap.v === 'repeat')
        ? {}
        : { wrap: typeof wrap === 'string' ? wrap : { u: wrap.u, v: wrap.v } });

/**
 * A material's extra maps, each by the key of its picture, with the pictures listed among what the
 * scene loads (except those the game paints itself, which have no file).
 */
const writeMaps = (maps: TMeshMaterial['maps'], writing: TWriting): Pick<TMaterialDoc, 'maps'> => {
    if (maps === undefined || Object.keys(maps).length === 0) {
        return {};
    }
    const written: NonNullable<TMaterialDoc['maps']> = {};
    for (const [name, map] of Object.entries(maps)) {
        listTexture(map.texture, writing);
        written[name] = {
            texture: map.texture.key,
            ...writtenWrap(map.wrap),
            ...(map.smooth !== undefined ? { smooth: map.smooth } : {}),
        };
    }
    return { maps: written };
};

/**
 * The maps with one left out, or none at all when that was the only one.
 */
const withoutMap = (maps: TMeshMaterial['maps'], name: string | null): TMeshMaterial['maps'] => {
    if (maps === undefined || name === null || !(name in maps)) {
        return maps;
    }
    const { [name]: _left, ...rest } = maps;
    return rest;
};

/**
 * A model's surface, as the document keeps it.
 *
 * `fromFile` is a piece of a model file. **Its picture is not written**: the file brings it back
 * when the scene opens, and only a shader of its own is taken from the document (see
 * `buildModelMesh`). Written, it would name a picture kept inside the file (`car.glb#image:0`) as if
 * it were one of its own, and opening the scene would fetch that name, fail, and leave the error
 * where the file's picture would be looked for, drawing the piece without it.
 */
const writeMeshMaterial = (material: TMeshMaterial, writing: TWriting, fromFile: boolean, whole = false): TMeshMaterialDoc => {
    const texture = fromFile ? null : material.texture;
    if (texture !== null) {
        listTexture(texture, writing);
    }
    const glow = fromFile ? null : material.emissiveTexture ?? null;
    if (glow !== null) {
        listTexture(glow, writing);
    }
    const occlusion = fromFile ? null : material.occlusion ?? null;
    if (occlusion !== null) {
        listTexture(occlusion.texture, writing);
    }
    // A material made by looks writes the looks and not the colour hook they made: the recipe is
    // the truth, and the shader is made again from it, by whatever version opens the scene.
    // The picture its map holds now, which a game may have swapped while it ran; the recipe's when the
    // map is gone. Its numbers are read the same way further down, from the uniforms.
    // A mirror's (`useMirror`) or a captured surroundings' (`useEnvironment`) is a picture drawn by
    // code, which no file holds: it is left out, with what it made, and the surface saved without it.
    const reflects = material.reflection !== undefined;
    const reflection = material.reflection === undefined || (material.reflection.read ?? 'round') !== 'round'
        ? null
        : { ...material.reflection, texture: material.maps?.[REFLECTION_MAP]?.texture ?? material.reflection.texture };
    if (reflection !== null) {
        listTexture(reflection.texture, writing);
    }
    // A normal map is written as the map and its strength. The line it adds to the hook is not written,
    // and a hook that is only the engine's own ending, made for it, not at all.
    const bump = material.normalMap ?? null;
    if (bump !== null) {
        listTexture(material.maps?.[NORMAL_MAP]?.texture ?? bump.texture, writing);
    }
    // A picture laid moved the same: written as its transform, and a hook that is only the engine's
    // own ending, made for it, not at all.
    const moved = material.uvTransform ?? null;
    const special = bump !== null || moved !== null;
    const ownHook = special ? hookWithoutNormalMap(material.fragment) : null;
    const ownHookGlsl = special ? hookWithoutNormalMap(material.fragmentGlsl) : null;
    const looked = material.lighting !== undefined || material.steps !== undefined || reflects || ownHook?.plain === true;
    const written = !special
        ? writeMaterial(material, writing)
        : { ...writeMaterial(material, writing), fragment: ownHook!.code, fragmentGlsl: ownHookGlsl!.code };
    // Unlit because the model file paints its light is the file's word, said again when it lands.
    const lighting = material.lighting === undefined || (fromFile && isLitAsPainted(material))
        ? undefined
        : { ...material.lighting } as Record<string, unknown>;
    const steps = material.steps?.map((step) => ({ ...step }) as Record<string, unknown>);
    let uniforms = written.uniforms;
    if (looked && uniforms !== null) {
        // A look's uniforms are written in the look, as they are turned now, and not again among the
        // uniforms: one place for each number, so whoever edits the document edits the look.
        const rest = { ...uniforms };
        for (const named of lookUniforms(material.lighting, material.steps)) {
            if (rest[named.uniform] === undefined) {
                continue;
            }
            const value = rest[named.uniform];
            const holder = named.slot === 'lighting' ? lighting : steps?.[named.slot];
            if (holder !== undefined) {
                holder[named.field] = Array.isArray(value) ? [...value] : value;
            }
            delete rest[named.uniform];
        }
        uniforms = Object.keys(rest).length === 0 ? null : rest;
    }
    // The reflection's two numbers the same way: written in it, as they are turned now.
    let front = reflection?.front ?? 0.04;
    let edge = reflection?.edge ?? 1;
    let metal = reflection?.metal ?? 0;
    if (reflects && uniforms !== null) {
        const rest = { ...uniforms };
        if (typeof rest[REFLECTION_FRONT] === 'number') front = rest[REFLECTION_FRONT];
        if (typeof rest[REFLECTION_EDGE] === 'number') edge = rest[REFLECTION_EDGE];
        if (typeof rest[REFLECTION_METAL] === 'number') metal = rest[REFLECTION_METAL];
        delete rest[REFLECTION_FRONT];
        delete rest[REFLECTION_EDGE];
        delete rest[REFLECTION_METAL];
        delete rest[REFLECTION_BLUR];
        uniforms = Object.keys(rest).length === 0 ? null : rest;
    }
    // Its strength the same way, as it is turned now.
    let strength = bump?.strength ?? 1;
    if (bump !== null && uniforms !== null) {
        const rest = { ...uniforms };
        if (typeof rest[NORMAL_STRENGTH] === 'number') strength = rest[NORMAL_STRENGTH];
        delete rest[NORMAL_STRENGTH];
        uniforms = Object.keys(rest).length === 0 ? null : rest;
    }
    return {
        ...written,
        uniforms,
        ...(looked ? { fragment: null, fragmentGlsl: null } : {}),
        texture: texture === null ? null : texture.key,
        tint: { ...material.tint },
        emissive: { ...material.emissive },
        ...(glow !== null ? { emissiveTexture: glow.key } : {}),
        // Only what differs from all of it, laid out by the first coordinate.
        ...(occlusion !== null
            ? {
                occlusion: {
                    texture: occlusion.texture.key,
                    ...(occlusion.strength !== undefined && occlusion.strength !== 1 ? { strength: occlusion.strength } : {}),
                    ...(occlusion.uv === 'uv2' ? { uv: 'uv2' as const } : {}),
                    // Written whenever it says one, repeating included: left out, it is the colour
                    // picture's, which may be something else.
                    ...(occlusion.wrap !== undefined
                        ? { wrap: typeof occlusion.wrap === 'string' ? occlusion.wrap : { u: occlusion.wrap.u, v: occlusion.wrap.v } }
                        : {}),
                },
            }
            : {}),
        specular: { ...material.specular },
        shininess: material.shininess,
        alpha: material.alpha,
        ...unless('smooth', material.smooth, undefined),
        // Repeating is the default, however it is spelled, so it is never written down.
        ...writtenWrap(material.wrap),
        // Its picture is written in the reflection, so not again among the maps.
        ...writeMaps(withoutMap(withoutMap(material.maps, reflects ? REFLECTION_MAP : null), bump !== null ? NORMAL_MAP : null), writing),
        // Each written when said, a `false` included: that is a material saying no to its scene's style.
        // A grid of no rows, as a script may set it, is that same no.
        ...(typeof material.vertexSnap === 'boolean' || (typeof material.vertexSnap === 'number' && material.vertexSnap > 0)
            ? { vertexSnap: material.vertexSnap }
            : typeof material.vertexSnap === 'number' ? { vertexSnap: false } : {}),
        ...(typeof material.affine === 'boolean' ? { affine: material.affine } : {}),
        ...(typeof material.perPixel === 'boolean' ? { perPixel: material.perPixel } : {}),
        ...(reflection !== null
            ? {
                reflection: {
                    texture: reflection.texture.key,
                    ...(front !== 0.04 ? { front } : {}),
                    ...(edge !== 1 ? { edge } : {}),
                    ...(metal !== 0 ? { metal } : {}),
                },
            }
            : {}),
        ...(bump !== null
            ? {
                normalMap: {
                    texture: (material.maps?.[NORMAL_MAP]?.texture ?? bump.texture).key,
                    ...(strength !== 1 ? { strength } : {}),
                },
            }
            : {}),
        ...(material.cull === 'back' || material.cull === 'front' || material.cull === 'none' ? { cull: material.cull } : {}),
        ...(material.alphaCutoff !== undefined ? { alphaCutoff: material.alphaCutoff } : {}),
        ...writtenUvTransform(moved, whole, fromFile && !whole ? statedUvOf(material) : undefined),
        ...(material.transparent !== undefined ? { transparent: material.transparent } : {}),
        ...(material.blend === 'additive' ? { blend: 'additive' as const } : {}),
        ...(lighting !== undefined ? { lighting: lighting as TMeshMaterialDoc['lighting'] } : {}),
        ...(steps !== undefined ? { steps: steps as TMeshMaterialDoc['steps'] } : {}),
    };
};

/**
 * One of a filter's effects as a document writes it, the way a project's chain does: the engine's by
 * its key, a file's by its path, each with its uniforms as they are now. `null` for one written in code,
 * which has nothing to be written as.
 */
const entryOfEffect = (effect: TPostEffect): TPostChainEntry | null => {
    const extras = entryExtrasOf(effect);
    const key = builtinKeyOf(effect);
    const src = effect.effect?.src ?? '';
    if (key === null && src === '') {
        return null;
    }
    // In the card's own form, whatever form the game gave them in: a file keeps numbers.
    const uniforms = uniformsAsNumbers(effect.uniforms, effect.uniformSig);
    const palette = effect.palette?.src ?? '';
    const lut = effect.lut?.src ?? '';
    return {
        ...(key !== null ? { builtin: key } : { effect: src }),
        ...(Object.keys(uniforms).length > 0 ? { uniforms } : {}),
        ...(palette !== '' ? { palette } : lut !== '' ? { lut } : {}),
        ...(effect.enabled ? {} : { enabled: false }),
        ...(extras.name !== undefined ? { name: extras.name } : {}),
        ...(key !== null && extras.options !== undefined ? { options: { ...extras.options } } : {}),
    };
};

const writeSprite = (sprite: TSprite, writing: TWriting): TComponentDoc => {
    const atlas = sprite.atlas;
    // A sheet read from a file is written as that file, with the frame and the run: the window into
    // the image follows from them, and writing it as a plain picture would lose the run and every
    // other frame. A sheet made in code has no file to name, so it is written as its picture.
    const file = atlas !== undefined && 'type' in atlas && atlas.type === 'atlas' ? atlas as TLoadedAtlas : undefined;
    if (file !== undefined) {
        noteAsset(writing, { type: 'atlas', key: file.key, src: file.src });
    } else {
        if (sprite.texture !== null) {
            listTexture(sprite.texture, writing);
        }
        if (atlas !== undefined) {
            noteAsset(writing, { type: 'texture', key: atlas.texture.key, src: atlas.texture.src });
        }
    }
    const place = writeFlatPlace(sprite.transform);
    return {
        type: 'sprite',
        id: sprite.id,
        ...(place !== undefined ? { transform: place } : {}),
        ...(file !== undefined
            ? {
                texture: null,
                atlas: file.key,
                ...(sprite.frame !== undefined ? { frame: sprite.frame } : {}),
                ...(sprite.animation !== undefined ? { animation: { ...sprite.animation } } : {}),
            }
            : { texture: sprite.texture === null ? null : sprite.texture.key }),
        // As its author gave it: not the size a box that fits it wrote.
        ...unless('width', authoredSpriteSize(sprite).width, undefined),
        ...unless('height', authoredSpriteSize(sprite).height, undefined),
        tint: { ...sprite.tint },
        ...(point(sprite.anchor) !== undefined ? { anchor: point(sprite.anchor) } : {}),
        ...(point(sprite.pivot) !== undefined ? { pivot: point(sprite.pivot) } : {}),
        ...(file === undefined && point(sprite.uvOffset) !== undefined ? { uvOffset: point(sprite.uvOffset) } : {}),
        ...(file === undefined && point(sprite.uvScale) !== undefined ? { uvScale: point(sprite.uvScale) } : {}),
        ...unless('flipX', sprite.flipX, false),
        ...unless('flipY', sprite.flipY, false),
        ...unless('smooth', sprite.smooth, undefined),
        ...(sprite.blend === 'additive' ? { blend: 'additive' as const } : {}),
        ...(sprite.tile === true ? { tile: true } : {}),
        ...(sprite.tile === true && sprite.tileOffset !== undefined && (sprite.tileOffset.x !== 0 || sprite.tileOffset.y !== 0)
            ? { tileOffset: point(sprite.tileOffset) }
            : {}),
        ...(sprite.parallax !== undefined && (sprite.parallax.x !== 1 || sprite.parallax.y !== 1) ? { parallax: point(sprite.parallax) } : {}),
        ...unless('visible', sprite.visible, true),
        ...unless('zIndex', sprite.zIndex, undefined),
        ...(sprite.material !== undefined ? { material: writeMaterial(sprite.material as TSpriteMaterial, writing) } : {}),
        ...(sprite.uniforms !== undefined ? { uniforms: uniformsAsNumbers(sprite.uniforms, sprite.material?.uniformSig ?? null) } : {}),
    };
};

const writeNineSlice = (panel: TNineSlice, writing: TWriting): TComponentDoc => {
    // Named as a sprite's picture is: a sheet read from a file by that file and its frame, anything
    // else by its picture.
    const atlas = panel.atlas;
    const file = atlas !== undefined && 'type' in atlas && atlas.type === 'atlas' ? atlas as TLoadedAtlas : undefined;
    if (file !== undefined) {
        noteAsset(writing, { type: 'atlas', key: file.key, src: file.src });
    } else {
        listTexture(panel.texture, writing);
    }
    const place = writeFlatPlace(panel.transform);
    const mode = panel.mode;
    // A sheet made in code has no file to name, so it is written as its picture and the window into
    // it, as a sprite's is; a window given by hand the same.
    const window = file === undefined && (atlas !== undefined || panel.uvOffset !== undefined || panel.uvScale !== undefined)
        ? windowOf(panel)
        : undefined;
    return {
        type: 'nine-slice',
        id: panel.id,
        ...(place !== undefined ? { transform: place } : {}),
        ...(file !== undefined
            ? { texture: null, atlas: file.key, ...(panel.frame !== undefined ? { frame: panel.frame } : {}) }
            : { texture: panel.texture.key }),
        ...(window !== undefined && (window.uvOffset.x !== 0 || window.uvOffset.y !== 0) ? { uvOffset: point(window.uvOffset) } : {}),
        ...(window !== undefined && (window.uvScale.x !== 1 || window.uvScale.y !== 1) ? { uvScale: point(window.uvScale) } : {}),
        // The size its author gave it, not the one a UI's layout stretched it to for this screen.
        width: authoredNineSize(panel).width,
        height: authoredNineSize(panel).height,
        slice: { ...panel.slice },
        ...(typeof mode === 'object' ? { mode: { ...mode } } : mode !== 'stretch' ? { mode } : {}),
        tint: { ...panel.tint },
        ...(point(panel.anchor) !== undefined ? { anchor: point(panel.anchor) } : {}),
        ...(point(panel.pivot) !== undefined ? { pivot: point(panel.pivot) } : {}),
        ...unless('smooth', panel.smooth, undefined),
        ...(panel.blend === 'additive' ? { blend: 'additive' as const } : {}),
        ...(panel.parallax !== undefined && (panel.parallax.x !== 1 || panel.parallax.y !== 1) ? { parallax: point(panel.parallax) } : {}),
        ...unless('visible', panel.visible, true),
        ...unless('zIndex', panel.zIndex, undefined),
        ...(panel.material !== undefined ? { material: writeMaterial(panel.material as TSpriteMaterial, writing) } : {}),
        ...(panel.uniforms !== undefined ? { uniforms: uniformsAsNumbers(panel.uniforms, panel.material?.uniformSig ?? null) } : {}),
    };
};

const writeShapes = (shapes: TShapes): TComponentDoc => {
    const place = writeFlatPlace(shapes.transform);
    return {
        type: 'shapes',
        id: shapes.id,
        ...(place !== undefined ? { transform: place } : {}),
        // A rectangle as its author drew it, not as a UI's layout stretched it for this screen.
        shapes: (Array.isArray(shapes.shapes) ? shapes.shapes : [])
            .map((shape) => (shape.type === 'rect' ? { ...shape, ...authoredRect(shape) } : shape))
            .map(writeShape)
            .filter((shape): shape is TShape => shape !== null),
        tint: { ...shapes.tint },
        ...(shapes.parallax !== undefined && (shapes.parallax.x !== 1 || shapes.parallax.y !== 1) ? { parallax: point(shapes.parallax) } : {}),
        ...unless('visible', shapes.visible, true),
        ...unless('zIndex', shapes.zIndex, undefined),
    };
};

/** A font listed among the scene's assets: not one of the engine's own, which every game has. */
const noteFont = (font: TText['font'], writing: TWriting): void => {
    if (font.type === 'font') {
        noteAsset(writing, { type: 'font', key: font.key, src: font.src, ...(font.size !== DEFAULT_FONT_ATLAS_SIZE ? { size: font.size } : {}) });
    } else if (!isBuiltinFont(font.key)) {
        noteAsset(writing, { type: 'bitmap-font', key: font.key, json: font.src, atlas: font.texture.src });
    }
};

const writeText = (text: TText, writing: TWriting): TComponentDoc => {
    // One entry and not two: a font is its metrics **and** its sheet, so its sheet is not also
    // registered as a texture of its own. Whoever loads the font loads both.
    // The engine's own fonts are not files: every game has them, so the scene names one and lists nothing.
    // The one a UI gives it is listed too: it names it by key, and a game built from the scene needs it.
    noteFont(text.font, writing);
    noteFont(gameFontOf(text), writing);
    if (text.icons !== undefined) noteAsset(writing, { type: 'atlas', key: text.icons.key, src: text.icons.src });
    const place = writeFlatPlace(text.transform);
    return {
        type: 'text',
        id: text.id,
        ...(place !== undefined ? { transform: place } : {}),
        text: authoredWords(text),
        font: text.font.key,
        style: { ...text.style },
        tint: { ...text.tint },
        ...(point(text.anchor) !== undefined ? { anchor: point(text.anchor) } : {}),
        ...(point(text.pivot) !== undefined ? { pivot: point(text.pivot) } : {}),
        ...unless('smooth', text.smooth, undefined),
        ...(text.blend === 'additive' ? { blend: 'additive' as const } : {}),
        ...(text.parallax !== undefined && (text.parallax.x !== 1 || text.parallax.y !== 1) ? { parallax: point(text.parallax) } : {}),
        ...unless('visible', text.visible, true),
        ...unless('zIndex', text.zIndex, undefined),
        ...(typeof text.reveal === 'number' && Number.isFinite(text.reveal) ? { reveal: text.reveal } : {}),
        ...(typeof text.revealLetters === 'number' && Number.isFinite(text.revealLetters) ? { revealLetters: text.revealLetters } : {}),
        ...(text.rich === true ? { rich: true } : {}),
        ...(text.icons !== undefined ? { icons: text.icons.key } : {}),
        ...(text.textKey !== undefined && text.textKey !== '' ? { textKey: text.textKey } : {}),
        ...(text.textKey !== undefined && text.textValues !== undefined && Object.keys(text.textValues).length > 0 ? { textValues: { ...text.textValues } } : {}),
        ...(text.material !== undefined ? { material: writeMaterial(text.material as TSpriteMaterial, writing) } : {}),
        ...(text.uniforms !== undefined ? { uniforms: uniformsAsNumbers(text.uniforms, text.material?.uniformSig ?? null) } : {}),
    };
};

const writeMesh = (mesh: TMesh, writing: TWriting): TComponentDoc | null => {
    const geometry = mesh.geometry;
    if (geometry === null) {
        return null;
    }
    // Another piece of a whole model, drawn for the one mesh that names the file: that one is written.
    if (isExtraSurface(mesh)) {
        return null;
    }
    // Drawn as many (`createMeshInstances`): where each one is was said by the game's code, which
    // says it again when the scene is opened. Written as one model it would come back as one.
    if (mesh.instances !== null && mesh.instances !== undefined) {
        return null;
    }
    if (geometry.source === null) {
        // Built from raw vertex data, so there is no recipe to write and nothing could make it
        // again. The mesh is left out rather than written pointing at a shape nobody can build.
        console.warn(`[NacatamalOn] serializeScene: the shape "${geometry.key}" was built from raw vertices, so it cannot be written down. The mesh using it is left out of the document.`);
        return null;
    }
    noteAsset(writing, { type: 'geometry', key: geometry.key, source: geometry.source });
    const place = writeDeepPlace(mesh.transform);
    return {
        type: 'mesh',
        id: mesh.id,
        ...(place !== undefined ? { transform: place } : {}),
        geometry: geometry.key,
        material: writeMeshMaterial(mesh.material, writing, geometry.source.kind === 'gltf', geometry.source.kind === 'gltf' && geometry.status !== 'loading'),
        ...unless('visible', mesh.visible, true),
        ...unless('zIndex', mesh.zIndex, undefined),
        // Only `false` is ever written: absent means it casts, so writing `true` would put a
        // decision nobody took into somebody's file.
        ...unless('castShadow', mesh.castShadow, true),
        ...unless('alwaysDrawn', mesh.alwaysDrawn, false),
        ...unless('boundsMargin', mesh.boundsMargin, undefined),
    };
};

/**
 * A map, written once however many layers it has.
 *
 * `createTilemap` reads the file and puts every layer on the box in one go, so one entry per layer
 * would describe something no call can make. The layers come back only as the handful of things this
 * scene changed about them; a map dropped in and left alone writes none.
 */
const writeTilemap = (layers: TTilemapLayer[], writing: TWriting): TComponentDoc | null => {
    const first = layers[0];
    if (first === undefined) {
        return null;
    }
    const map = first.map;
    if (map.src === '') {
        // Written in code, so there is no file to name and the game makes it again when it runs.
        // Left out, like an emitter following an effect written in code, rather than pointing at nothing.
        console.warn(`[NacatamalOn] serializeScene: the map with the layer "${first.name}" was made in code, so it cannot be written down. It is left out of the document.`);
        return null;
    }
    noteAsset(writing, { type: 'tilemap', key: map.src, src: map.src });

    const changed: TTilemapLayerOverride[] = [];
    for (const layer of layers) {
        const entry: TTilemapLayerOverride = {
            name: layer.name,
            // `tint` and `smooth` come from the map by reference, so writing them per layer would
            // record the map's answer as if the layer had made it.
            ...unless('visible', layer.visible, true),
            ...(layer.material !== undefined ? { material: writeMaterial(layer.material as TSpriteMaterial, writing) } : {}),
            ...(layer.uniforms !== undefined ? { uniforms: uniformsAsNumbers(layer.uniforms, layer.material?.uniformSig ?? null) } : {}),
        };
        if (Object.keys(entry).length > 1) {
            changed.push(entry);
        }
    }

    return {
        type: 'tilemap',
        id: first.id,
        map: map.src,
        transform: { ...map.transform },
        ...(isDefaultColor(map.tint, 1, 1, 1, 1) ? {} : { tint: { ...map.tint } }),
        ...unless('smooth', map.smooth, undefined),
        ...(changed.length > 0 ? { layers: changed } : {}),
    };
};

const writeParticles = (emitter: TParticles | TParticles3d, writing: TWriting): TComponentDoc | null => {
    if (isEffectFromCode(emitter.file)) {
        // Written in code, so there is no file to name and the game makes it again when it runs.
        // Left out, like a mesh built from raw vertices, rather than written pointing at nothing.
        console.warn(`[NacatamalOn] serializeScene: the emitter "${emitter.name}" follows an effect written in code, so it cannot be written down. It is left out of the document.`);
        return null;
    }
    noteAsset(writing, { type: 'particles', key: emitter.file.src, src: emitter.file.src });
    const fields = {
        name: emitter.name,
        effect: emitter.file.src,
        tint: { ...emitter.tint },
        alpha: emitter.alpha,
        // The authored intent, never what it happens to be doing: a scene saved while an explosion
        // was mid-burst must not come back permanently mid-burst.
        autoplay: emitter.autoplay,
        seed: emitter.seed,
        ...(emitter.overrides !== undefined ? { overrides: { ...emitter.overrides } } : {}),
        ...unless('smooth', emitter.smooth, undefined),
        ...unless('visible', emitter.visible, true),
        ...unless('zIndex', emitter.zIndex, undefined),
    };
    // Only the placement differs between the two dimensions, and it is written where it always has
    // been, after the id, so a file saved again keeps its order.
    if (emitter.type === 'particles-3d') {
        const place = writeDeepPlace(emitter.transform);
        return { type: 'particles-3d', id: emitter.id, ...(place !== undefined ? { transform: place } : {}), ...fields };
    }
    const place = writeFlatPlace(emitter.transform);
    return { type: 'particles', id: emitter.id, ...(place !== undefined ? { transform: place } : {}), ...fields };
};

/**
 * A sound as the document keeps one: the clip by name, and the intent.
 *
 * Registers the file in the manifest exactly as a sprite registers its texture, so opening the
 * scene again asks for it before anything that wants it exists.
 */
const writeSound = (sound: TSoundAttachment, writing: TWriting): TComponentDoc => {
    // What the scene measures in is not known here, so a distance nobody chose stays unwritten and
    // is worked out again wherever the scene is opened.
    noteAsset(writing, { type: 'audio', key: sound.clip.key, src: sound.clip.src });
    return {
        type: 'sound',
        id: sound.id,
        audio: sound.clip.key,
        ...unless('volume', sound.volume, 1),
        ...unless('loop', sound.loop, false),
        ...unless('loopStart', sound.loopStart, 0),
        ...unless('loopEnd', sound.loopEnd, 0),
        ...unless('rate', sound.rate, 1),
        ...unless('pan', sound.pan, 0),
        ...unless('channel', sound.channel, DEFAULT_CHANNEL),
        ...unless('autoplay', sound.autoplay, false),
        ...unless('spatial', sound.spatial, false),
        // Only meaningful placed, so an unplaced sound does not carry two numbers nobody reads.
        ...(sound.spatial && sound.refDistance !== null ? { refDistance: sound.refDistance } : {}),
        ...(sound.spatial && sound.maxDistance !== null ? { maxDistance: sound.maxDistance } : {}),
        ...(sound.cone !== null ? { cone: { ...sound.cone } } : {}),
        ...(sound.zone !== null ? { zone: structuredClone(sound.zone) } : {}),
        ...(sound.duck !== null ? { duck: { ...sound.duck } } : {}),
    };
};

/**
 * Music in layers as the document keeps it: each layer's file by name and how loud it is meant to
 * be, every file registered in the manifest as a sound's is.
 */
const writeMusic = (music: TMusicAttachment, writing: TWriting): TComponentDoc => ({
    type: 'music',
    id: music.id,
    layers: music.layers.map((layer) => {
        noteAsset(writing, { type: 'audio', key: layer.clip.key, src: layer.clip.src });
        return { name: layer.name, audio: layer.clip.key, ...unless('volume', layer.volume, 1) };
    }),
    ...unless('volume', music.volume, 1),
    ...unless('channel', music.channel, 'music'),
    ...unless('autoplay', music.autoplay, false),
    ...unless('fadeIn', music.fadeIn, 0),
    ...unless('fadeOut', music.fadeOut, 0),
    ...unless('loopStart', music.loopStart, 0),
    ...unless('loopEnd', music.loopEnd, 0),
    ...(music.bpm !== null ? { bpm: music.bpm } : {}),
    ...unless('beatsPerBar', music.beatsPerBar, 4),
    ...unless('firstBeat', music.firstBeat, 0),
});

/**
 * A song as the document keeps it: its file by name, registered in the manifest, and how it was
 * asked to play. A song written in code has no file to name, so it is not written down at all.
 */
const writeSong = (song: TSongAttachment, writing: TWriting): TComponentDoc | null => {
    if (song.file.src === '') {
        return null;
    }
    noteAsset(writing, { type: 'song', key: song.file.key, src: song.file.src });
    const voices = Object.fromEntries(Object.entries(song.voices).filter(([, volume]) => volume !== 1));
    return {
        type: 'song',
        id: song.id,
        song: song.file.key,
        ...unless('volume', song.volume, 1),
        ...unless('channel', song.channel, 'music'),
        ...unless('autoplay', song.autoplay, false),
        ...unless('fadeIn', song.fadeIn, 0),
        ...unless('fadeOut', song.fadeOut, 0),
        ...(Object.keys(voices).length > 0 ? { voices } : {}),
        ...(Object.keys(song.pan).length > 0 ? { pan: { ...song.pan } } : {}),
        ...(song.tempo !== null ? { tempo: song.tempo } : {}),
        ...unless('transpose', song.transpose, 0),
    };
};

const writeCamera2d = (camera: TCamera2d): TComponentDoc => ({
    type: 'camera-2d',
    id: camera.id,
    transform: { x: camera.transform.x, y: camera.transform.y, rotation: camera.transform.rotation },
    zoom: camera.zoom,
    ...(typeof camera.spare === 'number' && camera.spare > 0 ? { spare: Math.min(1, camera.spare) } : {}),
});

const writeCamera3d = (camera: TCamera3d): TComponentDoc => ({
    type: 'camera-3d',
    id: camera.id,
    projection: camera.projection,
    transform: { ...camera.transform },
    fov: camera.fov,
    near: camera.near,
    far: camera.far,
    zoom: camera.zoom,
    ...(camera.follow2d === true ? { follow2d: true } : {}),
    ...(typeof camera.spare === 'number' && camera.spare > 0 ? { spare: Math.min(1, camera.spare) } : {}),
});

const writeFog = (fog: TFog): TComponentDoc => ({
    type: 'fog',
    id: fog.id,
    color: { ...fog.color },
    near: fog.near,
    far: fog.far,
    ...(fog.distance ? {} : { distance: false }),
    // Written when it is on, or when its heights were set and it was only switched off, so a fog
    // switched off for a moment comes back where it was.
    ...(fog.height.enabled || fog.height.top !== 0 || fog.height.bottom !== -10
        ? { height: { top: fog.height.top, bottom: fog.height.bottom, ...(fog.height.enabled ? {} : { enabled: false }) } }
        : {}),
    ...(fog.enabled ? {} : { enabled: false }),
});

// A 2D light: a lamp has a place on the flat world, how far it reaches and how it fades, and the
// ambient one only a colour. Neither has the 3D light's direction, range or shadow.
const writeLight2d = (light: Extract<TLight, { type: 'point-2d' | 'ambient-2d' }>): TComponentDoc => ({
    type: 'light',
    id: light.id,
    kind: light.type,
    color: { ...light.color },
    intensity: light.intensity,
    ...(light.type === 'point-2d' ? {
        transform: { x: light.transform.x, y: light.transform.y, z: 0, rotationX: 0, rotationY: 0 },
        radius: light.radius,
        falloff: light.falloff,
    } : {}),
});

const writeLight = (light: TLight): TComponentDoc => {
    if (light.type === 'point-2d' || light.type === 'ambient-2d') return writeLight2d(light);
    return {
        type: 'light',
        id: light.id,
        kind: light.type,
        color: { ...light.color },
        intensity: light.intensity,
        // Five fields and not nine: a lamp has no scale and no roll, so the rest are structurally
        // fixed and writing them down would be writing four numbers nobody reads.
        ...(light.type !== 'ambient' ? {
            transform: {
                x: light.transform.x,
                y: light.transform.y,
                z: light.transform.z,
                rotationX: light.transform.rotationX,
                rotationY: light.transform.rotationY,
            },
        } : {}),
        ...(light.type !== 'ambient' ? { ambient: light.ambient } : {}),
        ...(light.type === 'ambient' && (light.ground ?? null) !== null ? { ground: { ...light.ground! } } : {}),
        ...(light.type === 'point' || light.type === 'spot' || light.type === 'rect' ? { range: light.range } : {}),
        ...(light.type === 'rect' ? { width: light.width, height: light.height } : {}),
        ...(light.type === 'spot' ? { angle: light.angle, penumbra: light.penumbra } : {}),
        // Written for every kind that can carry them, a bulb included: what a light was told is what
        // comes back, and a writer deciding a bulb "cannot mean it" would quietly edit somebody's file.
        // An ambient one is left out because it has nowhere to put them: it is not a light in a place,
        // it is the level everything sits at.
        ...(light.type !== 'ambient' ? {
            ...unless('castShadow', light.castShadow, false),
            ...unless('shadowBias', light.shadowBias, undefined),
            ...unless('shadowStrength', light.shadowStrength, undefined),
        } : {}),
        ...(light.type === 'directional' ? unless('shadowArea', light.shadowArea, undefined) : {}),
        ...(light.type === 'directional' ? unless('shadowDistance', light.shadowDistance, undefined) : {}),
    };
};

/**
 * One drawable, or `null` for one there is nothing to write about.
 *
 * `null` is not a failure: a mesh whose shape has not landed, or an emitter with no file, is a real
 * state a scene can be in, and neither should make a whole level unwritable.
 */
const writeDrawable = (drawable: TDrawable, writing: TWriting): TComponentDoc | null => {
    // What the debug mode draws over a scene is no part of it.
    if (isDebugDrawable(drawable)) return null;
    switch (drawable.type) {
        case 'sprite': return writeSprite(drawable, writing);
        case 'text': return writeText(drawable, writing);
        case 'mesh': return writeMesh(drawable, writing);
        case 'particles':
        case 'particles-3d': return writeParticles(drawable, writing);
        // Handled together, above: a map is one component however many layers it put on the box.
        case 'tilemap': return null;
        case 'nine-slice': return writeNineSlice(drawable, writing);
        // A debug drawing made by a helper in code: it is not part of what the scene is, and a
        // document that kept its corners would keep a picture of one moment of it.
        case 'lines': return null;
        // Its corners are wherever the game's code moved them this frame, and that code makes it again
        // when the scene is opened.
        case 'polygon': return null;
        case 'shapes': return writeShapes(drawable);
        // A plugin's kind: the game's code makes it again when the scene is opened.
        case 'custom': return null;
        default: {
            const never: never = drawable;
            return never;
        }
    }
};

/**
 * A view's filter as a document writes it: its tags and kinds. A filter naming nothing is written
 * all the same, since an `only` that names nothing takes in nothing, and left out it would take in
 * everything. Its objects are left behind, since an object cannot be written into a file, and that
 * is said.
 */
const viewFilterDoc = <K extends 'hide' | 'only'>(key: K, filter: TViewFilter | null, view: string): Partial<Record<K, TViewFilterDoc>> => {
    if (filter === null) {
        return {};
    }
    if (filter.objects !== undefined && filter.objects.length > 0) {
        const nothingElse = key === 'only' && (filter.tags ?? []).length === 0 && (filter.kinds ?? []).length === 0;
        console.warn(`[NacatamalOn] serializeScene: the view "${view}" names objects in its ${key}, which a document cannot keep. They are left out of it${nothingElse ? ', so read again it takes in nothing' : ''}; give them a tag and name the tag instead.`);
    }
    const tags = filter.tags ?? [];
    const kinds = filter.kinds ?? [];
    return { [key]: { ...(tags.length > 0 ? { tags: [...tags] } : {}), ...(kinds.length > 0 ? { kinds: [...kinds] } : {}) } } as Partial<Record<K, TViewFilterDoc>>;
};

const writeBox = (box: TBox, writing: TWriting): TBoxNode => {
    const components: TComponentDoc[] = [];

    // Before even the camera: a camera on an object drawn into a picture is the picture's, and a
    // document read from the top should know that before it meets one.
    if (box.spriteTexture !== null) {
        const picture = box.spriteTexture;
        components.push({
            type: 'sprite-texture',
            id: picture.id,
            key: picture.texture.key,
            width: picture.width,
            height: picture.height,
            background: { ...picture.background },
            ...(picture.sees !== 'inside' ? { sees: picture.sees } : {}),
            ...viewFilterDoc('hide', picture.hide, box.name),
            ...viewFilterDoc('only', picture.only, box.name),
            ...(picture.pointer ? { pointer: true } : {}),
            ...(picture.pointerThrough !== null ? { pointerThrough: picture.pointerThrough } : {}),
            ...(picture.pointerDistance !== null ? { pointerDistance: picture.pointerDistance } : {}),
            ...(picture.fps !== null ? { fps: picture.fps } : {}),
        });
    }

    // The camera and the lamp first, so a document read from the top says how the room is seen and
    // lit before it says what is in it.
    if (box.camera2d !== null) components.push(writeCamera2d(box.camera2d));
    if (box.camera3d !== null) components.push(writeCamera3d(box.camera3d));
    if (box.fog !== null) components.push(writeFog(box.fog));
    for (const light of box.lights) components.push(writeLight(light));

    // The simulation first of all: a scene read from the top says how it falls before it says what
    // is in it.
    if (box.physicsWorld !== null) {
        const { _type, ...rest } = box.physicsWorld;
        components.push({ type: _type, ...rest } as TComponentDoc);
    }
    if (box.particleCollider !== null) {
        const collider = box.particleCollider;
        components.push({
            type: collider.type,
            id: collider.id,
            shape: structuredClone(collider.shape),
            ...unless('enabled', collider.enabled, true),
        } as TComponentDoc);
    }

    const layers = box.drawables.filter((drawable): drawable is TTilemapLayer => drawable.type === 'tilemap');
    if (layers.length > 0) {
        const map = writeTilemap(layers, writing);
        if (map !== null) components.push(map);
    }
    for (const drawable of box.drawables) {
        const component = writeDrawable(drawable, writing);
        if (component !== null) components.push(component);
    }

    // With what the object is made of, and before the behaviours: one that asks the world for this
    // object's body has to find it already there.
    if (box.physics !== null) {
        const { _type, ...rest } = box.physics;
        components.push({ type: _type, ...rest } as TComponentDoc);
    }
    // After the body, so a shape on the same object as its body is read back after it, as it was made.
    if (box.collisionShape !== null) {
        const { _type, ...rest } = box.collisionShape;
        components.push({ type: _type, ...rest } as TComponentDoc);
    }
    // A walking character is what the object is too, and its behaviour finds it there.
    if (box.character !== null) {
        const { _type, ...rest } = box.character;
        components.push({ type: _type, ...rest, offset: [...rest.offset], collider: { ...rest.collider } } as TComponentDoc);
    }

    for (const sound of box.sounds) {
        if (sound.type === 'song') {
            const song = writeSong(sound, writing);
            if (song !== null) components.push(song);
            continue;
        }
        // A sound made in code has no file to name, so it is not written down.
        if (sound.type === 'sound' && sound.clip.src === '') continue;
        components.push(sound.type === 'music' ? writeMusic(sound, writing) : writeSound(sound, writing));
    }
    for (const motion of box.motions) {
        // Like a song, a motion written in code has no file to name, so it is not written down.
        if (motion.file.src === '') continue;
        noteAsset(writing, { type: 'motion', key: motion.file.key, src: motion.file.src });
        components.push({
            type: 'motion',
            id: motion.id,
            motion: motion.file.key,
            ...unless('autoplay', motion.autoplay, false),
            ...(motion.loop !== null ? { loop: motion.loop } : {}),
            ...unless('speed', motion.speed, 1),
        });
    }
    if (box.audioListener !== null) {
        components.push({
            type: 'audio-listener',
            id: box.audioListener.id,
            ...unless('enabled', box.audioListener.enabled, true),
        });
    }

    // Its part in a UI: the style as it is now, only what was given.
    if (box.ui !== null) {
        // A theme loaded from a file is written as its file; one made in code has none, and is the code's.
        const given = box.ui.style.theme;
        const style = typeof given === 'object' && given !== null && given.src !== null ? { ...box.ui.style, theme: given.src } : box.ui.style;
        components.push({ type: 'ui', id: box.ui.id, ...parseUiStyle(style as Record<string, unknown>) });
    }
    // A button and a group of buttons: their options as they are now, only what was given.
    const button = buttonOf(box);
    // Not the one a control made for itself: written down as the control.
    if (button !== null && !isUiControlButton(box)) {
        components.push({ type: 'button', id: button.id, ...parseButtonOptions(button.options as Record<string, unknown>) });
    }
    const scope = focusScopeOf(box);
    if (scope !== null) {
        components.push({ type: 'focus-scope', id: scope.id, ...parseFocusScopeOptions(scope.options as Record<string, unknown>) });
    }
    // Its control, its options as they are now.
    const control = uiControlOf(box);
    if (control !== null) {
        let raw = control.options as unknown as Record<string, unknown>;
        // Whether it can be used is its button's, the one given to it or the one it made: its options,
        // a binding since stopped and the game may each have set it. Written the same as the button, so
        // the control built after a given button does not change it; left out when it never said.
        if (control.kind !== 'progress' && button !== null) {
            const off = button.options.disabled === true;
            if (off || raw.disabled !== undefined || !isUiControlButton(box)) raw = { ...raw, disabled: off };
        }
        if (control.kind === 'progress') components.push({ type: 'progress', id: control.id, ...parseProgressOptions(raw) });
        else if (control.kind === 'slider') components.push({ type: 'slider', id: control.id, ...parseSliderOptions(raw) });
        // The choice it shows, wrapped: one counted from the end (-1) is written as where it lands.
        else components.push({ type: 'selector', id: control.id, ...parseSelectorOptions({ ...raw, index: uiSelectorIndex(control.options as TSelectorOptions) }) });
    }
    // What its UI follows, the boxes it names by their ids.
    const follow = uiFollowOf(box);
    if (follow !== null) components.push({ type: 'follow', id: follow.id, ...uiFollowToDoc(follow.options) });
    // Its bindings to stores, as they were given.
    for (const bind of uiBindsOf(box)) {
        const options = parseUiBind(bind.options as unknown as Record<string, unknown>);
        if (options !== null) components.push({ type: 'bind', id: bind.id, ...options });
    }

    let template: TBoxNode | null = null;
    // The list it shows: its rows are none of the document's, what each is made of is (`writeBox`).
    const list = uiListOf(box);
    if (list !== null) {
        const options = parseUiList(list.options as unknown as Record<string, unknown>);
        if (options !== null) {
            components.push({ type: 'list', id: list.id, ...options });
            template = list.template;
            // No box here is made of it, so what it shows is listed from what its document listed.
            const game = gameOfBox(box);
            if (template !== null && game !== undefined) {
                for (const entry of assetEntriesIn(game, template)) keepAsset(writing, entry);
            }
        }
    }

    // Before the behaviours too: one that reaches for this object's mask finds it there. What it
    // keeps to is written as it is; a default is left out.
    // The one its `overflow` gave it is not written: its `ui` makes it again.
    const mask = box.mask;
    if (mask !== null && !isUiClipMask(box, mask)) {
        components.push({
            type: 'mask',
            id: mask.id,
            ...(mask.rect !== null ? { rect: { ...mask.rect } } : {}),
            ...(mask.by !== null ? { by: mask.by.id } : {}),
            ...(mask.channel === 'luminance' ? { channel: 'luminance' as const } : {}),
            ...unless('soft', mask.soft, false),
            ...unless('invert', mask.invert, false),
            ...unless('showShape', mask.showShape, false),
            ...unless('enabled', mask.enabled, true),
        });
    }

    // After its mask, which is how they nest. Its effects as a project's chain writes them: the
    // engine's by their key, a file's by its path; one written in code has nothing to be written as.
    const filter = box.filter;
    if (filter !== null) {
        const effects = filter.effects.map(entryOfEffect).filter((entry) => entry !== null);
        if (effects.length < filter.effects.length) {
            console.warn(`[NacatamalOn] serializeScene: the filter on '${box.name}' has an effect written in code, which a document has no way to say, so it is left out of it.`);
        }
        if (effects.length > 0) {
            components.push({
                type: 'filter',
                id: filter.id,
                effects,
                ...(filter.rect !== null ? { rect: { ...filter.rect } } : {}),
                ...(filter.padding !== null ? { padding: filter.padding } : {}),
                ...unless('enabled', filter.enabled, true),
            });
        }
    }

    // Before the behaviours, because that is the order they have to be read back in: a behaviour
    // asking its object for a store has to find the link already there.
    for (const key of box.stores) {
        components.push({ type: 'store', id: `${box.id}:store:${key}`, ref: key });
    }

    // Behaviours last, which is the order they are built in when the scene is opened again and so
    // the order somebody reading the file should meet them in.
    for (const script of box.scripts) {
        // Absent and not empty when the behaviour has nothing to tune, which is the common case:
        // a scene written before behaviours had settings at all still comes back unchanged.
        const hasProps = Object.keys(script.props).length > 0;
        components.push(hasProps
            ? { type: 'script', id: script.id, ref: script.ref, props: { ...script.props } }
            : { type: 'script', id: script.id, ref: script.ref });
    }

    // Rules after the behaviours, as they are built.
    for (const { id, rules } of rulesOf(box)) {
        components.push({ type: 'rules', id, rules: structuredClone([...rules]) });
    }

    // Whatever was read out of the file and not understood goes back where it was, so a document
    // opened here and written out again is the document that came in.
    const extra = { ...(boxExtra.get(box) ?? {}) };
    const unsupported = extra[UNSUPPORTED_COMPONENTS];
    if (Array.isArray(unsupported)) {
        components.push(...unsupported as TComponentDoc[]);
        delete extra[UNSUPPORTED_COMPONENTS];
    }

    return {
        id: box.id,
        name: box.name,
        ...(box.tags.length > 0 ? { tags: [...box.tags] } : {}),
        transform: writeTransform(box.transform),
        components,
        // A box born after its scene was built is a bullet in flight, not part of the level.
        children: [
            // What the rows of its list are made of, first in it: while it runs, its rows stand in for it.
            ...(template !== null ? [structuredClone(template)] : []),
            ...box.children.filter((child) => !child.spawned).map((child) => writeBox(child, writing)),
        ],
        // Written only when there is some, and in the order it was asked for, which is what reading
        // it back matches on.
        ...(box.data.length > 0 ? { data: box.data.map((record) => {
            const by = dataOwnerOf(record);
            const machine = machineOfRecord(record);
            return {
                value: record.value,
                ...(by === undefined ? {} : { by }),
                // A state machine's, by its name, so it is found again by name and not by place.
                ...(machine === undefined ? {} : { machine }),
            };
        }) } : {}),
        ...unless('visible', box.visible, true),
        // One that follows something is pinned for as long as it does: written as it was by itself.
        ...unless('screenSpace', follow === null ? box.screenSpace : follow.wasPinned, false),
        ...(box.anchorTo !== null && (box.anchorTo.x !== 0 || box.anchorTo.y !== 0) ? { anchorTo: { x: box.anchorTo.x, y: box.anchorTo.y } } : {}),
        ...unless('overlay', box.overlay, false),
        ...unless('unlit2d', box.unlit2d, false),
        ...unless('worldOffScreen', box.worldOffScreen, false),
        ...(Object.keys(extra).length > 0 ? { extra } : {}),
    };
};

/**
 * What a box was carrying that this version of the format does not understand, kept beside it.
 *
 * Beside rather than on it, for the same reason a layer's corners are: a box is a record, and a
 * record holds what the engine acts on. This is what the *file* said, which is somebody else's
 * business and the engine's only job is not to lose it.
 */
const boxExtra = new WeakMap<TBox, Record<string, unknown>>();

/**
 * Remembers what a document said about a box that this version could not use, so writing the scene
 * back out puts it where it was.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const rememberBoxExtra = (box: TBox, extra: Record<string, unknown>): void => {
    boxExtra.set(box, extra);
};

/**
 * Writes a running scene down.
 *
 * **Total and never throws.** Anything it cannot write is left out rather than fatal: a mesh whose
 * shape has not arrived, a map still fetching. A scene is written while somebody is working, and a
 * writer that threw would pick the worst moment to do it.
 *
 * Four rules decide what comes out:
 *
 * - **What is derived is not written.** Where a thing ended up after the tree moved it, the matrices
 *   the card reads, whether a file has arrived: all of it is worked out again on the way back in, so
 *   writing it down would only be a chance for the two to disagree.
 * - **What it is doing at the moment is not written.** Whether its scene is paused, under a menu
 *   `launch`ed on top of it or held still behind a transition, or an emitter is mid-burst: that is
 *   how the game got there, not what the scene is, so the document comes back as the scene was made.
 * - **An asset is collapsed to its key**, and the keys gather into one manifest as the walk goes, so
 *   two sprites sharing a sheet name it once.
 * - **A box born after its scene was built is not written.** Saving a level three seconds into
 *   playing it must not write every bullet still in flight into it.
 *
 * @param root What to write down, with everything under it: a scene's root (what
 * `TEditorHandle.loadScene` returns), or any object in it, such as a behaviour's `self`.
 * @returns The document, ready for `JSON.stringify`.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const serializeScene = (root: TBox): TSceneDoc => {
    const writing: TWriting = { assets: new Map() };
    const node = writeBox(root, writing);
    // What a plugin's kind of file the document listed: nothing in the scene names it yet, so it is
    // kept from the document it was built from.
    for (const entry of pluginEntriesOf(root)) {
        keepAsset(writing, entry);
    }
    // The state machines its behaviours run from files: listed, so the scene (or its pack) loads them
    // with the rest. One made from a document in code has no file to name.
    for (const load of root.loads) {
        const file = load as Partial<TMachineFile>;
        if (file.type === 'machine-file' && file.src !== undefined && file.src !== '' && file.key !== undefined) {
            keepAsset(writing, { type: 'machine', key: file.key, src: file.src });
        }
        // A font it loaded, used by a text or not yet (one its UI's theme names, still on its way):
        // listed, so the scene loads it again.
        const font = load as Partial<TText['font']>;
        if ((font.type === 'font' || font.type === 'bitmap-font') && font.key !== undefined) {
            noteFont(font as TText['font'], writing);
        }
    }
    return {
        format: SCENE_FORMAT,
        version: SCENE_VERSION,
        // A scene is named by the key it was registered under, which is the name its root was made
        // with. There is nowhere else to read it from.
        name: root.name,
        assets: [...writing.assets.values()],
        root: node,
    };
};
