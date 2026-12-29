/**
 * The shapes whose corners are all painted solid, or not painted at all.
 *
 * Kept beside the record, like a texture's mipmaps: a corner's alpha goes to the card with its colour
 * and is not read back, and whoever draws has to know whether what is behind a shape may show through.
 */
const solid = new WeakSet<object>();

/**
 * Notes whether the corners of a shape are solid, by the colours handed to the card: one number a
 * corner, its alpha in the highest byte.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const noteCorners = (geometry: object, colors: Uint32Array): void => {
    for (let i = 0; i < colors.length; i++) {
        if (colors[i]! >>> 24 !== 255) {
            solid.delete(geometry);
            return;
        }
    }
    solid.add(geometry);
};

/**
 * Whether every corner of a shape is known to be solid. One nobody noted is not.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const hasSolidCorners = (geometry: object): boolean => solid.has(geometry);
