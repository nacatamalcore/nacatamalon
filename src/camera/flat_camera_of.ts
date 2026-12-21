import { rootOf } from '../box/root_of';
import { viewOf } from '../box/view_of';
import { cameraAsDrawn } from './camera_as_drawn';
import type { TBox } from '../box';
import type { TPixelSnap } from '../game/types/t_game_options';
import type { TCamera2d } from './types/t_camera_2d';

/**
 * The 2D camera a box is seen through, as it is drawn: its scene's, or, inside a picture
 * (`createSpriteTexture`), the picture's own. `null` where there is none and it is drawn in pixels.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const flatCameraOf = (box: TBox, snap: TPixelSnap): TCamera2d | null => {
    const view = viewOf(box);
    if (view.spriteTexture === null) {
        return cameraAsDrawn(view.camera2d, snap);
    }
    return cameraAsDrawn(view.camera2d ?? (view.spriteTexture.sees === 'world' ? rootOf(view).camera2d : null), snap, null);
};
