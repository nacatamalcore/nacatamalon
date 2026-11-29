import type { TGameObject } from '../../hooks/spawn/use_spawn';

/**
 * The authored settings of one attached script, and what makes a behaviour **configurable**
 * instead of fixed: two boxes can carry the same `patrol` at different speeds.
 *
 * Only numbers, text and true or false, and that ceiling is on purpose rather than an oversight.
 * These are typed into a form by hand, so anything with structure (a point, a colour, a list)
 * would need an editor of its own and a story for changing it later. A behaviour that wants a
 * place already has one, its box's; one that wants a target names it and looks it up. If a nested
 * shape ever becomes unavoidable it should arrive as a new kind of field, not by opening this up.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptProps = Record<string, string | number | boolean>;

/**
 * A behaviour, written as a function and registered under a name.
 *
 * It is handed the object it was attached to, so it can reach what that object carries
 * (`self.drawables[0]`, its placement) and register per-frame work over it.
 *
 * **A script adds behaviour, not things.** It should not create sprites or meshes and should not
 * call `useData` in its body: what a scene is made of is the scene's business, and a script is run
 * again every time the scene is opened, so anything it built would be built twice. That line is
 * the same one the whole saved format rests on.
 *
 * Whatever it returns is its api, for the other behaviours on the object: `useScriptApi(name)`.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptFn = (self: TGameObject, props: TScriptProps) => unknown;

/**
 * One setting a script declares about itself.
 *
 * A behaviour's settings cannot be guessed from outside: they are variables inside a function and
 * nothing but the code knows they exist. So the code says so here, and an editor builds a form
 * from it without knowing anything about the behaviour.
 *
 * `default` is not optional. It is what a freshly attached script starts with, and it is what
 * fills the gap when a script **gains** a setting that a scene saved earlier knows nothing about.
 * An absent value has no other sensible answer.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptField = {
    key: string;
    /**
     * What the form calls it. The key itself when left out.
     */
    label?: string;
    /**
     * How the value is written.
     *
     * `'key'` is a `'string'` that happens to be a keyboard key, and it exists because typing one
     * into a text box does not work: what the input system matches is the browser's own spelling,
     * where space is a single blank character. That renders as an empty box and reads as a setting
     * nobody filled in. A form shows `'key'` as "press the key you want" instead, which is both
     * easier and the only way to write down the keys with nothing to print. Saved exactly like a
     * string; nothing further down needs to know the difference.
     *
     * `'box'` is a `'string'` that names another box of the scene (the one to follow, the one that
     * picks it up), for a form to offer the scene's boxes to choose from rather than a name to type
     * and mistype. Saved exactly like a string too: an editor writes the box's **id**, which a
     * rename does not break, and a name written by hand works as before. The behaviour finds the
     * box with `findBoxRef(self, value)`, which takes either.
     *
     * `'sound'` and `'song'` are `'string'`s that name a file of the game, a sound (`/sfx/hit.wav`)
     * or a `.song` (`/music/title.song`), for a form to offer the game's sounds or songs, and to
     * play one, rather than an address to type. Saved exactly like a string; the behaviour hands it
     * to `useSound({ src })` or `useLoadSong({ src })`. Empty is no sound.
     *
     * `'machine'` is a `'string'` that names a `.machine` file of the game (`/machines/pig.machine`),
     * a state machine written as data, for a form to offer the game's machines (and a way into the
     * one chosen) rather than an address to type. Saved exactly like a string; the behaviour hands it
     * to `useLoadMachine({ src })`, so each copy of a box can run a machine of its own.
     */
    type: 'number' | 'boolean' | 'string' | 'select' | 'key' | 'box' | 'sound' | 'song' | 'machine';
    default: string | number | boolean;
    min?: number;
    max?: number;
    step?: number;
    /**
     * `'select'` only: what may be chosen.
     */
    options?: { label: string; value: string }[];
};

/**
 * One thing a script needs its object to already have: the type of a component (`'mesh'`), the
 * stand-in word `'drawable'` for "anything this object draws", or the name of another script.
 *
 * **One list and not three**, because from inside a script the question is always the same one:
 * is this on my object? Splitting it would make an author pick a category before saying what they
 * need, and a name that matches nothing is reported exactly like a name that is genuinely missing,
 * so a typo is loud instead of a check that quietly never fires.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptRequirement = string;

/**
 * Something a behaviour tells whoever listens, declared so that a tool can offer to listen to it.
 *
 * A behaviour sends a report with `useReport(name)`, and that call is inside a function, where
 * nothing outside can see it: a form that wants to say "when this box is out of lives" has no way
 * to learn that `health` sends `dead`. Declaring it is that way, in the same place the settings are
 * declared and for the same reason.
 *
 * `payload` describes what comes with it (`hurt` comes with the lives left), with the same fields a
 * setting uses, so whatever shows one can show the other; a report that brings nothing leaves it
 * out. Like a requirement, a declaration only says: a behaviour that declares a report and never
 * sends it, or sends one it never declared, still runs exactly as written.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptReport = {
    name: string;
    /**
     * What a form calls it. The name itself when left out.
     */
    label?: string;
    payload?: TScriptField[];
};

/**
 * Something a behaviour can be told to do from outside, declared so that a tool can offer it.
 *
 * The doing is already there: whatever a behaviour returns is its api, which another behaviour on
 * the object reaches with `useScriptApi`. An action names one function of that api (`open` on a
 * door's) so that a form, or a rule written as data, can call it without the code of the one who
 * calls knowing the code of the one called. `params` are what it is called with, one object with
 * these keys, written with the same fields a setting uses.
 *
 * An action the api does not have as a function is said once, when the behaviour first runs, and
 * nothing else changes.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptAction = {
    name: string;
    /**
     * What a form calls it. The name itself when left out.
     */
    label?: string;
    params?: TScriptField[];
};

/**
 * What a script says about itself beyond its settings.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptOptions = {
    fields?: TScriptField[];
    /**
     * Whether this behaviour also runs while a scene is being **edited** rather than played.
     *
     * Off by default, which is what keeps an editor usable: a behaviour that walks an object
     * around would walk it away from where you just put it, and its idea of the arrow keys would
     * start competing with the editor's. Turn it on for a behaviour whose *purpose* is to be seen
     * while building, such as one that lays out its own children or draws a guide.
     */
    tool?: boolean;
    /**
     * What this script needs its object to already carry, so that an object missing it is
     * **reported** instead of quietly doing nothing.
     *
     * Almost every script opens by giving up in silence: take the first drawable, and return if
     * there is none. That guard is right, because one badly set up object must not take a whole
     * scene down. But the guard is also the entire diagnosis, and nobody can see it. Saying what
     * is needed turns the same situation into a line somebody reads, and leaves the guard exactly
     * where it is.
     *
     * It is also what lets behaviours be written apart and put together later. One that expects a
     * sibling behaviour names it, the two files never import each other, and the contract between
     * them is a word in a document, which is the only kind two separately written scripts can
     * share.
     *
     * **None of this decides whether a script runs.** It is a diagnosis and never a gate: refusing
     * to run would make a half built object behave differently from a broken one, and building is
     * mostly half built objects.
     */
    requires?: TScriptRequirement[];
    /**
     * What it tells whoever listens (`useReport`), so a tool can offer to listen to it.
     */
    reports?: TScriptReport[];
    /**
     * What it can be told to do: functions of the api it returns, so a tool can offer to call them.
     */
    actions?: TScriptAction[];
};

/**
 * One script attached to one object: which behaviour, and what it was given.
 *
 * `props` is already resolved, the script's own defaults with the saved values laid over them, so
 * this says what the behaviour **actually ran with**, which is the question anything reading it
 * has.
 *
 * @category Scripts
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export type TScriptAttachment = {
    id: string;
    ref: string;
    props: TScriptProps;
};
