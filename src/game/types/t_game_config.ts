import type { TColor } from '../../color';
import type { TGameOptions } from './t_game_options';
import type { TCanvasLimits } from '../../DOM/types/t_canvas_limits';

/**
 * `TGameOptions` after `cleanGameOptions` has filled every default: the *resolved*
 * configuration, where `TGameOptions` is the *request*.
 *
 * Everything is required, so nothing downstream has to write `?? something` again. `seed`
 * and `actionsPersist` are the exceptions and stay optional: absent means "not pinned" and
 * "do not keep the player's controls", which are real states and not missing defaults. So are the
 * limits of the free side (`minWidth`…): absent is no limit.
 *
 * Worth annotating `cleanGameOptions`'s return with this, then adding a field to
 * `TGameOptions` and forgetting its default stops compiling.
 *
 * @category Game
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TGameConfig = Required<Omit<TGameOptions, 'seed' | 'actionsPersist' | 'post' | 'uiTheme' | 'languages' | 'style' | 'background' | 'align' | 'smoothScaling' | keyof TCanvasLimits>> & Pick<TGameOptions, 'seed' | 'actionsPersist' | 'post' | 'uiTheme' | 'languages' | 'style' | 'align' | keyof TCanvasLimits> & {
    /** Read as a colour once, whatever form it was given in. */
    background: TColor;
    /**
     * How the screen is scaled up to the page: `null` while nobody said, which follows `smooth` as it
     * changes, so `setSmooth` turns both.
     */
    smoothScaling: boolean | null;
};
