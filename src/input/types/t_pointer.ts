import type { TClickClaim } from '../topmost_listening';
import type { TBox } from '../../box';
import type { TRuntimeStore } from '../../store';
import type { TPointerButtonName } from '../pointer_buttons';
import type { TSpriteEvents } from './t_sprite_events';
import type { TPointerPicture } from './t_pointer_picture';

/**
 * What a pointer listener is told: where the mouse or finger is, which button, and what is under it.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerInfo = {
    /**
     * Where on the screen, in the game's pixels from the top-left corner. Ignores any camera.
     */
    readonly screenX: number;
    readonly screenY: number;
    /**
     * The same point as a place in the world, through the camera of the scene that asked for the
     * pointer. With no camera it equals `screenX`/`screenY`.
     */
    readonly worldX: number;
    readonly worldY: number;
    /**
     * How far the mouse moved since the last event, in pixels of the page rather than of the game,
     * so the same move of the hand turns a camera the same amount however big the game is shown.
     * Every move since the last frame is added together. `0` for a press, a release or the wheel.
     *
     * The number a mouse-look camera wants, and the only one that changes while the pointer is
     * captured (`lock`): then the cursor is hidden and `screenX`/`screenY` stay where it was.
     */
    readonly movementX: number;
    readonly movementY: number;
    /**
     * Which button: `'main'` (the left, or a finger), `'middle'` (the wheel pressed), `'right'`,
     * and `'back'` and `'forward'` on the side of some mice. All of them in `INPUT.POINTER_BUTTONS`.
     */
    readonly button: TPointerButtonName;
    /**
     * Which pointer this is: each finger on a touch screen has its own, the same from the moment it
     * touches until it lifts, so two thumbs (one on the throttle, one steering) are told apart. The
     * mouse keeps one for good.
     */
    readonly pointerId: number;
    /**
     * What it is: `'mouse'`, `'touch'` (a finger) or `'pen'`. A game can show its on-screen buttons
     * only once the player has touched.
     */
    readonly pointerType: TPointerType;
    /**
     * When it happened, in seconds on the page's clock: the moment the finger touched or the button
     * went down, which can be up to a frame before the frame that tells of it. What a rhythm game
     * judges a tap by: `song.positionAt(info.time)`.
     */
    readonly time: number;
    /**
     * The sprite, text, nine-slice or set of shapes on top under the pointer, or `null` over empty
     * space.
     */
    readonly target: TPointerPicture | null;
    /**
     * Every sprite, text, nine-slice and set of shapes under the pointer, the one on top first.
     */
    readonly hits: ReadonlyArray<TPointerPicture>;
};

/**
 * What a pointer is: a mouse, a finger on a touch screen, or a pen.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerType = 'mouse' | 'touch' | 'pen';

/**
 * A pointer that is pressing right now, a finger on the screen or a mouse button held, as
 * `usePointer().touches()` lists them.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerTouch = {
    readonly pointerId: number;
    readonly pointerType: TPointerType;
    /**
     * Where it is now, in the game's pixels from the top-left corner, ignoring any camera.
     */
    readonly screenX: number;
    readonly screenY: number;
    /**
     * The same point through the camera of the scene that asked.
     */
    readonly worldX: number;
    readonly worldY: number;
};

/**
 * A function that is told about a pointer event.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerListener = (info: TPointerInfo) => void;

/**
 * What a drag listener is told: everything a pointer listener is, and where the drag began.
 *
 * `target` and `hits` are what is **under** the thing being dragged, never the thing itself or its
 * pieces: what it would be dropped on, which is what `onDragEnd` wants to know. A drag the system
 * takes back (a gesture of the browser's) ends over nothing, with `target` `null`.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerDragInfo = TPointerInfo & {
    /**
     * Where the press began, as a place in the world through the camera as it is now: the point
     * the pointer held it by, before it moved far enough to be a drag.
     */
    readonly startX: number;
    readonly startY: number;
    /**
     * How far the pointer is from where the press began, in the world: `worldX - startX`. What a
     * slingshot pulls back by, or a slider slides.
     */
    readonly deltaX: number;
    readonly deltaY: number;
    /**
     * The drop zone (`useDropZone`) under the pointer that accepts what is being dragged, or `null`:
     * what it would be dropped into if it were let go now.
     */
    readonly zone: TPointerPicture | TBox | null;
};

/**
 * A function a drop zone calls with what is being dragged into it, and the drag.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TDropZoneListener = (dragged: TPointerPicture | TBox, info: TPointerDragInfo) => void;

/**
 * What a drop zone accepts and is told, as the pointer holds it.
 *
 * @internal
 */
export type TDropZoneSpec = {
    /**
     * The tags of what it accepts: what is dragged, or an object it sits in, carrying one of them.
     * Everything, when left out.
     */
    accepts?: string | readonly string[];
    onEnter?: TDropZoneListener;
    onLeave?: TDropZoneListener;
    onDrop?: TDropZoneListener;
};

/**
 * A drop zone as the pointer holds it: whether a drag is over it, and whether one could be.
 *
 * @internal
 */
export type TDropZoneState = {
    isOver(): boolean;
    canDrop(): boolean;
    remove(): void;
};

/**
 * A function that is told about a drag.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerDragListener = (info: TPointerDragInfo) => void;

/**
 * What a wheel listener is told: everything a pointer listener is, and how far the wheel turned.
 *
 * In pixels whichever way the browser counted them (some mice count lines, some pages), so one
 * notch of an ordinary mouse wheel is around a hundred. Every turn since the last frame is added
 * together: a quick spin is one call with a large number, not several small ones a frame apart.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerWheelInfo = TPointerInfo & {
    /**
     * How far the wheel turned. Positive is turning it towards you, which scrolls a page down and
     * which most games read as zooming out; a trackpad scrolls this way when two fingers go up.
     */
    readonly deltaY: number;
    /**
     * Sideways, from a tilting wheel or a trackpad. Positive is to the right.
     */
    readonly deltaX: number;
};

/**
 * A function that is told the wheel turned.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerWheelListener = (info: TPointerWheelInfo) => void;

/**
 * The mouse and touch input a scene reads, returned by `usePointer`.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerHandle = {
    /**
     * Called when a button is pressed or a finger touches. Returns a function that stops it.
     */
    onDown(listener: TPointerListener): () => void;
    /**
     * Called when a button is released or a finger lifts. Returns a function that stops it.
     */
    onUp(listener: TPointerListener): () => void;
    /**
     * Called when the pointer moves, at most once per frame. Returns a function that stops it.
     */
    onMove(listener: TPointerListener): () => void;
    /**
     * Called when the mouse wheel turns (or two fingers scroll a trackpad) over the game, at most
     * once per frame, with every turn since the last one added up. While anything listens, turning
     * the wheel over the game no longer scrolls the page it is on; while nothing does, it still
     * does. Returns a function that stops it.
     */
    onWheel(listener: TPointerWheelListener): () => void;
    /**
     * Every sprite, text, nine-slice and set of shapes under a point of the screen, the one on top
     * first, those on a screen a model shows there included (`createSpriteTexture` with `pointer`). In
     * such a screen, under a point of it.
     */
    pick(screenX: number, screenY: number): Array<TPointerPicture>;
    /**
     * Whether anything is pressing right now: a finger on the screen, or a mouse button held. The
     * pointer's answer to the keyboard's `isDown`, for what continues while it is held (charging,
     * dragging, a thumb on the throttle).
     *
     * Read in an update, like the keyboard: it changes when the frame starts, not while it runs.
     */
    isDown(): boolean;
    /**
     * Whether a finger touched or a mouse button went down **during this frame**: true for one frame
     * per press. For what happens once: shooting, jumping, placing a block. With `button`, only that
     * one: `'main'` (the left, or a finger), `'right'`, `'middle'`... (`INPUT.POINTER_BUTTONS`).
     *
     * The pointer's answer to the keyboard's `justPressed`. It says nothing about what was pressed;
     * for that, `onDown` and its `target`, or `isPressing`.
     */
    justPressed(button?: TPointerButtonName): boolean;
    /**
     * Whether a finger lifted or a mouse button came up during this frame: the mirror of
     * `justPressed`. A touch the system takes back counts as lifted.
     */
    justReleased(button?: TPointerButtonName): boolean;
    /**
     * When `button` (any, when left out: the first) went down, if it did during this frame: the
     * moment of the touch, in seconds on the page's clock. `null` when `justPressed` is false. See
     * `TPointerInfo.time`.
     */
    pressedAt(button?: TPointerButtonName): number | null;
    /**
     * Where the pointer was last seen over the game, or `null` once it left (or before it came).
     * For the mouse that is where it hovers, pressed or not; for touch, the last finger that moved.
     * A tap that went down, came up and left between two frames still says where it was in the
     * frame that reads it as just pressed.
     */
    position(): { screenX: number; screenY: number; worldX: number; worldY: number } | null;
    /**
     * Every pointer pressing right now, in the order they started: each finger on the screen, and the
     * mouse while a button is held. Two thumbs are two entries, each with its own `pointerId`.
     */
    touches(): readonly TPointerTouch[];
    /**
     * Whether a finger (or a held mouse button) is on `target` right now: a sprite, a text, a
     * nine-slice, a set of shapes, or a whole object, which counts a finger on any of its pieces.
     *
     * What an on-screen button needs. It follows the finger, not the press: a thumb that slides from
     * one button to the next without lifting moves from pressing one to pressing the other, the way
     * the pads of touch-screen games work. Something drawn over the button does not stop it.
     */
    isPressing(target: TPointerPicture | TBox): boolean;
    /**
     * Captures the mouse for the game: the cursor disappears and the mouse moves nothing but
     * `movementX`/`movementY`, however far it goes, which is what a first-person camera needs. The
     * player gets it back with Esc, or the game with `unlock`.
     *
     * **Call it from a click or a key press.** The browser only captures the mouse in answer to
     * something the player did, so a call from a timer or at start-up is refused; `onDown` or a
     * `justPressed` check works. It answers `false` instead of throwing when it is refused or not to
     * be had: no gesture, the moment right after the player pressed Esc (the browser waits about a
     * second before allowing it again), a touch screen, or a frame that does not allow it.
     *
     * `raw` asks for the mouse's own movement, without the system's acceleration, where the browser
     * offers it; where it does not, the capture happens anyway without it.
     *
     * @returns Whether the mouse is now captured.
     */
    lock(options?: TPointerLockOptions): Promise<boolean>;
    /**
     * Gives the mouse back to the player, if this game had it.
     */
    unlock(): void;
    /**
     * Whether the game has the mouse right now. It turns `false` by itself when the player presses
     * Esc or leaves the tab, so reading it every frame (to pause, or to show "click to play") is
     * never out of date.
     */
    isLocked(): boolean;
};

/**
 * How the mouse is captured, for `usePointer().lock`.
 *
 * @category Input
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerLockOptions = {
    /**
     * The mouse's own movement, without the system's acceleration, where the browser offers it.
     * Default `false`.
     */
    raw?: boolean;
};

/**
 * The kinds of pointer event the engine hands on.
 *
 * @internal
 */
export type TPointerKind = 'down' | 'up' | 'move' | 'wheel';

/**
 * The pointer as the engine holds it: listeners registered per object, events queued by the DOM and
 * handed on by the loop.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TPointerSource = {
    /**
     * Registers `listener` for `kind` on behalf of `box`: it stops when the box goes away and is
     * skipped while its scene is paused. Returns the function that removes it earlier. A wheel
     * listener given `wants` keeps the page from scrolling under the game only while it says yes,
     * asked with where the wheel turns.
     */
    on(kind: TPointerKind, box: TBox, listener: TPointerListener | TPointerWheelListener, wants?: (info: TPointerInfo) => boolean): () => void;
    /**
     * Makes the press `pointerId` is doing no click when it is let go: a box that scrolls calls it
     * once the press became a drag of it.
     */
    forgetPress(pointerId: number): void;
    /**
     * Called by a listener while it is told of a press: the press is its own, so what is under the
     * pointer is not pressed by it (no click, no drag of it when it is let go). Given the box that
     * takes it, `holdsPress` answers whether that box still holds it.
     */
    claimPress(pointerId: number, box?: TBox): void;
    /**
     * Whether `box` still holds the press `pointerId` is doing, claimed with it: not once a window
     * over the rest came over it while it was held, nor after it is let go.
     */
    holdsPress(pointerId: number, box: TBox): boolean;
    /** How far, in the game's screen pixels, a pointer of this kind moves before a press is a drag. */
    dragSlop(pointerType: TPointerType): number;
    /** Whether the press `pointerId` is doing is on a picture that can be dragged, started or not. */
    isDragging(pointerId: number): boolean;
    /**
     * Makes the press `pointerId` is doing drag no picture, when its drag has not started yet: a box
     * that scrolls calls it when the press went along it and scrolls it instead.
     */
    cancelDrag(pointerId: number): void;
    /**
     * Keeps the pointer from every box `blocks` answers `true` for (what is under a window over the
     * rest): its listeners are not told and its pictures are not hit. `null` blocks nothing.
     */
    setBlocker(blocks: ((box: TBox) => boolean) | null): void;
    /** Whether the pointer is kept from `box` now (under a window over the rest). */
    isBlocked(box: TBox): boolean;
    /**
     * What a listener of `box` would be told of the pointer where it is now, with nothing under it
     * worked out (`hits` empty), or `null` when it is not over the game.
     */
    infoAt(box: TBox): TPointerInfo | null;
    /**
     * Where a point of the screen is for what `box` is in: the same, or, in a picture shown by a model
     * (`TSpriteTextureOptions.pointer`), the picture's pixels there. `on` is whether the pointer is
     * really there. `null` in a picture it is not on.
     */
    placeFor(box: TBox, x: number, y: number, pointerId?: number): { x: number; y: number; on: boolean } | null;
    /**
     * Something flat that takes the pointer where `test` says, drawn there or not: what is in a model's
     * picture under it is not told. For as long as `box` lives, or until the function given back is called.
     */
    cover(box: TBox, test: (info: TPointerInfo) => boolean): () => void;
    /**
     * Waits for clicks on the boxes `claim` matches, for as long as `box` lives: with the same press,
     * release and covering as a sprite's `onClick`.
     */
    claimClicks(box: TBox, claim: TClickClaim): void;
    /**
     * Makes `sprite` react to the pointer by itself, on behalf of `box`: forgotten when the box goes
     * away. A whole object can listen too (`sprite` is then the box itself), and then answers for a
     * pointer over any of its pieces. Returns the function that forgets it earlier.
     */
    listenSprite(sprite: TPointerPicture | TBox, box: TBox, events: TSpriteEvents): () => void;
    /**
     * Hands every event queued since the last call to its listeners. Called by the loop at the start
     * of a frame, which is what keeps a click from landing half way through the updates.
     */
    dispatch(store: TRuntimeStore): void;
    /**
     * Every pointer pressing, as of the last `dispatch`, in screen pixels: the state a frame reads.
     */
    touches(): ReadonlyArray<{ pointerId: number; pointerType: TPointerType; screenX: number; screenY: number }>;
    /**
     * Whether `button` (any, when left out) went down in the last `dispatch`. See `TPointerHandle.justPressed`.
     */
    justPressed(button?: TPointerButtonName): boolean;
    /**
     * Whether `button` (any, when left out) came up in the last `dispatch`.
     */
    justReleased(button?: TPointerButtonName): boolean;
    /**
     * When `button` (any, when left out: the first) went down in the last `dispatch`, or `null`.
     */
    pressedAt(button?: TPointerButtonName): number | null;
    /**
     * Whether the mouse (or a pen) holds `button`, as of the last `dispatch`. A finger never counts:
     * this is what an action bound to `{ type: 'mouse' }` reads.
     */
    isMouseDown(button: TPointerButtonName): boolean;
    /**
     * Whether the mouse's `button` went down, or came up, in the last `dispatch`, and when it went down.
     */
    mouseJustPressed(button: TPointerButtonName): boolean;
    mouseJustReleased(button: TPointerButtonName): boolean;
    mousePressedAt(button: TPointerButtonName): number | null;
    /**
     * Where the pointer was last seen over the canvas, as of the last `dispatch`, or `null`.
     */
    position(): { x: number; y: number; pointerId: number } | null;
    /**
     * What is at a point of the screen, or of the picture of `within` in its pixels, on top first.
     */
    pick(store: TRuntimeStore, x: number, y: number, within: TBox | null): Array<TPointerPicture>;
    /**
     * Whether a pressing pointer is on `target`. See `TPointerHandle.isPressing`.
     */
    isPressing(store: TRuntimeStore, target: TPointerPicture | TBox): boolean;
    /**
     * Every object a pressing pointer is on, and everything it sits in: what an action bound to a
     * touch (`{ type: 'touch', box }`) asks, by the object or by its name.
     */
    pressedBoxes(store: TRuntimeStore): ReadonlySet<TBox>;
    /**
     * Makes `target` a place things can be dragged into, on behalf of `box`: forgotten when the box
     * goes away. Returns its state, and the function that forgets it earlier.
     */
    dropZone(target: TPointerPicture | TBox, box: TBox, spec: TDropZoneSpec): TDropZoneState;
    /**
     * Captures the mouse on this canvas. See `TPointerHandle.lock`.
     */
    lock(options?: TPointerLockOptions): Promise<boolean>;
    unlock(): void;
    isLocked(): boolean;
    /**
     * Detaches the DOM listeners, gives the mouse back if it was captured, and forgets every
     * registration.
     */
    destroy(): void;
};
