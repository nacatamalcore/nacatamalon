import { momentOf } from './moment';
import { pageOf } from '../DOM/window_of';
import { pointerButtonName } from './pointer_buttons';
import type { TPointerButtonName } from './pointer_buttons';
// Straight from its file: the box barrel reaches the store, and the store creates this pointer.
import { rootOf } from '../box/root_of';
import { screenSizeOf } from '../DOM/screen_size';
import { unapplyView2d } from '../render/shared';
import { cameraAsDrawn } from '../camera/camera_as_drawn';
import type { TPixelSnap } from '../game/types/t_game_options';
import { lookAt, pickTargets as pickAll, pickTargetsAt as pickAllAt } from './pick_targets';
import type { TLook, TPictureAim } from './pick_targets';
import { anyPressablePicture } from '../gameobjects/sprite_texture/create_sprite_texture';
import { flatCameraOf } from '../camera/flat_camera_of';
import { viewOf } from '../box/view_of';
import { ownerOfDrawable } from '../box/drawable_owner';
import { answeringPointer, topmostListening } from './topmost_listening';
import type { TBox } from '../box';
import type { TRuntimeStore } from '../store';
import type { TClickClaim, TListeningSprite, TPointerTarget } from './topmost_listening';
import { DRAG_SLOP } from '../DEFAULTS';
import type { TDropZoneSpec, TPointerDragInfo, TPointerInfo, TPointerKind, TPointerListener, TPointerLockOptions, TPointerSource, TPointerType, TPointerWheelListener } from './types/t_pointer';
import type { TSpriteEvents } from './types/t_sprite_events';
import { isBehindSplash } from '../splash/behind_splash';
import type { TPointerPicture } from './types/t_pointer_picture';
import { seenThroughPost } from '../post/seen_through_post';

/**
 * One event as the DOM left it, already in the game's pixels. `leave` is the pointer leaving the
 * canvas. The wheel's turn rides along, and is nothing for every other kind; so does how far the
 * mouse moved, in pixels of the page, which is nothing for anything but a move.
 */
type TQueuedEvent = {
    /**
     * `cancel` is a press the system took back (a gesture of the browser's, a call coming in): it
     * ends like a release, so nothing stays held, but it is never a click.
     *
     * `pressed` and `released` are a second button changing while another is held: the browser
     * says so in a move, not in a down or an up, so they only reach `justPressed` and `justReleased`.
     */
    kind: TPointerKind | 'leave' | 'cancel' | 'pressed' | 'released';
    pointerId: number;
    pointerType: TPointerType;
    screenX: number;
    screenY: number;
    button: TPointerButtonName;
    deltaX: number;
    deltaY: number;
    movementX: number;
    movementY: number;
    /**
     * When it happened, in seconds on the page's clock (see `momentOf`).
     */
    time: number;
};

/**
 * The id the mouse goes by where the browser gives none (the wheel's events carry no pointer), the
 * one browsers give the mouse anyway.
 */
const MOUSE_ID = 1;

/**
 * What the browser calls a pointer, as one of ours: anything it does not name is a mouse.
 */
const typeOf = (event: PointerEvent): TPointerType =>
    event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';

/**
 * How long a browser that answers a capture with an event rather than a promise is given to answer.
 */
const LOCK_ANSWER_MS = 1000;

/**
 * One listener and who registered it.
 */
type TRegistration = { kind: TPointerKind; box: TBox; listener: TPointerListener | TPointerWheelListener; wants?: (info: TPointerInfo) => boolean };

/**
 * A drop zone: what it is, the part of the scene it belongs to, and what it accepts and is told.
 */
type TZone = { target: TPointerTarget; box: TBox; spec: TDropZoneSpec };

/**
 * A press on something that can be dragged: what, where it went down and where it is now (game
 * pixels), how far it must go to be a drag (game pixels too), whether it went that far, and the
 * drop zone under it.
 */
type TDrag = { target: TPointerTarget; pointerId: number; pointerType: TPointerType; startX: number; startY: number; x: number; y: number; slop: number; started: boolean; over: TZone | null; startIn: { x: number; y: number } | null };

/**
 * Whether a set of events reacts to being dragged.
 */
const draggable = (connection: TSpriteEvents): boolean =>
    connection.onDragStart !== undefined || connection.onDrag !== undefined || connection.onDragEnd !== undefined;

/**
 * How many pixels one of the browser's other units stands for: a line of text, and a page. The
 * numbers are the ones browsers themselves use when they have to convert.
 */
const LINE_PIXELS = 16;
const PAGE_PIXELS = 800;

/**
 * Listens to the mouse and touch on one canvas, queues what happens, and hands it to the game when the
 * loop asks: to the scene-wide listeners of `usePointer`, and to the sprites that react by themselves.
 *
 * The API is listeners, but they do not run when the DOM fires. The DOM only writes the queue; the
 * loop empties it at the start of a frame, before any update. So a click is handled at a moment the
 * game chose, never half way through walking the scene, and whatever a listener does (spawn,
 * destroy, move things) behaves the same as it would in `useUpdate`.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
/** What listeners were told of a release the system took back (a `pointercancel`): no press of anything. */
const cancelledInfos = new WeakSet<TPointerInfo>();

/** What was told of a pointer that is not really there: see `isOffPicture`. */
const offPicture = new WeakSet<TPointerInfo>();

/**
 * Whether what a listener is told is of a pointer that is not on what it is in: off a picture on a
 * model its press started on, whose place goes on as if the picture did, or in a picture that cannot
 * be pressed. A UI is dragged by it and never pressed.
 *
 * @internal
 */
export const isOffPicture = (info: TPointerInfo): boolean => offPicture.has(info);

/**
 * Whether a release a listener was told of is one the system took back, rather than a real one.
 *
 * @internal
 */
export const isCancelledRelease = (info: TPointerInfo): boolean => cancelledInfos.has(info);

export const createPointer = (canvas: HTMLCanvasElement, options: { contextMenu?: () => boolean } = {}): TPointerSource => {
    let queue: TQueuedEvent[] = [];
    let registrations: TRegistration[] = [];
    // What a window over the rest (a modal) keeps from the pointer: asked per box, `null` for nothing.
    let blocker: ((box: TBox) => boolean) | null = null;
    // What kind of pointer was last seen where `lastPosition` is: a finger hovers nothing.
    let lastPositionType: TPointerType = 'mouse';
    const blocked = (box: TBox | undefined): boolean => blocker !== null && box !== undefined && blocker(box);
    const targetBox = (target: TPointerTarget): TBox | undefined => ('children' in target ? target : ownerOfDrawable(target)?.box);
    const unblocked = (hits: Array<TPointerPicture>): Array<TPointerPicture> => (blocker === null ? hits : hits.filter((hit) => !blocked(ownerOfDrawable(hit)?.box)));

    // The pictures on models each pressing pointer started on: the press goes on in them wherever it goes.
    const heldPictures = new Map<number, readonly TPictureAim[]>();
    // The flat UI that takes the pointer where it is (a button, a list that scrolls): over a picture on a model.
    let covers: Array<{ box: TBox; test: (info: TPointerInfo) => boolean }> = [];
    /** Where each pointer was last in each picture: what is told to something it just left. */
    const lastIn = new WeakMap<TBox, Map<number, { x: number; y: number }>>();
    /**
     * Where a pointer is in the pictures shown by models, for the point last asked about: `on` for one
     * it is on, not for one a press started on and left. `aimed` when, with the mouse captured, what
     * the middle of the screen is on takes it, so nothing flat does.
     */
    type TSight = { x: number; y: number; pointerId: number; pictures: Map<TBox, { x: number; y: number; on: boolean }>; aims: readonly TPictureAim[]; aimed: boolean };
    let sight: TSight | null = null;

    /** Where the models are looked for: the middle of the screen while the mouse is captured, as it is seen. */
    const aimOf = (store: TRuntimeStore): { x: number; y: number } | undefined => {
        if (!lockedHere()) return undefined;
        const { width, height } = screenSizeOf(canvas);
        return seenThroughPost(store, width / 2, height / 2, width, height);
    };

    /**
     * Whether something flat takes the pointer before a picture on a model under it does: on the
     * screen, or on the picture that model is seen in (`within`).
     */
    const covered = (over: Array<TPointerPicture>, within: TBox | null, x: number, y: number): boolean => {
        const seen = unblocked(over);
        for (const hit of seen) {
            for (let at = ownerOfDrawable(hit)?.box ?? null; at !== null; at = at.spriteTexture !== null ? null : at.parent) if (at.ui !== null) return true;
        }
        // What a rule waits a click on answers too, with no target of its own.
        if (answeringPointer(seen, listening, claims).from !== null) return true;
        return covers.some(({ box, test }) => {
            if (box.destroyed || blocked(box)) return false;
            const view = viewOf(box);
            return (view.spriteTexture === null ? null : view) === within && test(infoFor(box, x, y, 'main', []));
        });
    };

    /** What a pointer is on, the pictures on models included, with where it is in them noted. */
    const seeing = (look: TLook, x: number, y: number, pointerId: number): { hits: Array<TPointerPicture>; sight: TSight } => {
        const locked = lockedHere();
        const now: TSight = { x, y, pointerId, pictures: new Map(), aims: [], aimed: false };
        // Asked with no picture first: a cover's own place is on the screen.
        sight = now;
        const reached: TPictureAim[] = [];
        for (const aim of look.aims) {
            const within = reached.at(-1)?.box ?? null;
            // The middle of the screen, with the mouse captured, is on what is there and not on the HUD.
            if (!(within === null && locked) && covered(aim.over, within, x, y)) break;
            reached.push(aim);
            now.pictures.set(aim.box, { x: aim.x, y: aim.y, on: true });
        }
        const taken = reached.length > 0;
        for (const aim of heldPictures.get(pointerId) ?? []) {
            const at = look.held.get(aim.box);
            if (at === undefined) continue;
            const on = now.pictures.get(aim.box);
            if (on !== undefined) aim.slip = { x: on.x - at.x, y: on.y - at.y };
            else now.pictures.set(aim.box, { x: at.x + (aim.slip?.x ?? 0), y: at.y + (aim.slip?.y ?? 0), on: false });
        }
        // One whose model is not there any more (hidden, gone): where the pointer was last in it, so what
        // was pressed in it still hears the release.
        for (const { box } of heldPictures.get(pointerId) ?? []) {
            const last = now.pictures.has(box) || box.destroyed ? undefined : lastIn.get(box)?.get(pointerId);
            if (last !== undefined) now.pictures.set(box, { ...last, on: false });
        }
        now.aims = reached;
        now.aimed = taken && locked;
        for (const [box, at] of now.pictures) {
            let places = lastIn.get(box);
            if (places === undefined) lastIn.set(box, places = new Map());
            // A finger's number is not used again: only those that press are kept, and the mouse.
            if (places.size > active.size + 1) for (const id of [...places.keys()]) if (!active.has(id) && id !== MOUSE_ID) places.delete(id);
            places.set(pointerId, { x: at.x, y: at.y });
        }
        sight = now;
        if (!taken) return { hits: unblocked(look.hits), sight: now };
        // The innermost first: a screen seen in a screen is over it.
        const inside = [...reached].reverse().flatMap((aim) => aim.hits);
        return { hits: unblocked(locked ? inside : [...inside, ...look.hits]), sight: now };
    };

    // What is under the pointer, less what a window over the rest keeps from it.
    const pickTargets = (store: TRuntimeStore, x: number, y: number, pointerId = current.pointerId): Array<TPointerPicture> => {
        if (!anyPressablePicture()) {
            sight = null;
            return unblocked(pickAll(store, x, y));
        }
        const look = lookAt(store, [{ x, y, aim: aimOf(store), held: heldPictures.get(pointerId) }])[0]!;
        return seeing(look, x, y, pointerId).hits;
    };
    const pickTargetsAt = (store: TRuntimeStore, points: ReadonlyArray<{ x: number; y: number }>): Array<Array<TPointerPicture>> => {
        if (!anyPressablePicture()) return pickAllAt(store, points).map(unblocked);
        const aim = aimOf(store);
        const before = sight;
        const all = lookAt(store, points.map(({ x, y }) => ({ x, y, aim }))).map((look, i) => seeing(look, points[i]!.x, points[i]!.y, NaN).hits);
        sight = before;
        return all;
    };

    /**
     * What is at a point of the screen, or of a picture (`within`, in its pixels), with what is on the
     * screens its models show there, the one on top first. Asked of a point and not of a pointer: with
     * the mouse captured too, and whatever a window keeps from it.
     */
    const pickAt = (store: TRuntimeStore, x: number, y: number, within: TBox | null): Array<TPointerPicture> => {
        if (!anyPressablePicture()) return pickAll(store, x, y);
        const look = lookAt(store, [{ x, y }], within)[0]!;
        const before = sight;
        const now: TSight = { x, y, pointerId: current.pointerId, pictures: new Map(), aims: [], aimed: false };
        if (within !== null) now.pictures.set(within, { x, y, on: true });
        sight = now;
        try {
            const inside: Array<TPointerPicture> = [];
            let around = within;
            for (const aim of look.aims) {
                if (covered(aim.over, around, x, y)) break;
                now.pictures.set(aim.box, { x: aim.x, y: aim.y, on: true });
                inside.unshift(...aim.hits);
                around = aim.box;
            }
            return [...inside, ...look.hits];
        } finally {
            sight = before;
        }
    };

    /**
     * Where a point of the screen is for what `box` is in: the same point, or the picture's pixels in a
     * picture shown by a model. `on` says whether the pointer is really there: not on a picture a press
     * left, nor one that cannot be pressed. `null` in a picture the pointer is not on.
     */
    const placeFor = (box: TBox, x: number, y: number, pointerId = current.pointerId): { x: number; y: number; on: boolean } | null => {
        const view = viewOf(box);
        const picture = view.spriteTexture;
        if (picture !== null && !picture.pointer) return { x, y, on: false };
        if (picture === null && !lockedHere()) return { x, y, on: true };
        if (sight === null || sight.x !== x || sight.y !== y || sight.pointerId !== pointerId) {
            if (seenBy === null || !anyPressablePicture()) return picture === null ? { x, y, on: true } : null;
            pickTargets(seenBy, x, y, pointerId);
        }
        return picture === null ? { x, y, on: sight?.aimed !== true } : sight?.pictures.get(view) ?? null;
    };

    /**
     * What reacts by itself: sprites, texts, nine-slices, sets of shapes and whole objects. A map
     * beside them, never a field in them.
     */
    const listening = new Map<TPointerTarget, TListeningSprite>();
    /**
     * What waits for a click on boxes told by what they are: rules.
     */
    const claims = new Set<TClickClaim>();
    /**
     * The boxes each pointer's press went down on, from the picture's own up: a claim's click is let go
     * on the box it went down on.
     */
    const pressedFrom = new Map<number, TBox[]>();
    const chainOf = (from: TBox | null): TBox[] => {
        const chain: TBox[] = [];
        // What a window over the rest keeps from the pointer is in no chain: a box it sits in that listens.
        for (let at = from; at !== null; at = at.parent) if (!blocked(at)) chain.push(at);
        return chain;
    };
    /**
     * Where the pointer was last seen over the canvas, or `null` once it left.
     */
    let lastPosition: { x: number; y: number; pointerId: number } | null = null;
    /**
     * Where a pointer that pressed or let go and then left in the same frame was: a quick tap sends
     * its down, its up and its leave between two frames, and the frame that reads it as just pressed
     * has to be able to ask where. Kept for that frame only; hovering still ends at the leave.
     */
    let leftAfterPress: { x: number; y: number; pointerId: number } | null = null;
    /**
     * What listens under the pointer right now.
     */
    let hovered: TPointerTarget | null = null;
    /**
     * What listening each pointer's press started on, so a click can be told from a drag off it.
     * One per pointer: a second finger landing does not take the first one's click away.
     */
    const pressed = new Map<number, TPointerTarget | null>();
    /**
     * A press on something that can be dragged, by pointer: what, where it went down (game pixels),
     * how far it must go to be a drag (game pixels too), and whether it went that far. One per
     * pointer, so two fingers drag two things.
     */
    const drags = new Map<number, TDrag>();
    /** Presses a listener took while being told of them (`claimPress`): this event's only. */
    const claimed = new Set<number>();
    /**
     * The box that took each press (`claimPress` given one), until it is let go: lost when a window
     * over the rest comes over it meanwhile, so a release after the window went is no press of it.
     */
    const claimedOn = new Map<number, TBox>();
    /**
     * Every place things can be dragged into, in the order they were made.
     */
    let zones: TZone[] = [];
    /**
     * Every pointer pressing, as of the last frame that handed events on, in the order they started:
     * the state `isDown`, `touches` and `isPressing` read. Kept by the frame and not by the DOM, so
     * every update of a frame sees the same answer.
     */
    const active = new Map<number, { pointerId: number; pointerType: TPointerType; screenX: number; screenY: number }>();
    /**
     * The buttons that went down and came up in the events of this frame, `'main'` for a finger. Emptied
     * when the next frame's events are handed out, so each reads as true for one frame.
     */
    const wentDown = new Set<TPointerButtonName>();
    const cameUp = new Set<TPointerButtonName>();
    /**
     * When each button of `wentDown` went down, by its event: the first press if there were two.
     */
    const wentDownAt = new Map<TPointerButtonName, number>();
    /**
     * The mouse's buttons, and a pen's, with fingers left out: what an action bound to a mouse button
     * reads. Held as of the last frame that handed events on, and the ones that went down (with when)
     * and came up during it. A finger is not a click: it touches the screen for every button drawn on
     * it, and would fire whatever the click is bound to each time.
     */
    const mouseHeld = new Set<TPointerButtonName>();
    const mouseWentDown = new Map<TPointerButtonName, number>();
    const mouseCameUp = new Set<TPointerButtonName>();
    const noteMouse = (kind: TQueuedEvent['kind'], button: TPointerButtonName, time: number): void => {
        if (kind === 'down' || kind === 'pressed') {
            mouseHeld.add(button);
            if (!mouseWentDown.has(button)) mouseWentDown.set(button, time);
        } else if (kind === 'up' || kind === 'released') {
            mouseHeld.delete(button);
            mouseCameUp.add(button);
        }
    };
    const goneDown = (button: TPointerButtonName, time: number): void => {
        if (!wentDown.has(button)) {
            wentDownAt.set(button, time);
        }
        wentDown.add(button);
    };
    /**
     * What is under each pressing pointer, worked out once per frame on the first question and kept
     * until the next frame's events: several buttons asking about the same fingers lay the scene out
     * once. Same order as `active`.
     */
    let underActive: Array<Array<TPointerPicture>> | null = null;

    /**
     * From a position on the page to the game's pixels. The canvas is shown at a CSS size that may
     * differ from the game's size (scaled up to fit), so the ratio between the two is the whole
     * conversion. The game's size, not the buffer's: with a `pixelRatio` the buffer holds more real
     * pixels than the game has. `fitCanvas` sizes the element to the picture exactly, so there is no
     * letterbox inside it to subtract.
     */
    const toScreen = (event: MouseEvent): { x: number; y: number } => {
        const rect = canvas.getBoundingClientRect();
        const size = screenSizeOf(canvas);
        return {
            x: (event.clientX - rect.left) * (size.width / rect.width),
            y: (event.clientY - rect.top) * (size.height / rect.height),
        };
    };

    /**
     * `DRAG_SLOP`, from pixels of the page to the game's, for a pointer of this kind.
     */
    const slopFor = (pointerType: TPointerType): number => {
        const rect = canvas.getBoundingClientRect();
        const size = screenSizeOf(canvas);
        return DRAG_SLOP[pointerType] * (rect.width > 0 ? size.width / rect.width : 1);
    };

    /** Each button's bit in a pointer event's `buttons`, by its number in `button`. */
    const BUTTON_BITS = [1, 4, 2, 8, 16];

    const enqueue = (kind: TQueuedEvent['kind'], event: PointerEvent): void => {
        const { x, y } = toScreen(event);
        const moved = kind === 'move';
        const queued: TQueuedEvent = {
            kind,
            pointerId: event.pointerId ?? MOUSE_ID,
            pointerType: typeOf(event),
            screenX: x,
            screenY: y,
            button: pointerButtonName(event.button),
            deltaX: 0,
            deltaY: 0,
            movementX: moved ? event.movementX ?? 0 : 0,
            movementY: moved ? event.movementY ?? 0 : 0,
            time: momentOf(event),
        };

        // Many moves can arrive between two frames and only the last position matters, so a move
        // replaces a move right before it; how far it moved is added, as the wheel's turns are,
        // or a quick flick of a captured mouse would lose most of itself. Presses and releases
        // are never merged: a quick click is a down and an up, and both have to arrive.
        // Only a move of the same pointer: two fingers moving in one frame are two positions, and
        // folding one into the other would make the first jump to where the second is.
        const last = queue[queue.length - 1];
        if (moved && last?.kind === 'move' && last.pointerId === queued.pointerId) {
            queued.movementX += last.movementX;
            queued.movementY += last.movementY;
            queue[queue.length - 1] = queued;
            return;
        }
        queue.push(queued);
    };

    const onDown = (event: Event): void => {
        const pointerEvent = event as PointerEvent;
        // Keeps the release coming to this canvas even if it happens outside it, or a drag that
        // ends off the edge would leave the button held for ever. A press the browser did not make
        // (one sent by a test or a script) has no pointer to capture and throws; it is still a press.
        try {
            canvas.setPointerCapture?.(pointerEvent.pointerId);
        } catch {
            // Nothing to keep: the release of a pointer that is not there arrives where it is sent.
        }
        noteButtons(pointerEvent);
        enqueue('down', pointerEvent);
    };
    const onUp = (event: Event): void => {
        // The last button let go: nothing of this pointer is held, and a finger's id is not reused.
        heldButtons.delete((event as PointerEvent).pointerId ?? MOUSE_ID);
        enqueue('up', event as PointerEvent);
    };
    const onCancel = (event: Event): void => {
        heldButtons.delete((event as PointerEvent).pointerId ?? MOUSE_ID);
        enqueue('cancel', event as PointerEvent);
    };
    /** The buttons each pointer had held at its last event, as `buttons` says them. */
    const heldButtons = new Map<number, number>();
    const noteButtons = (event: PointerEvent): void => {
        if (typeof event.buttons === 'number') heldButtons.set(event.pointerId ?? MOUSE_ID, event.buttons);
    };

    const onMove = (event: Event): void => {
        const pointerEvent = event as PointerEvent;
        // A button changing while another is held, a chord, comes as a move and not as a down or an
        // up: it is told by `buttons`, the bit of the button the move names now set or now clear.
        const changed = pointerEvent.button ?? -1;
        const bit = BUTTON_BITS[changed];
        if (bit !== undefined && typeof pointerEvent.buttons === 'number') {
            const before = heldButtons.get(pointerEvent.pointerId ?? MOUSE_ID) ?? 0;
            const now = pointerEvent.buttons & bit;
            if (now !== (before & bit)) enqueue(now !== 0 ? 'pressed' : 'released', pointerEvent);
        }
        noteButtons(pointerEvent);
        enqueue('move', pointerEvent);
    };
    const onLeave = (event: Event): void => enqueue('leave', event as PointerEvent);

    const onWheel = (event: Event): void => {
        // Nobody listening: the page keeps its scroll, which is what a game sitting in the middle of
        // an article owes the reader.
        const wheel = event as WheelEvent;
        const at = toScreen(wheel);
        // Asked where the wheel turns, as the frame will see it (through a curved screen, with the
        // pixel snapping set now): a list the pointer is not over leaves the page its scroll.
        const asked = registrations.filter((registration) => registration.kind === 'wheel' && !blocked(registration.box));
        let seen: { x: number; y: number } | null = null;
        const wanted = asked.some((registration) => {
            // Inside a picture on a model it is asked for only where the pointer is on it.
            const inPicture = viewOf(registration.box).spriteTexture?.pointer === true;
            if (registration.wants === undefined && !inPicture) return true;
            if (seen === null) {
                if (seenBy !== null) {
                    snap = seenBy.get('config').pixelSnap;
                    const size = screenSizeOf(canvas);
                    seen = seenThroughPost(seenBy, at.x, at.y, size.width, size.height);
                } else {
                    seen = at;
                }
            }
            sight = null;
            if (inPicture && placeFor(registration.box, seen.x, seen.y)?.on !== true) return false;
            return registration.wants === undefined || registration.wants(infoFor(registration.box, seen.x, seen.y, 'middle', []));
        });
        if (!wanted) {
            return;
        }
        wheel.preventDefault();

        const unit = wheel.deltaMode === 1 ? LINE_PIXELS : wheel.deltaMode === 2 ? PAGE_PIXELS : 1;
        const { x, y } = at;
        const deltaX = (wheel.deltaX ?? 0) * unit;
        const deltaY = (wheel.deltaY ?? 0) * unit;

        // Several turns between two frames, at the same place, are added together, not replaced like
        // a move: every notch is a notch, and a fast spin must not lose most of itself. Turned
        // somewhere else, it is a turn of its own: what is there gets it.
        const last = queue[queue.length - 1];
        if (last?.kind === 'wheel' && last.screenX === x && last.screenY === y) {
            queue[queue.length - 1] = { ...last, screenX: x, screenY: y, deltaX: last.deltaX + deltaX, deltaY: last.deltaY + deltaY, time: momentOf(wheel) };
            return;
        }
        queue.push({ kind: 'wheel', pointerId: MOUSE_ID, pointerType: 'mouse', screenX: x, screenY: y, button: 'main', deltaX, deltaY, movementX: 0, movementY: 0, time: momentOf(wheel) });
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    // Not passive, or the page could not be kept from scrolling while the game uses the wheel.
    canvas.addEventListener('wheel', onWheel, { passive: false });
    // The right button is the game's, so the browser's menu does not open over it. Only the canvas:
    // the page around it keeps its own.
    const onContextMenu = (event: Event): void => {
        if (options.contextMenu?.() !== true) event.preventDefault();
    };
    canvas.addEventListener('contextmenu', onContextMenu);

    // Without it a finger dragging on the canvas scrolls or zooms the page instead of reaching the
    // game. The style is not there on a test's fake canvas, hence the check.
    if (canvas.style !== undefined) {
        canvas.style.touchAction = 'none';
    }

    /**
     * How far the event being handed on moved the mouse, for every listener and sprite that hears it.
     */
    const movement = { x: 0, y: 0 };
    /**
     * Which pointer the event being handed on came from, and when, for every listener and sprite
     * that hears it. Outside an event (a sprite the pointer stopped being over, worked out after
     * them) it is now.
     */
    const current: { pointerId: number; pointerType: TPointerType; time: number | null } = { pointerId: MOUSE_ID, pointerType: 'mouse', time: null };

    /**
     * The game's `pixelSnap`, read when a frame hands its events on: the world is read through the
     * camera as it is drawn, so what is touched is what is seen.
     */
    let snap: TPixelSnap = 'off';
    /** The game this pointer last handed events to: what a wheel asks, between frames, to see where it turns. */
    let seenBy: TRuntimeStore | null = null;

    /**
     * What a listener belonging to `box` is told: the world through the camera of its own scene.
     */
    const infoFor = (box: TBox, screenX: number, screenY: number, button: TPointerButtonName, hits: Array<TPointerPicture>, pointerType = current.pointerType): TPointerInfo => {
        const view = viewOf(box);
        const pressable = view.spriteTexture?.pointer === true;
        const at = placeFor(box, screenX, screenY) ?? { x: NaN, y: NaN, ...lastIn.get(view)?.get(current.pointerId), on: false };
        const world = unapplyView2d(worldCameraOf(box), at);
        const own = pressable ? hits.filter((hit) => {
            const owner = ownerOfDrawable(hit)?.box;
            return owner !== undefined && viewOf(owner) === view;
        }) : hits;
        const info: TPointerInfo = {
            screenX: at.x,
            screenY: at.y,
            worldX: world.x,
            worldY: world.y,
            movementX: movement.x,
            movementY: movement.y,
            button,
            pointerId: current.pointerId,
            pointerType,
            time: current.time ?? momentOf({}),
            target: own[0] ?? null,
            hits: own,
        };
        if (!at.on) offPicture.add(info);
        return info;
    };

    /** The camera a box's listeners have the world through: in a picture that can be pressed, its own. */
    const worldCameraOf = (box: TBox): ReturnType<typeof cameraAsDrawn> =>
        viewOf(box).spriteTexture?.pointer === true ? flatCameraOf(box, snap) : cameraAsDrawn(rootOf(box).camera2d, snap);

    /**
     * Whether this canvas has the mouse. No page (a test, the native runtime) is never captured.
     */
    const lockedHere = (): boolean => pageOf(canvas)?.pointerLockElement === canvas;

    /**
     * Asks for the capture once and waits for the answer: a promise in most browsers, the
     * `pointerlockchange` or `pointerlockerror` event in the ones that return nothing.
     */
    const askForLock = async (raw: boolean): Promise<void> => {
        const asked = raw
            ? canvas.requestPointerLock({ unadjustedMovement: true })
            : canvas.requestPointerLock();
        if (asked instanceof Promise) {
            await asked;
            return;
        }
        await new Promise<void>((resolve, reject) => {
            const done = (granted: boolean): void => {
                pageOf(canvas)?.removeEventListener('pointerlockchange', onChange);
                pageOf(canvas)?.removeEventListener('pointerlockerror', onError);
                clearTimeout(timer);
                if (granted) resolve();
                else reject(new Error('refused'));
            };
            const onChange = (): void => done(lockedHere());
            const onError = (): void => done(false);
            const timer = setTimeout(() => done(lockedHere()), LOCK_ANSWER_MS);
            pageOf(canvas)?.addEventListener('pointerlockchange', onChange);
            pageOf(canvas)?.addEventListener('pointerlockerror', onError);
        });
    };

    const lock = async (options: TPointerLockOptions = {}): Promise<boolean> => {
        if (lockedHere()) {
            return true;
        }
        if (typeof document === 'undefined' || typeof canvas.requestPointerLock !== 'function') {
            // A touch screen, the native runtime, a test: there is no mouse to capture.
            return false;
        }
        try {
            await askForLock(options.raw === true);
        } catch {
            // Refused. Asked for raw movement, that may be all the browser refused, so it is asked
            // once more without; anything else is the player's or the page's no, and the answer is
            // `false`, never an exception in the game.
            if (options.raw !== true) {
                return false;
            }
            try {
                await askForLock(false);
            } catch {
                return false;
            }
        }
        return lockedHere();
    };

    const unlock = (): void => {
        if (lockedHere()) {
            pageOf(canvas)?.exitPointerLock();
        }
    };

    /**
     * Calls one of a sprite's own events on every connection that has it, in the order they were
     * made. Over a copy: a connection removed by an earlier one does not hear this same event.
     */
    const fireSprite = (sprite: TPointerTarget | null, name: Exclude<keyof TSpriteEvents, 'onDragStart' | 'onDrag' | 'onDragEnd' | 'canClick'>, screenX: number, screenY: number, button: TPointerButtonName, hits: Array<TPointerPicture>): void => {
        if (sprite === null) {
            return;
        }
        const entry = listening.get(sprite);
        if (entry === undefined) {
            return;
        }
        const info = infoFor(entry.box, screenX, screenY, button, hits);
        for (const connection of [...entry.connections]) {
            // Kept from the pointer by a window a callback of this same event opened (an earlier
            // listener of this one too): told only that the pointer left it.
            if (name !== 'onPointerOut' && blocked(targetBox(sprite))) return;
            if (entry.connections.includes(connection)) {
                connection[name]?.(info);
            }
        }
    };

    /**
     * The hand over something clickable, the normal arrow anywhere else.
     */
    const setCursor = (): void => {
        if (canvas.style === undefined) {
            return;
        }
        const has = (test: (connection: TSpriteEvents) => boolean): boolean =>
            hovered !== null && (listening.get(hovered)?.connections.some(test) ?? false);
        const dragging = [...drags.values()].some((drag) => drag.started);
        canvas.style.cursor = dragging ? 'grabbing' : has(draggable) ? 'grab' : has((connection) => connection.onClick !== undefined) ? 'pointer' : '';
    };

    /**
     * Whether `zone` takes `dragged`: it, or an object it sits in, carries one of the tags the zone
     * accepts.
     */
    const accepts = (zone: TZone, dragged: TPointerTarget): boolean => {
        const wanted = zone.spec.accepts;
        if (wanted === undefined) {
            return true;
        }
        const names: readonly string[] = typeof wanted === 'string' ? [wanted] : wanted;
        const carries = (thing: { tags?: string[] }): boolean => names.some((name) => thing.tags?.includes(name) === true);
        // A set of shapes carries no tags of its own: its object's count, just below.
        if ('tags' in dragged && carries(dragged)) {
            return true;
        }
        for (let box = ('children' in dragged ? dragged.parent : ownerOfDrawable(dragged)?.box ?? null); box !== null; box = box.parent) {
            if (carries(box)) {
                return true;
            }
        }
        return false;
    };

    /**
     * Whether a zone is still there to be dropped into: not gone, in a scene that runs and shows.
     */
    const zoneAnswers = (zone: TZone, leaving = false): boolean => {
        if (zone.target.destroyed || zone.box.destroyed) {
            return false;
        }
        // Nor one a window over the rest keeps from the pointer: it is still told a drag left it.
        if (!leaving && (blocked(zone.box) || blocked(targetBox(zone.target)))) {
            return false;
        }
        const scene = rootOf(zone.box);
        return !scene.paused && !scene.held;
    };

    /**
     * The zone on top under a drag that takes what it drags: for each hit, the hit itself or the
     * nearest object it sits in, as with what listens.
     */
    const zoneUnder = (dragged: TPointerTarget, under: ReadonlyArray<TPointerPicture>): TZone | null => {
        if (zones.length === 0) {
            return null;
        }
        for (const hit of under) {
            let candidate: TPointerTarget | null = hit;
            let box = ownerOfDrawable(hit)?.box ?? null;
            while (candidate !== null) {
                const found = zones.find((zone) => zone.target === candidate && zoneAnswers(zone) && accepts(zone, dragged));
                if (found !== undefined) {
                    return found;
                }
                candidate = box;
                box = box?.parent ?? null;
            }
        }
        return null;
    };

    /**
     * What is under a drag: every hit but the dragged thing and its pieces.
     */
    const underOf = (drag: TDrag, hits: Array<TPointerPicture>): Array<TPointerPicture> =>
        hits.filter((hit) => hit !== drag.target && !sitsIn(hit, drag.target));

    /**
     * How far a press went from where it started: across the screen, or, with the mouse captured (it
     * stays where it is on the screen), across the picture it is aimed at.
     */
    const draggedBy = (drag: TDrag, screenX: number, screenY: number): number => {
        const box = lockedHere() ? targetBox(drag.target) : undefined;
        const at = box === undefined || drag.startIn === null ? null : placeFor(box, screenX, screenY);
        return at === null ? Math.hypot(screenX - drag.startX, screenY - drag.startY) : Math.hypot(at.x - drag.startIn!.x, at.y - drag.startIn!.y);
    };

    /**
     * What a drag listener belonging to `box` is told.
     */
    const dragInfo = (box: TBox, drag: TDrag, screenX: number, screenY: number, button: TPointerButtonName, under: Array<TPointerPicture>): TPointerDragInfo => {
        const pointerInfo = infoFor(box, screenX, screenY, button, under);
        // Where it started, as what `box` is in has it. In another picture than what is dragged there is
        // no such place, and it starts where it is.
        const view = viewOf(box);
        const place = view.spriteTexture?.pointer !== true ? { x: drag.startX, y: drag.startY }
            : viewOf(targetBox(drag.target) ?? box) === view ? drag.startIn : null;
        const start = place === null ? { x: pointerInfo.worldX, y: pointerInfo.worldY } : unapplyView2d(worldCameraOf(box), place);
        return {
            ...pointerInfo,
            startX: start.x,
            startY: start.y,
            deltaX: pointerInfo.worldX - start.x,
            deltaY: pointerInfo.worldY - start.y,
            zone: drag.over?.target ?? null,
        };
    };

    /**
     * Moves a drag over another zone, or off every one: the one it leaves is told first.
     */
    const setOver = (drag: TDrag, next: TZone | null, screenX: number, screenY: number, button: TPointerButtonName, under: Array<TPointerPicture>): void => {
        const before = drag.over;
        if (before === next) {
            return;
        }
        drag.over = next;
        if (before !== null && zones.includes(before) && zoneAnswers(before, true)) {
            before.spec.onLeave?.(drag.target, dragInfo(before.box, drag, screenX, screenY, button, under));
        }
        if (next !== null) {
            // Asked again: the one left may have opened a window over this one or over what is
            // dragged, or let it go.
            if (drag.over !== next || !zones.includes(next) || !zoneAnswers(next) || blocked(targetBox(drag.target))) {
                if (drag.over === next) drag.over = null;
                return;
            }
            next.spec.onEnter?.(drag.target, dragInfo(next.box, drag, screenX, screenY, button, under));
        }
    };

    /**
     * Calls one of the drag events of what `drag` holds, told what is under it, never itself, and
     * settles the zone it is over first. Not when it was destroyed, or its scene paused or held:
     * then nothing reacts, as with any event.
     */
    const fireDrag = (drag: TDrag, name: 'onDragStart' | 'onDrag' | 'onDragEnd', screenX: number, screenY: number, button: TPointerButtonName, hits: Array<TPointerPicture>): void => {
        const entry = listening.get(drag.target);
        if (entry === undefined || drag.target.destroyed) {
            return;
        }
        const scene = rootOf(entry.box);
        if (scene.paused || scene.held) {
            return;
        }
        const under = underOf(drag, hits);
        setOver(drag, zoneUnder(drag.target, under), screenX, screenY, button, under);
        const info = dragInfo(entry.box, drag, screenX, screenY, button, under);
        for (const connection of [...entry.connections]) {
            // A window an earlier listener opened over it: the drag goes no further (its end is still told).
            if (name !== 'onDragEnd' && blocked(targetBox(drag.target))) return;
            if (entry.connections.includes(connection)) {
                connection[name]?.(info);
            }
        }
    };

    /**
     * Works out which listening sprite is under the pointer now, and tells the old and the new one if
     * that changed. Run once a frame and not only on movement: a button that slides under a still
     * mouse is hovered all the same.
     */
    const refreshHover = (store: TRuntimeStore): void => {
        // A hovered sprite destroyed on its own is told it lost the pointer, so whatever it showed on
        // hover (a tooltip, a highlight elsewhere) can go. One that left with its scene is already
        // forgotten, and its handlers belong to a scene that no longer runs.
        if (hovered !== null && hovered.destroyed) {
            fireSprite(hovered, 'onPointerOut', lastPosition?.x ?? 0, lastPosition?.y ?? 0, 'main', []);
            listening.delete(hovered);
            hovered = null;
        }
        if (hovered !== null && !listening.has(hovered)) {
            hovered = null;
        }

        if (listening.size === 0 && hovered === null) {
            return;
        }

        let next: TPointerTarget | null = null;
        let hits: Array<TPointerPicture> = [];
        if (lastPosition !== null && listening.size > 0) {
            hits = pickTargets(store, lastPosition.x, lastPosition.y);
            next = topmostListening(hits, listening, claims, blocker === null ? undefined : blocked);
            if (next !== null && blocked(targetBox(next))) next = null;
        }

        if (next !== hovered) {
            const x = lastPosition?.x ?? 0;
            const y = lastPosition?.y ?? 0;
            fireSprite(hovered, 'onPointerOut', x, y, 'main', hits);
            hovered = next;
            fireSprite(hovered, 'onPointerOver', x, y, 'main', hits);
        }
        setCursor();
    };

    /**
     * Removes one connection. When it was the sprite's last, the sprite stops listening, and if the
     * pointer was over it, it is told first, with the handlers it still had.
     *
     * `tellOut` is false when the connection goes because its part of the scene left: those handlers
     * belong to something that no longer runs, so they are not called on the way out.
     */
    const disconnect = (sprite: TPointerTarget, connection: TSpriteEvents, tellOut: boolean): void => {
        const entry = listening.get(sprite);
        if (entry === undefined || !entry.connections.includes(connection)) {
            return;
        }

        if (entry.connections.length === 1 && hovered === sprite) {
            if (tellOut) {
                fireSprite(sprite, 'onPointerOut', lastPosition?.x ?? 0, lastPosition?.y ?? 0, 'main', []);
            }
            hovered = null;
            setCursor();
        }

        entry.connections = entry.connections.filter((existing) => existing !== connection);
        if (entry.connections.length === 0) {
            listening.delete(sprite);
            for (const [id, target] of pressed) {
                if (target === sprite) {
                    pressed.set(id, null);
                }
            }
            for (const [id, drag] of drags) {
                if (drag.target === sprite) {
                    drags.delete(id);
                }
            }
        } else if (hovered === sprite) {
            // Still listening, but maybe no longer clickable.
            setCursor();
        }
    };

    /**
     * What is under each pressing pointer this frame, laid out once and kept until the next.
     */
    const heldHits = (store: TRuntimeStore): Array<Array<TPointerPicture>> => {
        if (underActive === null) {
            underActive = pickTargetsAt(store, [...active.values()].map((finger) => ({ x: finger.screenX, y: finger.screenY })));
        }
        return underActive;
    };

    /**
     * Whether a drawable belongs to an object, by itself or through anything above it.
     */
    const sitsIn = (hit: TPointerPicture, target: TPointerTarget): boolean => {
        if (!('children' in target)) {
            return false;
        }
        for (let box = ownerOfDrawable(hit)?.box ?? null; box !== null; box = box.parent) {
            if (box === target) {
                return true;
            }
        }
        return false;
    };

    const remove = (registration: TRegistration): void => {
        registrations = registrations.filter((existing) => existing !== registration);
    };

    return {
        on: (kind, box, listener, wants) => {
            const registration: TRegistration = { kind, box, listener, ...(wants !== undefined ? { wants } : {}) };
            registrations.push(registration);

            const off = (): void => remove(registration);
            // Leaves with whatever registered it: a stopped scene or a destroyed object takes its
            // listeners along, so none of them fires on something that is gone.
            box.cleanups.push(off);
            return off;
        },

        listenSprite: (sprite, box, events) => {
            // Its own object, so the same handlers connected twice are still two connections that
            // can be removed one at a time.
            const connection: TSpriteEvents = { ...events };
            const entry = listening.get(sprite);
            if (entry === undefined) {
                listening.set(sprite, { box, connections: [connection] });
            } else {
                entry.connections.push(connection);
            }

            box.cleanups.push(() => disconnect(sprite, connection, false));
            return () => disconnect(sprite, connection, true);
        },

        dragSlop: (pointerType) => slopFor(pointerType),

        isDragging: (pointerId) => drags.has(pointerId),

        infoAt: (box) => {
            if (lastPosition === null) return null;
            const at = viewOf(box).spriteTexture?.pointer === true ? placeFor(box, lastPosition.x, lastPosition.y) : undefined;
            if (at === null) return null;
            return infoFor(box, lastPosition.x, lastPosition.y, 'main', [], lastPositionType);
        },

        placeFor: (box, x, y, pointerId) => placeFor(box, x, y, pointerId),

        cover: (box, test) => {
            const cover = { box, test };
            covers.push(cover);
            const off = (): void => {
                covers = covers.filter((each) => each !== cover);
            };
            box.cleanups.push(off);
            return off;
        },

        setBlocker: (blocks) => {
            blocker = blocks;
            underActive = null;
        },

        isBlocked: (box) => blocked(box),

        cancelDrag: (pointerId) => {
            if (drags.get(pointerId)?.started === false) drags.delete(pointerId);
        },

        claimPress: (pointerId, box) => {
            claimed.add(pointerId);
            if (box !== undefined) claimedOn.set(pointerId, box);
        },

        holdsPress: (pointerId, box) => claimedOn.get(pointerId) === box,

        forgetPress: (pointerId) => {
            pressed.delete(pointerId);
            pressedFrom.delete(pointerId);
        },

        claimClicks: (box, claim) => {
            claims.add(claim);
            box.cleanups.push(() => claims.delete(claim));
        },

        dispatch: (store: TRuntimeStore) => {
            seenBy = store;
            snap = store.get('config').pixelSnap;
            // Taken first, so an event queued while listeners run waits for the next frame
            // instead of being handled inside this one.
            const events = queue;
            queue = [];
            // A new frame: what is under the fingers is asked again.
            underActive = null;
            sight = null;
            leftAfterPress = null;
            wentDown.clear();
            wentDownAt.clear();
            cameUp.clear();
            mouseWentDown.clear();
            mouseCameUp.clear();

            // A drag of something a window over the rest now covers ends where it is, dropped on
            // nothing: it is no longer the player's to move. Asked again after each event's
            // listeners, which may open the window.
            const endBlockedDrags = (): void => {
                if (blocker === null) return;
                for (const [pointerId, box] of [...claimedOn]) {
                    if (blocked(box)) claimedOn.delete(pointerId);
                }
                // A press on what a window now covers is over: let go after the window goes, it is no
                // click, nor one of a claim on what it was in.
                for (const [pointerId, target] of [...pressed]) {
                    if (target !== null && blocked(targetBox(target))) {
                        pressed.delete(pointerId);
                        pressedFrom.delete(pointerId);
                        continue;
                    }
                    // What it was in that the window does not hold (the box the window sits in) loses it.
                    const chain = pressedFrom.get(pointerId);
                    if (chain !== undefined && chain.some((box) => blocked(box))) pressedFrom.set(pointerId, chain.filter((box) => !blocked(box)));
                }
                if (drags.size === 0) return;
                for (const [pointerId, drag] of [...drags]) {
                    if (!blocked(targetBox(drag.target))) continue;
                    drags.delete(pointerId);
                    // Its press is over too: let go after the window goes, it is no click.
                    pressed.delete(pointerId);
                    pressedFrom.delete(pointerId);
                    if (drag.started) {
                        // Told as the pointer that held it, whichever event is being handled.
                        const was = { pointerId: current.pointerId, pointerType: current.pointerType };
                        current.pointerId = drag.pointerId;
                        current.pointerType = drag.pointerType;
                        try {
                            fireDrag(drag, 'onDragEnd', drag.x, drag.y, 'main', []);
                            setOver(drag, null, drag.x, drag.y, 'main', []);
                        } finally {
                            current.pointerId = was.pointerId;
                            current.pointerType = was.pointerType;
                        }
                    }
                }
            };
            endBlockedDrags();

            // Presses let go: the box that took each is forgotten once the release is told.
            const released: number[] = [];
            const size = screenSizeOf(canvas);
            for (const event of events) {
                for (const id of released.splice(0)) {
                    claimedOn.delete(id);
                    heldPictures.delete(id);
                }
                sight = null;
                // What the last event's callbacks covered with a window ends before this one.
                endBlockedDrags();
                // Taken by a listener of this very event, or not: asked afresh for each one.
                claimed.clear();
                const { button, deltaX, deltaY, pointerId } = event;
                // What is seen under it, which a curved screen draws somewhere else than where it is.
                const { x: screenX, y: screenY } = seenThroughPost(store, event.screenX, event.screenY, size.width, size.height);
                // Taken back by the system: everything a release does but the click.
                const cancelled = event.kind === 'cancel';
                const kind = (cancelled ? 'up' : event.kind) as Exclude<TQueuedEvent['kind'], 'cancel'>;
                movement.x = event.movementX;
                movement.y = event.movementY;
                current.pointerId = pointerId;
                current.pointerType = event.pointerType;
                current.time = event.time;
                if (event.pointerType !== 'touch') {
                    noteMouse(kind, button, event.time);
                }

                if (kind === 'leave') {
                    if (wentDown.size > 0 || cameUp.size > 0) leftAfterPress = lastPosition;
                    lastPosition = null;
                    continue;
                }
                if (kind === 'pressed' || kind === 'released') {
                    if (kind === 'pressed') {
                        goneDown(button, event.time);
                    } else {
                        cameUp.add(button);
                    }
                    continue;
                }
                lastPosition = { x: screenX, y: screenY, pointerId };
                lastPositionType = event.pointerType;
                leftAfterPress = null;

                // What is pressing, kept before anyone is told, so a listener that asks `isDown`
                // hears the same as the event it is handling.
                if (kind === 'down') {
                    heldPictures.delete(pointerId);
                    active.set(pointerId, { pointerId, pointerType: event.pointerType, screenX, screenY });
                    goneDown(button, event.time);
                    claimedOn.delete(pointerId);
                } else if (kind === 'up') {
                    active.delete(pointerId);
                    released.push(pointerId);
                    cameUp.add(button);
                } else if (kind === 'move') {
                    const finger = active.get(pointerId);
                    if (finger !== undefined) {
                        active.set(pointerId, { ...finger, screenX, screenY });
                    }
                }

                const listeners = registrations.filter((registration) => registration.kind === kind);
                // What a press started on, and where it goes in it, is kept with nobody to tell too: a
                // release or `position` asks for it later.
                const holds = anyPressablePicture() && (kind === 'down' || heldPictures.has(pointerId));
                if (listeners.length === 0 && listening.size === 0 && claims.size === 0 && !holds) {
                    continue;
                }

                // Worked out once per event: every listener and every sprite sees the same answer.
                const hits = pickTargets(store, screenX, screenY);
                if (kind === 'down') {
                    const pictures = (sight as TSight | null)?.aims ?? [];
                    if (pictures.length > 0) heldPictures.set(pointerId, pictures);
                }

                for (const registration of listeners) {
                    // A listener removed by an earlier one in this same event does not run.
                    if (!registrations.includes(registration)) {
                        continue;
                    }
                    const scene = rootOf(registration.box);
                    // Skipped the same way its updates are: a paused scene does not react, and
                    // neither does one held behind a transition. The held one matters most: it is
                    // not even on screen, so a click meant for what is covering it would otherwise
                    // be answered by a room nobody can see.
                    // A scene behind the splash is not on screen either.
                    if (registration.box.destroyed || scene.paused || scene.held || isBehindSplash(store, scene) || blocked(registration.box)) {
                        continue;
                    }
                    // In a picture the pointer is not on, nor pressed in: not told. The wheel turns only what
                    // the pointer is on, whatever is held.
                    if (viewOf(registration.box).spriteTexture?.pointer === true) {
                        const place = placeFor(registration.box, screenX, screenY);
                        if (place === null || (kind === 'wheel' && !place.on)) continue;
                    }
                    const info = infoFor(registration.box, screenX, screenY, button, hits);
                    if (cancelled) cancelledInfos.add(info);
                    if (kind === 'wheel') {
                        // Written on what it is told, never a copy: `isOffPicture` knows it by itself.
                        (registration.listener as TPointerWheelListener)(Object.assign(info, { deltaX, deltaY }));
                    } else {
                        (registration.listener as TPointerListener)(info);
                    }
                }

                endBlockedDrags();

                // A sprite has no wheel of its own to hear, so the wheel stops here.
                if ((listening.size === 0 && claims.size === 0) || kind === 'wheel') {
                    continue;
                }

                const answering = answeringPointer(hits, listening, claims, blocker === null ? undefined : blocked);
                // One a window over the rest keeps from the pointer (a box the window sits in) answers nothing.
                const topmost = answering.target !== null && blocked(targetBox(answering.target)) ? null : answering.target;
                const from = answering.from;

                if (kind === 'move') {
                    const drag = drags.get(pointerId);
                    if (drag !== undefined) {
                        drag.x = screenX;
                        drag.y = screenY;
                        if (!drag.started && draggedBy(drag, screenX, screenY) >= drag.slop) {
                            drag.started = true;
                            fireDrag(drag, 'onDragStart', screenX, screenY, button, hits);
                            // Its start may open a window over it: then it ends there.
                            endBlockedDrags();
                        }
                        if (drag.started && drags.get(pointerId) === drag) {
                            fireDrag(drag, 'onDrag', screenX, screenY, button, hits);
                            // It may open a window over it: then it ends there.
                            endBlockedDrags();
                        }
                    }
                    // Which sprite is under it is settled first: a move that leaves the button is
                    // an out for the button, not one last move over it. One a window the drag's
                    // start opened now covers is under it no more.
                    const under = topmost !== null && blocked(targetBox(topmost)) ? null : topmost;
                    if (under !== hovered) {
                        fireSprite(hovered, 'onPointerOut', screenX, screenY, button, hits);
                        hovered = under;
                        fireSprite(hovered, 'onPointerOver', screenX, screenY, button, hits);
                    } else if (hovered !== null) {
                        fireSprite(hovered, 'onPointerMove', screenX, screenY, button, hits);
                    }
                    continue;
                }

                if (kind === 'down') {
                    // Taken by a listener (a scroll bar): not a press of what is under it, so no click
                    // nor drag of it when let go.
                    if (claimed.has(pointerId)) continue;
                    pressed.set(pointerId, topmost);
                    pressedFrom.set(pointerId, chainOf(from));
                    // Only the main button drags: the right one opens a menu, the middle one pans.
                    if (topmost !== null && button === 'main' && (listening.get(topmost)?.connections.some(draggable) ?? false)) {
                        drags.set(pointerId, { target: topmost, pointerId, pointerType: event.pointerType, startX: screenX, startY: screenY, x: screenX, y: screenY, slop: slopFor(event.pointerType), started: false, over: null, startIn: placeFor(targetBox(topmost)!, screenX, screenY) });
                    }
                    fireSprite(topmost, 'onPointerDown', screenX, screenY, button, hits);
                    continue;
                }

                // A release ends the drag first, over nothing when the system took it back.
                const drag = drags.get(pointerId);
                drags.delete(pointerId);
                if (drag?.started === true) {
                    const released = cancelled ? [] : hits;
                    fireDrag(drag, 'onDragEnd', screenX, screenY, button, released);
                    // Then the zone it was let go over takes it, and is left.
                    const zone = drag.over;
                    // Not when its end made a window that keeps the pointer from what is dropped.
                    if (zone !== null && zones.includes(zone) && zoneAnswers(zone) && !blocked(targetBox(drag.target))) {
                        zone.spec.onDrop?.(drag.target, dragInfo(zone.box, drag, screenX, screenY, button, underOf(drag, released)));
                    }
                    setOver(drag, null, screenX, screenY, button, []);
                }

                // Then tell whatever is under it, and it is a click only if this same pointer's
                // press started on that same sprite, it was not dragged, and the system did not take
                // the press back.
                // Read before anyone is told: what is told may destroy it, or change what it accepts.
                const chain = chainOf(from);
                const accepted = topmost === null || listening.get(topmost)?.connections.every((each) => each.canClick?.() !== false) !== false;
                const downFrom = pressedFrom.get(pointerId);
                const taken: Array<[TClickClaim, TBox]> = [];
                // Refused by anything it is in that listens: a label inside a button under a menu.
                if (!cancelled && drag?.started !== true && button === 'main' && downFrom !== undefined && accepted
                    && chain.every((each) => listening.get(each)?.connections.every((one) => one.canClick?.() !== false) !== false)) {
                    for (const claim of claims) {
                        const box = chain.find((each) => claim.matches(each));
                        if (box !== undefined && downFrom.includes(box)) taken.push([claim, box]);
                    }
                }
                fireSprite(topmost, 'onPointerUp', screenX, screenY, button, hits);
                if (!cancelled && drag?.started !== true && topmost !== null && topmost === pressed.get(pointerId)) {
                    if (accepted) fireSprite(topmost, 'onClick', screenX, screenY, button, hits);
                }
                for (const [claim, box] of taken) if (claims.has(claim) && !blocked(box)) claim.click(box);
                pressedFrom.delete(pointerId);
                pressed.delete(pointerId);
            }
            for (const id of released.splice(0)) {
                claimedOn.delete(id);
                heldPictures.delete(id);
            }
            sight = null;
            current.pointerId = MOUSE_ID;
            current.pointerType = 'mouse';
            current.time = null;

            // Hover is worked out with the pointer still, so nothing it fires moved the mouse.
            movement.x = 0;
            movement.y = 0;
            refreshHover(store);

            // And so is the zone under each drag: a zone that slides under a card held still is
            // entered all the same.
            if (zones.length > 0) {
                for (const drag of drags.values()) {
                    if (drag.started && listening.has(drag.target)) {
                        const under = underOf(drag, pickTargets(store, drag.x, drag.y));
                        setOver(drag, zoneUnder(drag.target, under), drag.x, drag.y, 'main', under);
                    }
                }
            }
            // And what the events', the hover's or the zones' callbacks covered, before the frame goes on.
            endBlockedDrags();
        },

        pick: pickAt,
        touches: () => [...active.values()],
        justPressed: (button) => (button === undefined ? wentDown.size > 0 : wentDown.has(button)),
        justReleased: (button) => (button === undefined ? cameUp.size > 0 : cameUp.has(button)),
        pressedAt: (button) => (button === undefined ? (wentDownAt.size > 0 ? Math.min(...wentDownAt.values()) : null) : wentDownAt.get(button) ?? null),
        isMouseDown: (button) => mouseHeld.has(button),
        mouseJustPressed: (button) => mouseWentDown.has(button),
        mouseJustReleased: (button) => mouseCameUp.has(button),
        mousePressedAt: (button) => mouseWentDown.get(button) ?? null,
        position: () => lastPosition ?? leftAfterPress,
        isPressing: (store, target) => {
            if (active.size === 0) {
                return false;
            }
            // One a window over the rest keeps the pointer from is pressed by nothing.
            if (blocked(targetBox(target))) return false;
            return heldHits(store).some((hits) => hits.some((hit) => hit === target || sitsIn(hit, target)));
        },
        pressedBoxes: (store) => {
            const boxes = new Set<TBox>();
            if (active.size === 0) {
                return boxes;
            }
            for (const hits of heldHits(store)) {
                for (const hit of hits) {
                    for (let box = ownerOfDrawable(hit)?.box ?? null; box !== null; box = box.parent) {
                        // Those a window over the rest keeps the pointer from, the box it sits in too.
                        if (!blocked(box)) boxes.add(box);
                    }
                }
            }
            return boxes;
        },

        dropZone: (target, box, spec) => {
            const zone: TZone = { target, box, spec };
            zones.push(zone);
            const remove = (): void => {
                zones = zones.filter((existing) => existing !== zone);
                // Gone without a word: what it would say belongs to something no longer there.
                for (const drag of drags.values()) {
                    if (drag.over === zone) {
                        drag.over = null;
                    }
                }
            };
            box.cleanups.push(remove);
            return {
                remove,
                isOver: () => [...drags.values()].some((drag) => drag.started && drag.over === zone),
                canDrop: () => zones.includes(zone) && zoneAnswers(zone)
                    && [...drags.values()].some((drag) => drag.started && listening.has(drag.target) && accepts(zone, drag.target)),
            };
        },

        lock,
        unlock,
        isLocked: lockedHere,

        destroy: () => {
            seenBy = null;
            unlock();
            canvas.removeEventListener('pointerdown', onDown);
            canvas.removeEventListener('pointerup', onUp);
            canvas.removeEventListener('pointercancel', onCancel);
            canvas.removeEventListener('pointermove', onMove);
            canvas.removeEventListener('pointerleave', onLeave);
            canvas.removeEventListener('wheel', onWheel);
            canvas.removeEventListener('contextmenu', onContextMenu);
            queue = [];
            registrations = [];
            listening.clear();
            hovered = null;
            pressed.clear();
            claimedOn.clear();
            heldPictures.clear();
            covers = [];
            sight = null;
            drags.clear();
            zones = [];
            active.clear();
            mouseHeld.clear();
            underActive = null;
            setCursor();
        },
    };
};
