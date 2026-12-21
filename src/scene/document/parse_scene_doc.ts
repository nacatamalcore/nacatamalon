import { parseButtonOptions, parseFocusScopeOptions } from '../../ui/parse_button';
import { parseUiStyle } from '../../ui/parse_ui_style';
import { parseUiFollow, uiFollowToDoc } from '../../ui/follow/ui_follow';
import { parseUiBind } from '../../ui/bind/ui_bind';
import { parseUiList } from '../../ui/list/ui_list';
import { parseProgressOptions, parseSelectorOptions, parseSliderOptions } from '../../ui/controls/parse_controls';
import { UV_PROJECTIONS } from '../../geometry/build/project_uvs';
import { parseRules } from '../../rules/parse_rules';
import type { TGeometryUvOptions, TUvProjection } from '../../geometry/build/project_uvs';
import { findMaterialLook } from '../../shader_composer/surface/looks';
import type { TLook } from '../../shader_composer/surface/types';
import { MAP_NAME, MAX_MATERIAL_MAPS } from '../../render/shared/material_maps';
import { SCENE_FORMAT, SCENE_VERSION } from './types/t_scene_doc';
import { VIEW_KINDS } from '../../gameobjects/sprite_texture/view_kinds';
import { asArray, asBoolean, asColor, asNumber, asOneOf, asRecord, asString } from '../../utils';
import { readShape } from '../../gameobjects/shapes/shape_doc';
import type { TShape } from '../../gameobjects/shapes/types/t_shapes';
import { nanoId } from '../../utils';
import { normalizePostChain } from '../../post/post_chain';
import type { TColor } from '../../color';
import type { TAssetEntry, TGeometrySource } from './types/t_asset_entry';
import type { TBoxNode, TDataEntry, TSceneDoc } from './types/t_scene_doc';
import type {
    TComponentDoc,
    TMaterialDoc,
    TMeshMaterialDoc,
    TNineSliceComponent,
    TSpriteAnimationDoc,
    TTilemapLayerOverride,
    TViewFilterDoc,
} from './types/t_component_doc';
import type { TTransform2d } from '../../gameobjects/types/t_transform_2d';
import type { TNineSliceBorders } from '../../gameobjects/nine_slice/types/t_nine_slice';
import type { TTransform3d } from '../../gameobjects/types/t_transform_3d';
import type { TUniformNumbers } from '../../materials/types/t_uniforms';
import type { TScriptProps } from '../../scripts';
import { createCharacter3d, createCollisionShape2d, createCollisionShape3d, createPhysicsBody2d, createPhysicsBody3d, createRetroBody2d } from '../../physics';
import type { TCollider2d, TCollider3d, TPhysicsSurface, TRetroBody2d, TRetroCollider2d } from '../../physics';
import type { TParticleColliderShape2d, TParticleColliderShape3d } from '../../gameobjects/particles/colliders/t_particle_collider';
import type { TSoundCone, TSoundDuck, TSoundZone } from '../../audio';
import { SONG_VOICES } from '../../audio/synth';
import type { TSongVoiceName } from '../../audio/synth';
import type { TTextureWrap } from '../../materials/types/t_material';

const WHITE: TColor = { r: 1, g: 1, b: 1, a: 1 };
const BLACK: TColor = { r: 0, g: 0, b: 0, a: 1 };

/**
 * Which keys of a box node the reader consumes. Everything else is somebody else's and is kept.
 */
const BOX_KEYS = new Set(['id', 'name', 'tags', 'transform', 'components', 'children', 'data', 'visible', 'screenSpace', 'anchorTo', 'overlay', 'unlit2d', 'worldOffScreen', 'extra']);

/**
 * Where an unknown component is kept, so that writing the document back puts it where it was.
 */
export const UNSUPPORTED_COMPONENTS = 'unsupportedComponents';

/**
 * A place, or `null` for a box that is not anywhere in particular.
 *
 * Every missing part falls back to identity rather than to nothing, so a transform written as
 * `{ "x": 40 }` is a box forty across and otherwise ordinary, which is what somebody typing that
 * meant.
 */
const parseTransform = (value: unknown): TTransform3d | null => {
    const raw = asRecord(value);
    if (raw === null) {
        return null;
    }
    return {
        x: asNumber(raw.x, 0),
        y: asNumber(raw.y, 0),
        z: asNumber(raw.z, 0),
        rotation: asNumber(raw.rotation, 0),
        rotationX: asNumber(raw.rotationX, 0),
        rotationY: asNumber(raw.rotationY, 0),
        scaleX: asNumber(raw.scaleX, 1),
        scaleY: asNumber(raw.scaleY, 1),
        scaleZ: asNumber(raw.scaleZ, 1),
        ...pivotOf(raw.pivot),
    };
};

/**
 * The point a placement turns about, kept only when it is written as one: absent is the origin.
 */
const pivotOf = (value: unknown): { pivot?: { x: number; y: number; z: number } } => {
    const raw = asRecord(value);
    return raw === null ? {} : { pivot: { x: asNumber(raw.x, 0), y: asNumber(raw.y, 0), z: asNumber(raw.z, 0) } };
};

/** What fills the gaps of a text with a key: only what is words or a number. */
const parseTextValues = (raw: unknown): { textValues?: Record<string, string | number> } => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const kept = Object.entries(raw).filter((entry): entry is [string, string | number] =>
        typeof entry[1] === 'string' || (typeof entry[1] === 'number' && Number.isFinite(entry[1])));
    return kept.length === 0 ? {} : { textValues: Object.fromEntries(kept) };
};

const parseTransform2d = (value: unknown): TTransform2d | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    return {
        x: asNumber(raw.x, 0),
        y: asNumber(raw.y, 0),
        rotation: asNumber(raw.rotation, 0),
        scaleX: asNumber(raw.scaleX, 1),
        scaleY: asNumber(raw.scaleY, 1),
    };
};

const parsePoint = (value: unknown): { x: number; y: number } | undefined => {
    const raw = asRecord(value);
    return raw === null ? undefined : { x: asNumber(raw.x, 0), y: asNumber(raw.y, 0) };
};

/**
 * The uniforms, kept only where each one is a number or a short list of them.
 *
 * Anything else is dropped rather than carried: a uniform holding a string or an object would reach the
 * place where the block the card reads is packed, and land there as a hole.
 */
const parseUniforms = (value: unknown): TUniformNumbers | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    const out: TUniformNumbers = {};
    for (const [name, given] of Object.entries(raw)) {
        if (typeof given === 'number' && Number.isFinite(given)) {
            out[name] = given;
        } else if (Array.isArray(given) && given.length >= 2 && given.length <= 4 && given.every((part) => typeof part === 'number' && Number.isFinite(part))) {
            out[name] = given as number[];
        }
    }
    return out;
};

const parseMaterial = (value: unknown): TMaterialDoc | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    const text = (part: unknown): string | null => (typeof part === 'string' && part.length > 0 ? part : null);
    return {
        name: text(raw.name),
        effect: text(raw.effect),
        fragment: text(raw.fragment),
        fragmentGlsl: text(raw.fragmentGlsl),
        vertex: text(raw.vertex),
        vertexGlsl: text(raw.vertexGlsl),
        uniforms: parseUniforms(raw.uniforms) ?? null,
        ...parseMaps(raw.maps),
    };
};

/**
 * The occlusion as a document wrote it: a picture by key, and only what differs from all of it laid
 * out by the first coordinate. A strength is kept from 0 to 1, as a model file's is; one that is not
 * a number is left out, which is all of it.
 */
const parseOcclusion = (value: unknown): Pick<TMeshMaterialDoc, 'occlusion'> => {
    const raw = asRecord(value);
    if (raw === null || typeof raw.texture !== 'string' || raw.texture.length === 0) {
        return {};
    }
    const strength = typeof raw.strength === 'number' && Number.isFinite(raw.strength) ? Math.min(Math.max(raw.strength, 0), 1) : 1;
    return {
        occlusion: {
            texture: raw.texture,
            ...(strength < 1 ? { strength } : {}),
            ...(raw.uv === 'uv2' ? { uv: 'uv2' as const } : {}),
            ...parseWrap(raw.wrap),
        },
    };
};

/**
 * The reflection as a document wrote it: a picture by key, and its numbers where they differ from
 * the defaults, each kept from 0 to 1. One with no picture is none.
 */
const parseReflection = (value: unknown): Pick<TMeshMaterialDoc, 'reflection'> => {
    const raw = asRecord(value);
    if (raw === null || typeof raw.texture !== 'string' || raw.texture === '') {
        return {};
    }
    const amount = (field: unknown, fallback: number): number =>
        typeof field === 'number' && Number.isFinite(field) ? Math.min(Math.max(field, 0), 1) : fallback;
    const front = amount(raw.front, 0.04);
    const edge = amount(raw.edge, 1);
    const metal = amount(raw.metal, 0);
    return {
        reflection: {
            texture: raw.texture,
            ...(front !== 0.04 ? { front } : {}),
            ...(edge !== 1 ? { edge } : {}),
            ...(metal !== 0 ? { metal } : {}),
        },
    };
};

/**
 * The normal map as a document wrote it: a picture by key, and its strength from 0 up where it is not
 * `1`. One with no picture is none.
 */
const parseNormalMap = (value: unknown): Pick<TMeshMaterialDoc, 'normalMap'> => {
    const raw = asRecord(value);
    if (raw === null || typeof raw.texture !== 'string' || raw.texture === '') {
        return {};
    }
    const strength = typeof raw.strength === 'number' && Number.isFinite(raw.strength) ? Math.max(raw.strength, 0) : 1;
    return { normalMap: { texture: raw.texture, ...(strength !== 1 ? { strength } : {}) } };
};

/**
 * How a document says the picture is laid: each part kept when it is usable, the rest left out, as
 * the engine fills it in (or, on a piece of a model file, as its file says), a way left out of a scale
 * or an offset too, which is kept left out. A scale with a way of `0`, which would squash the picture
 * to a line, is left out.
 * One with no parts, `{}`, is kept: a picture made to be moved by a script.
 */
/**
 * @internal Also what a scene applies to a document that was never read by `parseSceneDoc` (an
 * editor's live copy), so a repeat of 0 or a word where a number goes opens as nothing rather than
 * stopping the scene.
 */
export const parseUvTransform = (value: unknown): Pick<TMeshMaterialDoc, 'uvTransform'> => {
    const raw = asRecord(value);
    if (raw === null) {
        return {};
    }
    // Each way on its own, kept as said: an inspector that set only how many times across wrote only
    // that, and the other way is the engine's default, or, on a piece of a model file, its file's.
    const point = (part: unknown): { x?: number; y?: number } | null => {
        const given = asRecord(part);
        if (given === null) {
            return null;
        }
        const read = {
            ...(typeof given.x === 'number' && Number.isFinite(given.x) ? { x: given.x } : {}),
            ...(typeof given.y === 'number' && Number.isFinite(given.y) ? { y: given.y } : {}),
        };
        return Object.keys(read).length === 0 ? null : read;
    };
    // One number is both ways, as createMaterial takes it.
    const scale = typeof raw.scale === 'number' && Number.isFinite(raw.scale) ? { x: raw.scale, y: raw.scale } : point(raw.scale);
    const offset = point(raw.offset);
    const read = {
        ...(scale !== null && scale.x !== 0 && scale.y !== 0 ? { scale } : {}),
        ...(typeof raw.rotation === 'number' && Number.isFinite(raw.rotation) ? { rotation: raw.rotation } : {}),
        ...(offset !== null ? { offset } : {}),
    };
    return { uvTransform: read };
};

const parseMeshMaterial = (value: unknown): TMeshMaterialDoc => {
    const raw = asRecord(value) ?? {};
    // Its maps are read further down, with the rest of its surface, where a model's document has them.
    const { maps: _maps, ...base } = parseMaterial(raw) ?? {
        name: null, effect: null, fragment: null, fragmentGlsl: null, vertex: null, vertexGlsl: null, uniforms: null,
    };
    return {
        ...base,
        texture: typeof raw.texture === 'string' ? raw.texture : null,
        tint: asColor(raw.tint, WHITE),
        emissive: asColor(raw.emissive, BLACK),
        ...(typeof raw.emissiveTexture === 'string' ? { emissiveTexture: raw.emissiveTexture } : {}),
        ...parseOcclusion(raw.occlusion),
        specular: asColor(raw.specular, BLACK),
        shininess: asNumber(raw.shininess, 32),
        alpha: asNumber(raw.alpha, 1),
        ...(typeof raw.smooth === 'boolean' ? { smooth: raw.smooth } : {}),
        ...parseWrap(raw.wrap),
        ...parseMaps(raw.maps),
        // `true`, or a row count above zero; anything else is off, which is the default.
        ...(raw.vertexSnap === true || raw.vertexSnap === false || (typeof raw.vertexSnap === 'number' && Number.isFinite(raw.vertexSnap) && raw.vertexSnap > 0)
            ? { vertexSnap: raw.vertexSnap }
            : {}),
        ...(typeof raw.affine === 'boolean' ? { affine: raw.affine } : {}),
        ...(typeof raw.perPixel === 'boolean' ? { perPixel: raw.perPixel } : {}),
        ...parseReflection(raw.reflection),
        ...parseNormalMap(raw.normalMap),
        ...parseUvTransform(raw.uvTransform),
        // Written only when asked for; anything unknown draws as the default.
        ...(raw.cull === 'back' || raw.cull === 'front' || raw.cull === 'none' ? { cull: raw.cull } : {}),
        // The same: a number from 0 to 1, or nothing cut.
        ...(typeof raw.alphaCutoff === 'number' && Number.isFinite(raw.alphaCutoff) && raw.alphaCutoff >= 0 && raw.alphaCutoff <= 1
            ? { alphaCutoff: raw.alphaCutoff }
            : {}),
        // Either word, or left to its alpha.
        ...(typeof raw.transparent === 'boolean' ? { transparent: raw.transparent } : {}),
        // Only the word that changes something; covering is the default.
        ...(raw.blend === 'additive' ? { blend: 'additive' as const } : {}),
        ...parseLooks(raw.lighting, raw.steps),
    };
};

/**
 * One look as a document wrote it, over the engine's own defaults for it: a number or a colour the
 * document has is kept, anything missing or of the wrong kind is the default. A look this version
 * does not have, or one in the wrong slot, is left out with a warning, and the material draws
 * without it, the way an unknown screen effect is skipped.
 */
const parseLook = (value: unknown, slot: 'lighting' | 'step'): TLook | undefined => {
    const raw = asRecord(value);
    const info = raw !== null && typeof raw.look === 'string' ? findMaterialLook(raw.look) : null;
    if (raw === null || info === null || info.slot !== slot) {
        console.warn(
            `[NacatamalOn] scene: a material names ${raw !== null && typeof raw.look === 'string' ? `the look '${raw.look}'` : 'a look'}, ` +
            `which this version does not have as a ${slot === 'lighting' ? 'lighting look' : 'step'}, so it is left out.`,
        );
        return undefined;
    }
    const look: Record<string, unknown> = { ...info.build() };
    const fields = renamedFields(raw, info, look);
    for (const [name, fallback] of Object.entries(look)) {
        const given = fields[name];
        if (typeof fallback === 'number' && typeof given === 'number' && Number.isFinite(given)) {
            // Never under the least the look takes (dots 0.4 pixels apart are no dots): a number from
            // a file written by hand, or with a field's old meaning, is lifted to it, and said.
            const least = info.fields.find((field) => field.key === name)?.min;
            if (least !== undefined && given < least) {
                console.warn(`[NacatamalOn] scene: '${info.key}' takes '${name}' from ${least}, and the document gives ${given}, so it is ${least}.`);
                look[name] = least;
                continue;
            }
            look[name] = given;
        } else if (Array.isArray(fallback) && Array.isArray(given) && given.length === fallback.length && given.every((n) => typeof n === 'number')) {
            look[name] = [...given];
        }
    }
    return look as TLook;
};

/**
 * A look's fields with the names it has now, for a document saved before some were renamed.
 *
 * The document is taken as old only when it has a field that is an old name and is no field of the
 * look now (`mangaDots`'s `spacing`, `rim`'s `strength`): a name that is both, like `mangaDots`'s
 * `size` (the old spacing, the new spacing too), says nothing alone, so a document of today is never
 * shuffled. An old one has its renames applied all at once, as a swap (`{ spacing: 6, size: 0.4 }`
 * is `{ size: 6, fill: 0.4 }`), with one warning for the look. A value it also has under a new name
 * that is no old one (`amount`, `fill`) wins, as it does in a post chain: somebody wrote it later.
 */
const renamedFields = (
    raw: Record<string, unknown>,
    info: { key: string; renamed?: Readonly<Record<string, string>> },
    look: Record<string, unknown>,
): Record<string, unknown> => {
    const renamed = info.renamed;
    if (renamed === undefined || !Object.keys(renamed).some((old) => old in raw && !(old in look))) {
        return raw;
    }
    const fields: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(raw)) {
        if (!(name in renamed)) {
            fields[name] = value;
        }
    }
    const moved: string[] = [];
    for (const [old, now] of Object.entries(renamed)) {
        if (!(old in raw)) {
            continue;
        }
        if (now in raw && !(now in renamed)) {
            fields[now] = raw[now];
        } else {
            fields[now] = raw[old];
        }
        moved.push(`'${old}' '${now}'`);
    }
    console.warn(
        `[NacatamalOn] scene: '${info.key}' calls ${moved.join(', ')} now, so this older look is read with the new names. ` +
        `Saving the scene writes them.`,
    );
    return fields;
};

const parseLooks = (lighting: unknown, steps: unknown): Pick<TMeshMaterialDoc, 'lighting' | 'steps'> => {
    const light = lighting === undefined ? undefined : parseLook(lighting, 'lighting');
    const kept = Array.isArray(steps)
        ? steps.map((step) => parseLook(step, 'step')).filter((step): step is TLook => step !== undefined)
        : [];
    return {
        ...(light !== undefined ? { lighting: light as TMeshMaterialDoc['lighting'] } : {}),
        ...(kept.length > 0 ? { steps: kept as TMeshMaterialDoc['steps'] } : {}),
    };
};

const WRAPS: readonly TTextureWrap[] = ['repeat', 'clamp', 'mirror'];
const isWrap = (value: unknown): value is TTextureWrap => WRAPS.includes(value as TTextureWrap);

/**
 * What a picture does past its edge, one word or one per way. Anything else is left out, which is
 * repeating: a file with a word this engine does not know draws the way a file with none does.
 */
const parseWrap = (value: unknown): Pick<TMeshMaterialDoc, 'wrap'> => {
    if (isWrap(value)) {
        return { wrap: value };
    }
    const pair = asRecord(value);
    return pair !== null && isWrap(pair.u) && isWrap(pair.v) ? { wrap: { u: pair.u, v: pair.v } } : {};
};

/**
 * A material's extra maps. A map with no picture key, or a name a shader could not read it by, is
 * left out, and so is any past the fourth: the scene loads with what it can use.
 */
const parseMaps = (value: unknown): Pick<TMaterialDoc, 'maps'> => {
    const raw = asRecord(value);
    if (raw === null) {
        return {};
    }
    const maps: NonNullable<TMaterialDoc['maps']> = {};
    for (const [name, entry] of Object.entries(raw)) {
        const map = asRecord(entry);
        if (!MAP_NAME.test(name) || map === null || typeof map.texture !== 'string' || Object.keys(maps).length >= MAX_MATERIAL_MAPS) {
            continue;
        }
        maps[name] = {
            texture: map.texture,
            ...parseWrap(map.wrap),
            ...(typeof map.smooth === 'boolean' ? { smooth: map.smooth } : {}),
        };
    }
    return Object.keys(maps).length === 0 ? {} : { maps };
};

/**
 * A box's tags: the names that are names, each once, and nothing written when none is left.
 */
const tagsOf = (raw: unknown): { tags?: string[] } => {
    const tags = [...new Set(asArray(raw).filter((tag): tag is string => typeof tag === 'string' && tag !== ''))];
    return tags.length > 0 ? { tags } : {};
};

/**
 * Only writes the key when the file did, so a default never becomes a written-down decision.
 */
const optionalBoolean = <K extends string>(raw: Record<string, unknown>, key: K): Partial<Record<K, boolean>> =>
    (typeof raw[key] === 'boolean' ? { [key]: raw[key] } as Record<K, boolean> : {});

/**
 * A box's `anchorTo`, each half kept from 0 to 1; nothing when it is not a point, or is the top-left
 * corner, which is what no anchor is.
 */
const anchorToOf = (value: unknown): { anchorTo?: { x: number; y: number } } => {
    if (value === null || typeof value !== 'object') return {};
    const { x, y } = value as Record<string, unknown>;
    const half = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
    const point = { x: half(x), y: half(y) };
    return point.x === 0 && point.y === 0 ? {} : { anchorTo: point };
};

const optionalNumber = <K extends string>(raw: Record<string, unknown>, key: K): Partial<Record<K, number>> =>
    (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? { [key]: raw[key] } as Record<K, number> : {});

const optionalString = <K extends string>(raw: Record<string, unknown>, key: K): Partial<Record<K, string>> =>
    (typeof raw[key] === 'string' ? { [key]: raw[key] } as Record<K, string> : {});

/**
 * A sprite's run, or nothing. `null` in a file is the old engine's way of saying "a still sprite",
 * and a still sprite simply has no animation here.
 */
const parseSpriteAnimation = (value: unknown): TSpriteAnimationDoc | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    return {
        autoplay: typeof raw.autoplay === 'string' && raw.autoplay.length > 0 ? raw.autoplay : null,
        speed: asNumber(raw.speed, 1),
    };
};

const parseLayers = (value: unknown): TTilemapLayerOverride[] | undefined => {
    const list = asArray(value);
    if (list.length === 0) {
        return undefined;
    }
    const out: TTilemapLayerOverride[] = [];
    for (const entry of list) {
        const raw = asRecord(entry);
        if (raw === null || typeof raw.name !== 'string') {
            continue;
        }
        const material = parseMaterial(raw.material);
        out.push({
            name: raw.name,
            ...(raw.tint !== undefined ? { tint: asColor(raw.tint, WHITE) } : {}),
            ...optionalBoolean(raw, 'visible'),
            ...optionalNumber(raw, 'zIndex'),
            ...(material !== undefined ? { material } : {}),
            ...(parseUniforms(raw.uniforms) !== undefined ? { uniforms: parseUniforms(raw.uniforms) } : {}),
        });
    }
    return out.length === 0 ? undefined : out;
};

/**
 * A collider's flat shape, or `null` for one this version cannot make.
 */
/**
 * A particle collider's flat shape, or `null` for one nothing can make, which sends the component to
 * the hole for what this version cannot read, exactly as a physics shape does.
 */
const parseParticleShape2d = (value: unknown): TParticleColliderShape2d | null => {
    const shape = asRecord(value);
    switch (shape?.kind) {
        case 'rect': return { kind: 'rect', width: Math.max(0, asNumber(shape.width, 0)), height: Math.max(0, asNumber(shape.height, 0)) };
        case 'circle': return { kind: 'circle', radius: Math.max(0, asNumber(shape.radius, 0)) };
        case 'plane': return { kind: 'plane' };
        default: return null;
    }
};

/**
 * The same for a collider in three dimensions.
 */
const parseParticleShape3d = (value: unknown): TParticleColliderShape3d | null => {
    const shape = asRecord(value);
    switch (shape?.kind) {
        case 'box': {
            const size = Array.isArray(shape.size) ? shape.size : [];
            return { kind: 'box', size: [0, 1, 2].map((axis) => Math.max(0, asNumber(size[axis], 0))) as [number, number, number] };
        }
        case 'sphere': return { kind: 'sphere', radius: Math.max(0, asNumber(shape.radius, 0)) };
        case 'plane': return { kind: 'plane' };
        default: return null;
    }
};

/**
 * The area a sound fills, or `undefined` when the file names none or one no version can make. Its
 * shapes are the particle colliders', flat and in depth, told apart by their name.
 */
const parseSoundZone = (value: unknown): TSoundZone | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    const kind = asRecord(raw.shape)?.kind;
    const shape = kind === 'rect' || kind === 'circle' ? parseParticleShape2d(raw.shape) : parseParticleShape3d(raw.shape);
    return shape === null ? undefined : { shape, fade: Math.max(0, asNumber(raw.fade, 0)) };
};

/**
 * Which way a sound is loudest, or `undefined` when the file gives none.
 */
const parseSoundCone = (value: unknown): TSoundCone | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    return {
        inner: asNumber(raw.inner, 360),
        outer: asNumber(raw.outer, 360),
        outerVolume: Math.min(1, Math.max(0, asNumber(raw.outerVolume, 0))),
    };
};

/**
 * The channel a sound holds down while it plays, or `undefined` when the file gives none or one with
 * no channel to hold down.
 */
const parseSoundDuck = (value: unknown): TSoundDuck | undefined => {
    const raw = asRecord(value);
    const channel = asString(raw?.channel, '');
    if (raw === null || channel === '') {
        return undefined;
    }
    return {
        channel,
        to: Math.min(1, Math.max(0, asNumber(raw.to, 0.3))),
        ...optionalNumber(raw, 'fade'),
        ...optionalNumber(raw, 'release'),
    };
};

const parseCollider2d = (value: unknown): TCollider2d | null => {
    const raw = asRecord(value);
    if (raw === null) {
        return null;
    }
    if (raw.shape === 'rect') {
        return { shape: 'rect', width: asNumber(raw.width, 0), height: asNumber(raw.height, 0) };
    }
    if (raw.shape === 'circle') {
        return { shape: 'circle', radius: asNumber(raw.radius, 0) };
    }
    if (raw.shape === 'polygon') {
        const points = asArray(raw.vertices)
            .map((point) => asArray(point))
            .filter((point) => point.length >= 2)
            .map((point): [number, number] => [asNumber(point[0], 0), asNumber(point[1], 0)]);
        // Three points or it is not a shape, and a backend handed two would either refuse or
        // make something nobody asked for.
        return points.length < 3 ? null : { shape: 'polygon', vertices: points };
    }
    return null;
};

/** A shape's own turn inside its object, as written: three angles, or nothing when there are not three. */
const shapeTurn = (raw: Record<string, unknown>): { rotation?: [number, number, number] } => {
    const turn = asArray(raw.rotation);
    return turn.length === 3 ? { rotation: [asNumber(turn[0], 0), asNumber(turn[1], 0), asNumber(turn[2], 0)] } : {};
};

/**
 * A collider's shape in three dimensions, or `null` for one this version cannot make.
 */
const parseCollider3d = (value: unknown): TCollider3d | null => {
    const raw = asRecord(value);
    if (raw === null) {
        return null;
    }
    if (raw.shape === 'box') {
        const size = asArray(raw.size);
        return { shape: 'box', size: [asNumber(size[0], 0), asNumber(size[1], 0), asNumber(size[2], 0)] };
    }
    if (raw.shape === 'sphere') {
        return { shape: 'sphere', radius: asNumber(raw.radius, 0) };
    }
    if (raw.shape === 'capsule') {
        // Along X or Z when it says so; anything else stands on Y, and is written as it always was.
        const axis = raw.axis === 'x' || raw.axis === 'z' ? { axis: raw.axis as 'x' | 'z' } : {};
        return { shape: 'capsule', radius: asNumber(raw.radius, 0), height: asNumber(raw.height, 0), ...axis };
    }
    if (raw.shape === 'hull' || raw.shape === 'mesh') {
        const geometry = asString(raw.geometry, '');
        return geometry === '' ? null : { shape: raw.shape, geometry };
    }
    return null;
};

/**
 * What a collider is made of, filled in from the defaults for anything the file leaves out.
 */
const parseSurface = (raw: Record<string, unknown>): Partial<TPhysicsSurface> => ({
    // Called `restitution` up to 0.5, and a file saved then still says so.
    ...(typeof raw.restitution === 'number' && Number.isFinite(raw.restitution) ? { bounce: raw.restitution } : {}),
    ...optionalNumber(raw, 'bounce'),
    ...optionalNumber(raw, 'friction'),
    ...optionalNumber(raw, 'density'),
    ...optionalBoolean(raw, 'sensor'),
    ...optionalNumber(raw, 'layer'),
    ...optionalNumber(raw, 'collidesWith'),
});

/**
 * A retro collider's shape, or `null` for one it cannot have: a retro body has no polygons.
 */
const parseRetroCollider2d = (value: unknown): TRetroCollider2d | null => {
    const raw = asRecord(value);
    if (raw === null) {
        return null;
    }
    if (raw.shape === 'rect') {
        return { shape: 'rect', width: asNumber(raw.width, 0), height: asNumber(raw.height, 0) };
    }
    if (raw.shape === 'circle') {
        return { shape: 'circle', radius: asNumber(raw.radius, 0) };
    }
    return null;
};

/**
 * How a retro body moves and what it is made of, for the defaults to fill in what the file leaves
 * out. `maxSpeed` is `null` written down for no limit, and anything else not a pair of numbers is
 * read the same way.
 */
const parseRetroSurface = (raw: Record<string, unknown>): Partial<Omit<TRetroBody2d, '_type' | 'id' | 'name' | 'body' | 'collider' | 'solidSides'>> & { solidSides?: Partial<TRetroBody2d['solidSides']> } => {
    // A number, or a pair for each axis.
    const numberOrPair = (value: unknown): number | { x: number; y: number } | undefined => {
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        const pair = asRecord(value);
        return pair === null ? undefined : { x: asNumber(pair.x, 0), y: asNumber(pair.y, 0) };
    };
    const bounce = numberOrPair(raw.bounce);
    const max = numberOrPair(raw.maxSpeed);
    const sides = asRecord(raw.solidSides);
    return {
        ...optionalBoolean(raw, 'enabled'),
        ...(bounce !== undefined ? { bounce } : {}),
        ...optionalNumber(raw, 'drag'),
        ...(max !== undefined ? { maxSpeed: max } : {}),
        ...optionalNumber(raw, 'gravityScale'),
        ...optionalNumber(raw, 'mass'),
        ...optionalBoolean(raw, 'pushable'),
        ...(sides !== null
            ? { solidSides: { ...optionalBoolean(sides, 'up'), ...optionalBoolean(sides, 'down'), ...optionalBoolean(sides, 'left'), ...optionalBoolean(sides, 'right') } }
            : {}),
        ...(raw.bounds !== undefined ? { bounds: asOneOf(raw.bounds, ['pass', 'stop', 'wrap'] as const, 'pass') } : {}),
        ...optionalNumber(raw, 'carries'),
        ...optionalBoolean(raw, 'sensor'),
        ...optionalNumber(raw, 'layer'),
        ...optionalNumber(raw, 'collidesWith'),
    };
};

const NINE_SLICE_MODES = ['stretch', 'tile', 'tile-fit'] as const;

/**
 * How far in a panel's corners end: one number for every edge, or each edge. Four, whichever was
 * written, as `createNineSlice` keeps them.
 */
const parseBorders = (raw: unknown): TNineSliceBorders => {
    if (typeof raw === 'number' && Number.isFinite(raw)) return { left: raw, top: raw, right: raw, bottom: raw };
    const edges = asRecord(raw) ?? {};
    return { left: asNumber(edges.left, 0), top: asNumber(edges.top, 0), right: asNumber(edges.right, 0), bottom: asNumber(edges.bottom, 0) };
};

/**
 * How a panel fills, one way for both axes or one each; left out for the plain stretch.
 */
const parseNineSliceMode = (raw: unknown): TNineSliceComponent['mode'] => {
    if (typeof raw === 'string') {
        const mode = asOneOf(raw, NINE_SLICE_MODES, 'stretch');
        return mode === 'stretch' ? undefined : mode;
    }
    const axes = asRecord(raw);
    if (axes === null) return undefined;
    return { x: asOneOf(axes.x, NINE_SLICE_MODES, 'stretch'), y: asOneOf(axes.y, NINE_SLICE_MODES, 'stretch') };
};

/**
 * What a picture in a document sees from outside itself. `"scene"` is what `'3d'` was called when
 * the document was saved: it meant the models then, and that is all it will ever mean.
 */
const seesOf = (value: unknown, key: string): '3d' | 'world' | undefined => {
    if (value === 'scene') {
        console.warn(`[NacatamalOn] scene: the picture '${key}' says it sees "scene", which is called '3d' now. It is read as '3d', and saving the scene writes it.`);
        return '3d';
    }
    return value === '3d' || value === 'world' ? value : undefined;
};

/**
 * A view's filter, its tags and the kinds this version knows; `undefined` for one that names nothing.
 * A kind it does not know is said once and left out, rather than refusing the whole scene.
 */
const viewFilterOf = (value: unknown, key: string): TViewFilterDoc | undefined => {
    const raw = asRecord(value);
    if (raw === null) {
        return undefined;
    }
    const tags = tagsOf(raw.tags).tags;
    const kinds: string[] = [];
    for (const kind of asArray(raw.kinds)) {
        if (typeof kind === 'string' && VIEW_KINDS.has(kind)) {
            kinds.push(kind);
        } else {
            console.warn(`[NacatamalOn] scene: the view '${key}' names the kind ${JSON.stringify(kind)}, which is not a kind of drawing. It is left out of its filter; name one of ${[...VIEW_KINDS].map((one) => `'${one}'`).join(', ')}, or open the scene with the version that wrote it.`);
        }
    }
    // Naming nothing is kept as it is: an `only` that names nothing takes in nothing.
    return { ...(tags !== undefined ? { tags } : {}), ...(kinds.length > 0 ? { kinds } : {}) };
};

/**
 * One component, or `null` when this version has no idea what it is.
 *
 * `null` does **not** mean thrown away: the caller keeps the entry verbatim, so a component from a
 * newer engine survives being opened and saved here. Losing it would quietly rewrite somebody's
 * file, which is a worse outcome than not drawing it.
 */
const parseComponent = (value: unknown): TComponentDoc | null => {
    const raw = asRecord(value);
    if (raw === null || typeof raw.type !== 'string') {
        return null;
    }
    const id = asString(raw.id, nanoId());

    switch (raw.type) {
        case 'sprite': {
            const material = parseMaterial(raw.material);
            const uniforms = parseUniforms(raw.uniforms);
            const place = parseTransform2d(raw.transform);
            return {
                type: 'sprite',
                id,
                ...(place !== undefined ? { transform: place } : {}),
                texture: typeof raw.texture === 'string' ? raw.texture : null,
                ...optionalString(raw, 'atlas'),
                ...optionalNumber(raw, 'frame'),
                ...(parseSpriteAnimation(raw.animation) !== undefined ? { animation: parseSpriteAnimation(raw.animation) } : {}),
                ...optionalNumber(raw, 'width'),
                ...optionalNumber(raw, 'height'),
                tint: asColor(raw.tint, WHITE),
                ...(parsePoint(raw.anchor) !== undefined ? { anchor: parsePoint(raw.anchor) } : {}),
                ...(parsePoint(raw.pivot) !== undefined ? { pivot: parsePoint(raw.pivot) } : {}),
                ...(parsePoint(raw.uvOffset) !== undefined ? { uvOffset: parsePoint(raw.uvOffset) } : {}),
                ...(parsePoint(raw.uvScale) !== undefined ? { uvScale: parsePoint(raw.uvScale) } : {}),
                ...optionalBoolean(raw, 'flipX'),
                ...optionalBoolean(raw, 'flipY'),
                ...optionalBoolean(raw, 'smooth'),
                ...(raw.blend === 'additive' ? { blend: 'additive' as const } : {}),
                // `repeat` and `repeatOffset` up to 0.5, and a file saved then still says so.
                ...(typeof raw.repeat === 'boolean' ? { tile: raw.repeat } : {}),
                ...optionalBoolean(raw, 'tile'),
                ...(parsePoint(raw.tileOffset ?? raw.repeatOffset) !== undefined ? { tileOffset: parsePoint(raw.tileOffset ?? raw.repeatOffset) } : {}),
                ...(parsePoint(raw.parallax) !== undefined ? { parallax: parsePoint(raw.parallax) } : {}),
                ...optionalBoolean(raw, 'visible'),
                ...optionalNumber(raw, 'zIndex'),
                ...(material !== undefined ? { material } : {}),
                ...(uniforms !== undefined ? { uniforms } : {}),
            };
        }
        case 'nine-slice': {
            const material = parseMaterial(raw.material);
            const uniforms = parseUniforms(raw.uniforms);
            const place = parseTransform2d(raw.transform);
            const mode = parseNineSliceMode(raw.mode);
            return {
                type: 'nine-slice',
                id,
                ...(place !== undefined ? { transform: place } : {}),
                texture: typeof raw.texture === 'string' ? raw.texture : null,
                ...optionalString(raw, 'atlas'),
                ...optionalNumber(raw, 'frame'),
                ...(parsePoint(raw.uvOffset) !== undefined ? { uvOffset: parsePoint(raw.uvOffset) } : {}),
                ...(parsePoint(raw.uvScale) !== undefined ? { uvScale: parsePoint(raw.uvScale) } : {}),
                width: asNumber(raw.width, 32),
                height: asNumber(raw.height, 32),
                slice: parseBorders(raw.slice),
                ...(mode !== undefined ? { mode } : {}),
                tint: asColor(raw.tint, WHITE),
                ...(parsePoint(raw.anchor) !== undefined ? { anchor: parsePoint(raw.anchor) } : {}),
                ...(parsePoint(raw.pivot) !== undefined ? { pivot: parsePoint(raw.pivot) } : {}),
                ...optionalBoolean(raw, 'smooth'),
                ...(raw.blend === 'additive' ? { blend: 'additive' as const } : {}),
                ...(parsePoint(raw.parallax) !== undefined ? { parallax: parsePoint(raw.parallax) } : {}),
                ...optionalBoolean(raw, 'visible'),
                ...optionalNumber(raw, 'zIndex'),
                ...(material !== undefined ? { material } : {}),
                ...(uniforms !== undefined ? { uniforms } : {}),
            };
        }
        case 'text': {
            const style = asRecord(raw.style) ?? {};
            const material = parseMaterial(raw.material);
            const uniforms = parseUniforms(raw.uniforms);
            const place = parseTransform2d(raw.transform);
            return {
                type: 'text',
                id,
                ...(place !== undefined ? { transform: place } : {}),
                text: asString(raw.text, ''),
                font: asString(raw.font, ''),
                style: {
                    ...optionalNumber(style, 'fontSize'),
                    ...(style.align !== undefined ? { align: asOneOf(style.align, ['left', 'center', 'right'] as const, 'left') } : {}),
                    ...optionalNumber(style, 'letterSpacing'),
                    ...optionalNumber(style, 'lineSpacing'),
                    ...optionalNumber(style, 'maxWidth'),
                },
                tint: asColor(raw.tint, WHITE),
                ...(parsePoint(raw.anchor) !== undefined ? { anchor: parsePoint(raw.anchor) } : {}),
                ...(parsePoint(raw.pivot) !== undefined ? { pivot: parsePoint(raw.pivot) } : {}),
                ...optionalBoolean(raw, 'smooth'),
                ...(raw.blend === 'additive' ? { blend: 'additive' as const } : {}),
                ...(parsePoint(raw.parallax) !== undefined ? { parallax: parsePoint(raw.parallax) } : {}),
                ...optionalBoolean(raw, 'visible'),
                ...optionalNumber(raw, 'zIndex'),
                ...optionalNumber(raw, 'reveal'),
                ...optionalNumber(raw, 'revealLetters'),
                ...(raw.rich === true ? { rich: true } : {}),
                ...(typeof raw.icons === 'string' && raw.icons !== '' ? { icons: raw.icons } : {}),
                ...(typeof raw.textKey === 'string' && raw.textKey.trim() !== '' ? { textKey: raw.textKey.trim() } : {}),
                ...parseTextValues(raw.textValues),
                ...(material !== undefined ? { material } : {}),
                ...(uniforms !== undefined ? { uniforms } : {}),
            };
        }
        case 'mesh': {
            const uniforms = parseUniforms(raw.uniforms);
            const place = raw.transform === undefined ? null : parseTransform(raw.transform);
            return {
                type: 'mesh',
                id,
                ...(place !== null ? { transform: place } : {}),
                geometry: asString(raw.geometry, ''),
                material: parseMeshMaterial(raw.material),
                ...(uniforms !== undefined ? { uniforms } : {}),
                ...optionalBoolean(raw, 'visible'),
                ...optionalNumber(raw, 'zIndex'),
                ...optionalBoolean(raw, 'castShadow'),
                ...optionalBoolean(raw, 'alwaysDrawn'),
                ...optionalNumber(raw, 'boundsMargin'),
            };
        }
        case 'tilemap': {
            const transform = parseTransform2d(raw.transform);
            const layers = parseLayers(raw.layers);
            return {
                type: 'tilemap',
                id,
                map: asString(raw.map, ''),
                ...(transform !== undefined ? { transform } : {}),
                ...(raw.tint !== undefined ? { tint: asColor(raw.tint, WHITE) } : {}),
                ...optionalBoolean(raw, 'smooth'),
                ...(layers !== undefined ? { layers } : {}),
            };
        }
        case 'particles':
        case 'particles-3d': {
            const overrides = asRecord(raw.overrides);
            const scales = overrides === null ? undefined : {
                ...optionalNumber(overrides, 'rateScale'),
                ...optionalNumber(overrides, 'sizeScale'),
                ...optionalNumber(overrides, 'speedScale'),
                ...optionalNumber(overrides, 'lifeScale'),
            };
            // Everything but the placement reads the same in both dimensions.
            const emitter = {
                name: asString(raw.name, ''),
                effect: asString(raw.effect, ''),
                tint: asColor(raw.tint, WHITE),
                alpha: asNumber(raw.alpha, 1),
                autoplay: asBoolean(raw.autoplay, true),
                seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? raw.seed : null,
                ...(scales !== undefined && Object.keys(scales).length > 0 ? { overrides: scales } : {}),
                ...optionalBoolean(raw, 'smooth'),
                ...optionalBoolean(raw, 'visible'),
                ...optionalNumber(raw, 'zIndex'),
            };
            if (raw.type === 'particles-3d') {
                const place = raw.transform === undefined ? null : parseTransform(raw.transform);
                return { type: 'particles-3d', id, ...(place !== null ? { transform: place } : {}), ...emitter };
            }
            const place = parseTransform2d(raw.transform);
            return { type: 'particles', id, ...(place !== undefined ? { transform: place } : {}), ...emitter };
        }
        case 'camera-2d': {
            const place = asRecord(raw.transform) ?? {};
            return {
                type: 'camera-2d',
                id,
                transform: { x: asNumber(place.x, 0), y: asNumber(place.y, 0), rotation: asNumber(place.rotation, 0) },
                zoom: asNumber(raw.zoom, 1),
                // Between 0 and 1, and only when it shares anything out: 0 is what a camera always did.
                ...(asNumber(raw.spare, 0) > 0 ? { spare: Math.min(1, asNumber(raw.spare, 0)) } : {}),
            };
        }
        case 'camera-3d': {
            return {
                type: 'camera-3d',
                id,
                projection: asOneOf(raw.projection, ['perspective', 'orthographic'] as const, 'perspective'),
                transform: parseTransform(raw.transform) ?? parseTransform({})!,
                fov: asNumber(raw.fov, 60),
                near: asNumber(raw.near, 0.1),
                far: asNumber(raw.far, 1000),
                zoom: asNumber(raw.zoom, 1),
                ...(raw.follow2d === true ? { follow2d: true } : {}),
                ...(asNumber(raw.spare, 0) > 0 ? { spare: Math.min(1, asNumber(raw.spare, 0)) } : {}),
            };
        }
        case 'fog': {
            return {
                type: 'fog',
                id,
                color: asColor(raw.color, BLACK),
                near: asNumber(raw.near, 10),
                far: asNumber(raw.far, 100),
                ...(raw.distance === false ? { distance: false } : {}),
                ...(raw.height === undefined ? {} : (() => {
                    const height = asRecord(raw.height) ?? {};
                    const top = asNumber(height.top, 0);
                    return {
                        height: {
                            top,
                            bottom: asNumber(height.bottom, top - 10),
                            ...(height.enabled === false ? { enabled: false } : {}),
                        },
                    };
                })()),
                ...(raw.enabled === false ? { enabled: false } : {}),
            };
        }
        case 'light': {
            const kind = asOneOf(raw.kind, ['directional', 'point', 'spot', 'rect', 'ambient', 'point-2d', 'ambient-2d'] as const, 'directional');
            const place = asRecord(raw.transform);
            return {
                type: 'light',
                id,
                kind,
                color: asColor(raw.color, WHITE),
                intensity: asNumber(raw.intensity, 1),
                ...(kind !== 'ambient' && kind !== 'ambient-2d' && place !== null ? {
                    transform: {
                        x: asNumber(place.x, 0),
                        y: asNumber(place.y, 0),
                        z: asNumber(place.z, 0),
                        rotationX: asNumber(place.rotationX, 0),
                        rotationY: asNumber(place.rotationY, 0),
                    },
                } : {}),
                ...(kind !== 'ambient' && kind !== 'ambient-2d' && kind !== 'point-2d' ? { ambient: asNumber(raw.ambient, 0) } : {}),
                ...(kind === 'ambient' && asRecord(raw.ground) !== null ? { ground: asColor(raw.ground, WHITE) } : {}),
                ...(kind === 'point' || kind === 'spot' || kind === 'rect' ? { range: asNumber(raw.range, 10) } : {}),
                ...(kind === 'point-2d' ? { radius: asNumber(raw.radius, 128), falloff: asNumber(raw.falloff, 1) } : {}),
                ...(kind === 'rect' ? { width: asNumber(raw.width, 1), height: asNumber(raw.height, 1) } : {}),
                ...(kind === 'spot' ? { angle: asNumber(raw.angle, Math.PI / 6), penumbra: asNumber(raw.penumbra, 0.1) } : {}),
                // Read for every kind, including a bulb that can never cast: what was written is
                // what comes back. Dropping it here would rewrite somebody's file the first time
                // it was opened and saved, which is the one thing this reader must never do.
                ...optionalBoolean(raw, 'castShadow'),
                ...optionalNumber(raw, 'shadowBias'),
                ...optionalNumber(raw, 'shadowStrength'),
                ...(kind === 'directional' ? optionalNumber(raw, 'shadowArea') : {}),
                ...(kind === 'directional' ? optionalNumber(raw, 'shadowDistance') : {}),
            };
        }
        case 'particle-collider-2d': {
            const shape = parseParticleShape2d(raw.shape);
            return shape === null ? null : { type: 'particle-collider-2d', id, shape, ...optionalBoolean(raw, 'enabled') };
        }
        case 'particle-collider-3d': {
            const shape = parseParticleShape3d(raw.shape);
            return shape === null ? null : { type: 'particle-collider-3d', id, shape, ...optionalBoolean(raw, 'enabled') };
        }
        case 'sprite-texture': {
            // Without a name nothing could show it, and without a size there is nothing to draw
            // into: kept aside as unreadable rather than guessed at.
            const key = asString(raw.key, '');
            const width = asNumber(raw.width, 0);
            const height = asNumber(raw.height, 0);
            if (key === '' || width < 1 || height < 1) {
                return null;
            }
            const sees = seesOf(raw.sees, key);
            const hide = viewFilterOf(raw.hide, key);
            const only = viewFilterOf(raw.only, key);
            return {
                type: 'sprite-texture',
                id,
                key,
                width,
                height,
                background: asColor(raw.background, BLACK),
                ...(sees !== undefined ? { sees } : {}),
                ...(sees === 'world' && hide !== undefined ? { hide } : {}),
                ...(sees === 'world' && only !== undefined ? { only } : {}),
                // What making the picture would refuse is left out, so one bad number does not take
                // the screen away.
                ...(raw.pointer === true && sees !== 'world' ? { pointer: true } : {}),
                ...(typeof raw.pointerThrough === 'string' && raw.pointerThrough !== '' ? { pointerThrough: raw.pointerThrough } : {}),
                ...(asNumber(raw.pointerDistance, 0) > 0 ? { pointerDistance: asNumber(raw.pointerDistance, 0) } : {}),
                ...(asNumber(raw.fps, 0) > 0 ? { fps: asNumber(raw.fps, 0) } : {}),
            };
        }
        case 'physics-body-2d': {
            // `null` written down: a body whose shapes are the collision shapes under it.
            const collider = raw.collider === null ? null : parseCollider2d(raw.collider);
            // A shape nothing can make goes to the hole for what this version cannot read, so it
            // comes back out of the file untouched instead of being dropped or guessed at.
            if (collider === null && raw.collider !== null) {
                return null;
            }
            // Completed with the same factory a scene in code goes through, so a file written
            // before a field existed opens with that field's default rather than with an
            // `undefined` each adapter would read its own way.
            const { _type, ...rest } = createPhysicsBody2d({
                id,
                name: asString(raw.name, 'Body'),
                body: asOneOf(raw.body, ['static', 'dynamic', 'kinematic'] as const, 'static'),
                collider,
                ...parseSurface(raw),
            });
            return { type: 'physics-body-2d', ...rest };
        }
        case 'physics-body-3d': {
            const collider = raw.collider === null ? null : parseCollider3d(raw.collider);
            if (collider === null && raw.collider !== null) {
                return null;
            }
            const offset = asArray(raw.offset);
            const { _type, ...rest } = createPhysicsBody3d({
                id,
                name: asString(raw.name, 'Body'),
                body: asOneOf(raw.body, ['static', 'dynamic', 'kinematic'] as const, 'static'),
                collider,
                ...(raw.offset !== undefined
                    ? { offset: [asNumber(offset[0], 0), asNumber(offset[1], 0), asNumber(offset[2], 0)] as [number, number, number] }
                    : {}),
                ...shapeTurn(raw),
                ...parseSurface(raw),
            });
            return { type: 'physics-body-3d', ...rest };
        }
        case 'collision-shape-2d': {
            const collider = parseCollider2d(raw.collider);
            if (collider === null) {
                return null;
            }
            // Only the surface it says of its own: what it leaves out is its body's.
            const { _type, ...rest } = createCollisionShape2d({ id, name: asString(raw.name, 'Shape'), collider, ...parseSurface(raw) });
            return { type: 'collision-shape-2d', ...rest };
        }
        case 'collision-shape-3d': {
            const collider = parseCollider3d(raw.collider);
            if (collider === null) {
                return null;
            }
            const offset = asArray(raw.offset);
            const { _type, ...rest } = createCollisionShape3d({
                id,
                name: asString(raw.name, 'Shape'),
                collider,
                ...(raw.offset !== undefined
                    ? { offset: [asNumber(offset[0], 0), asNumber(offset[1], 0), asNumber(offset[2], 0)] as [number, number, number] }
                    : {}),
                ...shapeTurn(raw),
                ...parseSurface(raw),
            });
            return { type: 'collision-shape-3d', ...rest };
        }
        case 'character-body-3d': {
            // Always a capsule: anything else is kept whole in the hole for what cannot be read.
            const collider = parseCollider3d(raw.collider);
            if (collider === null || collider.shape !== 'capsule') {
                return null;
            }
            const offset = asArray(raw.offset);
            const { _type, ...rest } = createCharacter3d({
                id,
                name: asString(raw.name, 'Character'),
                collider,
                ...(raw.offset !== undefined
                    ? { offset: [asNumber(offset[0], 0), asNumber(offset[1], 0), asNumber(offset[2], 0)] as [number, number, number] }
                    : {}),
                ...optionalNumber(raw, 'slopeLimit'),
                ...(typeof raw.gravity === 'number' && Number.isFinite(raw.gravity) ? { gravity: raw.gravity } : {}),
                ...optionalNumber(raw, 'layer'),
                ...optionalNumber(raw, 'collidesWith'),
            });
            return { type: 'character-body-3d', ...rest };
        }
        case 'retro-body-2d': {
            const collider = parseRetroCollider2d(raw.collider);
            // Kept whole in the hole for what this version cannot read, like a flat collider's.
            if (collider === null) {
                return null;
            }
            const { _type, ...rest } = createRetroBody2d({
                id,
                name: asString(raw.name, 'Body'),
                body: asOneOf(raw.body, ['static', 'dynamic', 'kinematic'] as const, 'static'),
                collider,
                ...parseRetroSurface(raw),
            });
            return { type: 'retro-body-2d', ...rest };
        }
        case 'retro-world-2d': {
            const gravity = asRecord(raw.gravity) ?? {};
            const bounds = asRecord(raw.bounds);
            return {
                type: 'retro-world-2d',
                id,
                gravity: { x: asNumber(gravity.x, 0), y: asNumber(gravity.y, 900) },
                bounds: bounds === null
                    ? null
                    : { x: asNumber(bounds.x, 0), y: asNumber(bounds.y, 0), width: asNumber(bounds.width, 0), height: asNumber(bounds.height, 0) },
                timeScale: asNumber(raw.timeScale, 1),
            };
        }
        case 'physics-world-2d': {
            const gravity = asRecord(raw.gravity) ?? {};
            return {
                type: 'physics-world-2d',
                id,
                gravity: { x: asNumber(gravity.x, 0), y: asNumber(gravity.y, 900) },
            };
        }
        case 'physics-world-3d': {
            const gravity = asRecord(raw.gravity) ?? {};
            return {
                type: 'physics-world-3d',
                id,
                gravity: { x: asNumber(gravity.x, 0), y: asNumber(gravity.y, -9.81), z: asNumber(gravity.z, 0) },
            };
        }
        case 'store': {
            const ref = asString(raw.ref, '');
            // A link naming nothing can never be followed, so it goes to the hole for what this
            // version cannot read rather than coming back as a link to nowhere.
            return ref === '' ? null : { type: 'store', id, ref };
        }
        case 'sound': {
            const audio = asString(raw.audio, '');
            // A sound naming no file is a sound nothing could ever play, so it goes to the hole
            // with the components this version does not understand rather than being restored as
            // silence nobody can see.
            if (audio === '') {
                return null;
            }
            return {
                type: 'sound',
                id,
                audio,
                ...optionalNumber(raw, 'volume'),
                ...optionalBoolean(raw, 'loop'),
                ...optionalNumber(raw, 'loopStart'),
                ...optionalNumber(raw, 'loopEnd'),
                ...optionalNumber(raw, 'rate'),
                ...optionalNumber(raw, 'pan'),
                ...optionalString(raw, 'channel'),
                ...optionalBoolean(raw, 'autoplay'),
                ...optionalBoolean(raw, 'spatial'),
                ...optionalNumber(raw, 'refDistance'),
                ...optionalNumber(raw, 'maxDistance'),
                ...(parseSoundCone(raw.cone) !== undefined ? { cone: parseSoundCone(raw.cone) } : {}),
                ...(parseSoundZone(raw.zone) !== undefined ? { zone: parseSoundZone(raw.zone) } : {}),
                ...(parseSoundDuck(raw.duck) !== undefined ? { duck: parseSoundDuck(raw.duck) } : {}),
            };
        }
        case 'music': {
            // A layer with no file cannot play and a layer with no name cannot be moved, so either
            // is left out; music left with no layers is music nothing could play, and goes to the
            // hole with the rest of what this version cannot read.
            const layers = asArray(raw.layers).flatMap((entry) => {
                const layer = asRecord(entry);
                const name = asString(layer?.name, '');
                const audio = asString(layer?.audio, '');
                return layer === null || name === '' || audio === '' ? [] : [{ name, audio, ...optionalNumber(layer, 'volume') }];
            });
            if (layers.length === 0) {
                return null;
            }
            return {
                type: 'music',
                id,
                layers,
                ...optionalNumber(raw, 'volume'),
                ...optionalString(raw, 'channel'),
                ...optionalBoolean(raw, 'autoplay'),
                ...optionalNumber(raw, 'fadeIn'),
                ...optionalNumber(raw, 'fadeOut'),
                ...optionalNumber(raw, 'loopStart'),
                ...optionalNumber(raw, 'loopEnd'),
                ...optionalNumber(raw, 'bpm'),
                ...optionalNumber(raw, 'beatsPerBar'),
                ...optionalNumber(raw, 'firstBeat'),
            };
        }
        case 'song': {
            // A song naming no file is one nothing could ever play, so it goes to the hole with the
            // rest of what this version cannot read.
            const song = asString(raw.song, '');
            if (song === '') {
                return null;
            }
            const voicesRaw = asRecord(raw.voices);
            const voices: Partial<Record<TSongVoiceName, number>> = {};
            for (const name of SONG_VOICES) {
                const volume = voicesRaw?.[name];
                if (typeof volume === 'number' && Number.isFinite(volume)) {
                    voices[name] = volume;
                }
            }
            const panRaw = asRecord(raw.pan);
            const pan: Partial<Record<TSongVoiceName, number>> = {};
            for (const name of SONG_VOICES) {
                const value = panRaw?.[name];
                if (typeof value === 'number' && Number.isFinite(value)) {
                    pan[name] = value;
                }
            }
            return {
                type: 'song',
                id,
                song,
                ...optionalNumber(raw, 'volume'),
                ...optionalString(raw, 'channel'),
                ...optionalBoolean(raw, 'autoplay'),
                ...optionalNumber(raw, 'fadeIn'),
                ...optionalNumber(raw, 'fadeOut'),
                ...(Object.keys(voices).length > 0 ? { voices } : {}),
                ...(Object.keys(pan).length > 0 ? { pan } : {}),
                ...optionalNumber(raw, 'tempo'),
                ...optionalNumber(raw, 'transpose'),
            };
        }
        case 'motion': {
            // Like a song, a motion naming no file is one nothing could ever play.
            const motion = asString(raw.motion, '');
            if (motion === '') {
                return null;
            }
            return {
                type: 'motion',
                id,
                motion,
                ...optionalBoolean(raw, 'autoplay'),
                ...optionalBoolean(raw, 'loop'),
                ...optionalNumber(raw, 'speed'),
            };
        }
        case 'audio-listener':
            return { type: 'audio-listener', id, ...optionalBoolean(raw, 'enabled') };
        case 'ui':
            return { type: 'ui', id, ...parseUiStyle(raw) };
        case 'button':
            return { type: 'button', id, ...parseButtonOptions(raw) };
        case 'focus-scope':
            return { type: 'focus-scope', id, ...parseFocusScopeOptions(raw) };
        case 'progress':
            return { type: 'progress', id, ...parseProgressOptions(raw) };
        case 'slider':
            return { type: 'slider', id, ...parseSliderOptions(raw) };
        case 'selector':
            return { type: 'selector', id, ...parseSelectorOptions(raw) };
        case 'bind': {
            // One that does not say a store, a field and what it writes binds nothing: left out.
            const bind = parseUiBind(raw);
            return bind === null ? null : { type: 'bind', id, ...bind };
        }
        case 'follow':
            return { type: 'follow', id, ...uiFollowToDoc(parseUiFollow(raw)) };
        case 'list': {
            // One that does not say a store and a field shows no list: left out.
            const list = parseUiList(raw);
            return list === null ? null : { type: 'list', id, ...list };
        }
        case 'mask': {
            // A rectangle with a number missing is no rectangle, and a mask with neither one nor a
            // shape is kept as it is: it masks nothing until one is given.
            const area = asRecord(raw.rect);
            const sides = area === null ? [] : [area.x, area.y, area.width, area.height];
            const rect = sides.length === 4 && sides.every((side) => typeof side === 'number' && Number.isFinite(side))
                ? { x: sides[0] as number, y: sides[1] as number, width: sides[2] as number, height: sides[3] as number }
                : undefined;
            return {
                type: 'mask',
                id,
                ...(rect !== undefined ? { rect } : {}),
                ...(typeof raw.by === 'string' && raw.by !== '' ? { by: raw.by } : {}),
                ...(raw.channel === 'alpha' || raw.channel === 'luminance' ? { channel: raw.channel } : {}),
                ...optionalBoolean(raw, 'soft'),
                ...optionalBoolean(raw, 'invert'),
                ...optionalBoolean(raw, 'showShape'),
                ...optionalBoolean(raw, 'enabled'),
            };
        }
        case 'filter': {
            // Its effects are read as a project's chain is, keeping only what can run. A filter left
            // with none is no filter, and falls through to be kept as it was written.
            // A built-in is written by its key alone: the empty path the chain keeps for it is noise
            // in a scene.
            const effects = normalizePostChain(raw.effects).map(({ effect, ...rest }) => (rest.builtin !== undefined ? rest : { effect, ...rest }));
            if (effects.length === 0) {
                return null;
            }
            const area = asRecord(raw.rect);
            const sides = area === null ? [] : [area.x, area.y, area.width, area.height];
            const rect = sides.length === 4 && sides.every((side) => typeof side === 'number' && Number.isFinite(side))
                ? { x: sides[0] as number, y: sides[1] as number, width: sides[2] as number, height: sides[3] as number }
                : undefined;
            return {
                type: 'filter',
                id,
                effects,
                ...(rect !== undefined ? { rect } : {}),
                ...optionalNumber(raw, 'padding'),
                ...optionalBoolean(raw, 'enabled'),
            };
        }
        case 'shapes': {
            // Each shape read on its own: one that cannot be drawn is said and left out, and the rest
            // still are.
            const list = Array.isArray(raw.shapes) ? raw.shapes : [];
            const shapes: TShape[] = [];
            list.forEach((entry, at) => {
                const shape = readShape(entry);
                if (shape === null) {
                    console.warn(`[NacatamalOn] scene: shape ${at} of '${id}' is not one that can be drawn, so it is left out. Give it a type (rect, circle, ellipse, polygon, line), what that needs, and colours that are ones.`);
                    return;
                }
                shapes.push(shape);
            });
            const place = parseTransform2d(raw.transform);
            return {
                type: 'shapes',
                id,
                ...(place !== undefined ? { transform: place } : {}),
                shapes,
                tint: asColor(raw.tint, WHITE),
                ...(parsePoint(raw.parallax) !== undefined ? { parallax: parsePoint(raw.parallax) } : {}),
                ...optionalBoolean(raw, 'visible'),
                ...optionalNumber(raw, 'zIndex'),
            };
        }
        case 'script': {
            // A behaviour with no name is not an attachment to anything, so it falls through to the
            // hole where unreadable entries are kept and is written back out untouched.
            if (typeof raw.ref !== 'string' || raw.ref.length === 0) {
                return null;
            }
            const props = parseScriptProps(raw.props);
            return {
                type: 'script',
                id,
                ref: raw.ref,
                ...(Object.keys(props).length > 0 ? { props } : {}),
            };
        }
        case 'rules':
            return { type: 'rules', id, rules: parseRules(raw.rules) };
        default:
            return null;
    }
};

/**
 * The settings one attachment was saved with.
 *
 * Only the three kinds a form can produce survive; anything else in the file is left out rather
 * than passed on, because a behaviour reading it would get something its declared type says cannot
 * happen. Which keys should exist is the behaviour's to say, so a missing one is not a problem
 * here: it is filled from the behaviour's own default when the attachment is made.
 */
const parseScriptProps = (raw: unknown): TScriptProps => {
    const record = asRecord(raw);
    if (record === null) {
        return {};
    }
    const props: TScriptProps = {};
    for (const [key, value] of Object.entries(record)) {
        if (typeof value === 'string' || typeof value === 'boolean') {
            props[key] = value;
        } else if (typeof value === 'number' && Number.isFinite(value)) {
            props[key] = value;
        }
    }
    return props;
};

const parseAsset = (value: unknown): TAssetEntry | null => {
    const raw = asRecord(value);
    if (raw === null || typeof raw.type !== 'string' || typeof raw.key !== 'string') {
        return null;
    }
    const key = raw.key;

    if (raw.type === 'geometry') {
        const source = parseGeometrySource(raw.source, key);
        return source === null ? null : { type: 'geometry', key, source };
    }
    if (raw.type === 'font') {
        const src = asString(raw.src, key);
        return typeof raw.size === 'number' && Number.isFinite(raw.size) ? { type: 'font', key, src, size: raw.size } : { type: 'font', key, src };
    }
    if (raw.type === 'bitmap-font') {
        return { type: 'bitmap-font', key, json: asString(raw.json, ''), atlas: asString(raw.atlas, '') };
    }
    if (raw.type === 'texture') {
        return { type: 'texture', key, src: asString(raw.src, key), ...(raw.mipmaps === true ? { mipmaps: true as const } : {}) };
    }
    if (raw.type === 'plugin') {
        return typeof raw.kind === 'string' && raw.kind !== '' ? { type: 'plugin', kind: raw.kind, key, src: asString(raw.src, key) } : null;
    }
    if (raw.type === 'atlas' || raw.type === 'shader' || raw.type === 'particles' || raw.type === 'tilemap' || raw.type === 'audio' || raw.type === 'song' || raw.type === 'motion' || raw.type === 'machine') {
        // `src` defaults to the key, because for most of these they are the same string and a file
        // that only said it once meant both.
        return { type: raw.type, key, src: asString(raw.src, key) };
    }
    return null;
};

/**
 * A built shape's `uvs` and `uvScale`, as far as they make sense: a projection this version knows,
 * and a scale only with one, above 0. Anything else is left out, so the shape keeps its own picture
 * places rather than refusing the scene.
 */
const uvRecipe = (raw: Record<string, unknown>): TGeometryUvOptions => {
    if (typeof raw.uvs !== 'string' || !UV_PROJECTIONS.includes(raw.uvs as TUvProjection)) {
        return {};
    }
    const scale = typeof raw.uvScale === 'number' && Number.isFinite(raw.uvScale) && raw.uvScale > 0 ? { uvScale: raw.uvScale } : {};
    return { uvs: raw.uvs as TUvProjection, ...scale };
};

/**
 * A built shape's `bevel`, when its `size` is a number above 0: anything else is left out, and the
 * edges stay sharp. Whether it fits the shape is the hook's to say.
 */
const bevelRecipe = (raw: Record<string, unknown>): { bevel?: { size: number; segments?: number } } => {
    const bevel = asRecord(raw.bevel);
    return bevel !== null && typeof bevel.size === 'number' && Number.isFinite(bevel.size) && bevel.size > 0
        ? { bevel: { size: bevel.size, ...optionalNumber(bevel, 'segments') } }
        : {};
};

const parseGeometrySource = (value: unknown, key: string): TGeometrySource | null => {
    const raw = asRecord(value);
    if (raw === null || typeof raw.kind !== 'string') {
        return null;
    }
    switch (raw.kind) {
        case 'cube': return { kind: 'cube', ...optionalNumber(raw, 'width'), ...optionalNumber(raw, 'height'), ...optionalNumber(raw, 'depth'), ...bevelRecipe(raw), ...uvRecipe(raw) };
        case 'plane': return { kind: 'plane', ...optionalNumber(raw, 'width'), ...optionalNumber(raw, 'depth'), ...optionalNumber(raw, 'widthSegments'), ...optionalNumber(raw, 'depthSegments'), ...uvRecipe(raw) };
        case 'circle': return { kind: 'circle', ...optionalNumber(raw, 'radius'), ...optionalNumber(raw, 'segments'), ...uvRecipe(raw) };
        case 'uvSphere': return { kind: 'uvSphere', ...optionalNumber(raw, 'radius'), ...optionalNumber(raw, 'segments'), ...optionalNumber(raw, 'rings'), ...uvRecipe(raw) };
        case 'icoSphere': return { kind: 'icoSphere', ...optionalNumber(raw, 'radius'), ...optionalNumber(raw, 'subdivisions'), ...uvRecipe(raw) };
        case 'cylinder': return { kind: 'cylinder', ...optionalNumber(raw, 'radius'), ...optionalNumber(raw, 'height'), ...optionalNumber(raw, 'segments'), ...uvRecipe(raw) };
        case 'cone': return { kind: 'cone', ...optionalNumber(raw, 'radius'), ...optionalNumber(raw, 'height'), ...optionalNumber(raw, 'segments'), ...uvRecipe(raw) };
        case 'torus': return { kind: 'torus', ...optionalNumber(raw, 'radius'), ...optionalNumber(raw, 'tube'), ...optionalNumber(raw, 'radialSegments'), ...optionalNumber(raw, 'tubularSegments'), ...uvRecipe(raw) };
        case 'lathe': {
            // Each point a pair of numbers, the distance from the axis not below 0: a profile with
            // one that is not is not the shape it says, and is dropped whole rather than in part.
            const points = Array.isArray(raw.profile) ? raw.profile.map((point) => asRecord(point)) : [];
            const profile = points.flatMap((point) =>
                point !== null && typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0
                    ? [{ x: point.x, y: point.y }]
                    : []);
            return profile.length >= 2 && profile.length === points.length ? { kind: 'lathe', profile, ...optionalNumber(raw, 'segments'), ...optionalNumber(raw, 'startAngle'), ...optionalNumber(raw, 'arc'), ...optionalNumber(raw, 'creaseAngle'), ...uvRecipe(raw) } : null;
        }
        case 'extrude': {
            // Each outline whole or not at all, as a lathe's profile: one point that is not two
            // numbers makes it some other shape. Whether it crosses itself is the hook's to say.
            const ring = (value: unknown): Array<{ x: number; y: number }> | null => {
                if (!Array.isArray(value)) return null;
                const points = value.map((point) => asRecord(point));
                const kept = points.flatMap((point) =>
                    point !== null && typeof point.x === 'number' && typeof point.y === 'number' && Number.isFinite(point.x) && Number.isFinite(point.y)
                        ? [{ x: point.x, y: point.y }]
                        : []);
                return kept.length >= 3 && kept.length === points.length ? kept : null;
            };
            const outline = ring(raw.outline);
            const holes = raw.holes === undefined ? [] : Array.isArray(raw.holes) ? raw.holes.map(ring) : [null];
            if (outline === null || holes.some((hole) => hole === null)) return null;
            return {
                kind: 'extrude',
                outline,
                ...(holes.length > 0 ? { holes: holes as Array<Array<{ x: number; y: number }>> } : {}),
                ...optionalNumber(raw, 'depth'),
                ...bevelRecipe(raw),
                ...optionalNumber(raw, 'creaseAngle'),
                ...uvRecipe(raw),
            };
        }
        case 'gltf': {
            if (typeof raw.src !== 'string') return null;
            // A count or nothing: anything else would have to be guessed into some piece, and the
            // wrong piece looks right.
            const occurrence = raw.occurrence;
            if (occurrence !== undefined && !(typeof occurrence === 'number' && Number.isInteger(occurrence) && occurrence >= 0)) {
                console.warn(`[NacatamalOn] scene: the shape "${key}" asks for occurrence ${JSON.stringify(occurrence)} of its piece, which is no count, so it is not read. Give it a whole number from 0.`);
                return null;
            }
            // Only a reference with neither means the whole file. A number with no name, or a name
            // that is no text, is half a reference: taking the whole file for it would draw something
            // that looks right and is not.
            if (raw.node !== undefined && typeof raw.node !== 'string') {
                console.warn(`[NacatamalOn] scene: the shape "${key}" names its piece ${JSON.stringify(raw.node)}, which is no name, so it is not read. Give it the piece's name, or "" for one with none.`);
                return null;
            }
            if (occurrence !== undefined && raw.node === undefined) {
                console.warn(`[NacatamalOn] scene: the shape "${key}" says which piece of a name it is (occurrence ${occurrence}) but not the name, so it is not read. Give it a "node" too, "" for a piece with none.`);
                return null;
            }
            return {
                kind: 'gltf',
                src: raw.src,
                ...optionalString(raw, 'node'),
                ...(typeof occurrence === 'number' && occurrence > 0 ? { occurrence } : {}),
            };
        }
        default: return null;
    }
};

/**
 * The state a box was saved with, in the order the file lists it.
 *
 * An entry that is not an object, or has no `value`, is still kept as an entry holding `null`
 * rather than dropped, because **the position is the identity**: skipping a bad one would move
 * every entry after it one place up and hand their values to the wrong `useData`.
 */
const parseData = (raw: unknown): TDataEntry[] =>
    asArray(raw).map((entry) => {
        const record = asRecord(entry);
        const value = record === null ? null : record.value ?? null;
        const parsed: TDataEntry = typeof record?.by === 'string' && record.by.length > 0 ? { value, by: record.by } : { value };
        if (typeof record?.machine === 'string') {
            parsed.machine = record.machine;
        }
        return parsed;
    });

/**
 * Counts what a document said that this version could not use, so it is reported once and not per field.
 */
type TUnknowns = { components: string[]; assets: string[] };

const parseBox = (value: unknown, unknowns: TUnknowns): TBoxNode => {
    const raw = asRecord(value) ?? {};

    const components: TComponentDoc[] = [];
    const unsupported: unknown[] = [];
    for (const entry of asArray(raw.components)) {
        const component = parseComponent(entry);
        // A box takes part in a UI once: a second `ui` is left out rather than mixed into the first.
        // Nor is it a button, nor a group of buttons, twice.
        // One control at most: a second, of any kind, is left out.
        const control = (type: string): boolean => type === 'progress' || type === 'slider' || type === 'selector';
        if (component !== null && control(component.type) && components.some((kept) => control(kept.type))) {
            continue;
        }
        if (component !== null && (component.type === 'ui' || component.type === 'button' || component.type === 'focus-scope' || component.type === 'follow') && components.some((kept) => kept.type === component.type)) {
            continue;
        }
        if (component !== null) {
            components.push(component);
            continue;
        }
        // Kept rather than dropped: see `parseComponent`.
        unsupported.push(entry);
        const named = asRecord(entry);
        unknowns.components.push(typeof named?.type === 'string' ? named.type : '(no type)');
    }

    // Everything the file said about this box that is none of this version's business: a field from
    // a newer format, a marker some tool left. Kept whole and written back untouched.
    const extra: Record<string, unknown> = { ...(asRecord(raw.extra) ?? {}) };
    for (const [key, held] of Object.entries(raw)) {
        if (!BOX_KEYS.has(key)) {
            extra[key] = held;
        }
    }
    if (unsupported.length > 0) {
        extra[UNSUPPORTED_COMPONENTS] = unsupported;
    }

    return {
        id: asString(raw.id, nanoId()),
        name: asString(raw.name, 'Box'),
        ...tagsOf(raw.tags),
        transform: parseTransform(raw.transform),
        components,
        children: asArray(raw.children).map((child) => parseBox(child, unknowns)),
        ...(Array.isArray(raw.data) && raw.data.length > 0 ? { data: parseData(raw.data) } : {}),
        ...optionalBoolean(raw, 'visible'),
        ...optionalBoolean(raw, 'screenSpace'),
        ...anchorToOf(raw.anchorTo),
        ...optionalBoolean(raw, 'overlay'),
        ...optionalBoolean(raw, 'unlit2d'),
        ...optionalBoolean(raw, 'worldOffScreen'),
        ...(Object.keys(extra).length > 0 ? { extra } : {}),
    };
};

/**
 * A scene with nothing in it, which is what a file beyond saving comes back as.
 */
const emptyDoc = (name: string): TSceneDoc => ({
    format: SCENE_FORMAT,
    version: SCENE_VERSION,
    name,
    assets: [],
    root: { id: nanoId(), name, transform: null, components: [], children: [] },
});

/**
 * Reads a scene document, whatever state it is in.
 *
 * **Total and never throws.** A field that is missing, of the wrong shape or plain nonsense falls
 * back to its default and the scene still opens. A scene is written by tools and edited by hand, so
 * treating it as a promise would mean one typo costs you the level.
 *
 * What it does say out loud, once per document rather than once per field:
 *
 * - a file that is **not a scene of this engine**, which comes back empty, because carrying on would
 *   mean quietly presenting somebody else's file as an empty level;
 * - one written by a **newer version**, which is read anyway: most of it is still readable, and what
 *   is not is kept rather than lost;
 * - **components and assets this version does not know**, which are counted and named.
 *
 * Nothing is deleted on the way in. An unknown component is kept beside its box and an unknown field
 * is kept on it, so a document opened here and written back out again is the document that came in.
 *
 * @param value Whatever `JSON.parse` gave back.
 * @param src Where it came from, named in every warning. A game opens a dozen scenes and they all
 * fail the same way; a message that does not say which one costs you the afternoon.
 *
 * @returns The document. Always one: empty when the file could not be read as a scene at all.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const parseSceneDoc = (value: unknown, src: string): TSceneDoc => {
    const raw = asRecord(value);
    if (raw === null) {
        console.warn(`[NacatamalOn] scene "${src}": this is not a scene document at all. It opens empty.`);
        return emptyDoc('');
    }

    if (raw.format !== SCENE_FORMAT) {
        console.warn(`[NacatamalOn] scene "${src}": '${String(raw.format)}' is not a scene of this engine. It opens empty.`);
        return emptyDoc('');
    }
    if (typeof raw.version === 'number' && raw.version > SCENE_VERSION) {
        console.warn(`[NacatamalOn] scene "${src}": written by a newer version (${raw.version}). It is read anyway, and anything unknown in it is kept but not used.`);
    }

    const name = asString(raw.name, '');
    if (name === '') {
        console.warn(`[NacatamalOn] scene "${src}": it has no name, so nothing can start it. Give it a "name".`);
    }

    const unknowns: TUnknowns = { components: [], assets: [] };

    const assets: TAssetEntry[] = [];
    for (const entry of asArray(raw.assets)) {
        const asset = parseAsset(entry);
        if (asset === null) {
            const named = asRecord(entry);
            unknowns.assets.push(typeof named?.type === 'string' ? named.type : '(no type)');
            continue;
        }
        assets.push(asset);
    }

    const root = parseBox(raw.root, unknowns);

    if (unknowns.components.length > 0) {
        const kinds = [...new Set(unknowns.components)].join(', ');
        console.warn(`[NacatamalOn] scene "${src}": ${unknowns.components.length} component(s) of a kind this version does not know (${kinds}). They are not drawn, and they are kept so saving the scene does not lose them.`);
    }
    if (unknowns.assets.length > 0) {
        const kinds = [...new Set(unknowns.assets)].join(', ');
        console.warn(`[NacatamalOn] scene "${src}": ${unknowns.assets.length} asset(s) of a kind this version cannot load (${kinds}). Anything pointing at them draws without them.`);
    }

    return { format: SCENE_FORMAT, version: SCENE_VERSION, name, assets, root };
};
