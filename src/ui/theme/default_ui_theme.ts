import type { TUiThemeDoc } from './types/t_ui_theme';

/**
 * The name the engine's own UI theme goes by, given where a `.theme` file's path goes:
 * `useUiTheme().set('nacatamalon:default')`, or a project's `uiTheme`. Flat panels and buttons with a thin
 * border, as the editor's UI pieces were drawn before themes.
 *
 * @internal
 */
export const DEFAULT_UI_THEME = 'nacatamalon:default';

/**
 * What the engine's own UI theme says.
 *
 * @internal
 */
export const DEFAULT_UI_THEME_DOC: TUiThemeDoc = {
    format: 1,
    kind: 'theme',
    name: 'NacatamalOn',
    colors: {
        ink: '#ffffff',
        panel: '#1b1e2c',
        edge: '#5b6285',
        button: '#343a5a',
        buttonEdge: '#8c95c4',
        accent: '#ffcc33',
    },
    sizes: { space: 4 },
    styles: {
        panel: { background: '$panel', border: 1, borderColor: '$edge', padding: 6, gap: '$space' },
        label: { color: '$ink' },
        button: {
            background: '$button', border: 1, borderColor: '$buttonEdge', color: '$ink', padding: [2, 6], transition: 0.08,
            hover: { background: '#414a73' },
            pressed: { background: '#2a2f4a', offsetY: 1 },
            focused: { ringColor: '$accent' },
            disabled: { opacity: 0.45 },
            selected: { background: '$edge' },
        },
        progress: { background: '$panel', border: 1, borderColor: '$edge', fill: '$buttonEdge', minHeight: 6 },
        slider: {
            background: '$panel', border: 1, borderColor: '$edge', fill: '$buttonEdge', knob: '$ink', minHeight: 6,
            focused: { ringColor: '$accent' }, disabled: { opacity: 0.45 },
        },
        selector: { basedOn: 'button' },
    },
};
