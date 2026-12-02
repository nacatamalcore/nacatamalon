/**
 * What a backend needs to look at a 3D world: where the camera is and how it flattens what it sees.
 *
 * Owned by the renderer, like every other draw type. The game's camera record fits by shape, so the
 * same object is passed and nothing is copied.
 *
 * @category Render
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TDrawCamera3d = {
    readonly projection: 'perspective' | 'orthographic';
    /**
     * Where it is and how it is turned. Scale is ignored: a camera does not stretch.
     */
    readonly transform: {
        x: number; y: number; z: number;
        rotation: number; rotationX: number; rotationY: number;
        scaleX: number; scaleY: number; scaleZ: number;
    };
    /**
     * In degrees, perspective only.
     */
    readonly fov: number;
    readonly near: number;
    readonly far: number;
    /**
     * Orthographic only, where one unit is one pixel.
     */
    readonly zoom: number;
    /**
     * The 2D camera the models are seen through instead, as sprites are, `y` going down: set by the
     * frame for a camera that follows the 2D one (`TCamera3d.follow2d`). Its `x`, `y`, turn and zoom
     * replace this camera's; `z` and `far` are still this camera's. `null` or absent: a 3D camera of
     * its own.
     */
    readonly flat?: { readonly x: number; readonly y: number; readonly rotation: number; readonly zoom: number } | null;
    /**
     * The plane the world is seen reflected in (`TCamera3d.mirror`), or `null` or absent for none.
     */
    readonly mirror?: { readonly x: number; readonly y: number; readonly z: number; readonly d: number } | null;
    /**
     * Orthographic only: where a screen of another shape shows its extra world (`TCamera3d.spare`).
     */
    readonly spare?: number;
    /**
     * What fitting a scene's camera to a screen of another shape counts from, noted by the frame
     * (`noteSpares`) and carried by the camera, so every pass, the pointer's rays and `worldToScreen`
     * count it alike: the game's own size, and whether it keeps its width. Absent or `null` (a camera
     * in a picture), the camera as it is.
     *
     * - An orthographic view is moved back by its `spare` share of the size it draws into over the
     *   game's own.
     * - A perspective view of a game that keeps its width keeps how wide it sees, the `fov` it has on
     *   the game's own screen, so a taller screen sees more above and below; otherwise the height's
     *   `fov` is kept.
     */
    readonly fit?: { readonly width: number; readonly height: number; readonly keepsWidth: boolean } | null;
};
