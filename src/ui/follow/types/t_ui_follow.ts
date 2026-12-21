import type { TBox } from '../../../box/types/t_box';

/**
 * Which point of what it follows a UI goes to: its highest one (`'top'`), the middle of it
 * (`'center'`), or where its box is (`'origin'`: the feet of most characters).
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFollowAt = 'top' | 'center' | 'origin';

/**
 * How a UI that follows something gets smaller with distance: as big as it is made at `from` units
 * from the camera, half as big at twice that.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFollowScale = {
    /** How far from the camera it is as big as it is made, in world units. */
    from: number;
    /** The smallest it gets, `1` as it is made. Default `0.5`. */
    min?: number;
    /** The biggest it gets, `1` as it is made. Default `1`: up close it does not grow. */
    max?: number;
};

/**
 * What a UI follows and how (`useUiFollow`, the `follow` component of a scene document). Every field
 * is optional: left out, it follows the box it is in, over its top.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFollowOptions = {
    /** The box it follows, or its id or name. Left out, the box it is in. */
    target?: TBox | string;
    /** A fixed point of the world it stays at, instead of a box. */
    point?: { x: number; y: number; z?: number };
    /**
     * Which point of what it follows. `'top'` and `'center'` measure what it draws at rest, so a UI
     * over a character does not shake with its animation. Default `'top'`.
     */
    at?: TUiFollowAt;
    /** How far above that point, in world units. Default `0`. */
    above?: number;
    /**
     * The point of the UI's own rectangle put there, `0` to `1` across and down. Default
     * `{ x: 0.5, y: 1 }`, the middle of its bottom edge, so it sits on the point.
     */
    anchor?: { x: number; y: number };
    /**
     * Gets smaller with distance. Left out, it is the same size in pixels however far. Only under a
     * camera with perspective.
     */
    scaleWithDistance?: TUiFollowScale;
    /**
     * What it does when what it follows is off the screen: goes with it (`'leave'`, the default), or
     * stays at the edge, on the side it is (`'stay'`: a quest marker), also when it is behind the
     * camera.
     */
    edge?: 'leave' | 'stay';
    /**
     * With `edge: 'stay'`, how far in from the edges of the screen it stays, in pixels, besides what
     * a phone's notch covers. Default `8`.
     */
    edgeMargin?: number;
    /**
     * A box inside it, or its id or name, shown only while what it follows is off the screen and
     * turned to point at it. Drawn pointing right; `rotation` in its style turns another drawing
     * to it. Needs `edge: 'stay'`.
     */
    arrow?: TBox | string;
    /** Not shown farther than this, in world units. Left out, shown however far. */
    maxDistance?: number;
    /** With `maxDistance`, how far it starts to fade, in world units. Default four fifths of it. */
    fadeFrom?: number;
    /**
     * Where `maxDistance` is measured from: a box, or its id or name (the player, for a sign that
     * says which key opens a door). Left out, the camera.
     */
    distanceFrom?: TBox | string;
    /**
     * Not shown while a model is between the camera and what it follows. Looked at a few at a time,
     * so it can take some frames. Default `false`. Only in 3D.
     */
    hideBehindWalls?: boolean;
    /** With `hideBehindWalls`, the tag of the boxes that hide it. Left out, any model does. */
    wallTag?: string;
};

/**
 * A UI that follows something in the world. See `useUiFollow`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TUiFollowHandle = {
    /** The box of the UI. */
    readonly box: TBox;
    /** What it follows and how: change any field at any time (`options.target = boss`). */
    readonly options: TUiFollowOptions;
    /** Whether it is shown now: not when it is too far, off the screen, behind the camera or
     * behind a wall. */
    readonly shown: boolean;
    /** Whether what it follows is off the screen now. */
    readonly offScreen: boolean;
    /** How far it is, in world units, from the camera or from `distanceFrom`. */
    readonly distance: number;
    /** Stops following: the box is again where its own placement says. */
    stop(): void;
};
