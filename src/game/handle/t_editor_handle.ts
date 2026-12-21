import type { TGameObject } from '../../hooks/spawn/use_spawn';
import type { TBoxNode } from '../../scene/document/types/t_scene_doc';
import type { TBox } from '../../box';
import type { TSceneFn } from '../../scene/types/t_scene_fn';
import type { TGameHandle } from './t_game_handle';
import type { TCamera2d } from '../../camera/types/t_camera_2d';
import type { TCamera3d } from '../../camera/types/t_camera_3d';
import type { TDrawable } from '../../gameobjects/types';
import type { TCaptureResult } from '../../render/interface';
import type { TCaptureOptions } from '../capture/types/t_capture_options';
import type { TPostChain, TPostEffect } from '../../post';
import type { TCameraPreview } from '../preview/types/t_camera_preview';
import type { TActionsHandle } from '../../input';
import type { TCanvasFit } from '../../DOM/types/t_canvas_fit';
import type { TSongDoc } from '../../audio/synth';
import type { TSoundLog } from '../../audio/sound_log';
import type { TMotionDoc } from '../../motion/types/t_motion_doc';
import type { TMachineDoc } from '../../machine/types/t_machine_doc';
import type { TMotionPreview } from '../../motion/preview_motion';
import type { TLanguageDoc, TLanguageOptions, TLanguageValues } from '../../language/types/t_language';
import type { TUiThemeDoc } from '../../ui/theme/types/t_ui_theme';

/**
 * What a tool may do with a running game on top of what the game may do with itself.
 *
 * The line between the two is the one question the whole public surface is cut by: **would a
 * published game ever call this?** A game changes scene by name, from inside, through the scenes it
 * declared at the start. A tool replaces the scene from outside every time the document it is
 * editing changes, which no game does. So this is reached through the tools' door
 * (`nacatamalon/authoring`) and never appears on what a game holds.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TEditorHandle = TGameHandle & {
    /**
     * Stops everything running and starts this scene in its place, under this name, and hands back
     * its root.
     *
     * The same name can be given a new body as often as a tool likes, which is what happens on every
     * edit: inside a game that would be refused, because two bodies under one name is a mistake
     * there. The root comes back at once, built, so there is nothing to wait for.
     */
    loadScene(name: string, scene: TSceneFn): TBox;
    /**
     * Looks at the screen through `camera` instead of each scene's own 3D camera, or through the
     * scenes' own again with `null`. How an editor flies round a level without moving the camera the
     * level was written with.
     *
     * The camera is read every frame and not copied, so moving it in place is enough. Only the
     * screen is looked at through it: a picture a scene draws into keeps its own camera.
     */
    setViewportCamera(camera: TCamera3d | null): void;
    /**
     * The camera set with `setViewportCamera`, or `null` when each scene uses its own.
     */
    getViewportCamera(): TCamera3d | null;
    /**
     * The same for the flat half: `camera` pans and zooms every scene's 2D, in the game's pixels, in
     * place of the scene's own 2D camera (or of none). `null` gives the scenes back their own.
     */
    setViewportCamera2d(camera: TCamera2d | null): void;
    /**
     * The camera set with `setViewportCamera2d`, or `null`.
     */
    getViewportCamera2d(): TCamera2d | null;
    /**
     * Draws what is pinned to the screen (a HUD, a box in screen space) through `camera` instead of
     * in screen pixels, or in screen pixels again with `null`.
     *
     * For a view bigger than the game's screen, such as an editor's canvas fitted to its window
     * (`setCanvasFit`): pinned to that canvas, a HUD would sit in its corner, small and still while
     * the level pans and zooms under it. Through a camera that puts the game's screen where the
     * game shows in the view, the HUD is where the player sees it, and moves with the level. Like
     * the viewport cameras, it reaches the screen and not the pictures a scene draws into.
     *
     * The camera maps the screen's pixels the way a 2D camera maps the world: `transform` is the
     * screen point at the view's top-left corner, and `zoom` how big a screen pixel is.
     *
     * @example
     * ```ts
     * // The game's screen shown at 3×, its top-left corner 120 pixels into the view.
     * handle.setScreenCamera2d({ type: 'camera-2d', id: 'editor-screen', transform: { x: -40, y: -40, rotation: 0 }, zoom: 3 });
     * ```
     */
    setScreenCamera2d(camera: TCamera2d | null): void;
    /**
     * The camera set with `setScreenCamera2d`, or `null`.
     */
    getScreenCamera2d(): TCamera2d | null;
    /**
     * The size of the screen what is pinned to it counts its `anchorTo` from, in game pixels, or
     * the screen's own again with `null`.
     *
     * With the canvas fitted to a bigger view (`setCanvasFit`), the screen is that view, and a score
     * anchored to its top-right corner would sit in the view's corner. Given the game's own size, it
     * is in the corner of the game's screen, where `setScreenCamera2d` shows it. A size other than
     * the game's shows where it would be on that screen: the narrowest a game with `minWidth` has.
     *
     * @example
     * ```ts
     * // Where the HUD sits on the narrowest screen the game has, 1280 x 720.
     * handle.setScreenSize2d({ width: 1280, height: 720 });
     * ```
     */
    setScreenSize2d(size: { width: number; height: number } | null): void;
    /**
     * The size set with `setScreenSize2d`, or `null`.
     */
    getScreenSize2d(): { width: number; height: number } | null;
    /**
     * How far in from each edge of the game's screen a device covers it (a notch, rounded corners, a
     * home bar), in game pixels, as if the game ran on it; or the device's own again with `null`.
     * What `getSafeInsets` gives, and what a UI root with `safeArea` keeps clear of.
     *
     * @example
     * ```ts
     * // A phone held upright, with a notch at the top and a home bar at the bottom.
     * handle.setSafeInsets({ top: 16, right: 0, bottom: 8, left: 0 });
     * ```
     */
    setSafeInsets(insets: { top: number; right: number; bottom: number; left: number } | null): void;
    /**
     * The insets set with `setSafeInsets`, or `null`.
     */
    getSafeInsets(): { top: number; right: number; bottom: number; left: number } | null;
    /**
     * What is likely not as its author meant in a box's part in a UI, as laid out now: what it holds
     * spilling past its edges, a size of nothing, a field that does nothing where it is. Each a
     * sentence saying what happens and what would change it. None for a box with no `ui`.
     */
    uiNotices(box: TBox): string[];
    /**
     * Shows a list of the scene being edited with rows, as the game will: one per item, each made of
     * `template` (what its rows are made of, as the document has it now), after `after` (that box in
     * the scene). None of them is the document's. Called again, those before go; no items, that is all.
     */
    previewListRows(box: TBox, template: TBoxNode, after: TBox, items: readonly unknown[]): TBox[];
    /**
     * Shows a box with a UI as its theme draws it in a state (hovered, pressed, focused, disabled,
     * selected), whatever the pointer and the focus do; `null` shows it as they make it again. For
     * seeing a button's states while the game is held still.
     */
    previewUiState(box: TBox, state: 'hover' | 'pressed' | 'focused' | 'disabled' | 'selected' | null): void;
    /**
     * Where what a box with a UI shows for one of its style's fields comes from: `'local'` (its own
     * style), `'state:hover'` and the rest, `'style:name'` (a named style, or one it is based on),
     * `'role:button'` and the rest (what its theme gives every box of its kind), `'inherited'` (a
     * box above it: a text colour or size) or `'engine'` (nothing says it).
     */
    uiStyleSource(box: TBox, key: string): string;
    /**
     * The styles a box with a UI can name in the theme it is under (not those every box of a kind
     * takes): none while it has no theme.
     */
    uiStyleNames(box: TBox): string[];
    /**
     * Puts a theme file's new document into the game as it runs: every theme loaded from this `src`
     * takes it, and every UI using it looks again on the next frame. Says how many it changed: none
     * when the game has not loaded it.
     */
    updateUiTheme(src: string, doc: TUiThemeDoc): number;
    /**
     * Puts a `.lang` file's new document into the game as it runs: its texts say it on the next
     * frame. Whether the game has that file.
     */
    updateLanguage(src: string, doc: TLanguageDoc): boolean;
    /**
     * Gives the game other languages as it runs (one added, another main one; `null` for none). Those
     * that stay keep their words, and the game the one it is in when it is still there. Settles once
     * what it needs has come.
     */
    setLanguages(options: TLanguageOptions | null): Promise<void>;
    /**
     * Shows the game in a language (`null` for its main one) without keeping it as the player's
     * choice; with `longer`, its texts are made some four tenths longer, to see whether they fit.
     * Whether it did, once its words and font have come.
     */
    previewLanguage(code: string | null, longer?: boolean): Promise<boolean>;
    /** The languages of the game and the one it is in: an empty list in one with none. */
    getLanguages(): { current: string; all: Array<{ code: string; name: string }> };
    /** What a key says now with its gaps filled, or `undefined` when no language has it. */
    textOfKey(key: string, values?: TLanguageValues): string | undefined;
    /**
     * Shows only these kinds of drawing on the screen, or all of them again with `null`. Nothing
     * leaves the scene: a hidden kind is simply not drawn, and comes back as it was. Like the
     * viewport cameras, it reaches the screen and not the pictures a scene draws into. `'follow'` is
     * everything in a UI that follows something in the world, of whatever kind it is.
     */
    setViewportLayers(layers: ReadonlyArray<TDrawable['type'] | 'follow'> | null): void;
    /**
     * The box of a UI that follows something in the world (`useUiFollow`) seen at a point, the one on
     * top, or `null`. The point is of the screen what is pinned is laid out on: through
     * `getScreenCamera2d` when there is one.
     */
    followerAt(x: number, y: number): TGameObject | null;
    /**
     * The kinds set with `setViewportLayers`, or `null` for all.
     */
    getViewportLayers(): ReadonlyArray<TDrawable['type'] | 'follow'> | null;
    /**
     * Takes a picture of the game, and hands back its pixels.
     *
     * The only way to see what was drawn: the screen of a WebGPU game cannot be read back, so the
     * next frame draws the scenes once more into a picture that can. With no options it is a picture
     * of the screen; with options it is something else without touching the screen: the game as a
     * player sees it, say, with `null` cameras (each scene's own) at the project's size.
     *
     * Raw `RGBA8`, not a file: making a PNG needs the page, and whoever wants one makes it. Works while
     * the game is paused. One at a time, and it fails, rather than waiting for ever, if the frame that
     * draws it throws or the game is destroyed first.
     *
     * ```ts
     * const { width, height, data } = await editor.capture();
     * const image = new ImageData(new Uint8ClampedArray(data), width, height);
     * ```
     */
    capture(options?: TCaptureOptions): Promise<TCaptureResult>;
    /**
     * Swaps the project's screen effects for `chain`, leaving the ones a scene installed alone.
     *
     * What an editor calls when the project's look is edited: a game sets its chain once, from its
     * options, and never changes whose screen it is being shown on.
     */
    setPostChain(chain: TPostChain): void;
    /**
     * Turns uniforms of the effect that entry `index` of the project's chain made, in place, without
     * making the chain again: what a slider in an editor does while it is dragged. Only uniforms the
     * effect has; says whether there was such an effect (an entry naming a built-in this version does
     * not have makes none).
     */
    setPostUniforms(index: number, values: Readonly<Record<string, unknown>>): boolean;
    /**
     * The screen effects as they stand, in the order they run: the project's, then each scene's.
     * The live list, so whether an effect's shader or palette has arrived can be seen on it.
     */
    getPostEffects(): readonly TPostEffect[];
    /**
     * Forgets whatever was loaded under this key, so the next load reads the file again, and says
     * whether anything was. For a file that changed on disk: a game's files never change, so a game
     * never needs it. What is already on screen keeps what it had until its scene is built again.
     *
     * What it forgets no longer holds what it used (the effects it set off, its sheet, its pictures):
     * each stays for whatever else uses it, and one let go of while it held it goes now. What holds
     * it as its own part goes with it, all the way up (the effect setting it off, the effect or the map
     * on its sheet, the effect or the model wearing its picture, and the sheet whose own picture it
     * is), so the scene built again loads all of it afresh. An emitter still drawing a forgotten
     * effect keeps what it shows until it goes.
     */
    evictAsset(key: string): boolean;
    /**
     * Lets go of what `evictAsset` took out, once the scene is built again and nothing shows it: what
     * it had on the graphics card (a picture, a sheet, a font of pictures, a model and its shapes),
     * which nothing else would ever free. An effect still drawn, or still set off by another, is kept
     * for later; what a screen effect holds is left, since it outlives the scene. Says how many it is
     * done with.
     */
    releaseForgotten(): number;
    /**
     * Puts a song's new notes into the game as it plays: every loaded `.song` from this `src` (or kept
     * under this key) takes the new document, and every `useSong` playing it makes its tracks again and
     * carries on from the same beat. Says how many it changed: none when the game has not loaded it.
     */
    updateSong(src: string, doc: TSongDoc): number;
    /**
     * Puts a motion's new tracks into the game as it plays: every loaded `.motion` from this `src` (or
     * kept under this key) takes the new document, and every `useMotion` playing it finds its fields
     * again and carries on from the same moment. Says how many it changed.
     */
    updateMotion(src: string, doc: TMotionDoc): number;
    /**
     * Puts a state machine's new states and arrows into the game as it plays: every loaded `.machine`
     * from this `src` (or kept under this key) takes the new document, and every `useStateMachine`
     * running it takes it on its next frame, in the same state if the file still has it, else in the
     * file's `start`. Says how many it changed.
     */
    updateMachine(src: string, doc: TMachineDoc): number;
    /**
     * Puts the running scenes where a motion has them at `seconds`, without playing it: no events
     * happen and nothing moves on by itself. What an editor does while its time cursor is dragged.
     * The first time a field is touched, what it had is kept for `endMotionPreview`. Says how many
     * tracks moved something, and why each of the others did not.
     */
    previewMotion(doc: TMotionDoc, seconds: number): TMotionPreview;
    /**
     * Puts back every field `previewMotion` touched, as it was, and says how many.
     */
    endMotionPreview(): number;
    /**
     * The first error a scene's update threw, or `null`. The game goes on running after one, so this
     * is how a tool finds out that a scene has been skipping its update since.
     */
    getFrameError(): Error | null;
    /**
     * Draws the game once more on every frame onto another canvas, or stops with `null`: what an
     * editor shows in a corner so a shot can be watched while its own camera is somewhere else.
     *
     * It costs one more pass over the scenes per frame while it is on, and nothing when it is off,
     * which is how a game always has it. See `TCameraPreview` for what each field chooses.
     */
    setCameraPreview(preview: TCameraPreview | null): void;
    /**
     * The canvas a preview is being drawn on, or `null` when there is none.
     */
    getCameraPreview(): HTMLCanvasElement | null;
    /**
     * Fits the game's canvas another way until called with `null`, which puts the game's own
     * `scaling`, `keep` and `pixelRatio` back: what an editor does to lay a level out through the
     * whole of its window (`{ keep: 'none', pixelRatio: 'device' }`) while the game itself keeps its
     * resolution. A shipped game never changes how it fits once started: it chose that in
     * `createGame`.
     *
     * The game's size follows (`getWidth`, `getHeight`, and every camera's view of the world), as it
     * does when its container is resized.
     *
     * @example
     * ```ts
     * declare const handle: TEditorHandle;
     *
     * handle.setCanvasFit({ keep: 'none', pixelRatio: 'device' }); // editing
     * handle.setCanvasFit(null); // playing again, as the game asked
     * ```
     */
    setCanvasFit(fit: TCanvasFit | null): void;
    /**
     * Forgets the error `getFrameError` holds, so the next one is reported again, and says whether
     * there was one. What a tool calls once it has replaced what threw.
     */
    clearFrameError(): boolean;
    /**
     * Runs exactly one frame of a paused game on the next frame the page draws, then leaves it
     * paused again.
     *
     * A shipped game never steps a frame: it is the debugger's move. What it buys is watching a bug
     * happen one frame at a time, and reproducing it, because the step advances by the `dt` it was
     * **told** rather than by whatever the clock says: a step taken after ten seconds of staring
     * at the frozen frame is still one sixtieth of a second of game.
     *
     * Returns `false` and does nothing if the game is not paused or is destroyed. `dt` is clamped
     * like an ordinary frame's, so a step cannot smuggle in a jump the loop itself would refuse.
     * Left out, it is one frame of the game: its `step` (1/50 for `step: 50`), or 1/60 on the
     * screen's time.
     */
    stepFrame(dt?: number): boolean;
    /**
     * Runs `count` frames of a paused game, each by `dt`, all in the next frame the page draws, and
     * draws only the last: a minute of game in a moment, to get to a later point of it (a song that
     * changes at 45 seconds) without waiting for it. Then leaves it paused again.
     *
     * Every frame runs as an ordinary one does (input, updates, sound, what was destroyed); only the
     * drawing is skipped, and with it what moves while drawing: particles advance one frame, not
     * `count`. A host runs a long stretch as several calls, so the page is not held for long.
     *
     * Returns `false` and does nothing if the game is not paused or is destroyed. `dt` left out is
     * one frame of the game, as for `stepFrame`.
     *
     * @example
     * ```ts
     * import type { TEditorHandle } from 'nacatamalon/authoring';
     * declare const handle: TEditorHandle;
     *
     * handle.pause('editor');
     * handle.stepFrames(600); // ten seconds of a game at 60
     * ```
     */
    stepFrames(count: number, dt?: number): boolean;
    /**
     * What the game's music counts time by: `'frames'` while a host runs the game a frame at a
     * time, so its position and its beats (`useSong().onBeat`) move with the steps and stand still
     * with a pause, as the rest of the game does; `'audio'`, the audio engine's clock, to play it
     * for the ears again. On `'frames'` the audio engine is held still, so nothing is heard; back on
     * `'audio'` every tune carries on from where the frames got it to.
     *
     * A shipped game is always on `'audio'`. Can be asked before the game has any sound.
     */
    setAudioClock(clock: 'audio' | 'frames'): void;
    /**
     * Starts keeping a log of what the game sounds like, from what sounds now: every sound, when it
     * began and stopped on the clock the music counts by, from where in it, and its fades. Gives back
     * the way to stop it, which hands the log over: what a clip made a frame at a time (the audio
     * engine silent, on `'frames'`) gets its sound from, mixed offline afterwards.
     *
     * Where a sound was placed in the world, ducking, and changes of speed along the way are not
     * kept: the mix as heard in the middle of the room. Opens the game's sound if it had none.
     *
     * @example
     * ```ts
     * import type { TEditorHandle } from 'nacatamalon/authoring';
     * declare const handle: TEditorHandle;
     *
     * const stop = handle.startSoundLog();
     * // …the game stepped through the clip…
     * const { seconds, sounds } = stop();
     * ```
     */
    startSoundLog(): () => TSoundLog;
    /**
     * The game's named actions as the game reads them this frame: what a host shows live while
     * somebody plays, like a controls panel lighting up an action as it fires.
     */
    getActions(): TActionsHandle;
    /**
     * The scenes running right now, oldest first: the running trees themselves, for a host that
     * answers "what is actually on screen". A shipped game asks `useScene` instead.
     */
    getScenes(): readonly TBox[];
};
