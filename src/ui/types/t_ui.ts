import type { TColorOption } from '../../color';
import type { TUiTheme } from '../theme/types/t_ui_theme';
import type { TMotionEase } from '../../motion/types/t_motion_doc';

/**
 * A size in a UI: game pixels, a share of the room the parent gives (`'50%'`), or `'auto'`, what its
 * content and children need.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiLength = number | `${number}%` | 'auto';

/**
 * Where something goes across its parent's direction. `'stretch'` gives a child whose size across
 * is `'auto'` the whole room.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiAlign = 'start' | 'center' | 'end' | 'stretch';

/**
 * Where the children go along the direction, with the room left over.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiJustify = 'start' | 'center' | 'end' | 'space-between' | 'space-around' | 'space-evenly';

/**
 * Where the lines of a box that wraps go across its direction, with the room left over: together at
 * the start (`'start'`, the default), in the middle, at the end, each made taller to share it
 * (`'stretch'`), or spread out.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiAlignContent = 'start' | 'center' | 'end' | 'stretch' | 'space-between' | 'space-around' | 'space-evenly';

/**
 * Room around a box, outside its edges: one number for all four, `[vertical, horizontal]`, or
 * `[top, right, bottom, left]`. Less than none pulls it over its neighbours.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiMargin = number | readonly [number, number] | readonly [number, number, number, number];

/**
 * How far an absolutely placed box is from an edge of its parent: game pixels, or a share of the
 * parent's size (`'50%'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiOffset = number | `${number}%`;

/**
 * Room inside a box's edges: one number for all four, `[vertical, horizontal]`, or
 * `[top, right, bottom, left]`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiPadding = number | readonly [number, number] | readonly [number, number, number, number];

/**
 * How a box takes part in a UI: its size, how it lays out the boxes with `ui` under it, and how it
 * is laid out by its parent. Every field is optional; what is left out is the default.
 *
 * The names are the ones CSS uses, but this is not CSS: only these fields, with these defaults.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiStyle = {
    /** Its width. `'auto'` (the default) is what its content needs, or the parent's room when stretched. */
    width?: TUiLength;
    /** Its height. `'auto'` (the default) is what its content needs, or the parent's room when stretched. */
    height?: TUiLength;
    /** The narrowest it gets. */
    minWidth?: number;
    /** The widest it gets. A text inside wraps to stay within it. */
    maxWidth?: number;
    /** The shortest it gets. */
    minHeight?: number;
    /** The tallest it gets. */
    maxHeight?: number;
    /** How its children are laid out: one under another (`'column'`, the default) or side by side (`'row'`). */
    direction?: 'row' | 'column';
    /** Where its children go along the direction, with the room left over. `'start'` unless said. */
    justifyContent?: TUiJustify;
    /** Where its children go across the direction. `'stretch'` unless said. */
    alignItems?: TUiAlign;
    /** Where it goes across its parent's direction, over the parent's `alignItems`. */
    alignSelf?: TUiAlign | 'auto';
    /** Room between its children, in game pixels. */
    gap?: number;
    /** Room between its lines when it wraps (`wrap`), or between the children of a column: over `gap`. */
    rowGap?: number;
    /** Room between the children of a row, or between the columns of a column that wraps: over `gap`. */
    columnGap?: number;
    /**
     * Whether its children go on to another line when they do not fit along its direction (a row
     * of inventory slots that goes on underneath). `false` unless said: they stay in one line.
     */
    wrap?: boolean;
    /**
     * A grid of this many columns, all as wide: its children go left to right, then on to the next
     * row, each as wide as its column unless it says a `width` (a share, `'50%'`, is of its column; one
     * narrower goes where `justifyContent` says: `'start'`, `'center'` or `'end'`). Each row is as tall
     * as the tallest in it. `columnGap` and `rowGap` (or `gap`) keep them apart. Over `direction` and
     * `wrap`; `grow` and `shrink` do nothing in it. A list of inventory slots, a page of levels.
     */
    columns?: number;
    /** Where its lines go across its direction when it wraps (or has `columns`), with the room left over. `'start'` unless said. */
    alignContent?: TUiAlignContent;
    /** Room inside its edges, in game pixels. */
    padding?: TUiPadding;
    /**
     * Keeps what it holds clear of where the device covers the screen (a phone's notch, its rounded
     * corners, its home bar): adds how far in each covers it to its padding, as `getSafeInsets`
     * gives it. For a root pinned to the screen (a HUD as big as it); `false` unless said. Nothing on
     * a screen the device covers nowhere.
     */
    safeArea?: boolean;
    /** Room around it, outside its edges, in game pixels: less than none pulls it over its neighbours. */
    margin?: TUiMargin;
    /**
     * How its parent places it: in turn with the others (`'relative'`, the default), or where its
     * `top`, `right`, `bottom` and `left` say, over the others and taking no room from them
     * (`'absolute'`: a badge on a button's corner, a window's close button).
     */
    position?: 'relative' | 'absolute';
    /** Placed absolutely: how far its top edge is from its parent's. */
    top?: TUiOffset;
    /** Placed absolutely: how far its right edge is from its parent's. With `left` it stretches between. */
    right?: TUiOffset;
    /** Placed absolutely: how far its bottom edge is from its parent's. With `top` it stretches between. */
    bottom?: TUiOffset;
    /** Placed absolutely: how far its left edge is from its parent's. */
    left?: TUiOffset;
    /**
     * Its width over its height (`1` square, `16 / 9` a screen): the size not given is worked out from
     * the one that is, or from its width when neither is. Both given, both are kept.
     */
    aspectRatio?: number;
    /**
     * How its own pictures (its sprites) take its inner room, whatever size they were drawn at:
     * `'none'` (the default) at their own size; `'fill'` stretched to it; `'contain'` grown or shrunk
     * whole, keeping their shape, as big as fits (a portrait in a frame, with room left at two
     * sides); `'cover'` grown or shrunk to fill it, keeping their shape, with what is left over cut
     * off (a background). Where one sits in the room left, or which part of it is kept when cut, is
     * its anchor: the middle unless set. Its size counts as its own size in the layout, never the
     * fitted one.
     */
    fit?: TUiFit;
    /**
     * How `'contain'` and `'cover'` may scale a picture: by any amount (`'any'`, the default) or by
     * whole steps only (`'whole'`: twice, three times, a half, a third), so pixel art keeps every
     * pixel the same size. Under `'whole'` a picture that contains may be smaller than its room, and
     * one that covers bigger.
     */
    fitScale?: TUiFitScale;
    /** Its share of the room left over along its parent's direction. `0` unless said: it does not grow. */
    grow?: number;
    /** Its share of what is missing when its parent's children do not fit. `1` unless said. */
    shrink?: number;
    /** Its size along its parent's direction before it grows or shrinks. `'auto'` is its own size. */
    basis?: number | 'auto';
    /**
     * What happens to what does not fit inside it. `'visible'` (the default): it is drawn past its
     * edges. `'clip'`: what is outside its rectangle is not drawn nor touched. `'scroll'`: clipped too,
     * and moved inside it with the mouse wheel, or by dragging it with a finger or the mouse, or by
     * setting its `scrollX` and `scrollY`. A box that clips can be smaller than what is in it, and is
     * given its size by its parent (a `height`, a `grow`, a `maxHeight`).
     */
    overflow?: TUiOverflow;
    /**
     * A box that scrolls starts at its end and stays there while what is in it grows (a chat, a log of
     * messages), as long as it is left at the end: scrolled away it stays where it was put, and back at
     * the end it follows again.
     */
    followEnd?: boolean;
    /**
     * Which way a box that scrolls scrolls: `'y'` down only (a list), `'x'` across only (a row of
     * cards; the wheel scrolls it across too), `'both'` (the default).
     */
    scrollAxis?: TUiScrollAxis;
    /**
     * Its scroll bar, drawn over its edge (down the right, across the bottom) and dragged to scroll:
     * shown only while there is something to scroll (`'auto'`, the default), always (`'always'`), or
     * never (`'none'`, for a game that draws its own from `scrollY` and `contentHeight`).
     */
    scrollbar?: TUiScrollbar;
    /** How thick the scroll bar is, in game pixels. Default `2`. */
    scrollbarSize?: number;
    /** The colour of the part of the bar that is dragged. Default white, half seen through. */
    scrollbarColor?: TColorOption;
    /** The colour of the bar's track, behind it. Default none: no track is drawn. */
    scrollbarTrack?: TColorOption;
    /**
     * Where its scroll bar goes: over what it holds, at its edge (`'over'`, the default); in room of
     * its own, taken from what it holds while the bar is shown (`'auto'`); or in room kept for it
     * always, shown or not, so what it holds does not move when the bar comes (`'keep'`).
     */
    scrollbarSpace?: TUiScrollbarSpace;
    /**
     * Whether what it holds goes on sliding when a drag lets it go moving, slowing down until it stops,
     * as a phone's list does. Default `true`. A wheel and its bar do not slide.
     */
    scrollInertia?: boolean;
    /**
     * How much of its speed a slide keeps after a second, from `0` (stops at once) to `1` (never slows
     * down). Default `0.135`.
     */
    scrollDeceleration?: number;
    /**
     * Whether it can be dragged a little past its ends, holding back more the farther it goes, and
     * springs back when let go, as a phone's list does. Default `false`: it stops at its ends.
     */
    scrollBounce?: boolean;
    /** How far a turn of the wheel scrolls it, as a share of how far it scrolls a page. Default `1`. */
    scrollWheelSpeed?: number;
    /**
     * What a drag that starts on a picture that can be dragged, inside it, does: drags the picture
     * whichever way it goes (`'picture'`, the default: an inventory in order, cards to sort), or
     * scrolls it when it goes along the way it scrolls and drags the picture only when it goes across
     * (`'across'`: a list of cards to drag out of it). `'across'` needs it to scroll one way only.
     */
    pictureDrag?: TUiPictureDrag;
    /**
     * How long, in seconds, it takes to go to where a new layout puts it (a list item that moves up as
     * one above it goes, a button pushed down by one that came): drawn from where it was to its new
     * place, through how it is drawn, and never laid out again on the way. Its size changes at once.
     * Default `0`: it is at its new place the moment it is laid out.
     */
    layoutTransition?: number;
    /** How it goes there with `layoutTransition`: the name of one of the engine's easing curves. Default `'easeOutQuad'`. */
    layoutEasing?: TMotionEase;
    /**
     * How far across it is drawn from where the layout put it, in pixels, with everything in it.
     * Nothing else moves: what it is drawn as, never what it takes room as (a menu that slides in, a
     * button that dips when pressed). Default `0`.
     */
    offsetX?: number;
    /** How far down it is drawn from where the layout put it, in pixels, with everything in it. Default `0`. */
    offsetY?: number;
    /**
     * How much bigger it is drawn, with everything in it, about its `pivot`: `1` as it is laid out.
     * Nothing else moves (a button that grows when it has the focus). Default `1`.
     */
    scale?: number;
    /** How far it is drawn turned, in radians, with everything in it, about its `pivot`. Default `0`. */
    rotation?: number;
    /**
     * The point of its rectangle it grows and turns about, `0` to `1` across and down. Default its
     * middle, `{ x: 0.5, y: 0.5 }`.
     */
    pivot?: { x: number; y: number };
    /**
     * How solid it and everything in it are drawn: `1` as they are, `0` not drawn at all. It
     * multiplies what each one says, and what a box inside says too. What has a tint of its own takes
     * it (pictures, texts, nine-slices, maps, polygons, shapes); particles and meshes are drawn as they
     * are, and only hidden at `0`. Default `1`.
     */
    opacity?: number;
    /**
     * A colour that multiplies the colour of everything it and what is in it draw, of what has a tint
     * of its own (as `opacity` says). Default white.
     */
    tint?: TColorOption;
    /**
     * The style of its theme it looks as (`'primary'`), on top of the one for its kind of box
     * (`button`, `label`, `image`, `panel`). What it says itself here wins over both.
     */
    style?: string;
    /**
     * The theme it and the boxes under it look as: a theme (`createUiTheme`) or the path of a
     * `.theme` file. Without one, the game's (`useUiTheme`). A scene written down keeps a theme
     * loaded from a file by its path; one made in code is the code's, and is not written.
     */
    theme?: string | TUiTheme;
    /** The colour its rectangle is filled with, behind what it holds. Default none. */
    background?: TColorOption;
    /** A picture stretched over its rectangle as its background, by its file (a nine-slice). */
    backgroundImage?: string;
    /** How much of the background picture's edge is kept unstretched: one number, or four. Default `0`. */
    backgroundSlice?: number | readonly [number, number, number, number];
    /** How wide a border is drawn inside its edge. Default `0`, none. */
    border?: number;
    /** The colour of its border. Default white. */
    borderColor?: TColorOption;
    /** How round the corners of its background and border are. Default `0`. */
    radius?: number;
    /**
     * The colour of the texts in it and in the boxes under it that do not say theirs. It multiplies a
     * text's own tint: a white text takes it as it is. Default white.
     */
    color?: TColorOption;
    /** How tall a line of the texts in it is, and in the boxes under it that do not say theirs. */
    fontSize?: number;
    /**
     * The font of the texts in it and in the boxes under it that are in the engine's default font:
     * one of the engine's (`'nacatamalon:thin'`) or one the game loaded, by its key. Over its theme's.
     */
    font?: string;
    /** The colour of the filled part, in a progress bar or a slider. Default white. */
    fill?: TColorOption;
    /** The colour of a slider's knob. Default white. */
    knob?: TColorOption;
    /** How wide a slider's knob is. Default as wide as the slider is tall. */
    knobSize?: number;
};

/**
 * How far in from each edge of the screen the device covers it, in game pixels: what
 * `getSafeInsets` gives.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiInsets = { top: number; right: number; bottom: number; left: number };

/**
 * How a box's own pictures take its inner room: at their own size (`'none'`), stretched to it
 * (`'fill'`), as big as fits keeping their shape (`'contain'`), or filling it keeping their shape,
 * cut where they are left over (`'cover'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFit = 'none' | 'fill' | 'contain' | 'cover';

/**
 * How a picture that contains or covers may scale: by any amount (`'any'`) or by whole steps only
 * (`'whole'`), for pixel art.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFitScale = 'any' | 'whole';

/**
 * Where the scroll bar of a box that scrolls goes: over what it holds (`'over'`), in room taken from
 * what it holds while it is shown (`'auto'`), or in room kept for it always (`'keep'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiScrollbarSpace = 'over' | 'auto' | 'keep';

/**
 * What a drag that starts on a picture that can be dragged inside a box that scrolls does: drags the
 * picture (`'picture'`), or scrolls the box along its way and drags the picture across (`'across'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiPictureDrag = 'picture' | 'across';

/**
 * Which way a box that scrolls scrolls: across (`'x'`), down (`'y'`), or both.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiScrollAxis = 'x' | 'y' | 'both';

/**
 * When a box that scrolls shows its scroll bar: while there is something to scroll (`'auto'`),
 * always (`'always'`), or never (`'none'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiScrollbar = 'auto' | 'always' | 'none';

/**
 * What happens to what does not fit inside a box: drawn past its edges (`'visible'`), cut at them
 * (`'clip'`), or cut and moved inside it (`'scroll'`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiOverflow = 'visible' | 'clip' | 'scroll';

/**
 * Where a box's layout put it: a rectangle in game pixels.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiRect = { x: number; y: number; width: number; height: number };

/**
 * A box's part in a UI while the game runs: the `style` it was given, which can be changed at any
 * time (`ui.style.gap = 8`; the layout notices on the next frame), and what the layout made of it.
 *
 * What the layout made is read, never written: `x` and `y` are where its rectangle's top-left corner
 * is in its parent's space, before its own `transform`, and `width`, `height` and `padding` its
 * size and its room inside. All of them are `0` until it is first laid out (`laid`).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUi = {
    /** What names it in a scene document, the `id` of its `ui` component. */
    readonly id: string;
    /** What it was given. Change it to lay it out again. */
    style: TUiStyle;
    /** Whether it has been laid out yet. */
    readonly laid: boolean;
    /** Where its top-left corner is, across, in its parent's space. */
    readonly x: number;
    /** Where its top-left corner is, down, in its parent's space. */
    readonly y: number;
    /** How wide the layout made it. */
    readonly width: number;
    /** How tall the layout made it. */
    readonly height: number;
    /** Its padding, each side, as the layout read it. */
    readonly padding: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
    /**
     * How far what is in it is moved, across, by scrolling: `0` at the start. Set it to scroll there;
     * it is kept between `0` and `contentWidth - width`. Moves nothing unless its `overflow` is
     * `'scroll'`.
     */
    scrollX: number;
    /** How far what is in it is moved, down, by scrolling: `0` at the top. Set it to scroll there. */
    scrollY: number;
    /** How wide what is in it is, its padding included: more than its `width` when it does not fit. */
    readonly contentWidth: number;
    /** How tall what is in it is, its padding included: more than its `height` when it does not fit. */
    readonly contentHeight: number;
};
