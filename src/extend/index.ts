/**
 * `nacatamalon/extend`: the part of the public surface for a package that **extends** the engine,
 * such as a physics adapter, and never for a game.
 *
 * An extension is handed objects by the engine and has to reach where they really are, tell which
 * game it is working for and hang its own work on both. None of it is secret, and none of it is
 * where a game starts: a game installs an extension with the function that extension exports
 * (`installPhysics2d()`), and that function is what calls in here.
 *
 * It is its own door rather than part of the front one so that what a game sees when it types
 * `import { } from 'nacatamalon'` is only what a game uses, and rather than part of
 * `nacatamalon/authoring` because an extension runs inside a published game, which a tool never
 * does.
 *
 * Some of these types name WebGPU's own (the running game carries its device). TypeScript 6 has
 * them; on TypeScript 5 an extension adds `@webgpu/types` to its own project.
 *
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */

// Whether the running engine is one the plugin was made for, said the same way by every plugin.
export { requireEngine } from './require_engine';

// A kind of file of the plugin's own, loaded, counted, waited on and let go of like the engine's.
export { registerAssetType } from '../loaders/plugin/asset_types';
export type { TAssetType, TAssetTypeDefinition, TAssetTypeHelp, TPluginAsset } from '../loaders/plugin/types';

// A screen effect of the plugin's own, with a name the game's data can use, as the engine's have.
export { registerPostEffect } from '../post/register_post_effect';
export type { TPostBuiltinInfo, TEffectField, TBuiltinPostEffect } from '../post';

// Installing what simulates physics, and the shape of one. `null` uninstalls it.
export { registerPhysicsProvider } from '../physics';
export type { TPhysicsProvider } from '../physics';
// What a provider draws its bodies with for the debug mode, in the colours every physics shares.
export { DEBUG_COLORS } from '../debug/t_debug_draw';
export type { TDebugDraw } from '../debug/t_debug_draw';

// Which game is being built right now, and which of its objects: what an extension asks while a
// scene is put together, so its own work belongs to the right one.
export { getActiveGame } from '../store';
export { getActiveBox as getActiveGameObject } from '../store';
export type { TRuntimeStore } from '../store';

// Where an object really is. Its placement as written, its placement in the world with every
// parent applied, and the way back: a position in the world turned into one relative to a parent.
export { placementOf, worldPlacementOf, localPositionFrom } from '../box';
// The same for a world with depth in it. Kept apart from the flat set: a body in space needs a
// place, a full turn and a size on three axes, and a flat scene would carry all of that for nothing.
export { placement3dOf, worldPlacement3dOf, localPosition3dFrom, localQuaternionFrom } from '../box';
export type { TPose3d } from '../box';
// Every object in the tree as the engine holds it, whatever made it. A game names `TGameObject`;
// this is what the engine's own signatures name (`onReport`, `listen`), so it has a door.
export type { TBox } from '../box';

// What a running game has in it, for a tool that watches one: its scenes, its systems and its files,
// with who asked for each file and who keeps it loaded, and when either half changed.
export { inspectGame } from './inspect_game';
export type { TGameInspection, TSceneInspection, TSystemInspection, TAssetInspection, THolderInspection, TLoadsInspection } from './inspect_game';
export { onScenesChanged, onAssetsChanged } from './game_changes';

// The state machines of an object, and every change of state of a game's, for a tool that shows
// what each object is doing and can put one in another state.
export { stateMachinesOf, onStateMachineChange } from './state_machines';
export type { TStateMachineInspection, TStateMachineChange } from '../hooks/state/use_state_machine';
