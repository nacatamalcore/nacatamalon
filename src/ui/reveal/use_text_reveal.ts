import { getActiveBox, getActiveGame } from '../../store';
import { revealSpanOf } from '../../gameobjects/text/expand_text';
import { fontOf } from '../../gameobjects/text/text_wrap';
import { useUpdate } from '../../hooks/loop/use_update';
import { layoutOfText } from '../../layout/measure_text';
import { sendReport } from '../../events/reports';
import { outsideSceneBody } from '../../utils/outside_scene_body';
import type { TText } from '../../gameobjects/text/types/t_text';

/**
 * How a text is revealed by `useTextReveal`.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTextRevealOptions = {
    /** How many letters come each second. Default `30`. */
    lettersPerSecond?: number;
    /** Whether it starts at once, from none. Default `true`. */
    autoplay?: boolean;
};

/**
 * A text being revealed (`useTextReveal`): start it again, show all of it at once, and know when it
 * is all shown.
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TTextRevealHandle = {
    /** Starts showing it again from no letters: for words just changed (`setText`). */
    play: () => void;
    /** Shows all of it now, as a player who presses to hurry a dialogue does. */
    skip: () => void;
    /** Whether all of it is shown. */
    readonly done: boolean;
    /** Calls `listener` each time all of it has come. Returns what stops it. */
    onDone: (listener: () => void) => () => void;
};

/**
 * Shows a text letter by letter, at a number of letters a second, as a dialogue box does: laid out
 * with all its words from the start, so nothing moves as they come (`reveal` on the text). When all
 * of it has come the box tells the report `revealed`, and `onDone` is called. On the scene's time: a
 * paused scene holds it.
 *
 * Experimental: what is here can change from one version to the next before it is kept as it is.
 *
 * @param text The text.
 * @param options How fast, and whether it starts at once.
 * @returns What starts it again, hurries it and says it is done.
 *
 * @example
 * ```ts
 * import { createText, setText } from 'nacatamalon';
 * import { useUi, useTextReveal } from 'nacatamalon/ui';
 *
 * export function Dialogue() {
 *     useUi({ width: 200, padding: 6 });
 *     const words = createText({ text: 'Welcome to the island, traveller.' });
 *     const reveal = useTextReveal(words, { lettersPerSecond: 40 });
 *     reveal.onDone(() => console.log('press to go on'));
 * }
 * ```
 *
 * @category UI
 * @experimental
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const useTextReveal = (text: TText, options: TTextRevealOptions = {}): TTextRevealHandle => {
    const box = getActiveBox();
    if (box === null || getActiveGame() === null) {
        throw outsideSceneBody('useTextReveal');
    }
    const listeners: Array<() => void> = [];
    let playing = options.autoplay !== false;
    let shown = 0;
    let done = !playing;
    // It owns how much of its text is shown: a share left on it (`reveal`) would show through once done.
    if (playing) {
        text.reveal = undefined;
        text.revealLetters = 0;
    }

    const letters = (): number => revealSpanOf(text, layoutOfText(text));
    const finish = (): void => {
        playing = false;
        done = true;
        text.reveal = undefined;
        text.revealLetters = undefined;
        // Each one alone: one that throws keeps neither the others nor the report from being told.
        for (const listener of [...listeners]) {
            try {
                listener();
            } catch (error) {
                console.error(`[NacatamalOn] ui: a listener of '${box.name}' revealing threw.`, error);
            }
        }
        if (!box.destroyed) sendReport(box, 'revealed', undefined);
    };

    useUpdate((delta) => {
        if (!playing || text.destroyed) return;
        const count = letters();
        // Its font still on its way: nothing measured yet, so nothing shown and nothing done.
        if (count === 0 && text.text.length > 0 && fontOf(text).status === 'loading') return;
        shown += Math.max(0, options.lettersPerSecond ?? 30) * delta;
        if (shown >= count) {
            finish();
            return;
        }
        text.revealLetters = Math.floor(shown);
    });

    return {
        play: () => {
            shown = 0;
            playing = true;
            done = false;
            text.reveal = undefined;
            text.revealLetters = 0;
        },
        skip: () => {
            if (!done) finish();
        },
        get done() {
            return done;
        },
        onDone: (listener) => {
            listeners.push(listener);
            return () => {
                const at = listeners.indexOf(listener);
                if (at >= 0) listeners.splice(at, 1);
            };
        },
    };
};
