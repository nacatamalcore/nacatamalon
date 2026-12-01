import { getActiveBox as getActiveGameObject, getActiveGame } from '../../store';
import { firstTimeIn } from '../../utils/first_time_in';
import { getPhysicsWorld3d } from './provider';
import { characterOfObject3d } from './physics_world';
import { declareCharacter3d } from '../../hooks/physics/declare_character_3d';
import { createCharacter3d } from '../new_physics_body';
import type { TCharacterBody3d, TCharacterOptions3d } from './character_body';
import { outsideSceneBody } from '../../utils/outside_scene_body';

/** The objects whose character was made by a call here rather than said by their scene, for what a second call is told. */
const saidInCode = new WeakSet<object>();

/**
 * A character that is not simulated: what a scene opened in a tool gets, where nothing is.
 */
const inert = (): TCharacterBody3d => ({
    velocity: { x: 0, y: 0, z: 0 },
    isOnGround: false,
    setPosition: () => {},
    destroy: () => {},
});

/**
 * Makes this object a **walking character**: a capsule moved by asking the world what is in the
 * way, and the thing that makes a room walkable.
 *
 * A crate is a shape with a weight, moved by the solver. A character is a decision taken sixty
 * times a second about where a body is allowed to be: it climbs a step without jumping, walks up a
 * ramp and not up a wall, and stops dead against a crate instead of tipping over it. Steering one
 * with forces gives you something that slides on slopes and falls over on its face.
 *
 * **Its capsule is said in the scene**, where it is seen and changed like any collider: a
 * `character-body-3d` on the object (in an editor, the inspector's Character 3D), and the behaviour
 * that walks it calls this with nothing, and gets that one. Said in two places, a prefab's
 * behaviour setting and a copy's, the two disagree and nothing shows which one counts; said once, it
 * cannot. On an object that has one, what is passed here is not used (and it says so once).
 *
 * A scene written in code passes the capsule instead, and that writes the same character on the
 * object, so the scene saved or opened in an editor has it too.
 *
 * Set `velocity` and it walks. Falling is applied for you, and `isOnGround` is the answer to
 * whether it may jump.
 *
 * With no world to walk in, as in a tool opening the scene to edit it, it is a character that never
 * moves, so the game's code runs the same and nothing happens. When physics is installed and the
 * scene forgot its world, it says so once.
 *
 * ```ts
 * // The capsule is the object's Character 3D, in the scene: the behaviour only walks it.
 * registerScript('walker', (self) => {
 *     const player = useCharacterBody3d();
 *     const keys = useKeyboard();
 *     useUpdate(() => {
 *         player.velocity.x = keys.isDown('d') ? 4 : keys.isDown('a') ? -4 : 0;
 *         if (keys.isDown('Space') && player.isOnGround) player.velocity.y = 5;
 *     });
 * });
 *
 * // A scene written in code says it here instead.
 * const Player = () => {
 *     useTransform({ x: 0, y: 1, z: 0 });
 *     createMesh({ geometry: useSphereGeometry({ radius: 0.35 }), tint: BLUE });
 *     const player = useCharacterBody3d({ radius: 0.35, height: 1.8 });
 * };
 * ```
 *
 * @param options - Its capsule and how it walks, for an object the scene does not say is one. Left
 *   out, the object's own `character-body-3d`.
 * @returns The character, to steer.
 *
 * @category Physics
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useCharacterBody3d = (options?: TCharacterOptions3d): TCharacterBody3d => {
    const box = getActiveGameObject();
    if (box === null) {
        throw outsideSceneBody('useCharacterBody3d');
    }

    // The scene's own (or the one a first call in code made): where its world put it.
    if (box.character !== null) {
        if (options !== undefined && firstTimeIn(getActiveGame(), `useCharacterBody3d: said twice: ${box.name}`)) {
            console.warn(saidInCode.has(box)
                ? `[NacatamalOn] useCharacterBody3d: '${box.name}' is a character already, made by an earlier call, so the capsule passed here is not used. Call useCharacterBody3d() with nothing to reach it.`
                : `[NacatamalOn] useCharacterBody3d: '${box.name}' is a character in its scene (character-body-3d), so the capsule passed here is not used. Change it there, or call useCharacterBody3d() with nothing.`);
        }
        return characterOfObject3d.get(box) ?? inert();
    }
    if (options === undefined) {
        if (firstTimeIn(getActiveGame(), `useCharacterBody3d: no capsule: ${box.name}`)) {
            console.warn(`[NacatamalOn] useCharacterBody3d: '${box.name}' is not a character in its scene and no capsule was passed, so it never moves. Give it a Character 3D (character-body-3d), or pass { radius, height }.`);
        }
        return inert();
    }

    // Said in code: written on the object as the scene would, so it is saved and seen the same, and
    // made by the same way in.
    saidInCode.add(box);
    const { radius, height, ...rest } = options;
    declareCharacter3d(createCharacter3d({
        name: box.name,
        collider: { shape: 'capsule', radius, height },
        ...(rest.offset !== undefined ? { offset: rest.offset } : {}),
        ...(rest.slopeLimit !== undefined ? { slopeLimit: rest.slopeLimit } : {}),
        ...(rest.gravity !== undefined ? { gravity: rest.gravity } : {}),
        ...(rest.layer !== undefined ? { layer: rest.layer } : {}),
        ...(rest.collidesWith !== undefined ? { collidesWith: rest.collidesWith } : {}),
    }));
    if (getPhysicsWorld3d() === null) {
        // Nothing installed is a tool showing the scene, and is said by nobody. Installed and still no
        // world is a scene that forgot to declare one, which the provider has said.
        return inert();
    }
    return characterOfObject3d.get(box) ?? inert();
};
