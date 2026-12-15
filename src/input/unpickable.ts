/**
 * Pictures the engine draws for itself over a game's (a button's focus frame): seen, never touched.
 * The pointer goes through them to what is under them.
 */
const unpickable = new WeakSet<object>();

/**
 * Makes the pointer go through `picture`: nothing finds it under the pointer.
 *
 * @internal
 */
export const markUnpickable = (picture: object): void => {
    unpickable.add(picture);
};

/**
 * Whether the pointer goes through `picture`.
 *
 * @internal
 */
export const isUnpickable = (picture: object): boolean => unpickable.has(picture);
