import type { TBox } from '../box/types/t_box';
import { viewOf } from '../box/view_of';
import { uiFollowNoticesOf } from './follow/ui_follow';
import { uiOwnBoundsOf } from './layout_ui';
import { uiColumnsOf } from './solve_ui';

const round = (n: number): number => Math.round(n * 100) / 100;

/** Whether a box, or one above it, is pinned to the screen. */
const pinned = (box: TBox): boolean => {
    for (let at: TBox | null = box; at !== null; at = at.spriteTexture !== null ? null : at.parent) {
        if (at.screenSpace) return true;
    }
    return false;
};

/**
 * What is likely not as its author meant in a box's part in a UI, as laid out now: what it holds
 * spilling past its edges, a size of nothing, a field that does nothing where it is. Each a sentence
 * that says what happens and what would change it, for an editor to show by the box and an agent to
 * read. None for a box with no `ui`, or one not laid out yet.
 *
 * Only what is certain: what a layout is meant to do (a list that scrolls holding more than it
 * shows, a badge reaching past its card by a margin below none) is not noticed.
 *
 * @internal
 */
export const uiNoticesOf = (box: TBox): string[] => {
    const ui = box.ui;
    const notices: string[] = uiFollowNoticesOf(box);
    if (ui === null || ui === undefined || !ui.laid) return notices;
    const style = ui.style;
    const parentUi = box.spriteTexture !== null ? null : box.parent?.ui ?? null;
    const root = parentUi === null;

    // What it holds reaching past its edges while it neither clips nor scrolls.
    const overflow = style.overflow ?? 'visible';
    if (overflow === 'visible') {
        // Its boxes, and its own texts and pictures where they are drawn (past any edge).
        const own = uiOwnBoundsOf(box);
        const fromX = Math.min(0, own?.minX ?? 0);
        const fromY = Math.min(0, own?.minY ?? 0);
        const reachW = Math.max(ui.contentWidth, own?.maxX ?? 0) - fromX;
        const reachH = Math.max(ui.contentHeight, own?.maxY ?? 0) - fromY;
        if (reachW > ui.width + 0.5 || reachH > ui.height + 0.5) {
            notices.push(
                `What is in it reaches past its edges (${round(reachW)} × ${round(reachH)} in ${round(ui.width)} × ${round(ui.height)}): ` +
                'give it more room, let its boxes wrap, or set its overflow to clip or scroll.',
            );
        }
    }
    // Laid out to nothing while it holds something.
    const holds = box.drawables.some((drawable) => drawable.visible !== false) || box.children.some((child) => child.ui !== null && child.visible);
    if (holds && (ui.width <= 0 || ui.height <= 0)) {
        notices.push(
            `It was laid out ${round(ui.width)} × ${round(ui.height)}, so nothing in it can be seen: give it a width and a height, a grow, or room in its parent.`,
        );
    }
    // Fields that do nothing where they are.
    const absolute = style.position === 'absolute';
    const offsets = (['top', 'right', 'bottom', 'left'] as const).filter((side) => style[side] !== undefined);
    if (offsets.length > 0 && !absolute) {
        notices.push(`Its ${offsets.join(', ')} place only a box whose position is absolute: they do nothing here.`);
    }
    if (absolute && root) {
        notices.push('Its position is absolute, which places it in its parent\'s UI, and its parent has none: it is placed as any other UI.');
    }
    if (style.alignContent !== undefined && style.wrap !== true && uiColumnsOf(style) === undefined) {
        notices.push('Its alignContent places the lines of a box that wraps, and it does not wrap: it does nothing here.');
    }
    if (uiColumnsOf(style) !== undefined && style.justifyContent?.startsWith('space-') === true) {
        notices.push(`Its columns take all its width, so its justifyContent (${style.justifyContent}) has no room to share: it does nothing here.`);
    }
    if (style.aspectRatio !== undefined && typeof style.width === 'number' && typeof style.height === 'number') {
        notices.push('Both its width and its height are given, so its aspectRatio is not used.');
    }
    if (style.fit !== undefined && style.fit !== 'none' && !box.drawables.some((drawable) => drawable.type === 'sprite')) {
        notices.push(`Its fit (${style.fit}) sizes its sprite, and it has none: it does nothing here.`);
    }
    if (style.fitScale !== undefined && style.fit !== 'contain' && style.fit !== 'cover') {
        notices.push('Its fitScale counts only with fit contain or cover.');
    }
    if (style.safeArea === true) {
        if (!root) {
            notices.push('Its safeArea keeps a UI root clear of the notch, and it is inside another UI: set it on the root instead.');
        } else if (viewOf(box).spriteTexture !== null) {
            notices.push('Its safeArea keeps a UI clear of the notch, and it is on a picture (createSpriteTexture), which has none: it does nothing here.');
        } else if (!pinned(box)) {
            notices.push('Its safeArea keeps a UI pinned to the screen clear of the notch, and it is not pinned to the screen: it does nothing here.');
        }
    }
    return notices;
};
