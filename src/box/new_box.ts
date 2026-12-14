import { nanoId } from '../utils';
import { NAME_FIELD, NAME_SLOT, NAME_SLOT_FIELD } from './named_by_function';
import type { TBox } from './types/t_box';

/**
 * An empty box, ready to be filled: a fresh id, no parent, no children, nothing registered.
 *
 * Attaching it to a parent is the caller's job, so a box can never claim a parent that does
 * not list it among its children.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const newBox = (name: string): TBox => {
    // Every field in the one literal, so the browser holds the box as a plain record of fixed shape,
    // the same for every box. Its name is kept out of sight and read through `name`, a field that
    // notices being written (see `NAME_FIELD`): both laid on last, the same for every box. Turning a
    // plain field into such a one after it was made, as naming a box by its component's function
    // used to, or adding the fields one by one, makes the browser hold it as a dictionary instead,
    // and every walk of the tree, each frame, then reads all its fields slowly.
    const box = {
        id: nanoId(),
        tags: [],
        parent: null,
        children: [],
        updateCallbacks: [],
        lateCallbacks: [],
        moveCallbacks: [],
        cleanups: [],
        drawables: [],
        data: [],
        sounds: [],
        motions: [],
        stores: [],
        physics: null,
        collisionShape: null,
        character: null,
        physicsWorld: null,
        hitboxes: [],
        collisionCallbacks: [],
        scripts: [],
        scriptApis: new Map(),
        api: undefined,
        paused: false,
        held: false,
        time: 0,
        walked: 0,
        loads: [],
        destroyed: false,
        spawned: false,
        camera2d: null,
        camera3d: null,
        fog: null,
        renderStyle: null,
        transform: null,
        lights: [],
        particleCollider: null,
        audioListener: null,
        spriteTexture: null,
        screenSpace: false,
        anchorTo: null,
        overlay: false,
        unlit2d: false,
        worldOffScreen: false,
        mask: null,
        filter: null,
        parallax: null,
        visible: true,
        ui: null,
    } as unknown as TBox & { [NAME_SLOT]: string };
    // Out of sight: not copied by a spread, so a copy laid back onto a box (`Object.assign`, which
    // copies symbols after names) cannot write the old name over a new one.
    Object.defineProperty(box, NAME_SLOT, NAME_SLOT_FIELD);
    box[NAME_SLOT] = name;
    Object.defineProperty(box, 'name', NAME_FIELD);
    return box;
};
