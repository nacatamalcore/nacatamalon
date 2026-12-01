import type { TBox } from '../box';
import { getActiveGame } from '../store/active_game';
import { firstTimeIn } from '../utils/first_time_in';
import type { TCharacter3d, TCollisionShape, TPhysicsBody, TPhysicsWorld } from './types/t_physics';
import type { TCharacterBody2d, TCharacterShape2d } from './character/t_character_body_2d';
import type { TDebugDraw } from '../debug/t_debug_draw';

/**
 * What something has to supply for a scene's colliders to actually move.
 *
 * **The engine knows the *format* of physics and none of its *behaviour*.** It keeps the records,
 * writes them down and hands them here. Simulating lives in a door you opt into
 * (`nacatamalon/physics2d`), so a game that never simulates never pays for the WebAssembly, and a
 * tool can draw a collider's outline without loading a physics engine at all.
 *
 * It is the same relation a behaviour already has with its code: the document names what it wants,
 * and what does it is registered from outside.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPhysicsProvider = {
    /**
     * Called once for the world a scene declares, and always before any body of that scene: the
     * world lives on the scene's root, and a root is built before what is under it.
     */
    createWorld: (world: TPhysicsWorld) => void;
    /**
     * Called for each object carrying a collider. `box` is the object that owns it: where it starts
     * and where the simulation writes back to.
     */
    createBody: (box: TBox, body: TPhysicsBody) => void;
    /**
     * Called for each collision shape, after the body it belongs to: `owner` is the object carrying
     * that body, `box` the one carrying the shape, which places it. A provider ignores a shape of the
     * other dimension, as it does a body. Optional: one without it simulates bodies' own shapes only.
     */
    addShape?: (owner: TBox, box: TBox, shape: TCollisionShape) => void;
    /**
     * Called for each object a scene says is a walking character (`character-body-3d`), after its
     * own components: the provider of that dimension puts it in its world, where a behaviour finds
     * it. Optional: a provider with no characters ignores it.
     */
    createCharacter3d?: (box: TBox, character: TCharacter3d) => void;
    /**
     * Tells `told` from now on whenever the body of `box` starts or stops touching another, with the
     * other's box: what collisions asked by component or by tag count. Answers whether it is the one
     * simulating that body, so the engine knows to ask no other. Optional: a provider without it
     * only leaves physics out of those collisions.
     */
    watchContacts?: (box: TBox, told: (other: TBox, started: boolean) => void) => boolean;
    /**
     * Whether `box` still has a body here: `true` or `false` when this provider simulates it, and
     * `undefined` when it is not this provider's. A body taken away while its object stays touches
     * nothing any more. Optional, like `watchContacts`.
     */
    hasBody?: (box: TBox) => boolean | undefined;
    /**
     * A platformer's character for `useTileBody2d` on `box`, when this provider moves the scene the
     * object is in and has a character of its own, which then walks among its bodies as well as on
     * the maps. `undefined` leaves it to the character that walks on the maps alone. Optional.
     */
    createCharacter2d?: (box: TBox, shape: TCharacterShape2d) => TCharacterBody2d | undefined;
    /**
     * Draws what this provider moves in `scene` for the debug mode (`useGame().setDebugEnabled`),
     * once a frame while it is on. The engine already draws the colliders of the full simulation
     * from what each object keeps, the hitboxes and the maps' tiles; this is for what only the
     * provider knows. Optional.
     */
    drawDebug?: (scene: TBox, draw: TDebugDraw) => void;
};

/**
 * Everything installed to simulate, in the order it was installed.
 *
 * **A list and not one slot**, because the two halves of physics are separate packages and a game
 * with both a flat and a solid world installs both. With one slot the second install replaced the
 * first and every collider of the other dimension went inert without a word: the provider that won
 * simply ignored what was not its own, and the engine had already handed it over, so nothing was
 * left to complain. Holding a list is what makes the rule each adapter already states true, that
 * each one answers for its own dimension and leaves the rest alone.
 */
let providers: TPhysicsProvider[] = [];
/**
 * How many times an adapter has been installed or taken away: a change says the warning below again,
 * since what was missing may now be there, or be gone.
 */
let installs = 0;

/**
 * Installs something to simulate the physics a scene declares. `null` uninstalls **everything**,
 * which is what a tool does when it leaves play mode, so an editing session never simulates.
 *
 * Installing the same one twice does nothing the second time, so a scene that is rebuilt does not
 * end up simulated twice over.
 *
 * Installing clears the "nothing is simulating" warning, so a newly installed adapter reports its
 * own problems instead of staying quiet because an earlier one already complained.
 *
 * Most games never call this: an adapter offers one call that does it, and that is the line to
 * write (`installPhysics2d()`, `installPhysics3d()`). This is the door underneath, for a host that
 * decides for itself when simulation is on, which is what a tool with a play button is.
 *
 * @example
 * ```ts
 * import { installPhysics2d } from 'nacatamalon/physics2d';
 *
 * installPhysics2d();
 * ```
 * @param next - The provider to install, or `null` to uninstall every one.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const registerPhysicsProvider = (next: TPhysicsProvider | null): void => {
    if (next === null) {
        providers = [];
    } else if (!providers.includes(next)) {
        providers.push(next);
    }
    installs += 1;
};

/**
 * Everything simulating, which is empty when nothing is.
 *
 * @internal
 */
export const getPhysicsProviders = (): readonly TPhysicsProvider[] => providers;

/**
 * Says **once per registration** that a scene declares physics nothing can simulate.
 *
 * Once, because the alternative is a line per collider: a scene with two hundred crates would bury
 * every other message, and the two-hundredth says nothing the first did not.
 *
 * Deliberately not an error. A scene with no adapter still opens, still draws and still writes back
 * out without losing anything; it just sits still. That is exactly what a tool wants while somebody
 * is building the level, so making it fatal would break the main use.
 *
 * @internal
 */
export const warnMissingPhysicsProvider = (): void => {
    if (!firstTimeIn(getActiveGame(), `physics: nothing installed: ${installs}`)) {
        return;
    }
    console.warn('[NacatamalOn] physics: this scene declares physics and nothing is installed to simulate it, so its colliders sit still. Install an adapter and call installPhysics2d(), installPhysics3d() or installRetroPhysics2d().');
};
