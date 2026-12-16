import { screenSizeOf } from './screen_size';

/**
 * How far in from each edge of the game's screen the device covers it or keeps it for itself (a
 * notch, rounded corners, a home bar), in game pixels.
 *
 * @internal
 */
export type TSafeInsets = { top: number; right: number; bottom: number; left: number };

/** None: a screen the device covers nowhere. */
export const NO_INSETS: TSafeInsets = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/**
 * What each canvas measured last: the page's insets at the size the page had then (read again when it
 * changes), and the game's, worked out where the canvas was shown and at the size its screen had.
 */
type TMeasured = {
    page: TSafeInsets;
    pageWidth: number;
    pageHeight: number;
    insets: TSafeInsets;
    left: number;
    top: number;
    right: number;
    bottom: number;
    screenWidth: number;
    screenHeight: number;
};
const measured = new WeakMap<HTMLCanvasElement, TMeasured>();

/** The element each page reads its insets from, made the first time it is asked. */
const probes = new WeakMap<Document, HTMLElement>();

/**
 * How far in from each edge of the page the device covers it, in CSS pixels: what the page's
 * `env(safe-area-inset-*)` says (only what a page with `viewport-fit=cover` is told; none
 * otherwise). Read through an element that pads itself by them, as a page does.
 */
const pageInsets = (view: Window): TSafeInsets => {
    const doc = view.document as Document | undefined;
    if (doc === undefined || doc.body === null || doc.body === undefined || typeof view.getComputedStyle !== 'function') {
        return NO_INSETS;
    }
    let probe = probes.get(doc);
    if (probe === undefined || probe.parentElement === null) {
        probe = doc.createElement('div');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;'
            + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
        doc.body.appendChild(probe);
        probes.set(doc, probe);
    }
    const style = view.getComputedStyle(probe);
    const side = (value: string): number => {
        const number = Number.parseFloat(value);
        return Number.isFinite(number) && number > 0 ? number : 0;
    };
    return { top: side(style.paddingTop), right: side(style.paddingRight), bottom: side(style.paddingBottom), left: side(style.paddingLeft) };
};

/**
 * How far in from each edge of the game's screen the device covers it, in game pixels: the page's
 * insets where the canvas is shown, so a game letterboxed clear of the notch is covered nowhere and
 * one under it only by what reaches it. Rounded up to whole game pixels.
 *
 * @internal
 */
export const measureSafeInsets = (canvas: HTMLCanvasElement): TSafeInsets => {
    // A canvas of no page (one made by hand, a screen of none) is covered nowhere.
    const view = canvas.ownerDocument?.defaultView ?? undefined;
    if (view === undefined || typeof canvas.getBoundingClientRect !== 'function') return NO_INSETS;
    // A page turned or resized (a phone turned on its side) has its notch elsewhere.
    const pageWidth = view.innerWidth;
    const pageHeight = view.innerHeight;
    let kept = measured.get(canvas);
    if (kept === undefined || kept.pageWidth !== pageWidth || kept.pageHeight !== pageHeight) {
        kept = {
            page: pageInsets(view),
            pageWidth,
            pageHeight,
            insets: NO_INSETS,
            left: Number.NaN,
            top: Number.NaN,
            right: Number.NaN,
            bottom: Number.NaN,
            screenWidth: Number.NaN,
            screenHeight: Number.NaN,
        };
        measured.set(canvas, kept);
    }
    const page = kept.page;
    // A page the device covers nowhere: nor the game, wherever it is shown.
    if (page.top <= 0 && page.right <= 0 && page.bottom <= 0 && page.left <= 0) return NO_INSETS;
    // Where the canvas is shown, each ask: one scrolled or moved under the notch without the page
    // changing size is covered there.
    const rect = canvas.getBoundingClientRect();
    const size = screenSizeOf(canvas);
    if (
        rect.left === kept.left && rect.top === kept.top && rect.right === kept.right && rect.bottom === kept.bottom
        && size.width === kept.screenWidth && size.height === kept.screenHeight
    ) {
        return kept.insets;
    }
    let insets = NO_INSETS;
    if (rect.width > 0 && rect.height > 0) {
        const perX = size.width / rect.width;
        const perY = size.height / rect.height;
        const into = (amount: number, per: number): number => (amount > 0 ? Math.ceil(amount * per - 1e-6) : 0);
        insets = {
            top: into(page.top - rect.top, perY),
            right: into(rect.right - (pageWidth - page.right), perX),
            bottom: into(rect.bottom - (pageHeight - page.bottom), perY),
            left: into(page.left - rect.left, perX),
        };
        if (insets.top === 0 && insets.right === 0 && insets.bottom === 0 && insets.left === 0) insets = NO_INSETS;
    }
    kept.insets = insets;
    kept.left = rect.left;
    kept.top = rect.top;
    kept.right = rect.right;
    kept.bottom = rect.bottom;
    kept.screenWidth = size.width;
    kept.screenHeight = size.height;
    return insets;
};

/**
 * Forgets what a canvas measured: its page changed size or turned, and the next ask measures again.
 *
 * @internal
 */
export const forgetSafeInsets = (canvas: HTMLCanvasElement): void => {
    measured.delete(canvas);
};
