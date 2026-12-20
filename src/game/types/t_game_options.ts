import type { TPostChain } from '../../post/types/t_post_chain';
import type { TRenderStyle } from '../../style/t_render_style';
import type { TCanvasScaling } from '../../DOM/types/t_canvas_scaling';
import type { TCanvasKeep } from '../../DOM/types/t_canvas_keep';
import type { TColorOption } from "../../color";
import type { TRendererType } from '../../render';
import type { TLanguageOptions } from '../../language/types/t_language';
import type { TActionMap, TActionPersist } from '../../input';
import type { TCanvasAlign } from '../../DOM/types/t_canvas_align';
import type { TCanvasLimits } from '../../DOM/types/t_canvas_limits';

/**
 * How a game's time moves forward: `'display'`, one update per picture the screen shows, or a
 * number of fixed steps a second (`60`, `50`). See `TGameOptions.step`.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TGameStep = 'display' | number;

/**
 * Which pixels a game draws on: `'screen'`, whole pixels of the screen; `'game'`, whole pixels of the
 * game, as the consoles drew; `'off'`, between them. See `TGameOptions.pixelSnap`, and
 * `RENDER.PIXEL_SNAP` for the three as constants.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPixelSnap = 'screen' | 'game' | 'off';

/**
 * How a game's window is set up, for `createGame`: its resolution, the colour behind everything,
 * how it scales to the page and which renderer draws it. Only `width` and `height` are required.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TGameOptions = {
    /**
     * The game's resolution: how many pixels it *draws*, not how big it looks. `320 × 224`
     * stays 320 × 224 however large the canvas ends up on screen: `scaling` changes the
     * size it is painted at, and `keep` is the only thing that changes these numbers.
     *
     * A camera measures in these units, so this is what decides how much of a level fits.
     *
     * Left out, the `style`'s (`RENDER.STYLES.n64` is 320 × 240), and with none 800 × 600. Said, it
     * wins over the style's: `{ style: RENDER.STYLES.n64, width: 640, height: 480 }`. It can change
     * while the game runs with `useGame().setResolution`.
     */
    width?: number;
    /**
     * See {@link TGameOptions.width}: the two are one decision.
     */
    height?: number;
    /**
     * Colour the frame is cleared to before anything draws. Defaults to `darkviolet`,
     * deliberately loud: a scene that renders nothing should be obvious, not black.
     *
     * Read live from the store every frame, so changing it at runtime takes effect on the
     * next one.
     */
    background?: TColorOption;
    /**
     * Whether the page shows through the game where nothing is drawn: for a game set into a web
     * page, over its own picture or text. `false` (default) is an opaque screen, and the background's
     * alpha does not count.
     *
     * With `true` the background is drawn as see-through as its alpha says, and left out it is not
     * drawn at all (`'transparent'`): what the game draws is all there is. `'rgba(0, 0, 0, 0.5)'`
     * darkens the page behind it by half. The edges of what is drawn blend with the page as they
     * would with a background. Screen effects change only what is there (a grain or a palette never
     * lights up the page), and one that paints every pixel (a CRT) covers it, as a `fade` or a
     * `dissolve` to a colour does once it is whole. What is drawn adding its light (`blend: 'additive'`)
     * over a see-through part adds it to the page, as browsers show it.
     *
     * Chosen when the game starts: it decides how the canvas is made. The background can still change
     * while it runs.
     *
     * @example
     * ```ts
     * createGame('#banner', { width: 320, height: 90, transparent: true })({ Banner });
     * ```
     */
    transparent?: boolean;
    /**
     * Which backend draws.
     *
     * - `'AUTO'` (default): tries WebGPU and falls back to WebGL2 if it fails to start.
     * - `'WEBGPU'`: WebGPU or nothing. Throws instead of falling back.
     * - `'WEBGL2'`: WebGL2 or nothing, same rule.
     *
     * Read in capitals whatever way it is written, so `'webgl2'` is `'WEBGL2'`; anything else is
     * refused with the names there are.
     *
     * Naming one is for testing that backend: a silent fallback would hide the very thing
     * being tested. What actually won is `capabilities.backend`.
     */
    renderer?: TRendererType;
    /**
     * MSAA (multisample anti-aliasing) sample count. `1` (default) disables it: the
     * raw, aliased look that suits a PS1/N64 aesthetic. `4` enables 4× MSAA, smoothing
     * jagged geometry silhouettes (e.g. a 3D model's edges). Only `1` and `4` are
     * guaranteed across devices. It smooths edges only, not texture shimmer.
     */
    msaa?: 1 | 4;
    /**
     * Default texture filtering for sprites. `false` (default) renders them pixelated
     * (nearest) for crisp pixel art; `true` renders them smooth (linear). Left out, the `style`'s
     * when it has one.
     */
    smooth?: boolean;
    /**
     * Whether the screen is scaled up to the page smoothly, or by whole pixels kept square. Left
     * out, the `style`'s, and with none it follows `smooth`. Apart from `smooth` for a game whose
     * pictures are smooth but whose screen is not: the Nintendo 64 blurred its textures, and its
     * 320 x 240 shown big on a page is sharper pixel by pixel than one blurred again by the browser.
     */
    smoothScaling?: boolean;
    /**
     * Which pixels everything flat is drawn on: where each sprite, text, panel and map is drawn is
     * rounded, never where it is. A character at 1.83 is drawn on a whole pixel, and moves at 1.83 a
     * frame all the same. The scene's camera and the layers with parallax are drawn on the same
     * pixels, a `useCamera2d` moved by hand as much as `useCameraFollow`, so the picture does not
     * shimmer as it pans, and a character it follows stays on the same pixel of the screen.
     *
     * An edge left exactly between two pixels goes back to the one before: a sprite 5 wide held by its
     * middle at x 10 has its edge on 7.5, and is drawn from 7, so its columns start on pixels and
     * WebGPU and WebGL2 draw it the same. Turned, only where it is drawn is rounded. Flat particles
     * follow the same rule, their size made whole pixels too, through the camera of whatever draws
     * them (the screen, or a view); a turned one has its edges on no grid, and only its middle is
     * rounded.
     *
     * - `'screen'`: whole pixels of the screen. With the camera zoomed in to 3, a pixel of the art is
     *   three of the screen and stays three wide, and things move a screen pixel at a time: pixel art
     *   kept crisp, and slow motion (a far layer, a camera easing in) still smooth.
     * - `'game'`: whole pixels of the game, as the consoles drew. Everything stays on the art's own
     *   grid, and something slower than a pixel a frame steps a whole pixel of the art at a time.
     * - `'off'`: between pixels, for a `smooth` game, where blending them is the point.
     *
     * Not said, it follows `smooth`: `'screen'` for pixel art, `'off'` for a smooth game. At zoom 1
     * `'screen'` and `'game'` are the same. See `RENDER.PIXEL_SNAP` for the three as constants.
     */
    pixelSnap?: TPixelSnap;
    /**
     * How wide a game pixel is painted against how tall: `1` (default), square; `8 / 7` for the NES
     * and the SNES, which drew 256 across a 4:3 television, so each pixel was a little wider than
     * tall and their games look squashed with square ones; `32 / 35` for the Genesis at 320.
     * **Writes CSS only**, like `scaling`: the game still draws `width × height`, and the camera,
     * where things are, physics and the pointer do not change.
     *
     * With `scaling: 'integer'` the rows stay a whole multiple and the columns take that times
     * `pixelAspect`, with fractions: the television's shape exactly, at the cost of columns a screen
     * pixel apart in width, which a `crt()` on top hides. `'fill'` ignores it. See
     * `SCREEN.CONSOLES` for each console's size and shape together, and
     * `useGame().setPixelAspect` to change it while the game runs.
     */
    pixelAspect?: number;
    /**
     * How many real pixels each game pixel is drawn with. `1` (default) draws exactly
     * `width × height`; `2` draws four times as many pixels in the same space; `'device'`
     * follows the screen's `devicePixelRatio` (2 on most phones and Retina displays, 3 on some)
     * and keeps following it if the window moves to another monitor.
     *
     * **Only the drawing gets sharper.** `width` and `height` are still the game's size: a
     * camera, a position, the pointer and `getWidth()` all keep measuring in them, so nothing in
     * the game changes. What it buys is edges: a 1080 × 720 game on a Retina screen stops being
     * upscaled by the browser, and 3D silhouettes, far textures and thin geometry come out clean.
     *
     * **Leave it at `1` for pixel art.** A sprite that is not rotated or scaled looks exactly the
     * same (each texel just becomes a bigger block of real pixels), so it gains nothing; a
     * rotated or scaled one loses the stepped edges of the era and looks like a modern game. And
     * it is not free: the cost of every pass grows with the square of the number, four times the
     * pixels at `2` and nine at `3`, which is what `'device'` asks of many phones.
     *
     * Screen effects keep the game's pixel: the `resolution` a full-screen effect reads is
     * `width × height`, so a dither or a palette pattern stays the size of a game pixel instead of
     * getting finer.
     */
    pixelRatio?: number | 'device';
    /**
     * How big the game's image is painted. **Writes CSS only**: the game keeps drawing
     * `width × height` pixels and only their size on screen changes.
     *
     * - `'none'` (default): 1×, `width × height` CSS pixels (down to whole pixels of the screen).
     * - `'integer'`: the largest whole multiple that fits, in the screen's own pixels (on a screen at
     *   125%, 7 of them a game pixel rather than a CSS 3× that is 3.75). The pixel-art one, because
     *   nothing is resampled, at the cost of bars when the fit is not exact.
     * - `'contain'`: the largest fit with fractions allowed. Fills more, resamples.
     * - `'fill'`: stretched to the container, aspect ratio broken. Ignores `keep`.
     *
     * See {@link TCanvasScaling}.
     */
    scaling?: TCanvasScaling;
    /**
     * Which sides of the resolution stay fixed. **This one writes the buffer**: anything
     * but `'both'` makes the game see more or less world instead of leaving bars.
     *
     * - `'both'` (default): always `width × height`. What makes a game look the same on
     *   every screen; the leftover space becomes letterbox or pillarbox bars.
     * - `'height'`: height pinned and width follows the container, so a wide screen sees more to
     *   the sides.
     * - `'width'`: width pinned and height follows, so a tall screen sees more above and below.
     * - `'none'`: nothing pinned, so there is no reference to scale from. Stays at 1× and
     *   the buffer becomes the container's size. On a screen at 125% or 150% that stretches each
     *   game pixel to 1.25 or 1.5 of the screen's, unevenly: `pixelRatio: 'device'` keeps pixel
     *   art crisp there.
     *
     * See {@link TCanvasKeep}.
     */
    keep?: TCanvasKeep;
    /**
     * The fewest pixels wide the game is with `keep: 'height'`. Under it the game is drawn smaller,
     * with bars above and below, so this much of it is seen on every screen: the safe zone, where
     * whatever must never be cut off goes. Left out, no limit. See {@link TCanvasLimits}.
     *
     * @example
     * ```ts
     * // 720 tall, and from 16:9 (1280) to 20:9 (1600) wide.
     * createGame('#app', { width: 1280, height: 720, scaling: 'contain', keep: 'height', minWidth: 1280, maxWidth: 1600 });
     * ```
     */
    minWidth?: number;
    /**
     * The most pixels wide the game is with `keep: 'height'`. Past it the game stops seeing more
     * world, and the rest of the screen is bars, placed by `align`. Left out, no limit. See
     * {@link TCanvasLimits}.
     */
    maxWidth?: number;
    /**
     * The fewest pixels tall the game is with `keep: 'width'`: `minWidth` for a game that grows down.
     */
    minHeight?: number;
    /**
     * The most pixels tall the game is with `keep: 'width'`: `maxWidth` for a game that grows down.
     */
    maxHeight?: number;
    /**
     * How the game's image is painted while it is full screen (`enterFullscreen` on the game
     * handle). Same values as `scaling`, and only used while full screen lasts: leaving puts
     * `scaling` back.
     *
     * `'integer'` (default) is the pixel-art answer, whole multiples with bars round the edge in the
     * game's background colour. `'contain'` fills more of the monitor and resamples to do it.
     *
     * It is separate from `scaling` because the two places want different things: a game sitting in
     * the middle of a page at 1× wants the whole monitor once the player asks for it.
     */
    fullscreenScaling?: TCanvasScaling;
    /**
     * Where the game sits in its container when the container is bigger than the game: `'center'`,
     * `'top'`, `'bottom'`, `'left'`, `'right'` or a corner (`'top-left'`…), also as
     * `SCREEN.ALIGN.TOP`… It never changes the game's size, which `scaling` decides first: it only
     * says which side the space left over goes to.
     *
     * **Said here, it wins over the page.** A container whose CSS asks for another place, a flexbox
     * or a grid aligned elsewhere, has the game where `align` says all the same.
     *
     * **Left out, the page decides.** A container that lays its content out itself, with flex or grid,
     * has the game where its `justify-content` and `align-items` (a grid's `justify-items`) put it: a
     * flexbox that aligns nothing puts it top-left, as it would anything. A container that does
     * neither, a plain `<div>`, has it in the middle both ways.
     *
     * While full screen it is always the middle: the container is then the whole monitor.
     *
     * Either way it lands on whole pixels of the screen, so the pixels stay crisp.
     *
     * @example
     * ```ts
     * // On a phone, at the top, with the controls of the page below it.
     * createGame('#app', { width: 320, height: 180, scaling: 'integer', align: SCREEN.ALIGN.TOP });
     * ```
     */
    align?: TCanvasAlign;
    /**
     * How the game's time moves forward. Default `'display'`.
     *
     * - `'display'`: one update per picture the screen shows, by however long it really took. A
     *   144 Hz monitor runs 144 updates a second and a 60 Hz one runs 60; `* delta` keeps the speed
     *   the same, but not the result: a jump worked out with gravity reaches a slightly different
     *   height on each, and a move written without `delta` is faster on the better screen.
     * - A number, `60` (NTSC) or `50` (PAL): the game moves in steps of exactly `1 / step`
     *   seconds, as the consoles of the era did, whatever the screen. `delta` is always that, so
     *   `x += 2` is two pixels a frame on every machine, a jump is the same height everywhere, and
     *   the same keys on the same steps play the same game. A faster screen shows some steps
     *   twice; a machine that falls behind runs up to four steps before drawing, and past that the
     *   game slows down rather than jumping ahead, the way an overloaded console did.
     *
     * With a number, `timeScale` changes how many steps a second are run, never how long each one
     * is: slow motion moves in whole steps, and stays exact. The input of a picture with no step in
     * it waits for the next step, so a press is never lost nor seen twice.
     */
    step?: TGameStep;
    /**
     * Freeze the loop while nobody can see the page, and unfreeze on the way back. `true` by
     * default.
     *
     * It exists because `requestAnimationFrame` stops in a hidden tab anyway: without this,
     * the first frame back gets a delta of however long the player was away, and everything
     * moving teleports. Pausing makes that gap explicit instead of letting it reach the game.
     *
     * The page being hidden pauses the game the way a pause menu does, with the reason
     * `'browser'`, so `useGame().onPaused` and `onResumed` are told it. Coming back releases only
     * that hold, so a game paused from a menu stays paused; it resumes one frame after the page is
     * seen again, so the frame that measured the time away is not run. Its sound is held with it:
     * every sound and song stops where it is and carries on from there when the page is back, as a
     * console's did when it was paused. `false` leaves the game to the browser, which stops sending
     * frames to a hidden tab anyway.
     */
    pauseOnBlur?: boolean;
    /**
     * Initial seed for this game's random generator (`useRandom`). Absent means a different
     * run every time; set it to make a run reproducible: same seed, same sequence.
     */
    seed?: number;
    /**
     * The game's **input map**: named actions (`'jump'`, `'move_left'`) and the keys, gamepad
     * buttons and stick directions each one listens to, read with `useActions`.
     *
     * The same list a `project.json` carries, which is where it comes from once there is an editor.
     */
    actions?: TActionMap;
    /**
     * Where the player's own rebindings are kept, so they are still there next time. Left out, the
     * controls are whatever the game says every run.
     */
    actionsPersist?: TActionPersist;
    /**
     * Whether a right click over the game opens the browser's menu. `false` (default): the game
     * keeps the right button for itself, as it does in a window of its own. Only over the game:
     * the rest of the page keeps its menu. `true` for a game in a page that wants "save image".
     * Changed while it runs with `useGame().setContextMenu()`.
     */
    contextMenu?: boolean;
    /**
     * Draws over the game what it is made of and does not show: colliders of every kind, hitboxes,
     * the tiles that stop things, rays. `false` (default). Changed while it runs with
     * `useGame().setDebugEnabled()`, which is how a key that shows it is written.
     */
    debug?: boolean;
    /**
     * Names for the physics layers, in order: the first is layer 0. With them a body says
     * `layer: 'enemy'` and `collidesWith: ['world', 'player']` rather than numbers. Sixteen at most.
     */
    physicsLayers?: string[];
    /**
     * The full-screen effects this game is shown through, in order.
     *
     * A game setting rather than a scene's, because "this looks like a Mega Drive" is a fact about
     * the game and not about whichever room happens to be open: a scene that had to declare the
     * palette again would be a scene that can forget to.
     *
     * Nothing is waited for. The effects go in at once and each starts working the moment its own
     * file lands, so a slow palette costs you the palette and never the first seconds of the game.
     */
    post?: TPostChain;
    /**
     * The `.theme` file every UI of the game looks as, unless it names its own: what `useUiTheme().set`
     * gives, from the first frame (`'themes/main.theme'`), or `'nacatamalon:default'`, the engine's
     * own. Experimental, as `nacatamalon/ui` is.
     */
    uiTheme?: string;
    /**
     * The languages of the game, a `.lang` file each: `{ files: ['languages/en.lang',
     * 'languages/es.lang'], main: 'en' }`. The first scene waits for the one it opens in. See
     * `nacatamalon/language`. Experimental.
     */
    languages?: TLanguageOptions;
    /**
     * The style every scene is drawn in unless it asks for its own (`useRenderStyle`): how the models'
     * materials are drawn when they do not say, and the effects the game is seen through, after the
     * ones in `post`, and the resolution and smoothing the game is drawn with when `width`, `height`
     * and `smooth` are left out. One of `RENDER.STYLES` (`nes`, `snes`, `genesis`, `gameBoy`, `gba`,
     * `ps1`, `saturn`, `n64`, `dreamcast`, `cgi`) or one of the game's own. Left out, none: each
     * material is drawn as it says.
     */
    style?: TRenderStyle;
    /**
     * Print the startup line in the console: the engine, its version and which backend started.
     * `true` by default.
     *
     * On by default because the backend is the first question asked of any drawing bug, and the
     * line answers it in one screenshot. A shipped game that wants a clean console turns it off.
     */
    banner?: boolean;
    /**
     * Open with "Made with NacatamalOn": the N grows in, the name slides in beside it, and the game
     * starts. Off unless asked for.
     *
     * - `true` shows it in the published game and skips it while you develop: on `localhost` (and
     *   `127.0.0.1`, `::1`, `.local` names) and in a browser driven by automation (Playwright,
     *   Puppeteer, Selenium), so neither a reload nor a test ever waits for it.
     * - `'always'` shows it there too, to see it while working on the game.
     * - `false`, or leaving it out, never shows it.
     *
     * It costs the game no time, and changes nothing in it. The game starts behind it as it would
     * without one: its first scene is built and loads its files, the level and the HUD that scene
     * launches are launched, its scene changes are made, covered ones too. It only waits there,
     * neither updated, drawn nor clicked, its sounds set to start on their own (`autoplay`) held
     * back, until the splash is over and its files have arrived, and then the splash fades off it;
     * so on a game with a lot to load it is the loading screen. It lasts under two seconds, and a key or a click ends it. It never shows
     * when a tool drives the game (`editorHandleOf`).
     */
    splash?: boolean | 'always';
};
