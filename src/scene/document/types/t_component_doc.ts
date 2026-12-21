import type { TUiStyle } from '../../../ui/types/t_ui';
import type { TButtonOptions, TFocusScopeOptions } from '../../../ui/types/t_button';
import type { TUiFollowOptions } from '../../../ui/follow/types/t_ui_follow';
import type { TUiBindOptions } from '../../../ui/bind/types/t_ui_bind';
import type { TUiListOptions } from '../../../ui/list/types/t_ui_list';
import type { TProgressOptions, TSelectorOptions, TSliderOptions } from '../../../ui/controls/types/t_controls';
import type { TLightingLook, TStepLook } from '../../../shader_composer/surface/types';
import type { TRule } from '../../../rules/types/t_rule';
import type { TScriptProps } from '../../../scripts';
import type { TColor } from '../../../color';
import type { TTransform2d } from '../../../gameobjects/types/t_transform_2d';
import type { TCharacter3d, TCollisionShape2d, TCollisionShape3d, TPhysicsBody2d, TPhysicsBody3d, TPhysicsWorld2d, TPhysicsWorld3d, TRetroBody2d, TRetroWorld2d } from '../../../physics';
import type { TTransform3d } from '../../../gameobjects/types/t_transform_3d';
import type { TTextStyle } from '../../../gameobjects/text/types/t_text_style';
import type { TNineSliceBorders, TNineSliceMode } from '../../../gameobjects/nine_slice/types/t_nine_slice';
import type { TUniformNumbers } from '../../../materials/types/t_uniforms';
import type { TCullMode, TTextureWrap } from '../../../materials/types/t_material';
import type { TParticleOverrides } from '../../../gameobjects/particles/types/t_particles';
import type { TParticleColliderShape2d, TParticleColliderShape3d } from '../../../gameobjects/particles/colliders/t_particle_collider';
import type { TSoundCone, TSoundDuck, TSoundZone } from '../../../audio';
import type { TSongVoiceName } from '../../../audio/synth';
import type { TPostChainEntry } from '../../../post/types/t_post_chain';
import type { TShape } from '../../../gameobjects/shapes/types/t_shapes';

/**
 * What a material is, written down.
 *
 * Two ways in, and the first is the one to use: **`effect` names a `.wgsl` file**, and the hooks
 * below are left empty. The source itself is only written when there is no file to name, which
 * happens for a material built in code with its shader typed at the call site.
 *
 * That preference is the same one a script gets: the file is the truth, and a copy of its contents
 * living in a scene is a copy that goes stale the moment somebody edits the file. A document that
 * carried compiled shader source would be as wrong as one carrying a compiled script.
 *
 * There is no signature here. Which kind each uniform is, is worked out from the values themselves on
 * the way back in, so writing it down would be saying the same thing twice, and two statements of
 * one fact are two statements that can disagree.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMaterialDoc = {
    name: string | null;
    /**
     * The `.wgsl` it came from, by asset key. When this is set, the four hooks below are `null`.
     */
    effect: string | null;
    fragment: string | null;
    fragmentGlsl: string | null;
    vertex: string | null;
    vertexGlsl: string | null;
    /**
     * What its uniforms are set to. `null` when it has none.
     */
    uniforms: TUniformNumbers | null;
    /**
     * Extra pictures its shader reads by name, each by asset key. Left out when there are none.
     */
    maps?: Record<string, TMaterialMapDoc>;
};

/**
 * One extra map of a material, as a document writes it: the picture by asset key, and how
 * it is read when that differs from the defaults.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMaterialMapDoc = {
    texture: string;
    wrap?: TTextureWrap | { u: TTextureWrap; v: TTextureWrap };
    smooth?: boolean;
};

/**
 * A model's material, which is a material **plus a surface**: what the light finds when it gets
 * there.
 *
 * A sprite's has none of this, and that asymmetry is deliberate rather than an omission. In the
 * plane, the colour, the sheet and how it is read belong to the object: two sprites of one character
 * tinted differently are two sprites, not two materials. In three dimensions they belong to the
 * surface, because that is what a light is asking about.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMeshMaterialDoc = TMaterialDoc & {
    /**
     * The sheet, by asset key.
     */
    texture: string | null;
    tint: TColor;
    emissive: TColor;
    /**
     * The picture the glow comes through, by asset key. Left out when there is none, and for a
     * piece of a model file, which brings its own.
     */
    emissiveTexture?: string;
    /**
     * Where the light from all around is kept out of its creases: the picture by asset key, how much
     * of it (left out when all), which picture coordinate lays it out (left out when `'uv'`), and what
     * it does past its edge (left out when it does what the colour picture does).
     * Left out when there is none, and for a piece of a model file, which brings its own.
     */
    occlusion?: { texture: string; strength?: number; uv?: 'uv2'; wrap?: TTextureWrap | { u: TTextureWrap; v: TTextureWrap } };
    specular: TColor;
    shininess: number;
    alpha: number;
    smooth?: boolean;
    /**
     * What the picture does past its edge, one word for both ways or one each. Left out when it
     * repeats, which is the default; a model from a file does what the file says unless this does.
     */
    wrap?: TTextureWrap | { u: TTextureWrap; v: TTextureWrap };
    /**
     * Corners on a coarse grid of the screen: `true` for the game's own rows, or how many rows; `false`
     * says no to a style that snaps. Left out when never said, which takes the scene's style.
     */
    vertexSnap?: boolean | number;
    /**
     * The picture stretched across the screen without correcting for depth; `false` says no to a style
     * that stretches it. Left out when never said, which takes the scene's style.
     */
    affine?: boolean;
    /**
     * The light worked out at every pixel rather than at the corners; `false` says no to a style that
     * does. Left out when never said, which takes the scene's style.
     */
    perPixel?: boolean;
    /**
     * What its surface reflects: the picture of its surroundings by key, how much it reflects in front
     * and at the edge, and how much what it reflects takes its colour (`metal`), only where they differ
     * from `0.04`, `1` and `0`. The recipe, as the looks are: the picture is not written again among
     * `maps`, nor its numbers among `uniforms`. Left out when it has none.
     */
    reflection?: { texture: string; front?: number; edge?: number; metal?: number };
    /**
     * The normal map that bends its surface: its picture by key, and its strength only where it is not
     * `1`. Not written again among `maps`, nor its strength among `uniforms`. Left out when it has none.
     */
    normalMap?: { texture: string; strength?: number };
    /**
     * How its picture is laid, moved from where its shape puts it: only the parts that move it, a
     * `scale` not `1`, a `rotation` not `0`, an `offset` not none, and `{}` for one made to be moved by
     * a script. A `scale` of one number, as `createMaterial` takes it, is read as both ways; a way left
     * out of `scale` or `offset` is the engine's default, or on a piece of a model file its file's. A
     * piece of a model file writes every part, so its file's are not taken over what the game set.
     * Left out when it has none.
     */
    uvTransform?: { scale?: number | { x?: number; y?: number }; rotation?: number; offset?: { x?: number; y?: number } };
    /**
     * Which side of its triangles is thrown away: `'back'`, `'front'` or `'none'`. Left out when it was
     * never asked for, which draws as `'back'`, except a model piece whose file says both sides are
     * seen: that is drawn with `'none'` unless the document says otherwise.
     */
    cull?: TCullMode;
    /**
     * The alpha below which its picture is cut out, from 0 to 1: a fence, a leaf. Left out when
     * nothing is cut, except a model piece whose file cuts it (`MASK`): that is cut as the file says
     * unless the document says otherwise.
     */
    alphaCutoff?: number;
    /**
     * Whether it is seen through whatever its alpha: `true` for a picture with see-through parts or a
     * shader that works out its own, `false` for solid at any alpha. Left out when it was never asked
     * for, which is see-through only below full alpha, except a model piece whose file blends it
     * (`BLEND`): that is see-through unless the document says otherwise.
     */
    transparent?: boolean;
    /**
     * `'additive'` when it adds its colour rather than covering: a glow, a hologram, a beam. Written
     * only then; `'alpha'`, covering, is the default and reads the same as leaving it out.
     */
    blend?: 'alpha' | 'additive';
    /**
     * How it is lit, as the look is written down (`{ look: 'toon', bands: 2, ... }`). When a material
     * has looks, its `fragment` is left out: the looks are the recipe, and the shader they make is
     * made again when the scene is opened. Its uniforms, as turned, are in `uniforms`.
     */
    lighting?: TLightingLook;
    /**
     * What is done to it once lit, in order, as written down. Left out when there are none.
     */
    steps?: TStepLook[];
};

/**
 * One thing a box **is**: its picture, its shape, its camera, its lamp.
 *
 * Three rules hold across every member here, and each one is a format migration avoided:
 *
 * - **A drawable carries no placement.** Where a picture is belongs to its box, so a sprite and the
 *   shadow under it move together by saying it once. A camera and a lamp are the exception and for
 *   one reason: composition deliberately does not reach them. Nothing moves a camera, because it is
 *   what everything else is measured against; and a lamp is moved but never turned, so that a
 *   lantern held by someone who spins does not sweep the room. What the tree cannot decide, the
 *   component has to carry.
 * - **A file is named, never inlined.** Shader source, atlas tables, map cells and effect numbers
 *   all stay in their own file and appear here as an asset key.
 * - **A field left out is a field at its default.** There is no second convention: `visible` absent
 *   means visible and `flipX` absent means not flipped, because those are what they start at.
 *
 * The list is uniform even though the runtime keeps typed slots for a camera and a light. A second
 * light on one box is not an error anywhere in the engine (the last one wins, quietly), and a format
 * that could not write that would be a format that cannot describe what the engine allows.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TComponentDoc =
    | TSpriteComponent
    | TNineSliceComponent
    | TTextComponent
    | TMeshComponent
    | TTilemapComponent
    | TParticlesComponent
    | TParticles3dComponent
    | TCamera2dComponent
    | TCamera3dComponent
    | TFogComponent
    | TLightComponent
    | TScriptComponent
    | TRulesComponent
    | TSoundComponent
    | TMusicComponent
    | TSongComponent
    | TMotionComponent
    | TAudioListenerComponent
    | TMaskComponent
    | TFilterComponent
    | TUiComponent
    | TButtonComponent
    | TFocusScopeComponent
    | TUiBindComponent
    | TUiFollowComponent
    | TUiListComponent
    | TProgressComponent
    | TSliderComponent
    | TSelectorComponent
    | TShapesComponent
    | TStoreComponent
    | TPhysicsBody2dComponent
    | TPhysicsBody3dComponent
    | TCollisionShape2dComponent
    | TCollisionShape3dComponent
    | TCharacterBody3dComponent
    | TPhysicsWorld2dComponent
    | TPhysicsWorld3dComponent
    | TRetroBody2dComponent
    | TRetroWorld2dComponent
    | TParticleCollider2dComponent
    | TParticleCollider3dComponent
    | TSpriteTextureComponent;

/**
 * A flat picture.
 *
 * `width` and `height` may be left out, and leaving them out is not the same as writing the numbers
 * the texture happens to have: it means **take the texture's size**, decided when the texture lands.
 * Writing today's numbers down would freeze a sprite at the size of the art it had when it was saved.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSpriteComponent = {
    type: 'sprite';
    id: string;
    /**
     * Where it sits **on its box**, left out when that is the box's own corner.
     *
     * A box places the whole object and a drawable places itself inside it, and both are real: a
     * box can carry a picture and the shadow under it, each at its own offset. It is also what
     * `createSprite({ transform })` writes into, which is how nearly every scene in this engine is
     * written, so without this field a room saved from a running game comes back with everything
     * piled at the origin, having failed at nothing.
     */
    transform?: TTransform2d;
    /**
     * The sheet, by asset key.
     */
    texture: string | null;
    /**
     * A sheet cut into a grid, by asset key, and which cell of it to show.
     */
    atlas?: string;
    frame?: number;
    /**
     * The run of `atlas` it plays from the start, if any. Needs `atlas`: the runs are the sheet's.
     */
    animation?: TSpriteAnimationDoc;
    width?: number;
    height?: number;
    tint: TColor;
    anchor?: { x: number; y: number };
    /**
     * The point it turns and grows about, in 0-1, when it is not `anchor` (see `TSprite.pivot`).
     */
    pivot?: { x: number; y: number };
    /**
     * Which part of the sheet to show, when it is not cut by an atlas.
     */
    uvOffset?: { x: number; y: number };
    uvScale?: { x: number; y: number };
    flipX?: boolean;
    flipY?: boolean;
    smooth?: boolean;
    /**
     * Left out for `'alpha'`, the ordinary way of covering what is behind.
     */
    blend?: 'additive';
    /**
     * Repeats the picture across the sprite's `width` and `height` instead of stretching it: a wall
     * of bricks, a strip of grass. Absent, stretched.
     */
    tile?: boolean;
    /**
     * With `tile`, where the pattern starts inside the sprite, in its picture's pixels. Absent,
     * `{ x: 0, y: 0 }`.
     */
    tileOffset?: { x: number; y: number };
    /**
     * How much it moves with the camera: `1` as everything else, `0` not at all, between them further
     * away. Absent, `{ x: 1, y: 1 }`.
     */
    parallax?: { x: number; y: number };
    visible?: boolean;
    zIndex?: number;
    material?: TMaterialDoc;
    /**
     * This sprite's own values for that material's uniforms, laid over the material's own.
     */
    uniforms?: TUniformNumbers;
};

/**
 * A panel: a picture cut in nine, its corners kept and its edges and middle stretched (or repeated)
 * to any size. A button, a dialogue box, a frame.
 *
 * Its picture is named as a sprite's is: a texture or a sheet and its frame, by asset key. Unlike a
 * sprite, its `width` and `height` are always written, because stretching to a size is the point.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TNineSliceComponent = {
    type: 'nine-slice';
    id: string;
    /**
     * Where it sits on its box, left out when that is the box's own corner.
     */
    transform?: TTransform2d;
    /**
     * The picture, by asset key.
     */
    texture: string | null;
    /**
     * A sheet, by asset key, and which cell of it to cut.
     */
    atlas?: string;
    frame?: number;
    /**
     * The window into the picture, in 0 to 1, when it is not the whole of it nor a cell of `atlas`:
     * a cell of a sheet made in code is written this way, as it has no file to name.
     */
    uvOffset?: { x: number; y: number };
    uvScale?: { x: number; y: number };
    width: number;
    height: number;
    /**
     * How far in from each edge of the picture the corners end, in its pixels.
     */
    slice: TNineSliceBorders;
    /**
     * How the edges and the middle fill: left out for `'stretch'`.
     */
    mode?: TNineSliceMode | { x: TNineSliceMode; y: TNineSliceMode };
    tint: TColor;
    anchor?: { x: number; y: number };
    pivot?: { x: number; y: number };
    smooth?: boolean;
    /**
     * Left out for `'alpha'`, the ordinary way of covering what is behind.
     */
    blend?: 'additive';
    /**
     * How much it moves with the camera. Absent, `{ x: 1, y: 1 }`.
     */
    parallax?: { x: number; y: number };
    visible?: boolean;
    zIndex?: number;
    material?: TMaterialDoc;
    uniforms?: TUniformNumbers;
};

/**
 * A sprite's animation as a document keeps it: which run of its sheet it starts on and how fast.
 * The runs themselves are in the `.atlas` file and are never copied here.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSpriteAnimationDoc = {
    /**
     * The run to start on, or `null` to rest on the sprite's `frame`.
     */
    autoplay: string | null;
    /**
     * How fast, where `1` is the run's own `fps`.
     */
    speed: number;
};

/**
 * Words drawn with a bitmap or a vector font.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTextComponent = {
    type: 'text';
    id: string;
    /**
     * Where it sits on its box, left out when that is the box's own corner.
     */
    transform?: TTransform2d;
    text: string;
    /**
     * The font, by asset key.
     */
    font: string;
    style: TTextStyle;
    tint: TColor;
    anchor?: { x: number; y: number };
    /**
     * The point it turns and grows about, in 0-1, when it is not `anchor` (see `TSprite.pivot`).
     */
    pivot?: { x: number; y: number };
    smooth?: boolean;
    /**
     * Left out for `'alpha'`, the ordinary way of covering what is behind.
     */
    blend?: 'additive';
    /**
     * How much it moves with the camera, as a sprite's. Absent, `{ x: 1, y: 1 }`.
     */
    parallax?: { x: number; y: number };
    visible?: boolean;
    zIndex?: number;
    /** How much of it is shown, `0` to `1` (see `TText.reveal`). Absent, all of it. */
    reveal?: number;
    /** How many of its characters are shown (see `TText.revealLetters`). Absent, all of them. */
    revealLetters?: number;
    /** Whether the marks in what it says are read (see `TTextOptions.rich`). Absent, they are not. */
    rich?: boolean;
    /** The sheet its drawings come from, by asset key (see `TTextOptions.icons`). */
    icons?: string;
    /** What it says, by its key in the `.lang` files (see `TTextOptions.textKey`); `text` is its sample. */
    textKey?: string;
    /** What fills the gaps of what its key says (see `TTextOptions.textValues`). */
    textValues?: Record<string, string | number>;
    material?: TMaterialDoc;
    uniforms?: TUniformNumbers;
};

/**
 * A shape in three dimensions.
 *
 * There is no skeleton here. A rig belongs to the model file it was read out of, and it is adopted
 * from there when the file lands: writing it into a scene would be writing down a copy of something
 * the artist owns, in a place they will never look for it.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMeshComponent = {
    type: 'mesh';
    id: string;
    /**
     * Where it sits on its box, in three dimensions, left out when that is the box's own origin.
     */
    transform?: TTransform3d;
    /**
     * The shape, by asset key.
     */
    geometry: string;
    material: TMeshMaterialDoc;
    uniforms?: TUniformNumbers;
    visible?: boolean;
    zIndex?: number;
    /**
     * Whether it is drawn into the shadow map. Left out casts, which is what nearly everything
     * should do; `false` is the floor, a decal, a blob shadow's own disc.
     *
     * Only `false` is ever written, by the rule this whole format keeps: a field that is absent is
     * its default, so writing `true` would record a decision nobody took.
     */
    castShadow?: boolean;
    /**
     * Drawn even when nothing of it is on screen. Left out, it is skipped while it is out of view.
     * Only `true` is ever written.
     */
    alwaysDrawn?: boolean;
    /**
     * How far past its shape it can reach, in its own units, before it is judged off screen: what a
     * material moving its corners in its shader has to say to be skipped at all.
     */
    boundsMargin?: number;
};

/**
 * A map.
 *
 * **One of these per map, not per layer**, and that is what the engine can actually be asked for:
 * `createTilemap` reads the file and puts *every* layer of it on the box in one go. A document with
 * one entry per layer would describe something no call can make.
 *
 * The cells are not here either: they live in the `.tilemap`, which is the file a person edits and a
 * map editor writes. What a scene decides is where the map sits, how it is tinted, how its sheet is
 * read, and then whatever it changed about individual layers.
 *
 * `transform` is the map's own and is here rather than on the box, for a reason worth knowing: a map
 * is **cached and shared**, so its placement is shared too, and two scenes showing one level are
 * looking at the same object. Writing it as the box's placement would say each scene had its own.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTilemapComponent = {
    type: 'tilemap';
    id: string;
    /**
     * The map, by asset key.
     */
    map: string;
    /**
     * Where the map's top-left corner sits. Shared by its layers: they sort apart, not move apart.
     */
    transform?: TTransform2d;
    /**
     * Multiplies the colour of every layer.
     */
    tint?: TColor;
    smooth?: boolean;
    /**
     * What this scene changed about individual layers, by the name the file gave them.
     *
     * Absent, and absent for a layer, means the layer is exactly as the file has it. So a map
     * dropped into a scene and left alone is four fields, not one entry per layer of description
     * repeating what the file already says.
     */
    layers?: TTilemapLayerOverride[];
};

/**
 * What one scene changed about one layer of a map. Everything optional, because everything left out
 * is the file's own answer.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTilemapLayerOverride = {
    /**
     * Which layer, by the name the file gave it.
     */
    name: string;
    tint?: TColor;
    visible?: boolean;
    zIndex?: number;
    material?: TMaterialDoc;
    uniforms?: TUniformNumbers;
};

/**
 * An emitter.
 *
 * Nothing about **how the effect behaves** is here: the rate, the lifetimes, the curves and the
 * shape of the emission are all in the `.particles` file, which is what makes three torches one
 * document and one picture. What a scene decides is where it is, what colour it is laid in, whether
 * it starts lit, and how this one differs in size or speed from the file's own.
 *
 * `emitting` and `paused` are deliberately absent. They are what the effect is doing right now, and
 * a document records what was authored: `autoplay` is the authored intent, and a scene saved while
 * an explosion happened to be mid-burst must not come back permanently mid-burst.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TParticlesComponent = {
    type: 'particles';
    id: string;
    /**
     * Where the emitter sits on its box, left out when that is the box's own corner.
     */
    transform?: TTransform2d;
    name: string;
    /**
     * The effect, by asset key.
     */
    effect: string;
    tint: TColor;
    alpha: number;
    /**
     * Whether it starts lit. The authored intent, never what it is doing at the moment of saving.
     */
    autoplay: boolean;
    /**
     * Fixed, so the same cloud comes back every time. `null` takes it from the clock.
     */
    seed: number | null;
    overrides?: TParticleOverrides;
    smooth?: boolean;
    visible?: boolean;
    zIndex?: number;
};

/**
 * An emitter in three dimensions: the flat one's fields, placed in space.
 *
 * Its own type rather than a flag on the flat one, for the reason the two physics bodies are apart:
 * the file it names is a different kind of thing, and a component that could name either would make
 * pointing it at the wrong one impossible to report.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TParticles3dComponent = Omit<TParticlesComponent, 'type' | 'transform'> & {
    type: 'particles-3d';
    /**
     * Where the emitter sits on its box, in three dimensions, left out when that is the box's own origin.
     */
    transform?: TTransform3d;
};

/**
 * The camera the flat half of a scene is seen through.
 *
 * **This one carries its own placement, and it is the exception to the rule above.** A camera is
 * what everything else is measured against, so nothing above it in the tree moves it; putting its
 * position on its box would claim otherwise, and the claim would come true the moment somebody gave
 * that box a parent with a transform of its own.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCamera2dComponent = {
    type: 'camera-2d';
    id: string;
    transform: { x: number; y: number; rotation: number };
    zoom: number;
    /**
     * Where a screen of another shape shows its extra world (`TCamera2d.spare`): `0.5` on both
     * sides. Left out, `0`: all of it on the right and below.
     */
    spare?: number;
};

/**
 * The camera the three-dimensional half is seen through. Carries its own placement, for the reason
 * given on its flat twin.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCamera3dComponent = {
    type: 'camera-3d';
    id: string;
    projection: 'perspective' | 'orthographic';
    transform: TTransform3d;
    fov: number;
    near: number;
    far: number;
    zoom: number;
    /**
     * Orthographic only: the models placed in the 2D world, seen through the 2D camera. See
     * `TCamera3d.follow2d`. Absent, `false`.
     */
    follow2d?: boolean;
    /**
     * Orthographic only: where a screen of another shape shows its extra world (`TCamera3d.spare`).
     * Left out, `0`.
     */
    spare?: number;
};

/**
 * The fog a scene is seen through. It belongs to the view the way the camera does, so it is written
 * on the box the camera is: the scene's root, or a box drawn into a picture.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TFogComponent = {
    type: 'fog';
    id: string;
    color: TColor;
    near: number;
    far: number;
    /**
     * Left out when on, which is the default: only `false` is written.
     */
    distance?: boolean;
    /**
     * The fog by height: where it starts and where it is complete. Left out when it is off and its
     * heights are the defaults; its own `enabled` is left out when on.
     */
    height?: { top: number; bottom: number; enabled?: boolean };
    /**
     * Left out when on, which is the default.
     */
    enabled?: boolean;
};

/**
 * A lamp.
 *
 * **Its own placement, and five fields of it rather than nine.** A lamp is moved by the tree and
 * never turned by it, so where it ends up is its own place composed with its box's, while which way
 * it faces stays exactly what is written here. A lamp has no scale and no roll, so writing those
 * would be writing down three numbers that are structurally always one and one that is always zero.
 *
 * An ambient light is the whole room at once: no place, no direction, no reach.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TLightComponent = {
    type: 'light';
    id: string;
    kind: 'directional' | 'point' | 'spot' | 'rect' | 'ambient' | 'point-2d' | 'ambient-2d';
    /**
     * How far a 2D lamp (`point-2d`) reaches, in pixels of the world.
     */
    radius?: number;
    /**
     * How a 2D lamp fades towards its edge: `1` evenly, `2` dimmer sooner, `0` a hard edge.
     */
    falloff?: number;
    color: TColor;
    intensity: number;
    /**
     * Where it is and which way it shines. Not on an ambient one, which is everywhere at once.
     */
    transform?: { x: number; y: number; z: number; rotationX: number; rotationY: number };
    /**
     * How much of this light reaches a surface facing away from it. Not on an ambient one.
     */
    ambient?: number;
    /**
     * The colour that comes up from below, for an ambient one in two colours. Ambient only; left out
     * when it is one colour.
     */
    ground?: TColor;
    /**
     * How far it reaches. Point, spot and rect only.
     */
    range?: number;
    /**
     * How big the panel is. Rect only.
     */
    width?: number;
    height?: number;
    /**
     * How wide the cone is, and how soft its edge. Spot only.
     */
    angle?: number;
    penumbra?: number;
    /**
     * Whether the scene's shadows are drawn from this one. Left out is no.
     *
     * Written down because it is a decision somebody took, and because it is the kind of decision
     * that disappears quietly: a light that came back without it still lights the scene exactly as
     * before, and the only thing missing is every shadow in the level.
     */
    castShadow?: boolean;
    /**
     * How far the shadow test is pushed off the surface, against a surface striping itself.
     */
    shadowBias?: number;
    /**
     * How dark what the light cannot see goes, `0` to `1`.
     */
    shadowStrength?: number;
    /**
     * How far the shadows reach in front of the camera. Directional only.
     */
    shadowArea?: number;
    /**
     * How far back the light stands to look at that square. Directional only.
     */
    shadowDistance?: number;
};

/**
 * Rules this object carries: when something happens, if these hold, do these (`TRule`), built with
 * `useRules`. Logic written as data, so a form shows it and an agent writes it, both the same thing.
 *
 * A box named in a rule is named by its id or its name, as a behaviour's `'box'` setting does: a
 * copy of the box gives the ids of its own pieces the copy's, as it does a mask's shape.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TRulesComponent = {
    type: 'rules';
    id: string;
    rules: TRule[];
};

/**
 * A behaviour this object carries: which one, and what it was set to.
 *
 * It holds a **name and not code**, for the same reason a sprite holds the name of its picture: a
 * file cannot carry a function, and the behaviour lives in the project's own source where somebody
 * can read and change it. What is written down is the link.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptComponent = {
    type: 'script';
    id: string;
    /**
     * The behaviour's name, as `registerScript` was given it.
     */
    ref: string;
    /**
     * What this attachment was set to, which is what turns a fixed behaviour into a configurable
     * one: two objects can carry the same `patrol` at different speeds.
     *
     * **Absent when the behaviour declares no settings**, rather than an empty object. A behaviour
     * with nothing to tune is the common case and its entry should stay as narrow as it ever was.
     *
     * Only the values are written. Which keys exist is the behaviour's to say, and it says so in
     * code, so a setting it gains later is filled from its own default rather than from here.
     */
    props?: TScriptProps;
};

/**
 * A sound this object carries.
 *
 * Unlike everything else on the list there is nothing to look at, and that is exactly why it has
 * to be written down: a torch that crackles and a level with music are things the objects **are**,
 * and a format that could only describe what is drawn would leave half of a game unauthorable.
 *
 * **What is written is how it was asked to play, never what it is playing.** A scene saved while
 * the music was halfway through opens ready to start it, because where a voice had got to is a
 * fact about one run and a level is not. The uniforms go the other way: a volume an options screen
 * turned down is written down turned down, the same as a sprite is written with the tint it has
 * rather than the one it was made with.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSoundComponent = {
    type: 'sound';
    id: string;
    /**
     * The clip, by asset key.
     */
    audio: string;
    volume?: number;
    loop?: boolean;
    /**
     * Where the loop goes back to and turns back, in seconds into the file. Absent for the whole
     * file.
     */
    loopStart?: number;
    loopEnd?: number;
    /**
     * How fast it plays, which also changes the pitch.
     */
    rate?: number;
    /**
     * Where between left (`-1`) and right (`1`) it is heard, absent for the middle.
     */
    pan?: number;
    /**
     * Which volume group it belongs to, so an options screen can move all the music at once
     * without knowing what is in the level.
     *
     * Core's format has no such field and it should: which group a sound belongs to is a decision
     * somebody took while authoring, not a detail of playing it back.
     */
    channel?: string;
    /**
     * Starts as soon as the file is there, with nothing having to ask.
     */
    autoplay?: boolean;
    /**
     * Comes from a side and fades with distance, following the object it hangs off.
     */
    spatial?: boolean;
    /**
     * How far it is heard at full volume. Placed sounds only. In the scene's measure (pixels, or
     * units under a perspective camera), and absent to take that measure's own default.
     */
    refDistance?: number;
    /**
     * Past this distance it is not heard. Placed sounds only, and absent for the default.
     */
    maxDistance?: number;
    /**
     * Louder ahead of the object than behind it. Placed sounds only.
     */
    cone?: TSoundCone;
    /**
     * Fills an area around the object instead of coming from a point. Wins over `spatial`.
     */
    zone?: TSoundZone;
    /**
     * Another channel made quieter while this plays.
     */
    duck?: TSoundDuck;
};

/**
 * A piece of music in layers this object carries: the same tune in several files, played together,
 * each at its own volume.
 *
 * Written like a sound: the files by asset key and how loud each layer is meant to be, never how far
 * into the tune it was.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMusicComponent = {
    type: 'music';
    id: string;
    /**
     * In the order they were given. A layer's name is what the game moves it by.
     */
    layers: Array<{ name: string; audio: string; volume?: number }>;
    volume?: number;
    /**
     * Absent for `'music'`.
     */
    channel?: string;
    autoplay?: boolean;
    /**
     * Seconds `autoplay` takes to come up from silence, and to go down to it when the object goes
     * away. Absent for `0`.
     */
    fadeIn?: number;
    fadeOut?: number;
    /**
     * Where the loop goes back to and turns back, in seconds into the tune. Absent for the whole
     * tune.
     */
    loopStart?: number;
    loopEnd?: number;
    /**
     * The tune's tempo, its bar and where its first beat falls, for whatever follows its beat.
     */
    bpm?: number;
    beatsPerBar?: number;
    firstBeat?: number;
};

/**
 * A song written as notes this object carries: the `.song` file by asset key, and how it was asked to
 * play. Like music, never where it had got to.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSongComponent = {
    type: 'song';
    id: string;
    /**
     * The `.song` file, by asset key.
     */
    song: string;
    volume?: number;
    /**
     * Absent for `'music'`.
     */
    channel?: string;
    autoplay?: boolean;
    /**
     * Seconds `autoplay` takes to come up from silence, and to go down to it when the object goes
     * away. Absent for `0`.
     */
    fadeIn?: number;
    fadeOut?: number;
    /**
     * How loud each voice is, only those not at `1`.
     */
    voices?: Partial<Record<TSongVoiceName, number>>;
    /**
     * Where each voice is heard, left (`-1`) to right (`1`), only those changed from the file's.
     */
    pan?: Partial<Record<TSongVoiceName, number>>;
    /**
     * Beats per minute, absent for what the file says.
     */
    tempo?: number;
    /**
     * Semitones from how it is written, absent for none.
     */
    transpose?: number;
};

/**
 * A motion this object plays: the `.motion` file by asset key, and how it was asked to play. Like a
 * song, never where it had got to.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMotionComponent = {
    type: 'motion';
    id: string;
    /**
     * The `.motion` file, by asset key.
     */
    motion: string;
    autoplay?: boolean;
    /**
     * Absent for what the file says.
     */
    loop?: boolean;
    /**
     * Absent for `1`.
     */
    speed?: number;
};

/**
 * A mask on this object: it, and everything under it, kept to a rectangle in its own space or to
 * the shape of another object of the scene, named by its `id`.
 *
 * Written on the object it masks. A mask the game adds to several objects is written on each of
 * them, with the same `id`. What is left out is the default: `channel` is written only for
 * `'luminance'`, and the four switches only when they are not what a mask is made with.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TMaskComponent = {
    type: 'mask';
    id: string;
    /** The rectangle it keeps to, in this object's space. */
    rect?: { x: number; y: number; width: number; height: number };
    /** The `id` of the object whose shape it keeps to. Wins over `rect`. */
    by?: string;
    channel?: 'alpha' | 'luminance';
    soft?: boolean;
    invert?: boolean;
    showShape?: boolean;
    /** Left out when on. */
    enabled?: boolean;
};

/**
 * The box's part in a UI (`useUi`): its fields are the style, written flat, only those given. What is
 * left out is its default (a column as big as what is in it). See `TUiStyle`.
 *
 * ```json
 * { "type": "ui", "id": "ui-1", "direction": "row", "width": "100%", "gap": 4, "padding": [2, 6] }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiComponent = { type: 'ui'; id: string } & TUiStyle;

/**
 * The box is a button (`useButton`): pressed by a click and by `ui-accept`, and moved to by the focus.
 * Its fields are its options, only those given. See `TButtonOptions`.
 *
 * ```json
 * { "type": "button", "id": "button-1", "toggle": true, "down": "Quit" }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TButtonComponent = { type: 'button'; id: string } & TButtonOptions;

/**
 * The box is a group of buttons the focus keeps to (`useFocusScope`): a menu, a window. Its fields are
 * its options, only those given. See `TFocusScopeOptions`.
 *
 * ```json
 * { "type": "focus-scope", "id": "scope-1", "modal": true, "defaultFocus": "Volume" }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TFocusScopeComponent = { type: 'focus-scope'; id: string } & TFocusScopeOptions;

/**
 * The box shows a field of a store, one way (`useUiBind`): its text's words, whether it is shown or
 * its button can be used, or a control's value. A box can have several. See `TUiBindOptions`.
 *
 * ```json
 * { "type": "bind", "id": "bind-1", "store": "player", "field": "coins", "to": "text", "format": { "prefix": "x", "digits": 3 } }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiBindComponent = { type: 'bind'; id: string } & TUiBindOptions;

/**
 * The box's UI follows something in the world (`useUiFollow`): the box it is in, another (`target`,
 * its id or its name) or a fixed `point`. One a box. See `TUiFollowOptions`.
 *
 * ```json
 * { "type": "follow", "id": "follow-1", "at": "top", "above": 0.3, "maxDistance": 30 }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFollowComponent = { type: 'follow'; id: string } & Omit<TUiFollowOptions, 'target' | 'arrow' | 'distanceFrom'> & {
    /** The id or the name of the box it follows. Left out, the box it is in. */
    target?: string;
    /** The id or the name of the box turned to point at what is off the screen. */
    arrow?: string;
    /** The id or the name of the box `maxDistance` is measured from. Left out, the camera. */
    distanceFrom?: string;
};

/**
 * Shows a list of a store on its box, a box per item (`useUiList`). Each is made of the box's first
 * child, other than the one `empty` names: written once, and not there itself while the game runs.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiListComponent = { type: 'list'; id: string } & TUiListOptions;

/**
 * The box is a progress bar (`useProgress`). Its fields are its options, only those given.
 *
 * ```json
 * { "type": "progress", "id": "progress-1", "max": 100, "direction": "ltr" }
 * ```
 *
 * Round, as a cooldown ring:
 *
 * ```json
 * { "type": "progress", "id": "progress-2", "direction": "clockwise", "thickness": 4 }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TProgressComponent = { type: 'progress'; id: string } & TProgressOptions;

/**
 * The box is a slider (`useSlider`). Its fields are its options, only those given.
 *
 * ```json
 * { "type": "slider", "id": "slider-1", "min": 0, "max": 1, "step": 0.1 }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSliderComponent = { type: 'slider'; id: string } & TSliderOptions;

/**
 * The box is a selector (`useSelector`). Its fields are its options, only those given.
 *
 * ```json
 * { "type": "selector", "id": "selector-1", "choices": ["Easy", "Normal", "Hard"], "index": 1 }
 * ```
 *
 * @category Scenes
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSelectorComponent = { type: 'selector'; id: string } & TSelectorOptions;

/**
 * Shapes on a box, what `createShapes` makes: rectangles, circles, ellipses and slices of them,
 * outlines of any number of corners and wide lines, each filled, outlined or both, drawn in the order
 * of the list. Each shape is written as the game has it, its colours as `{ r, g, b, a }`.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TShapesComponent = {
    type: 'shapes';
    id: string;
    /**
     * Where they are measured from on their box, left out when that is the box's own corner.
     */
    transform?: TTransform2d;
    shapes: TShape[];
    tint: TColor;
    parallax?: { x: number; y: number };
    visible?: boolean;
    zIndex?: number;
};

/**
 * A filter on this object: effects run over what it, and everything under it, draws.
 *
 * Written on the object it filters. A filter the game adds to several objects is written on each of
 * them, with the same `id`. Its `effects` are written as a project's `post` list is: an engine
 * effect by its key (`builtin`) or a file by its path (`effect`), with its uniforms. One written in code
 * has nothing to be written as and is left out. What is left out is the default: `rect` and `padding`
 * only when given, `enabled` only when off.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TFilterComponent = {
    type: 'filter';
    id: string;
    effects: TPostChainEntry[];
    /** The part of the screen its effects work on, in this object's space. */
    rect?: { x: number; y: number; width: number; height: number };
    /** Pixels of room around what the object draws, when not what its effects ask. */
    padding?: number;
    /** Left out when on. */
    enabled?: boolean;
};

/**
 * The game's ears, on this object rather than on the camera.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TAudioListenerComponent = {
    type: 'audio-listener';
    id: string;
    /**
     * Absent for on.
     */
    enabled?: boolean;
};

/**
 * An object saying that it **uses** one of the game's stores.
 *
 * The important word is *uses*. A store is not in the object and cannot be: it outlives every
 * scene, and one living inside an object would die with its scene and be two the moment a second
 * object named it. So this carries a name and nothing else, exactly as a behaviour does, and the
 * store itself lives in its own file and in the engine's index.
 *
 * It buys two things an ordinary import cannot. A behaviour attached in an editor can be handed the
 * state through the scene (`storeOf(self)`), so a scene put together by hand can wire behaviour to
 * state with no file to write. And the tree becomes able to answer "what touches this state?",
 * which nothing else could.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TStoreComponent = {
    type: 'store';
    /**
     * Worked out from the object and the name rather than kept, which is the one identity in this
     * format that is not: a link has exactly one field, so two links to one store on one object
     * **are** the same link, and deriving it keeps a file identical through a round trip instead of
     * issuing a fresh id on every save. The object's own id is part of it so that duplicating an
     * object does not give two components the same name.
     */
    id: string;
    /**
     * The store's name: what its file is called, and the key `createGameStore` was given.
     */
    ref: string;
};

/**
 * A flat collider, written down: what this object is made of, physically.
 *
 * A **component and not a child object**, because it is something the object *is*, the same as its
 * picture and its sound. Where it is comes from the object, by the standing rule that a component
 * carries no placement of its own, which is also why moving the object moves its collider.
 *
 * The engine can keep this, write it and read it back while being completely unable to move it: a
 * scene with physics opens and saves losslessly with nothing installed to simulate, and a tool can
 * draw a collider's outline without loading a physics engine.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPhysicsBody2dComponent = { type: 'physics-body-2d' } & Omit<TPhysicsBody2d, '_type'>;

/**
 * A collider in three dimensions, written down: the sibling of {@link TPhysicsBody2dComponent},
 * differing only in the shapes it can name (a sphere is not a circle).
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPhysicsBody3dComponent = { type: 'physics-body-3d' } & Omit<TPhysicsBody3d, '_type'>;

/**
 * One more flat shape for the body above, written down on an object of its own, which places it:
 * see `TCollisionShape2d`. Its surface fields are only there when the shape says its own; one left
 * out is its body's.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCollisionShape2dComponent = { type: 'collision-shape-2d' } & Omit<TCollisionShape2d, '_type'>;

/**
 * One more shape in space for the body above, written down: the sibling of
 * {@link TCollisionShape2dComponent}.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCollisionShape3dComponent = { type: 'collision-shape-3d' } & Omit<TCollisionShape3d, '_type'>;

/**
 * A walking character, written down: its capsule and how it walks (see `TCharacter3d`). A behaviour
 * walks it with `useCharacterBody3d()`, which takes this one; a tool shows and changes its capsule
 * like any other collider.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCharacterBody3dComponent = { type: 'character-body-3d' } & Omit<TCharacter3d, '_type'>;

/**
 * The flat simulation's settings, written down. Lives on the scene's **root**: gravity belongs to
 * the scene rather than to anything in it, and the root is an object like any other, so it needs no
 * new home in the file.
 *
 * Only the root's is read, the same way only one camera is.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPhysicsWorld2dComponent = { type: 'physics-world-2d' } & Omit<TPhysicsWorld2d, '_type'>;

/**
 * The simulation's settings in three dimensions, written down. See
 * {@link TPhysicsWorld2dComponent} for why it lives on the root, and {@link TPhysicsWorld2d} for
 * why its gravity is in metres with +y up while the flat one is in pixels with +y down.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPhysicsWorld3dComponent = { type: 'physics-world-3d' } & Omit<TPhysicsWorld3d, '_type'>;

/**
 * A retro collider, written down: a body that never turns, moved by the retro half of physics. It
 * sits where a flat collider would, on the object it is part of, and an object has one or the other.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TRetroBody2dComponent = { type: 'retro-body-2d' } & Omit<TRetroBody2d, '_type'>;

/**
 * The retro simulation's settings, written down. Lives on the scene's root like the other two
 * worlds, and a scene has one world of any kind.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TRetroWorld2dComponent = { type: 'retro-world-2d' } & Omit<TRetroWorld2d, '_type'>;

export type { TTransform2d, TTransform3d };

/**
 * Something solid to particles in a flat scene. Its shape is measured on its object, which places it.
 *
 * `enabled` is written only when it is off, the way every field at its default is left out.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TParticleCollider2dComponent = {
    type: 'particle-collider-2d';
    id: string;
    shape: TParticleColliderShape2d;
    enabled?: boolean;
};

/**
 * Something solid to particles in a scene in three dimensions. The same as the flat one.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TParticleCollider3dComponent = {
    type: 'particle-collider-3d';
    id: string;
    shape: TParticleColliderShape3d;
    enabled?: boolean;
};

/**
 * A picture the object and everything under it is drawn into, instead of the screen.
 *
 * The picture is named by `key`, and that is how a model shows it: its surface asks for `key` the
 * way it asks for a loaded image. It is made before any object in the scene, so a model that comes
 * earlier in the file than the screen it shows still finds it.
 *
 * `sees` is written only when it is not `'inside'`, the way every field at its default is left out.
 * One that looks at the world (`'3d'`, `'world'`) does it through the `camera-3d` on its box, and
 * that camera is on the box: its `transform` is where it is from it, so the box places and aims it.
 * A document saved when `'3d'` was called `"scene"` is read as `'3d'`, and saving it writes the new
 * name.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSpriteTextureComponent = {
    type: 'sprite-texture';
    id: string;
    key: string;
    width: number;
    height: number;
    background: TColor;
    sees?: '3d' | 'world';
    /**
     * For a view of the world: what it leaves out and what alone it takes in, by tag and by kind. A
     * filter's objects are not here: an object cannot be written into a file.
     */
    hide?: TViewFilterDoc;
    only?: TViewFilterDoc;
    /**
     * Written only when it is `true`: what is in it can be pressed on the models that show it, through
     * those carrying `pointerThrough` and from as near as `pointerDistance`.
     */
    pointer?: boolean;
    pointerThrough?: string;
    pointerDistance?: number;
    /** How many times a second it is drawn; every frame when left out. */
    fps?: number;
};

/**
 * A view's filter as a document keeps it: its tags and its kinds, each written only when it has any.
 *
 * @category Scenes
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TViewFilterDoc = {
    tags?: string[];
    kinds?: string[];
};
