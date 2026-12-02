import { createRecord } from '../gameobjects/create_record';
import type { TCamera3d, TCamera3dOptions } from './types/t_camera_3d';

/**
 * Builds a 3D camera record from what was asked for, filling in the rest.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const createCamera3d = (options: TCamera3dOptions = {}): TCamera3d => createRecord('camera-3d', {
    projection: options.projection ?? 'orthographic',
    transform: {
        x: options.transform?.x ?? 0,
        y: options.transform?.y ?? 0,
        z: options.transform?.z ?? 0,
        rotation: options.transform?.rotation ?? 0,
        rotationX: options.transform?.rotationX ?? 0,
        rotationY: options.transform?.rotationY ?? 0,
        // A camera does not stretch, and these are here so it is the same shape as everything else.
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
    },
    fov: options.fov ?? 60,
    near: options.near ?? 0.1,
    far: options.far ?? 1000,
    zoom: options.zoom ?? 1,
    ...(options.follow2d === true ? { follow2d: true } : {}),
    ...(typeof options.spare === 'number' && options.spare > 0 ? { spare: options.spare } : {}),
});
