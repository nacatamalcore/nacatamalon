/**
 * The camera a scene looks at its 2D world through. Plain data: the renderer reads it every frame,
 * so changing a field is all it takes to move, turn or zoom the view.
 *
 * `transform.x`/`y` is the world point that lands on the **top-left corner** of the screen, in
 * pixels, not its centre: following something means subtracting half the screen. Rotation and
 * zoom pivot on that same corner.
 *
 * `zoom` magnifies: `2` shows everything twice as big, `0.5` half as big.
 *
 * `type` exists for the compiler as much as for anyone reading the data: without it, any record
 * with a `transform` and a `zoom` would fit here by shape.
 *
 * @category Camera
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCamera2d = {
    readonly type: 'camera-2d';
    id: string;
    /**
     * Where the camera is and how it is turned. No scale: a camera does not stretch, and a field
     * nothing reads is a field someone will set and wonder why nothing happened.
     */
    transform: { x: number; y: number; rotation: number };
    /**
     * Magnification. `1` is none, `2` twice as big.
     */
    zoom: number;
    /**
     * Where a screen of another shape than the game's own shows the world it has over or under it,
     * from `0` to `1`: the share of it that goes to the left (and above). `0`, the default, all of it
     * on the right and below, as `transform` counts from the top-left corner. `0.5` shares it out on
     * both sides, so what was laid out in the middle of the game's own screen stays in the middle of
     * every one: with `keep: 'height'`, a wider phone sees as much more to the left as to the right.
     *
     * `transform` then says where the game's own screen is, not the one drawn: the corner of the
     * `width × height` given to `createGame`, wherever that falls on a screen of another width. The
     * screen drawn starts `spare` of the difference before it. At `0.5`, following something with
     * `transform.x = hero.x - width / 2 / zoom` (the game's own width) keeps it in the middle of every
     * screen.
     * Only for a scene's own camera on the game's screen: a camera in a picture draws into the
     * picture, whose size is its own.
     *
     * @example
     * ```ts
     * // A level laid out for 1280 × 720, shown on phones from 4:3 to 20:9 with the extra world shared
     * // out on both sides.
     * createGame('#app', { width: 1280, height: 720, keep: 'height', minWidth: 960, maxWidth: 1600 });
     * const camera = useCamera2d({ spare: 0.5 });
     * ```
     */
    spare?: number;
    /**
     * For finding out what a camera leaves out: another camera, which then decides what this one
     * draws. A sprite, a text or a panel wholly outside what **that** one sees is skipped here, so a
     * camera looking from further out shows the world as the other leaves it. That one is measured
     * over the game's screen, which is where a scene's camera draws. `null` or absent, the usual:
     * this camera's own.
     *
     * @example
     * ```ts
     * const eye = useCamera2d();
     * // In a view that sees the world around it (`createSpriteTexture({ sees: 'world' })`), zoomed out:
     * const above = useCamera2d({ zoom: 0.25 });
     * above.cullingCamera = eye;
     * ```
     */
    cullingCamera?: TCamera2d | null;
};

/**
 * What a camera can start with. Everything is optional.
 *
 * @category Camera
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TCamera2dOptions = {
    /**
     * Where it is, as it is read afterwards (`camera.transform`): `x` and `y` are the world point on
     * the top-left corner of the screen, in pixels, and `rotation` turns it, in radians. All `0` by
     * default.
     */
    transform?: Partial<{ x: number; y: number; rotation: number }>;
    /**
     * Magnification. Default `1`.
     */
    zoom?: number;
    /**
     * Where a screen of another shape shows its extra world (`TCamera2d.spare`): `0.5` on both
     * sides. Default `0`, all of it on the right and below.
     */
    spare?: number;
};
