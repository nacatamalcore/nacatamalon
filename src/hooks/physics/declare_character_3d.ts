import { getActiveBox } from '../../store';
import { isShowingOnly } from './is_showing_only';
import { placement3dOf } from '../../box';
import { getPhysicsProviders } from '../../physics';
import type { TCharacter3d } from '../../physics';
import { outsideSceneBody } from '../../utils/outside_scene_body';

/**
 * Says that the object being built is a walking character, and hands it to what simulates: the way
 * a scene's `character-body-3d` comes in, and the way `useCharacterBody3d` writes down one made in
 * code, so both are written back the same.
 *
 * The record is kept on the object first (`box.character`), simulated or not: a tool that opens the
 * scene to edit it shows the capsule from there, with nothing simulating.
 *
 * @param record - The character, complete.
 * @returns The same record.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const declareCharacter3d = (record: TCharacter3d): TCharacter3d => {
    const box = getActiveBox();
    if (box === null) {
        throw outsideSceneBody('character-body-3d');
    }
    box.character = record;

    if (placement3dOf(box) === null) {
        console.warn(`[NacatamalOn] character-body-3d: '${box.name}' is not anywhere in space, so its character was written down and not simulated. Place it with useTransform, or give it a shape to draw.`);
        return record;
    }
    // Shown, not played: written down and not simulated.
    if (isShowingOnly()) {
        return record;
    }
    // Nothing installed is said by nobody, unlike a body: a character is walked by a behaviour, which
    // runs the same with nothing simulating it, and a game that never moves one needs no warning.
    for (const provider of getPhysicsProviders()) {
        provider.createCharacter3d?.(box, record);
    }
    return record;
};
