import { cleanLanguageOptions } from '../language/language_state';
import { cleanLayerNames } from '../physics/layer_names';
import { normalizeActionMap } from '../input';
import { normalizePostChain } from '../post/post_chain';
import { asBoolean, asColor, asInt, asOneOf } from '../utils';
import { DEFAULT_PROJECT_SETTINGS } from './default_project';
import { MAX_STEP_RATE, MIN_STEP_RATE } from '../DEFAULTS';
import type { TProjectSettings } from './types/t_project_settings';
import type { TPixelSnap } from '../game/types/t_game_options';
import { CANVAS_ALIGNS } from '../DOM/types/t_canvas_align';
import type { TCanvasAlign } from '../DOM/types/t_canvas_align';

/**
 * The known formats, so a file from somewhere else is caught rather than half read.
 */
const FORMAT = 'nacatamalon-project';

/**
 * The tag the editor wrote before its settings and the engine's became one type. The same format
 * under an older name, so such a file is read as it is and comes back out with `FORMAT`.
 */
const EDITOR_FORMAT = 'nacatamal-project';

/**
 * A limit of the free side (`minWidth`…) as `{ [key]: pixels }`, or nothing when it is not a number
 * of pixels, 1 or more.
 */
const pixelsOf = (raw: Record<string, unknown>, key: 'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight'): Partial<Record<typeof key, number>> => {
    const value = raw[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? { [key]: Math.min(16384, Math.round(value)) } : {};
};

/**
 * A project's `pixelSnap`, or `undefined` to follow `smooth`. One written before there were three
 * kinds said yes or no, and is read as what yes and no meant: whole pixels of the screen, or none.
 */
const pixelSnapOf = (value: unknown): TPixelSnap | undefined => {
    if (value === true) {
        return 'screen';
    }
    if (value === false) {
        return 'off';
    }
    return value === 'screen' || value === 'game' || value === 'off' ? value : undefined;
};

/** The languages a file names, when it names any. */
const languagesOf = (raw: unknown): Pick<TProjectSettings, 'languages'> => {
    const languages = cleanLanguageOptions(raw);
    return languages === null ? {} : { languages };
};

/**
 * Reads a `project.json`, whatever state it is in.
 *
 * Total and never throws: a field that is missing, of the wrong shape or plain nonsense falls back
 * to the default, and the game still runs. A project file is written by tools and edited by hand, so
 * treating it as a promise would mean a typo takes the whole game down.
 *
 * What it does say out loud is a file that is not a project of this engine at all, or one written by
 * a newer version: those are warned about once, because carrying on quietly there would look like
 * the settings simply being ignored.
 *
 * **For editors and other tools.** A game written only in code does not need it: it passes its
 * options straight to `createGame`. This exists so a tool can save those options as a file and a
 * game made with that tool can read them back.
 *
 * @param value Whatever `JSON.parse` gave back.
 * @returns The settings, always: whatever could not be read falls back to its default.
 *
 * @category Project
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const parseProject = (value: unknown): TProjectSettings => {
    if (typeof value !== 'object' || value === null) {
        console.warn('[NacatamalOn] parseProject: that is not a project file. Starting from the defaults.');
        return { ...DEFAULT_PROJECT_SETTINGS };
    }

    const raw = value as Record<string, unknown>;
    if (raw.format !== undefined && raw.format !== FORMAT && raw.format !== EDITOR_FORMAT) {
        console.warn(`[NacatamalOn] parseProject: '${String(raw.format)}' is not a project of this engine. Starting from the defaults.`);
        return { ...DEFAULT_PROJECT_SETTINGS };
    }
    if (typeof raw.version === 'number' && raw.version > DEFAULT_PROJECT_SETTINGS.version) {
        console.warn(`[NacatamalOn] parseProject: this project was written by a newer version (${raw.version}). Anything unknown in it is ignored.`);
    }
    const pixelSnap = pixelSnapOf(raw.pixelSnap);
    const transparent = asBoolean(raw.transparent, DEFAULT_PROJECT_SETTINGS.transparent);

    return {
        format: FORMAT,
        version: DEFAULT_PROJECT_SETTINGS.version,
        // A blank name is no name: a card or a window title showing nothing reads as a bug.
        name: typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name : DEFAULT_PROJECT_SETTINGS.name,
        width: asInt(raw.width, DEFAULT_PROJECT_SETTINGS.width, 1, 16384),
        height: asInt(raw.height, DEFAULT_PROJECT_SETTINGS.height, 1, 16384),
        // A see-through game that names no background has none, as in `createGame`.
        background: asColor(raw.background, transparent ? { r: 0, g: 0, b: 0, a: 0 } : DEFAULT_PROJECT_SETTINGS.background),
        transparent,
        smooth: asBoolean(raw.smooth, DEFAULT_PROJECT_SETTINGS.smooth),
        // Absent follows `smooth`, so it is kept absent rather than given a default of its own.
        ...(pixelSnap !== undefined ? { pixelSnap } : {}),
        // Absent is square, and anything that is not a number above 0 is read as absent.
        ...(typeof raw.pixelAspect === 'number' && Number.isFinite(raw.pixelAspect) && raw.pixelAspect > 0 ? { pixelAspect: raw.pixelAspect } : {}),
        msaa: asOneOf(String(raw.msaa), ['1', '4'], '1') === '4' ? 4 : 1,
        renderer: asOneOf(raw.renderer, ['AUTO', 'WEBGPU', 'WEBGL2'] as const, DEFAULT_PROJECT_SETTINGS.renderer),
        scaling: asOneOf(raw.scaling, ['none', 'integer', 'contain', 'fill'] as const, DEFAULT_PROJECT_SETTINGS.scaling),
        keep: asOneOf(raw.keep, ['both', 'height', 'width', 'none'] as const, DEFAULT_PROJECT_SETTINGS.keep),
        fullscreenScaling: asOneOf(raw.fullscreenScaling, ['none', 'integer', 'contain', 'fill'] as const, DEFAULT_PROJECT_SETTINGS.fullscreenScaling),
        ...(typeof raw.align === 'string' && (CANVAS_ALIGNS as readonly string[]).includes(raw.align) ? { align: raw.align as TCanvasAlign } : {}),
        // Absent is no limit, and so is anything that is not a number of pixels.
        ...pixelsOf(raw, 'minWidth'),
        ...pixelsOf(raw, 'maxWidth'),
        ...pixelsOf(raw, 'minHeight'),
        ...pixelsOf(raw, 'maxHeight'),
        // `createGame` throws on a ratio that cannot draw; a file falls back instead, like every
        // other field here.
        pixelRatio: raw.pixelRatio === 'device' || (typeof raw.pixelRatio === 'number' && Number.isFinite(raw.pixelRatio) && raw.pixelRatio > 0)
            ? raw.pixelRatio
            : DEFAULT_PROJECT_SETTINGS.pixelRatio,
        pauseOnBlur: asBoolean(raw.pauseOnBlur, DEFAULT_PROJECT_SETTINGS.pauseOnBlur),
        contextMenu: asBoolean(raw.contextMenu, DEFAULT_PROJECT_SETTINGS.contextMenu),
        banner: asBoolean(raw.banner, DEFAULT_PROJECT_SETTINGS.banner),
        splash: raw.splash === 'always' ? 'always' : asBoolean(raw.splash, DEFAULT_PROJECT_SETTINGS.splash === true),
        // The range `createGame` takes; outside it a file falls back, like every other field here.
        step: typeof raw.step === 'number' && Number.isFinite(raw.step) && raw.step >= MIN_STEP_RATE && raw.step <= MAX_STEP_RATE
            ? raw.step
            : DEFAULT_PROJECT_SETTINGS.step,
        seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? raw.seed : undefined,
        mainScene: typeof raw.mainScene === 'string' ? raw.mainScene : DEFAULT_PROJECT_SETTINGS.mainScene,
        actions: normalizeActionMap(raw.actions),
        physicsLayers: cleanLayerNames(raw.physicsLayers),
        actionsPersist: asOneOf(raw.actionsPersist, ['none', 'localStorage', 'indexedDb'] as const, DEFAULT_PROJECT_SETTINGS.actionsPersist),
        post: normalizePostChain(raw.post),
        ...(typeof raw.uiTheme === 'string' && raw.uiTheme.trim() !== '' ? { uiTheme: raw.uiTheme.trim() } : {}),
        ...languagesOf(raw.languages),
    };
};
