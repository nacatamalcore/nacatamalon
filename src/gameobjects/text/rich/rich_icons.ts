import { atlasFrame } from '../../../atlas/atlas_frame';
import { describeBinding } from '../../../input/actions/describe_binding';
import type { TActionBinding } from '../../../input/actions/types/t_action';
import type { TLoadedAtlas } from '../../../loaders';

/**
 * A drawing among the letters of a text: a frame of a sheet.
 *
 * @internal
 */
export type TRichIcon = {
    /** Its sheet, or `null` while that is still loading: its room is kept and nothing is drawn. */
    sheet: TLoadedAtlas | null;
    uvOffset: { x: number; y: number };
    uvScale: { x: number; y: number };
    /** How wide it is for its height. */
    aspect: number;
};

/**
 * A drawing whose sheet has not arrived: a square of room.
 *
 * @internal
 */
export const PENDING_ICON: TRichIcon = { sheet: null, uvOffset: { x: 0, y: 0 }, uvScale: { x: 1, y: 1 }, aspect: 1 };

/**
 * The frame a sheet calls `name`: a frame of that name, or the first of a run called that.
 *
 * @internal
 */
export const frameNamed = (sheet: TLoadedAtlas, name: string): number | undefined => {
    const own = sheet.names !== undefined && Object.hasOwn(sheet.names, name) ? sheet.names[name] : undefined;
    return own ?? (Object.hasOwn(sheet.sequences, name) ? sheet.sequences[name]!.frames?.[0] : undefined);
};

/**
 * The drawing called `name` in the first of `sheets` that has it. One with its sheet still to come
 * while a sheet is loading and may have it; `undefined` when none does.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const iconNamed = (sheets: readonly TLoadedAtlas[], name: string): TRichIcon | undefined => {
    for (const sheet of sheets) {
        if (sheet.status === 'loading') return PENDING_ICON;
        if (sheet.status !== 'ready') continue;
        const frame = frameNamed(sheet, name);
        if (frame === undefined || frame < 0 || frame >= sheet.frames) continue;
        const { uvOffset, uvScale } = atlasFrame(sheet, frame);
        const width = uvScale.x * sheet.texture.width;
        const height = uvScale.y * sheet.texture.height;
        return { sheet, uvOffset, uvScale, aspect: height > 0 ? width / height : 1 };
    }
    return undefined;
};

/**
 * What the drawing of a control is called in a sheet of icons: `key-space`, `key-a`,
 * `key-arrow-left`, `mouse-left`, `pad-a`, `pad-lb`, `pad-ls-left`. Keys, pad and mouse apart, so the
 * key A and the pad's A are two drawings. `undefined` for a touch, which has none.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const iconNameOf = (binding: TActionBinding): string | undefined => {
    const slug = (words: string): string => words.toLowerCase().replaceAll(' ', '-');
    switch (binding.type) {
        case 'key': return `key-${slug(describeBinding(binding))}`;
        case 'mouse': return slug(describeBinding(binding));
        case 'button': return `pad-${binding.button}`;
        case 'axis': {
            const stick = binding.axis.startsWith('left') ? 'ls' : 'rs';
            const way = binding.axis.endsWith('X') ? (binding.dir > 0 ? 'right' : 'left') : (binding.dir > 0 ? 'down' : 'up');
            return `pad-${stick}-${way}`;
        }
        default: return undefined;
    }
};
