import { gameOfBox } from './box_game';
import type { TBox } from './types/t_box';
import { firstTimeIn } from '../utils/first_time_in';

/**
 * The boxes `useSpawn` named after their component's function because it was given no name, and
 * have not been named since. Weak, so a box gone is forgotten with it.
 */
const namedByFunction = new WeakSet<TBox>();

/**
 * Remembers that `box` is called after its component's function, a name a published build does not
 * keep, until something names it: marked before its body runs, so a body that names itself
 * (`useSelf().name = 'Crate'`, even the same word as its function) is a name of its own, which a
 * build keeps.
 */
export const markNamedByFunction = (box: TBox): void => {
    namedByFunction.add(box);
};

/**
 * Where a box made by `newBox` keeps its name, out of sight: `name` reads and writes it.
 *
 * @internal
 */
export const NAME_SLOT: unique symbol = Symbol('name');

/**
 * The slot itself, laid on every box the same way: not enumerable, so it travels with no copy.
 *
 * @internal
 */
export const NAME_SLOT_FIELD: PropertyDescriptor = { value: '', writable: true, enumerable: false, configurable: true };

/**
 * A box's `name`, the same field for every box `newBox` makes: plain to read, and a box written a
 * name, even its function's own word, is named by its game from then on (`markNamedByFunction`).
 *
 * @internal
 */
export const NAME_FIELD: PropertyDescriptor = {
    configurable: true,
    enumerable: true,
    get(this: { [NAME_SLOT]: string }) {
        return this[NAME_SLOT];
    },
    set(this: TBox & { [NAME_SLOT]: string }, next: string) {
        this[NAME_SLOT] = next;
        namedByFunction.delete(this);
    },
};

/**
 * Told by everything that finds a box by name, each time it does: warns, once a name, when the box
 * found has its function's name.
 *
 * The one moment the mistake can be seen. A published build shortens function names, so there the
 * lookup simply finds nothing, and nothing can say why; while developing it still works, and this
 * is the only sign that it will not. It needs no telling apart of the two: once shortened, the name
 * looked for no longer matches, and this never fires.
 */
export const noteFoundByName = (box: TBox, name: string): void => {
    // Once per name and game, so a lookup made every frame says it once.
    if (!namedByFunction.has(box) || !firstTimeIn(gameOfBox(box), `found by function name: ${name}`)) {
        return;
    }
    console.warn(
        `[NacatamalOn] '${name}': it was found by its component's function name, which a published build ` +
        `shortens, so it would not be found there. Give it the name: useSpawn(${name}, '${name}').`,
    );
};
