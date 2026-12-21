import type { TColorOption } from '../../../color';
import type { TSpriteTextureSees, TViewFilter } from './t_sprite_texture';

/**
 * What `createSpriteTexture` is asked for.
 *
 * @category Sprites
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TSpriteTextureOptions = {
    /**
     * In pixels, rounded down and at least 1.
     */
    width: number;
    /**
     * In pixels, rounded down and at least 1.
     */
    height: number;
    /**
     * `'inside'`, the default: only what the component draws, a world of its own. `'3d'`: the
     * models and particles in depth of the world around it as well, seen from the component's own
     * 3D camera (or the scene's, if it asks for none) and lit by the scene's lamps, with whatever
     * the component draws on top. That is a security camera: the flat part of the scene, its sprites
     * and its texts, is not in the room and is not seen.
     *
     * `'world'`: a view of the whole world of its scene, drawn again through the component's own
     * cameras (or the scene's, where it asks for none) and not run a second time: a minimap, a
     * mirror, half of a split screen. Its 2D camera sees the sprites, maps, texts and particles,
     * each placed for it, parallax included; its 3D camera sees the models, and one that follows the
     * 2D (`follow2d`) follows the view's. What is pinned to the screen (`useScreenSpace`) is the
     * screen's and is never in a view, and neither is anything showing the view itself. What the
     * component draws goes on top, and is seen only there: a minimap's marker. It is in the world the
     * view looks at, through the same cameras, lit by the scene's lamps and in its fog, unless the
     * view brings lamps or fog of its own. A `useAmbientLight` of its own is not a lamp: it keeps the
     * scene's and sets how dark the shade is in all the view shows, the world too, like its fog (a
     * minimap of a dark dungeon at `intensity: 1` reads in full). In a picture that sees `'3d'` it
     * sets the level of the room the picture shows. A picture that sees `'inside'` is a world of its
     * own and is lit only by what is in it.
     */
    sees?: TSpriteTextureSees;
    /**
     * For a view (`'world'`): what of the world it leaves out. `hide` wins over `only`.
     *
     * @example
     * ```ts
     * createSpriteTexture({ width: 96, height: 64, sees: 'world', hide: { kinds: ['particles'], tags: ['scenery'] } }, Minimap);
     * ```
     */
    hide?: TViewFilter;
    /**
     * For a view (`'world'`): what alone of the world it takes in.
     */
    only?: TViewFilter;
    /**
     * What is behind everything drawn into it. Opaque black when left out. A transparent one lets
     * whatever shows the picture be seen through the parts nothing covers.
     */
    background?: TColorOption;
    /**
     * The name the picture is kept under, so a model can ask for it by name the way it asks for a
     * loaded image. A new one of its own when left out.
     *
     * Worth giving in a scene that restarts: the same name and size gets the same picture back
     * instead of a new one each time.
     */
    key?: string;
    /**
     * Whether what the component draws can be pressed on the models that show the picture: a cash
     * machine, a computer, the panel of a door. `false` when left out, and then it costs nothing.
     *
     * Inside, everything goes as on the screen: buttons, sliders and lists that scroll, `useClick`
     * and `usePointer`, with every point in the picture's pixels. On any shape, a curved one too, by
     * the picture coordinates its corners have. What is in front covers it: the game's own UI first,
     * then the nearest model. A drag that leaves the model goes on until it is let go. With the mouse
     * captured (`usePointer().lock`) it is aimed from the middle of the screen.
     *
     * Without it nothing in the picture is pressed, and a `usePointer` in it hears the whole screen, in
     * the screen's pixels.
     *
     * Not for a view of the world (`sees: 'world'`): turn a click on one into its world with
     * `viewToWorld`.
     *
     * @example
     * ```ts
     * const screen = createSpriteTexture({ width: 160, height: 120, pointer: true }, () => {
     *     useUi({ width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center' });
     *     useSpawn(() => {
     *         useUi({ padding: 8 });
     *         createText({ text: 'OPEN' });
     *         useButton().onPress(() => console.log('opened'));
     *     })();
     * });
     * createMesh({ geometry: usePlaneGeometry({ width: 1.6, depth: 1.2 }), texture: screen });
     * ```
     */
    pointer?: boolean;
    /**
     * With `pointer`: a tag whose models let the pointer through to this picture, the glass over a
     * screen. On the model's object or any above it.
     */
    pointerThrough?: string;
    /**
     * With `pointer`: how far from the camera it can still be pressed, in the world's units. Any
     * distance when left out, and always through a camera with no perspective.
     */
    pointerDistance?: number;
    /**
     * How many times a second it is drawn, up to once a frame: 10 is enough for a screen that shows
     * the time, and costs a sixth. Between times it keeps what it last drew, so what changes in it (a
     * button under the pointer) shows on its next turn. A button that moves is pressed where it is, not
     * where it was last drawn. Every frame when left out.
     */
    fps?: number;
};
