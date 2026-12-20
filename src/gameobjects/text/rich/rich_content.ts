import { getColor } from '../../../color';
import { ownerOfDrawable, standingInFor } from '../../../box/drawable_owner';
import { describeBinding } from '../../../input/actions/describe_binding';
import { firstTimeIn } from '../../../utils/first_time_in';
import { richThemeOf } from '../text_wrap';
import { PENDING_ICON, frameNamed, iconNamed, iconNameOf } from './rich_icons';
import { readMarks, sizeIn } from './read_marks';
import type { TColor, TColorOption } from '../../../color';
import type { TActionBinding } from '../../../input/actions/types/t_action';
import type { TLoadedAtlas } from '../../../loaders';
import type { TActionSource } from '../../../input/actions/create_actions';
import type { TText } from '../types/t_text';
import type { TRichIcon } from './rich_icons';

/**
 * A letter of a formatted text, or a drawing in the place of one, with the looks its marks give it.
 *
 * @internal
 */
export type TRichLetter = {
    /** What is drawn, `''` for a drawing. */
    char: string;
    /** Where it is written in the text, its mark for a drawing or a control's name. */
    index: number;
    /** What is written there: the letter itself, or its whole mark. */
    source: string;
    /** Its turn when the text is revealed. A control's name comes whole: its letters share one. */
    order: number;
    /** A multiple of the text's size. */
    size: number;
    /** Its own colour, or `null` for the text's. */
    color: TColor | null;
    shake: boolean;
    wave: boolean;
    icon: TRichIcon | null;
    /** A space among the words of a control's name, which no line breaks at. */
    joined: boolean;
};

/**
 * What a formatted text says once its marks are read: its letters in order. Replaced, never changed,
 * so whoever keeps one sees by it that the text says something else. `asked` are the drawings it looked for,
 * found or not.
 *
 * @internal
 */
export type TRichContent = { letters: readonly TRichLetter[]; problems: readonly string[]; asked: readonly string[] };

/** The look the marks open at one point of the text give. */
type TLook = { size: number; color: TColor | null; shake: boolean; wave: boolean };

/** A colour mark's colour: one of its UI theme's by name, or any a game may write. */
const colorNamed = (value: string, theme: Readonly<Record<string, TColorOption>> | undefined): TColor | undefined => {
    const name = value.startsWith('$') ? value.slice(1) : value;
    const themed = theme !== undefined && Object.hasOwn(theme, name) ? theme[name] : undefined;
    if (themed === undefined && name !== value) return undefined;
    try {
        const color = getColor(themed ?? value);
        return Number.isNaN(color.r + color.g + color.b + color.a) ? undefined : color;
    } catch {
        return undefined;
    }
};

/** The control to show for an action on the device in use: its first one there, or its first. */
const controlOf = (bindings: readonly TActionBinding[], pad: boolean): TActionBinding | undefined =>
    bindings.find((binding) => (pad ? binding.type === 'button' || binding.type === 'axis' : binding.type === 'key' || binding.type === 'mouse')) ?? bindings[0];

const build = (words: string, sheets: readonly TLoadedAtlas[], colors: Readonly<Record<string, TColorOption>> | undefined, themePending: boolean, actions: TActionSource | undefined): TRichContent => {
    const letters: TRichLetter[] = [];
    const problems: string[] = [];
    const asked: string[] = [];
    const iconOf = (name: string): TRichIcon | undefined => {
        asked.push(name);
        return iconNamed(sheets, name);
    };
    /** The marks open here, and whether each is shown as it is written, its closing one then too. */
    const looks: Array<{ name: string; look: Partial<TLook>; shown: boolean }> = [];
    let look: TLook = { size: 1, color: null, shake: false, wave: false };
    const settle = (): void => {
        look = Object.assign({ size: 1, color: null, shake: false, wave: false }, ...looks.map((one) => one.look)) as TLook;
    };
    let order = 0;
    const add = (char: string, index: number, source: string, icon: TRichIcon | null, joined = false): void => {
        letters.push({ char, index, source, order, size: look.size, color: look.color, shake: look.shake, wave: look.wave, icon, joined });
    };
    const spell = (source: string, index: number): void => {
        let at = index;
        for (const char of source) {
            add(char, at, char, null);
            at += char.length;
            order++;
        }
    };

    for (const piece of readMarks(words)) {
        if (piece.kind === 'words') {
            if (piece.bad) problems.push(`${piece.source}: not a mark that works: use [color=…], [size=…], [shake] and [wave], each closed with its [/…], or [icon=…] and [action=…]`);
            spell(piece.source, piece.index);
            continue;
        }
        if (piece.kind === 'close') {
            for (let i = looks.length - 1; i >= 0; i--) {
                if (looks[i]!.name === piece.name) {
                    if (looks.splice(i, 1)[0]!.shown) spell(piece.source, piece.index);
                    break;
                }
            }
            settle();
            continue;
        }
        if (piece.kind === 'open') {
            const value: Partial<TLook> = {};
            let shown = false;
            if (piece.name === 'size') value.size = sizeIn(piece.value);
            else if (piece.name === 'shake') value.shake = true;
            else if (piece.name === 'wave') value.wave = true;
            else {
                const color = colorNamed(piece.value, colors);
                if (color !== undefined) {
                    value.color = color;
                } else if (!themePending) {
                    problems.push(`${piece.source}: '${piece.value}' is not a colour, nor one of its UI theme's`);
                    shown = true;
                    spell(piece.source, piece.index);
                }
            }
            looks.push({ name: piece.name, look: value, shown });
            settle();
            continue;
        }
        if (piece.name === 'icon') {
            const icon = iconOf(piece.value);
            if (icon === undefined) {
                if (themePending) {
                    add('', piece.index, piece.source, PENDING_ICON);
                    order++;
                    continue;
                }
                problems.push(sheets.length === 0
                    ? `${piece.source}: the text has no icons: give it a sheet with 'icons', or one to its UI theme`
                    : `${piece.source}: its icons have none called '${piece.value}'`);
                spell(piece.source, piece.index);
                continue;
            }
            add('', piece.index, piece.source, icon);
            order++;
            continue;
        }
        const known = actions !== undefined && actions.defs.some((def) => def.name === piece.value);
        if (!known) {
            problems.push(`${piece.source}: the game has no action called '${piece.value}'`);
            spell(piece.source, piece.index);
            continue;
        }
        const control = controlOf(actions.bindingsOf(piece.value), actions.deviceInUse() === 'gamepad');
        const name = control === undefined ? undefined : iconNameOf(control);
        const icon = name === undefined ? undefined : iconOf(name);
        if (icon !== undefined) {
            add('', piece.index, piece.source, icon);
        } else {
            // An action nothing presses says its own name.
            for (const char of control === undefined ? piece.value : describeBinding(control)) {
                add(char, piece.index, piece.source, null, char === ' ');
            }
        }
        order++;
    }
    return { letters, problems, asked };
};

/** A sheet as it was when a text took its drawings from it: how it was cut, and where each one asked for was. */
type TSheetSeen = {
    status: string;
    count: number;
    rects: unknown;
    columns: number;
    rows: number;
    width: number;
    height: number;
    frames: ReadonlyArray<number | undefined>;
    /** Where each is in a sheet cut in pieces of any size, as parts of its picture: changed in place, it is another. */
    cuts: ReadonlyArray<{ across: number; down: number; wide: number; tall: number } | undefined>;
};

const seen = (sheet: TLoadedAtlas, asked: readonly string[]): TSheetSeen => {
    const frames = asked.map((name) => frameNamed(sheet, name));
    return {
        status: sheet.status, count: sheet.frames, rects: sheet.rects, columns: sheet.columns, rows: sheet.rows,
        width: sheet.texture.width, height: sheet.texture.height, frames,
        cuts: frames.map((frame) => {
            const cut = frame === undefined ? undefined : sheet.rects?.[frame];
            return cut === undefined ? undefined : { across: cut.uvOffset.x, down: cut.uvOffset.y, wide: cut.uvScale.x, tall: cut.uvScale.y };
        }),
    };
};

/** Whether a sheet still gives a text the drawings it gave: loaded, cut again or named otherwise, it does not. */
const still = (sheet: TLoadedAtlas | undefined, was: TSheetSeen | undefined, asked: readonly string[]): boolean => {
    if (sheet === undefined || was === undefined) return sheet === undefined && was === undefined;
    if (sheet.status !== was.status || sheet.frames !== was.count || sheet.rects !== was.rects || sheet.columns !== was.columns || sheet.rows !== was.rows
        || sheet.texture.width !== was.width || sheet.texture.height !== was.height) return false;
    for (let i = 0; i < asked.length; i++) {
        const frame = frameNamed(sheet, asked[i]!);
        if (frame !== was.frames[i]) return false;
        const cut = frame === undefined ? undefined : sheet.rects?.[frame];
        const before = was.cuts[i];
        if (cut?.uvOffset.x !== before?.across || cut?.uvOffset.y !== before?.down || cut?.uvScale.x !== before?.wide || cut?.uvScale.y !== before?.tall) return false;
    }
    return true;
};

/** What each text said the last time it was read, and everything it was read from. */
type TKept = {
    text: string;
    own: TLoadedAtlas | undefined;
    ownSeen: TSheetSeen | undefined;
    themed: TLoadedAtlas | undefined;
    themedSeen: TSheetSeen | undefined;
    theme: unknown;
    actions: number;
    content: TRichContent;
};

const kept = new WeakMap<TText, TKept>();

/**
 * What a formatted text says now, read again only when its words, its icons, its UI's theme or the
 * controls its actions are on have changed.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const richContentOf = (drawn: TText): TRichContent => {
    // A view, and a UI with an opacity, draw a stand-in: what it says is kept with the text itself.
    const text = (standingInFor(drawn) as TText | undefined) ?? drawn;
    const theme = richThemeOf(text);
    const own = drawn.icons;
    const themed = theme?.icons;
    const actions = drawn.text.includes('[action=') || /\[action\s/.test(drawn.text) ? ownerOfDrawable(text)?.store.get('input').actions : undefined;
    const revision = actions === undefined ? -1 : actions.controlsRevision();
    const last = kept.get(text);
    if (last !== undefined
        && last.text === drawn.text
        && last.own === own && still(own, last.ownSeen, last.content.asked)
        && last.themed === themed && still(themed, last.themedSeen, last.content.asked)
        && last.theme === theme
        && last.actions === revision) {
        return last.content;
    }
    const sheets = [own, themed].filter((sheet) => sheet !== undefined);
    const content = build(drawn.text, sheets, theme?.colors, theme?.pending === true, actions);
    kept.set(text, {
        text: drawn.text, theme, actions: revision, content,
        own, ownSeen: own === undefined ? undefined : seen(own, content.asked),
        themed, themedSeen: themed === undefined ? undefined : seen(themed, content.asked),
    });
    return content;
};

/** The contents whose problems were said already: looked at every frame. */
const said = new WeakSet<TRichContent>();

/**
 * Says in the console which marks of a text do not work, each once per game.
 *
 * @internal
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const warnRichProblems = (text: TText, content: TRichContent): void => {
    if (content.problems.length === 0 || said.has(content)) return;
    said.add(content);
    const store = ownerOfDrawable(text)?.store;
    for (const problem of content.problems) {
        if (firstTimeIn(store, `text: mark: ${problem}`)) {
            console.warn(`[NacatamalOn] createText: ${problem}. It is shown as it is written; '[[' writes a bracket.`);
        }
    }
};
