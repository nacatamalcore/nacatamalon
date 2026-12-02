import { nanoId } from '../utils';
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
export const newBox = (name: string): TBox => ({
    id: nanoId(),
    name,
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
});
