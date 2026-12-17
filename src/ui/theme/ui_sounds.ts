import type { TBox } from '../../box/types/t_box';
import type { TRuntimeStore } from '../../store';
import type { TAudioClip } from '../../loaders';
import { clipFromSamples, DEFAULT_CHANNEL, getAudioManager } from '../../audio';
import { renderSfx } from '../../audio/synth';
import { loadAudio, newAudio, trackLoad } from '../../loaders';
import { assetKey } from '../../loaders/asset_key';
import { GAME, hold } from '../../loaders/asset_holds';
import { uiSoundsOf } from './style_ui';
import type { TUiSound, TUiSounds } from './types/t_ui_theme';

/** The clips of each game's UI sounds, by what the theme wrote: made once, played many times. */
const clips = new WeakMap<TRuntimeStore, Map<string, TAudioClip>>();

const keyOf = (sound: TUiSound): string => (typeof sound === 'string' ? sound : JSON.stringify(sound));

/** The clip a UI sound plays, made or loaded the first time it is asked for. */
const clipOf = (store: TRuntimeStore, sound: TUiSound): TAudioClip | null => {
    let byKey = clips.get(store);
    if (byKey === undefined) {
        byKey = new Map();
        clips.set(store, byKey);
    }
    const key = keyOf(sound);
    const kept = byKey.get(key);
    // A file released since (its scene gone, its asset let go) is asked for again: the record kept is
    // over, and a new one may have loaded since.
    if (kept !== undefined && kept.status !== 'released') return kept;
    const audio = getAudioManager(store);
    let clip: TAudioClip;
    if (typeof sound === 'object' && 'sfx' in sound) {
        const rate = audio.context.sampleRate;
        clip = clipFromSamples(audio, renderSfx(sound.sfx, rate), rate, `ui:${key}`);
    } else {
        const src = typeof sound === 'string' ? sound : sound.src;
        const cacheKey = assetKey(src);
        const { sounds } = store.get('assets');
        let loaded = sounds.get(cacheKey);
        if (loaded === undefined) {
            loaded = newAudio(src, cacheKey);
            sounds.set(cacheKey, loaded);
            const { context } = audio;
            trackLoad(loaded, loadAudio(store, loaded, (data) => context.decodeAudioData(data)));
        }
        hold(loaded, GAME);
        clip = loaded;
    }
    byKey.set(key, clip);
    return clip;
};

/**
 * Asks for the clips of a UI's sounds ahead of their first use: a file has time to come before the
 * first press.
 *
 * @internal
 */
export const warmUiSounds = (store: TRuntimeStore, sounds: TUiSounds): void => {
    for (const sound of Object.values(sounds)) {
        if (sound !== undefined) clipOf(store, sound);
    }
};

/**
 * Plays one of the sounds a box's theme gives it (`press`, `focus`...), if it gives it one. On the
 * effects' channel, so the game's volume for effects turns it too.
 *
 * @internal
 */
export const playUiSound = (store: TRuntimeStore, box: TBox, kind: keyof TUiSounds): void => {
    const sound = uiSoundsOf(box)?.[kind];
    if (sound === undefined) return;
    let clip: TAudioClip | null;
    try {
        clip = clipOf(store, sound);
    } catch (error: unknown) {
        console.warn(`[NacatamalOn] ui theme: its '${kind}' sound could not be made.`, error);
        return;
    }
    if (clip === null || clip.status !== 'ready' || clip.buffer === null) return;
    const audio = getAudioManager(store);
    const node = audio.context.createBufferSource();
    node.buffer = clip.buffer;
    const gain = audio.context.createGain();
    gain.gain.value = typeof sound === 'object' ? sound.volume ?? 1 : 1;
    node.connect(gain);
    gain.connect(audio.channelGain(DEFAULT_CHANNEL));
    node.onended = () => {
        node.disconnect();
        gain.disconnect();
    };
    node.start();
};
