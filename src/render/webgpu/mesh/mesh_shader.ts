import { MAX_LIGHTS, MAX_SCENE_LIGHTS } from '../../../light';
import { MODEL_CORNERS_WGSL } from './model_shading_wgsl';
import { INSTANCE_LOCATION } from '../../shared/mesh_instances';
import type { TCullMode } from '../../../materials/types/t_material';

/**
 * The scene's lights as a model reads them: the structs `LightItem` and `Lights`, which one packer
 * (`fillLightUniforms`) fills for every view. Its own constant because a plugin's kind of drawing
 * reads the same block (`TWebGpuDrawableContext.lights`), and a copy of it would drift.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const LIGHTS_WGSL = /* wgsl */ `
struct LightItem {
    // xyz = the way towards the light (a sun) or where it is (a lamp, a torch);
    // w = which: 0 sun, 1 lamp, 2 torch, 3 panel.
    vector: vec4<f32>,
    // rgb = colour times strength; a = how far it reaches.
    color: vec4<f32>,
    // xyz = the way the beam travels; w = the cosine of the outer angle. Torch only.
    // For a panel, xyz = its half width along its own X.
    spotDirection: vec4<f32>,
    // x = the cosine of the inner angle, where the soft edge ends. Torch only.
    // For a panel, xyz = its half height along its own Y.
    spotParams: vec4<f32>,
};

struct Lights {
    // rgb = the level everything is lit to; w = how many of the items below are real.
    ambient: vec4<f32>,
    // Every light of the scene; each model reads the ones its own block names.
    items: array<LightItem, ${MAX_SCENE_LIGHTS}>,
    // The matrix the shadow map was drawn with, and how to read it.
    shadowMatrix: mat4x4<f32>,
    // x = how far off the surface to test, towards the light in the world's units; y = how dark it
    // goes; z = one step of the map;
    // w = which of the items above casts, or -1 for a scene that casts none.
    shadowParams: vec4<f32>,
    // rgb = what things fade into, w = which kinds are on (0 none, 1 by distance, 2 by height, 3
    // both); x = how far it starts, y = how far it is complete, z = the height it starts at, w = the
    // height it is complete at. Same place and order as its twin in GLSL, because one packer fills
    // both.
    fog: vec4<f32>,
    fogRange: vec4<f32>,
    // xyz = the way back towards the viewer, along the camera's own axis; w = 1 when the view is
    // orthographic and that way is the same everywhere, 0 for a perspective one, whose way to light
    // a point by is from the point to its eye (xyz then only turns a reflection to the camera).
    look: vec4<f32>,
    // rgb = the light from all around that comes up from below, for an ambient with a ground; w = 1
    // when there is one (2 when the world's y goes down), 0 when the ambient is one colour.
    ground: vec4<f32>,
};
`;

/**
 * What draws a model.
 *
 * **The light is worked out at the corners, not at every pixel**, and the card smears it across
 * each triangle in between. That is Gouraud shading, and it is what the consoles of this engine's
 * era did: none of them lit per pixel. It shows, in the right way, on a low-polygon model.
 *
 * Up to eight lights shine on each model, each a sun, a lamp or a torch: the eight of the scene's
 * that reach it most, named in its own block and read from one block of the scene's lights written
 * once a frame rather than handed over with every model.
 *
 * The level everything is lit to is applied **once to the total**, not once per light. With several
 * lights it stops being a property of any one of them and becomes one of the scene, and adding it
 * per light would make a room brighter simply for having more lamps in it.
 *
 * Light it gives off by itself is added on top, untouched by any of that: no fading with distance
 * and no floor. That is how the glowing panels of the era worked, and it is what makes lava read as
 * lava in a dark cave.
 *
 * Its occlusion, where its creases keep the light from all around out, lowers the floor and nothing
 * else: the level everything is lit to is less in a crease, and a lamp or the sun reaching it is as
 * bright as anywhere.
 *
 * Its twin in GLSL is `webgl2/mesh/mesh_shader.ts`, and the two have to say the same thing.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
const meshShaderTypes = (batched: boolean): string => /* wgsl */ `
struct Uniforms {
    mvp: mat4x4<f32>,
    model: mat4x4<f32>,
    normalMatrix: mat4x4<f32>,
    tint: vec4<f32>,
    emissive: vec4<f32>,
    cameraPosition: vec4<f32>,
    // rgb = the colour of the shine, black for none; w = how tight it is.
    specular: vec4<f32>,
};

${LIGHTS_WGSL}

// All three in group 0, which already means "how this view is lit". A shadow is one map, one light
// and one point of view, the same for every model in the scene, so it belongs exactly where the
// lights do and not on the model. Group 3 is spoken for twice over already.
@group(0) @binding(0) var<uniform> lights: Lights;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(1) @binding(0) var meshSampler: sampler;
@group(1) @binding(1) var meshTexture: texture_2d<f32>;
// The picture the glow comes through, read with the colour's sampler. White when there is none.
@group(1) @binding(2) var meshEmissive: texture_2d<f32>;
// Where the light from all around is kept out, in its red, with a sampler of its own: the colour's
// filter, and its own edges. White when there is none.
@group(1) @binding(3) var meshOcclusion: texture_2d<f32>;
@group(1) @binding(4) var occlusionSampler: sampler;
${batched ? BATCHED_UNIFORMS : '@group(2) @binding(0) var<uniform> uniforms: Uniforms;'}

// How open a place is to the light from all around: 1 wide open, 0 shut in, from the occlusion
// picture's red and how much of it the material asks for. The amount rides in a spare number of the
// turning matrix (see fill_mesh_uniforms.ts), and a model with none has zero there, so whatever its
// white picture says it is wide open. Read from the mipmap its size on the screen asks for, as the
// colour picture is: only ever called where every pixel is still running, at the top of the built-in
// ending and of a material's before its hook, so the read that measures for itself is allowed.
fn occlusionAt(uv: vec2<f32>) -> f32 {
    return 1.0 + uniforms.normalMatrix[0].w * (textureSample(meshOcclusion, occlusionSampler, uv).r - 1.0);
}

// The way from a point towards whoever is looking, which the shine and the fresnel need. An
// orthographic camera has no eye for it to point at: its rays are parallel, so the way is one.
fn viewDirOf(worldPos: vec3<f32>) -> vec3<f32> {
    if (lights.look.w > 0.5) {
        return lights.look.xyz;
    }
    return normalize(uniforms.cameraPosition.xyz - worldPos);
}

// How much a surface faces the sky, 0 straight down to 1 straight up, from its facing in the world:
// what an ambient with a ground is shared out by. Worked out at the corner on the built-in way and
// smeared, as the light is; at the pixel on a material's.
fn skyward(normal: vec3<f32>) -> f32 {
    let up = normal.y * 0.5 + 0.5;
    return select(up, 1.0 - up, lights.ground.w > 1.5);
}

// The light from all around at a surface that faces the sky this much: the ambient alone when it has
// no ground, exactly as before, and between the ground's colour and its own when it has one.
fn ambientAt(sky: f32) -> vec3<f32> {
    if (lights.ground.w % 2.0 < 0.5) {
        return lights.ambient.rgb;
    }
    return mix(lights.ground.rgb, lights.ambient.rgb, sky);
}

// A corner put on a coarse grid of the screen, the way the PlayStation drew: models shivered as
// they moved. The grid rides in the two spare fourth numbers (its columns and rows, see
// fill_mesh_uniforms.ts); zero means the material did not ask for it, and a corner behind the eye is
// left alone rather than divided by nothing.
${MODEL_CORNERS_WGSL}
fn snapToPixels(clip: vec4<f32>) -> vec4<f32> {
    return snapToGrid(clip, vec2<f32>(uniforms.emissive.w, uniforms.cameraPosition.w));
}

// Where in the picture a corner is, carried so the ending can undo the depth correction when the
// material is affine, the PlayStation's swimming textures. The card corrects every value it
// smears for depth; carrying uv times w and w itself, and dividing one by the other at the pixel,
// cancels that out and leaves the picture stretched straight across the screen. Not affine, the
// third number is one and the division gives back the corrected picture of always. The flag rides
// in the last number of the turning matrix, a column no shader reads (see fill_mesh_uniforms.ts).
// Unlike snapToPixels, a corner behind the eye is NOT left out: nothing is divided here, and the
// card cuts the triangle at the near plane before dividing, smearing both numbers by the same
// amount, so the new corners come out right. Giving that one corner a one while its neighbours
// carry w is what would break the triangle.
fn affineUv(uv: vec2<f32>, clip: vec4<f32>) -> vec3<f32> {
    return affineUvOf(uv, clip, uniforms.normalMatrix[3].w > 0.5);
}

// How much of a corner is lost in the fog, 0 to 1, by how far it is from the camera and how low it
// is: the denser of the two. Worked out per corner and smeared across the triangle, like the light,
// which is how the Nintendo 64 did it; a material lit at every pixel calls it from its fragment too
// (see the material's ending). A scene with no fog says so in fog.w and gets zero, before
// either division, which with no fog would be by nothing.
fn fogAt(worldPos: vec3<f32>) -> f32 {
    let kinds = lights.fog.w;
    if (kinds <= 0.0) {
        return 0.0;
    }
    var amount = 0.0;
    // 1 or 3: by distance.
    if (abs(kinds - 2.0) > 0.5) {
        let dist = length(worldPos - uniforms.cameraPosition.xyz);
        amount = clamp((dist - lights.fogRange.x) / (lights.fogRange.y - lights.fogRange.x), 0.0, 1.0);
    }
    // 2 or 3: by height. Divided by the signed gap, so a fog running upwards needs no other case.
    if (kinds > 1.5) {
        let low = (lights.fogRange.z - worldPos.y) / (lights.fogRange.z - lights.fogRange.w);
        amount = max(amount, clamp(low, 0.0, 1.0));
    }
    return amount;
}

struct LightSample {
    diffuse: vec3<f32>,
    specular: vec3<f32>,
};

// Where a light is from a point on a surface, and how much of it survives getting there. The three
// kinds differ here and nowhere else.
fn sampleLight(index: u32, worldPos: vec3<f32>, normal: vec3<f32>, viewDir: vec3<f32>) -> LightSample {
    let item = lights.items[index];
    var dir = normalize(item.vector.xyz);
    var attenuation = 1.0;

    if (item.vector.w > 0.5) {
        // A lamp and a torch both have a place, and both fade out by their reach.
        var toLight = item.vector.xyz - worldPos;
        var facingPanel = 1.0;
        if (item.vector.w > 2.5) {
            // A panel shines from its nearest point, and only out of its front.
            let halfX = item.spotDirection.xyz;
            let halfY = item.spotParams.xyz;
            let lenX = max(length(halfX), 0.0001);
            let lenY = max(length(halfY), 0.0001);
            let alongX = halfX / lenX;
            let alongY = halfY / lenY;
            let fromMiddle = worldPos - item.vector.xyz;
            let nearest = item.vector.xyz
                + alongX * clamp(dot(fromMiddle, alongX), -lenX, lenX)
                + alongY * clamp(dot(fromMiddle, alongY), -lenY, lenY);
            toLight = nearest - worldPos;
            let front = normalize(cross(alongY, alongX));
            facingPanel = max(dot(-normalize(toLight), front), 0.0);
        }
        let dist = length(toLight);
        dir = toLight / max(dist, 0.0001);
        attenuation = clamp(1.0 - dist / max(item.color.a, 0.0001), 0.0, 1.0) * facingPanel;

        if (item.vector.w > 1.5 && item.vector.w < 2.5) {
            // A torch also narrows to its cone, softly at the rim.
            let cosAngle = dot(-dir, normalize(item.spotDirection.xyz));
            attenuation = attenuation * smoothstep(item.spotDirection.w, item.spotParams.x, cosAngle);
        }
    }

    var out: LightSample;
    out.diffuse = max(dot(normal, dir), 0.0) * attenuation * item.color.rgb;

    // The shine is where the light would bounce straight into the eye. the facing term kills it on
    // surfaces turned away, which would otherwise glint along their edge.
    let halfVec = normalize(dir + viewDir);
    let amount = pow(max(dot(normal, halfVec), 0.0), max(uniforms.specular.w, 1.0));
    let facing = step(0.0001, dot(normal, dir));
    out.specular = amount * facing * attenuation * uniforms.specular.rgb * item.color.rgb;
    return out;
}

struct LitSurface {
    diffuse: vec3<f32>,
    shine: vec3<f32>,
    // The casting light's own share, kept apart so the fragment can take that one away and no other.
    casterDiffuse: vec3<f32>,
    casterShine: vec3<f32>,
};

// The k-th of the lights this model is lit by, as its place in the scene's block plus one, 0 once
// the list has ended. Two spare numbers of its block carry the list, four lights of six bits each.
fn meshLight(k: u32) -> u32 {
    let lane = select(uniforms.normalMatrix[3].y, uniforms.normalMatrix[3].x, k < 4u);
    return (u32(lane) >> ((k % 4u) * 6u)) & 63u;
}

// Every light on this surface, with the casting one's share also kept on its own.
fn litBy(worldPos: vec3<f32>, normal: vec3<f32>, viewDir: vec3<f32>) -> LitSurface {
    var out: LitSurface;
    out.diffuse = vec3<f32>(0.0);
    out.shine = vec3<f32>(0.0);
    out.casterDiffuse = vec3<f32>(0.0);
    out.casterShine = vec3<f32>(0.0);

    let caster = i32(lights.shadowParams.w);
    for (var k = 0u; k < ${MAX_LIGHTS}u; k = k + 1u) {
        let named = meshLight(k);
        if (named == 0u) {
            break;
        }
        let i = named - 1u;
        let contribution = sampleLight(i, worldPos, normal, viewDir);
        out.diffuse = out.diffuse + contribution.diffuse;
        out.shine = out.shine + contribution.specular;
        if (i32(i) == caster) {
            out.casterDiffuse = contribution.diffuse;
            out.casterShine = contribution.specular;
        }
    }
    return out;
}

// Where this point falls in the map. Worked out at the corner, which is the cheap half.
//
// The point is first moved towards the casting light, by shadowParams.x in the world's units: that is
// what keeps a surface from shadowing itself, and moved in the world it means the same distance for
// a sun and for a torch, near and far. Taken off the depth instead, it did not: a torch's depth is
// not even, so the same number was a few centimetres by it and two metres across the room, and a
// floor or a wall that close behind a thin wall was taken as lit straight through it.
fn shadowCoordOf(worldPos: vec3<f32>) -> vec4<f32> {
    if (lights.shadowParams.w < 0.0) {
        return lights.shadowMatrix * vec4<f32>(worldPos, 1.0);
    }
    let caster = lights.items[u32(lights.shadowParams.w)].vector;
    // A sun's is the way towards it; a torch's, where it is.
    let toward = select(normalize(caster.xyz - worldPos), normalize(caster.xyz), caster.w < 0.5);
    return lights.shadowMatrix * vec4<f32>(worldPos + toward * lights.shadowParams.x, 1.0);
}

// Whether the light can see this point: 1 lit, 0 hidden, and in between along a rim, because the
// card compares four steps at once and hands back how many said yes.
//
// This is the **one thing the built-in drawing works out per pixel rather than per corner**, and it is
// deliberate: a shadow's edge is a hard line across a surface, and smeared between corners it would
// land on triangle boundaries instead of where the wall is.
fn shadowFactor(coord: vec4<f32>) -> f32 {
    if (lights.shadowParams.w < 0.0) {
        return 1.0;
    }
    let proj = coord.xyz / max(coord.w, 0.0001);
    let uv = vec2<f32>(proj.x * 0.5 + 0.5, 0.5 - proj.y * 0.5);
    // Outside the map there is no answer, so the answer is "lit". Anything else would put a dark
    // square edge across the world where the square the light covers happens to end.
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || proj.z < 0.0 || proj.z > 1.0) {
        return 1.0;
    }
    // Level and not the plain one: the plain one picks a mip from the derivatives, which needs
    // every pixel of a quad to be taking the same branch, and the one above is a branch.
    return textureSampleCompareLevel(shadowMap, shadowSampler, uv, proj.z);
}

// What is left of the light once the casting one has been taken away where it cannot see.
fn litWithShadow(light: vec3<f32>, casterLight: vec3<f32>, coord: vec4<f32>) -> vec3<f32> {
    let hidden = (1.0 - shadowFactor(coord)) * lights.shadowParams.y;
    return light - casterLight * hidden;
}

`;

/**
 * What the built-in ending reads of a model drawn together, and nothing else: its colour, its glow,
 * and three spare numbers of its turning matrix (its occlusion, whether it adds, its cutoff). Copying
 * all its numbers at every pixel cost the card time it showed; every other one is the corner's.
 */
const BATCHED_FRAGMENT_READ = /* wgsl */ `
    uniforms.tint = meshSlots[in.slot].tint;
    uniforms.emissive = meshSlots[in.slot].emissive;
    uniforms.normalMatrix[0].w = meshSlots[in.slot].normalMatrix[0].w;
    uniforms.normalMatrix[2].w = meshSlots[in.slot].normalMatrix[2].w;
    uniforms.normalMatrix[3].z = meshSlots[in.slot].normalMatrix[3].z;`;

/**
 * How a model drawn together with the ones like it reads its numbers: every slot of the pass, read
 * as one list, and its own copied out at the top of each stage, into the name every function of the
 * shader already reads. The corner knows its slot as its instance; the pixel is handed it, flat.
 */
const BATCHED_UNIFORMS = /* wgsl */ `@group(2) @binding(0) var<storage, read> meshSlots: array<Uniforms>;
var<private> uniforms: Uniforms;`;

/**
 * What every model shader declares first: its numbers, the scene's lights, and the functions that
 * light a corner. See {@link meshShaderFor} for what `batched` changes.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const MESH_SHADER_TYPES = meshShaderTypes(false);

/**
 * What the vertex hands the fragment for an ordinary model: where it landed, which texel to read,
 * and how lit it came out.
 *
 * **Only what the built-in ending reads**, and deliberately not the normal or the world position. A
 * material that wants those declares a wider one of these for itself, and pays for carrying them
 * across every triangle. A model with no material of its own should not.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
const meshVertexOutput = (cull: TCullMode, secondUv: boolean, batched = false): string => /* wgsl */ `struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    // Where in the picture, times a depth to undo the card's correction with (see affineUv).
    @location(0) uv: vec3<f32>,
    @location(1) light: vec3<f32>,
    @location(2) shine: vec3<f32>,
    // Where this corner falls in the shadow map, and the casting light's own share of the two
    // above. Carried across every triangle whether a scene casts or not, which is the one real
    // cost this feature has on a scene that does not: three more numbers a corner, smeared.
    @location(3) shadowCoord: vec4<f32>,
    @location(4) casterLight: vec3<f32>,
    @location(5) casterShine: vec3<f32>,
    // The colour painted on the corner, smeared across the triangle like the light is.
    @location(6) color: vec4<f32>,
    // How much of the corner the fog has taken, smeared like the light; and in y how much it faces the
    // sky, for an ambient with a ground (see skyward), carried beside it rather than in a place of
    // its own.
    @location(7) fog: vec2<f32>,${cull === 'none' ? twoSidedOutput(8) : ''}${secondUv ? `
    // The second picture coordinate, for an occlusion laid out by it, times the same depth as the
    // first (see affineUv), so it stretches as the colour does. Only a model whose occlusion asks for
    // it carries it.
    @location(${cull === 'none' ? 11 : 8}) uv2: vec2<f32>,` : ''}${batched ? `
    // Which slot this model's numbers are in, the same for every pixel of it.
    @location(${(cull === 'none' ? 11 : 8) + (secondUv ? 1 : 0)}) @interpolate(flat) slot: u32,` : ''}
};

`;

export const MESH_VERTEX_OUTPUT = meshVertexOutput('back', false);

/**
 * The light of the side facing away, for a model drawn on both sides: the four colours a side is lit
 * with, packed into three runs of four numbers from `first` on. Packed because a material already
 * carries nearly as many as a card promises to carry, and three is what is left.
 *
 * @internal
 */
export const twoSidedOutput = (first: number): string => `
    // The light of the side facing away (see FacedLight), packed: a model drawn on both sides is lit
    // on both, and the fragment takes the side it is.
    @location(${first}) back0: vec4<f32>,
    @location(${first + 1}) back1: vec4<f32>,
    @location(${first + 2}) back2: vec4<f32>,`;

/**
 * What the corner works out for the side facing away, and packs: the same lights, with the surface
 * turned the other way. Twice the light for a model drawn on both sides, and only for that one.
 *
 * @internal
 */
export const TWO_SIDED_WRITE = /* wgsl */ `
    let back = litBy(worldPos, -worldNormal, viewDir);
    out.back0 = vec4<f32>(back.diffuse, back.shine.x);
    out.back1 = vec4<f32>(back.shine.yz, back.casterDiffuse.xy);
    out.back2 = vec4<f32>(back.casterDiffuse.z, back.casterShine);
`;

/**
 * The light of the side being drawn, read from the corner's two: what the fragment uses in place of
 * the corner's own for a model drawn on both sides.
 *
 * @internal
 */
export const FACED_LIGHT = /* wgsl */ `
struct FacedLight {
    light: vec3<f32>,
    shine: vec3<f32>,
    casterLight: vec3<f32>,
    casterShine: vec3<f32>,
};

fn facedLight(in: VertexOutput, front: bool) -> FacedLight {
    var out: FacedLight;
    if (front) {
        out.light = in.light;
        out.shine = in.shine;
        out.casterLight = in.casterLight;
        out.casterShine = in.casterShine;
        return out;
    }
    out.light = in.back0.xyz;
    out.shine = vec3<f32>(in.back0.w, in.back1.xy);
    out.casterLight = vec3<f32>(in.back1.zw, in.back2.x);
    out.casterShine = in.back2.yzw;
    return out;
}
`;

/**
 * What turns a facing the way a 3x3 turns a surface, for a matrix worked out in the shader: its
 * inverse flipped, the same answer `mat.normalMatrix` gives the one each model is handed, at a length
 * of its own, since every facing is brought back to length one after. A mirror flips it as it flips
 * the surface. One that flattens an axis, even nearly, has none worth trusting, and turns the facing
 * by its axes brought back to length one: where `mat.normalMatrix` draws the line, and what it does
 * past it, so a facing worked out here is the one the drawn model is handed.
 *
 * @internal
 */
export const FACING_TURN = /* wgsl */ `
fn facingTurnOf(m: mat3x3<f32>) -> mat3x3<f32> {
    let flipped = mat3x3<f32>(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]));
    let det = dot(m[0], flipped[0]);
    let sizes = vec3<f32>(length(m[0]), length(m[1]), length(m[2]));
    if (!(abs(det) > sizes.x * sizes.y * sizes.z * 1e-6)) {
        let k = select(sizes, vec3<f32>(1.0), sizes == vec3<f32>(0.0));
        return mat3x3<f32>(m[0] / k.x, m[1] / k.y, m[2] / k.z);
    }
    return flipped * sign(det);
}
`;

/**
 * What a corner reads of the instance it belongs to, for a model drawn as many: the three rows of its
 * placement, its colour and its four numbers (see `MESH_INSTANCES`). The same in every shader that
 * draws instances, the shadow's included.
 *
 * @internal
 */
export const INSTANCE_INPUTS = /* wgsl */ `
    @location(${INSTANCE_LOCATION}) instanceRow0: vec4<f32>,
    @location(${INSTANCE_LOCATION + 1}) instanceRow1: vec4<f32>,
    @location(${INSTANCE_LOCATION + 2}) instanceRow2: vec4<f32>,
    @location(${INSTANCE_LOCATION + 3}) instanceColor: vec4<f32>,
    @location(${INSTANCE_LOCATION + 4}) instanceData: vec4<f32>,`;

/**
 * The instance's placement, put back together from its three rows: `instance`, which places a corner
 * inside the model the way a bone mix does, before the model's own placement.
 *
 * @internal
 */
export const INSTANCE_PLACE = /* wgsl */ `
    let instance = mat4x4<f32>(
        vec4<f32>(instanceRow0.x, instanceRow1.x, instanceRow2.x, 0.0),
        vec4<f32>(instanceRow0.y, instanceRow1.y, instanceRow2.y, 0.0),
        vec4<f32>(instanceRow0.z, instanceRow1.z, instanceRow2.z, 0.0),
        vec4<f32>(instanceRow0.w, instanceRow1.w, instanceRow2.w, 1.0),
    );`;

/**
 * The way a corner's surface faces in the world, for the side that is drawn: turned round when only
 * the inside is, so a dome of sky is lit from within.
 *
 * @internal
 */
export const worldNormalOf = (cull: TCullMode, facing: string): string =>
    `${cull === 'front' ? '-' : ''}normalize((uniforms.normalMatrix * vec4<f32>(${facing}, 0.0)).xyz)`;

/**
 * Everything both mesh shaders declare before either of them draws anything.
 *
 * `secondUv` is for a model whose occlusion is laid out by its second picture coordinate: it reads
 * that coordinate from the corner's detail run and carries it to the pixel.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const meshShaderCommon = (cull: TCullMode, secondUv = false, batched = false): string =>
    meshShaderTypes(batched) + meshVertexOutput(cull, secondUv, batched) + (cull === 'none' ? FACED_LIGHT : '');

export const MESH_SHADER_COMMON = meshShaderCommon('back');

/**
 * The part that turns light into a colour on screen.
 *
 * Shared word for word with the shader that bends a model around its bones, because bending is a
 * thing that happens to corners: by the time anything is painted, the two have nothing left to
 * disagree about.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const meshFragment = (cull: TCullMode, secondUv = false, batched = false): string => {
    // A model drawn on both sides reads the light of the side it is; any other has one.
    const lit = cull === 'none' ? 'side' : 'in';
    return /* wgsl */ `
@fragment
fn fs(in: VertexOutput${cull === 'none' ? ', @builtin(front_facing) front: bool' : ''}) -> @location(0) vec4<f32> {${batched ? BATCHED_FRAGMENT_READ : ''}${cull === 'none' ? `
    let side = facedLight(in, front);` : ''}
    let uv = in.uv.xy / in.uv.z;
    let texColor = textureSample(meshTexture, meshSampler, uv);
    // Its glow, through its picture when it has one: lit windows on a dark wall.
    let glow = uniforms.emissive.rgb * textureSample(meshEmissive, meshSampler, uv).rgb;
    // The floor is a floor and not an addition: a surface facing away is dim, never brighter than
    // one facing the light.
    // Only the casting light's share is taken away, so a thing in the sun's shadow is still lit by
    // the lamp beside it. Taking the whole lot away is what makes a shadow read as a dark smudge.
    let shaded = litWithShadow(${lit}.light, ${lit}.casterLight, in.shadowCoord);
    // A crease lowers the floor and nothing else: a lamp reaching into it lights it as it would
    // anywhere.
    // The side facing away faces the sky the other way round.
    let lit = max(shaded, ambientAt(${cull === 'none' ? 'select(1.0 - in.fog.y, in.fog.y, front)' : 'in.fog.y'}) * occlusionAt(${secondUv ? 'in.uv2 / in.uv.z' : 'uv'}));
    // The colour painted on the corners multiplies in with the picture, the way the era's hardware
    // combined them: a green corner over a dirt picture is grass. Unpainted corners are white.
    let color = texColor * uniforms.tint * in.color * vec4<f32>(lit, 1.0);
    // Cut out rather than blended: below the material's cutoff the pixel is not there at all, and
    // above it is solid. It rides in a spare number of the turning matrix; zero cuts nothing.
    if (color.a < uniforms.normalMatrix[3].z) {
        discard;
    }

    // The shine and the glow sit on top, not multiplied by the picture: a highlight is light
    // bouncing off the surface, not part of what is painted on it.
    let shine = litWithShadow(${lit}.shine, ${lit}.casterShine, in.shadowCoord);
    // The fog last, over everything, glow included: a lamp far off in the fog is lost in it too.
    // One that adds its colour (normalMatrix[2].w) fades into the fog towards black, adding less:
    // adding the fog's colour would brighten it.
    return vec4<f32>(mix(color.rgb + shine + glow, lights.fog.rgb * (1.0 - uniforms.normalMatrix[2].w), in.fog.x), color.a);
}
`;
};

export const MESH_SHADER_FRAGMENT = meshFragment('back');

/**
 * What draws a model that does not bend. See {@link MESH_SHADER_COMMON} for the whole of it, and
 * {@link meshShaderCommon} for `secondUv`.
 *
 * `batched` is the twin that draws a run of models alike in one go, each one an instance: the shape,
 * the pictures and the way it is drawn are the run's, and everything else (where it is, its colour,
 * the lights that reach it) is its own, read from its slot by its instance number. It says the same
 * thing word for word once those numbers are read.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const meshShaderFor = (cull: TCullMode, secondUv = false, batched = false): string => meshShaderCommon(cull, secondUv, batched) + /* wgsl */ `
@vertex
fn vs(
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
    @location(5) color: vec4<f32>,${secondUv ? `
    @location(7) uv2: vec2<f32>,` : ''}${batched ? `
    @builtin(instance_index) slot: u32,` : ''}
) -> VertexOutput {
    var out: VertexOutput;${batched ? `
    uniforms = meshSlots[slot];
    out.slot = slot;` : ''}
    out.position = snapToPixels(uniforms.mvp * vec4<f32>(position, 1.0));

    let worldPos = (uniforms.model * vec4<f32>(position, 1.0)).xyz;
    let worldNormal = ${worldNormalOf(cull, 'normal')};
    let viewDir = viewDirOf(worldPos);

    let surface = litBy(worldPos, worldNormal, viewDir);
    out.light = surface.diffuse;
    out.shine = surface.shine;
    out.casterLight = surface.casterDiffuse;
    out.casterShine = surface.casterShine;${cull === 'none' ? TWO_SIDED_WRITE : ''}
    out.shadowCoord = shadowCoordOf(worldPos);
    out.uv = affineUv(uv, out.position);
    out.color = color;
    out.fog = vec2<f32>(fogAt(worldPos), skyward(worldNormal));${secondUv ? `
    out.uv2 = affineUv(uv2, out.position).xy;` : ''}
    return out;
}

` + meshFragment(cull, secondUv, batched);

export const MESH_SHADER = meshShaderFor('back');
