import type { TBox } from '../box/types/t_box';
import type { TDrawable } from '../gameobjects/types';
import { uiBackdropOf } from './theme/style_ui';
import { uiControlPartsOf } from './controls/controls';

/** Written over box by box: the walk reads it to the end before it asks for the next. */
const scratch: TDrawable[] = [];

/**
 * What the engine draws for a box with a UI behind what it holds, in order: its background (its
 * look's), then a control's parts (a bar's fill, a slider's knob). Kept off its drawables: never
 * written down with its scene, never picked. Good until the next call.
 *
 * @param seen Whether its rectangle is in sight: out of it, its background is left out.
 *
 * @internal
 */
export const uiUnderlaysOf = (box: TBox, seen = true): readonly TDrawable[] => {
    scratch.length = 0;
    const backdrop = uiBackdropOf(box, seen);
    if (backdrop !== null) scratch.push(backdrop);
    for (const part of uiControlPartsOf(box)) scratch.push(part);
    return scratch;
};
