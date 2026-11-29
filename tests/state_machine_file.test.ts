import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { tick } from '../src/game/loop/tick';
import { createScene } from '../src/scene/create_scene';
import { registerScene, startScene } from '../src/scene';
import { parseSceneDoc, sceneFromDoc, serializeScene, SCENE_FORMAT } from '../src/scene/document';
import { clearScripts, registerScript } from '../src/scripts';
import { clearGameStores, createGameStore } from '../src/game_store';
import { getGameStore } from '../src/game_store/store_registry';
import { useScript } from '../src/hooks/script/use_script';
import { useReport } from '../src/hooks/events/use_report';
import { useStateMachine } from '../src/hooks/state/use_state_machine';
import { useLoadMachine } from '../src/hooks/loaders/use_load_machine';
import { listenStateMachineChanges } from '../src/hooks/state/use_state_machine';
import { stateMachinesOf } from '../src/extend/state_machines';
import { machineFileOf, newMachineFile, replaceMachineDoc } from '../src/loaders/machine';
import { parseMachineDoc, serializeMachineDoc, MACHINE_FORMAT } from '../src/machine';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TStateMachine, TStateDef } from '../src/hooks/state/use_state_machine';
import type { TMachineFile } from '../src/loaders/machine';
import type { TSceneDoc } from '../src/scene/document';
import type { TRuntimeStore } from '../src/store';
import type { TActionMap } from '../src/input';

/**
 * A state machine written as a file (`.machine`): what is read and refused, what is written back,
 * and how it runs with `useStateMachine`: its arrows taken when what they wait for comes, their
 * conditions, their steps, and the code's own `onUpdate` in each state.
 */

(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

let warn: ReturnType<typeof spyOn> | null = null;
afterEach(() => {
    warn?.mockRestore();
    warn = null;
    clearScripts();
    clearGameStores();
});

/** A file as written: plain data, wrong on purpose where a test wants it so. */
const machine = (doc: Record<string, unknown>): unknown => ({ format: MACHINE_FORMAT, version: 1, start: 'a', ...doc });
const fileOf = (raw: unknown): TMachineFile => machineFileOf(parseMachineDoc(raw, 'machines/test.machine'), 'machines/test.machine');

const frames = (store: TRuntimeStore) => {
    const ctx = createFrameContext();
    let now = 0;
    return (seconds = 1 / 60): void => {
        const prev = now;
        now += seconds * 1000;
        tick(store, ctx, now, prev);
    };
};

/** A game with one object running `file`, its code's states given; a frame at a time. */
const running = (file: TMachineFile, code: Record<string, TStateDef> = {}, actions?: TActionMap) => {
    // Seeded: a time drawn from a range, or a state from weights, is the same every run.
    const { store } = createTestGame({ seed: 7, ...(actions ? { actions } : {}) }, createFakeCanvas());
    let life!: TStateMachine<string>;
    let tell!: (payload?: unknown) => boolean;
    startTestScene(store, 'Level', () => {
        tell = useReport<unknown>('poked');
        life = useStateMachine(file, code, { name: 'life' });
        return createScene();
    });
    return { store, life: () => life, tell: (payload?: unknown) => tell(payload), frame: frames(store) };
};

describe('parseMachineDoc', () => {
    const pig = machine({
        start: 'rest',
        states: {
            rest: {
                enter: [{ do: 'call', box: '', script: 'pig', action: 'play', params: { animation: 'idle' } }],
                go: [
                    { when: { on: 'report', box: '', report: 'crowded' }, to: 'walk' },
                    { after: [1, 4], to: [{ state: 'walk', weight: 3 }, { state: 'happy', weight: 2 }] },
                ],
            },
            walk: { exit: [{ do: 'store', store: 'pigs', field: 'walks', add: 1 }], go: [{ when: { on: 'report', box: '', report: 'arrived' }, to: 'rest', if: [{ store: 'pigs', field: 'calm', is: '==', value: true }] }] },
            happy: { go: [{ after: 0.6, back: true }] },
        },
        any: [{ when: { on: 'click', box: '' }, to: 'happy', except: ['happy'] }],
        editor: { rest: { x: 0, y: 0 }, walk: { x: 240, y: 0 } },
    });

    it('reads a machine, and what it writes back reads the same', () => {
        const doc = parseMachineDoc(pig, 'machines/pig.machine');
        expect(doc.start).toBe('rest');
        expect(Object.keys(doc.states)).toEqual(['rest', 'walk', 'happy']);
        expect(doc.states.rest!.go![1]).toEqual({ after: [1, 4], to: [{ state: 'walk', weight: 3 }, { state: 'happy', weight: 2 }] });
        expect(doc.any).toEqual([{ when: { on: 'click', box: '' }, to: 'happy', except: ['happy'] }]);
        expect(doc.editor).toEqual({ rest: { x: 0, y: 0 }, walk: { x: 240, y: 0 } });

        const written = serializeMachineDoc(doc);
        expect(parseMachineDoc(JSON.parse(written), 'machines/pig.machine')).toEqual(doc);
        // One arrow a line, to review a change as one line.
        expect(written).toContain('\n                {"when":{"on":"report","box":"","report":"crowded"},"to":"walk"},\n');
    });

    it('refuses what it could not run, saying what and where', () => {
        const refused = (raw: unknown): string => {
            try {
                parseMachineDoc(raw, 'machines/bad.machine');
            } catch (error) {
                return (error as Error).message;
            }
            return 'read';
        };
        expect(refused({ format: 'nacatamalon-motion', start: 'a', states: { a: {} } })).toContain('"format" has to be "nacatamalon-machine"');
        expect(refused(machine({ states: {} }))).toContain('it has no states');
        expect(refused(machine({ start: 'b', states: { a: {} } }))).toContain("it starts in \"b\", which is not one of its states: 'a'");
        expect(refused(machine({ states: { a: { go: [{ after: 1, to: 'zz' }] } } }))).toContain("the state 'a's arrow 1 goes to 'zz', which is not one of its states");
        expect(refused(machine({ states: { a: { go: [{ after: 1, when: { on: 'click', box: '' }, to: 'a' }] } } }))).toContain('it can only wait for one');
        expect(refused(machine({ states: { a: { go: [{ after: 1, to: 'a', back: true }] } } }))).toContain('it can only do one');
        expect(refused(machine({ states: { a: { go: [{ after: 1 }] } } }))).toContain('goes nowhere');
        expect(refused(machine({ states: { a: { go: [{ after: [3, 1], to: 'a' }] } } }))).toContain('"after" is seconds');
        expect(refused(machine({ states: { a: { go: [{ after: 1, to: [{ state: 'a', weight: 0 }] }] } } }))).toContain('the weight over 0');
        expect(refused(machine({ states: { a: { go: [{ when: { on: 'start' }, to: 'a' }] } } }))).toContain('use "after": 0');
        expect(refused(machine({ states: { a: {} }, any: [{ after: 1, to: 'a', except: ['zz'] }] }))).toContain("leaves out 'zz'");
        expect(refused(machine({ states: { 'a': {} }, start: 'a' }))).toBe('read');
    });

    it('leaves out a step it does not know, says so, and keeps the rest', () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const doc = parseMachineDoc(machine({ states: { a: { enter: [{ do: 'fly' }, { do: 'report', report: 'in' }] } } }), 'machines/new.machine');
        expect(doc.states.a!.enter).toEqual([{ do: 'report', report: 'in' }]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('a step this engine does not know'));
    });
});

describe('useStateMachine from a file: starting', () => {
    it('is in no state until its file comes, then starts in the file\'s start on the next frame', () => {
        const file = newMachineFile('machines/late.machine', 'machines/late.machine');
        const log: string[] = [];
        const { life, frame } = running(file, { a: { onEnter: () => log.push('enter a') } });
        frame();
        frame();
        expect(life().state).toBe('');
        expect(life().is('a')).toBe(false);
        expect(log).toEqual([]);

        file.doc = parseMachineDoc(machine({ states: { a: {}, b: {} } }), file.src);
        file.status = 'ready';
        frame();
        expect(life().state).toBe('a');
        expect(log).toEqual(['enter a']);
    });

    it('starts where go picked before its file came, or says the file has no such state', () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const file = newMachineFile('machines/late.machine', 'machines/late.machine');
        const { life, frame } = running(file);
        life().go('b');
        file.doc = parseMachineDoc(machine({ states: { a: {}, b: {} } }), file.src);
        file.status = 'ready';
        frame();
        expect(life().state).toBe('b');

        const other = newMachineFile('machines/other.machine', 'machines/other.machine');
        const second = running(other);
        second.life().go('zz');
        other.doc = parseMachineDoc(machine({ states: { a: {} } }), other.src);
        other.status = 'ready';
        second.frame();
        expect(second.life().state).toBe('a');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("go('zz') before its file came"));
    });

    it('loads its file with useLoadMachine, read once by every box that asks for it', async () => {
        const fetched: string[] = [];
        const spied = spyOn(globalThis, 'fetch').mockImplementation((async (src: string) => {
            fetched.push(src);
            return { ok: true, json: async () => machine({ states: { a: { go: [{ after: 0, to: 'b' }] }, b: {} } }) };
        }) as unknown as typeof fetch);
        try {
            const { store } = createTestGame({}, createFakeCanvas());
            const lives: TStateMachine<string>[] = [];
            startTestScene(store, 'Level', () => {
                lives.push(useStateMachine(useLoadMachine({ src: '/machines/lamp.machine' })));
                lives.push(useStateMachine(useLoadMachine({ src: '/machines/lamp.machine' })));
                return createScene();
            });
            await new Promise((resolve) => setTimeout(resolve, 0));
            const frame = frames(store);
            frame();
            frame();
            expect(fetched).toHaveLength(1);
            expect(lives.map((l) => l.state)).toEqual(['b', 'b']);
        } finally {
            spied.mockRestore();
        }
    });

    it('cannot live inside another machine, nor have one inside it', () => {
        const file = fileOf(machine({ states: { a: {} } }));
        const { store } = createTestGame({}, createFakeCanvas());
        expect(() => startTestScene(store, 'Level', () => {
            const outer = useStateMachine('x', { x: {} });
            useStateMachine(file, {}, { parent: outer, state: 'x' } as never);
            return createScene();
        })).toThrow('a machine from a file cannot live inside another yet');
        const again = createTestGame({}, createFakeCanvas());
        expect(() => startTestScene(again.store, 'Level', () => {
            const outer = useStateMachine(file);
            useStateMachine('x', { x: {} }, { parent: outer, state: 'a' });
            return createScene();
        })).toThrow('its parent is a machine from a file');
    });

    it('leaves out the code\'s states the file does not have, and says once when it has none of them', () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const some = running(fileOf(machine({ states: { a: {} } })), { a: { onUpdate: () => {} }, flying: { onUpdate: () => {} } });
        some.frame();
        expect(warn).not.toHaveBeenCalled();
        const { frame } = running(fileOf(machine({ states: { a: {} } })), { flying: { onUpdate: () => {} }, swimming: {} });
        frame();
        frame();
        expect(warn.mock.calls.filter(([m]: unknown[]) => String(m).includes("the code gives 'flying', 'swimming' what to do, but the file has none of them"))).toHaveLength(1);
    });
});

describe('useStateMachine from a file: its arrows', () => {
    it('takes an arrow with after once the state has lasted that long, and draws a range from the game\'s random numbers', () => {
        const { life, frame } = running(fileOf(machine({ states: { a: { go: [{ after: 0.5, to: 'b' }] }, b: { go: [{ after: [1, 2], to: 'a' }] } } })));
        for (let i = 0; i < 25; i++) frame();
        expect(life().state).toBe('a');
        for (let i = 0; i < 10; i++) frame();
        expect(life().state).toBe('b');
        // How long it stayed, as the machine counted it, the frame it left included.
        let stayed = 0;
        let stayedFor = 0;
        life().onChange((_to, from) => {
            if (from === 'b') stayed = stayedFor;
        });
        for (let i = 0; i < 200 && life().state === 'b'; i++) {
            frame();
            if (life().state === 'b') stayedFor = life().time;
        }
        expect(life().state).toBe('a');
        expect(stayed).toBeGreaterThanOrEqual(1 - 1 / 60);
        expect(stayed).toBeLessThanOrEqual(2);
    });

    it('takes an arrow when its box reports, with what came with it read by its condition', () => {
        const { life, tell, frame } = running(fileOf(machine({ states: {
            a: { go: [{ when: { on: 'report', box: '', report: 'poked' }, if: [{ payload: 'hard', is: '==', value: true }], to: 'b' }] },
            b: {},
        } })));
        frame();
        tell({ hard: false });
        expect(life().state).toBe('a');
        tell({ hard: true });
        expect(life().state).toBe('b');
    });

    it('looks at an arrow with neither every frame, held by a store until it says so', () => {
        createGameStore({ key: 'hero', state: { lives: 2 } });
        const { life, frame } = running(fileOf(machine({ states: {
            a: { go: [{ if: [{ store: 'hero', field: 'lives', is: '<=', value: 0 }], to: 'dead' }] },
            dead: {},
        } })));
        frame();
        frame();
        expect(life().state).toBe('a');
        getGameStore('hero')!.set((state) => { (state as { lives: number }).lives = 0; });
        frame();
        expect(life().state).toBe('dead');
    });

    it('goes to one of several by their weights, and back to the one before', () => {
        const seen = new Set<string>();
        const { life, frame } = running(fileOf(machine({ states: {
            a: { go: [{ after: 0, to: [{ state: 'b', weight: 1 }, { state: 'c', weight: 1 }] }] },
            b: { go: [{ after: 0, back: true }] },
            c: { go: [{ after: 0, back: true }] },
        } })));
        for (let i = 0; i < 60; i++) {
            frame();
            seen.add(life().state);
        }
        expect([...seen].sort()).toEqual(['a', 'b', 'c']);
    });

    it('from any state, but those it leaves out and the one it goes to', () => {
        const { life, tell, frame } = running(fileOf(machine({
            states: { a: {}, b: {}, hurt: { go: [{ after: 0.1, back: true }] } },
            any: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'hurt', except: ['b'] }],
        })));
        frame();
        tell();
        expect(life().state).toBe('hurt');
        const changes: string[] = [];
        life().onChange((to, from) => changes.push(`${from}>${to}`));
        tell();
        expect(changes).toEqual([]);
        for (let i = 0; i < 10; i++) frame();
        expect(life().state).toBe('a');
        life().go('b');
        tell();
        expect(life().state).toBe('b');
    });

    it('an arrow to the state it is in comes in again', () => {
        let entered = 0;
        const { frame } = running(fileOf(machine({ states: { a: { go: [{ after: 0.1, to: 'a' }] } } })), { a: { onEnter: () => { entered += 1; } } });
        for (let i = 0; i < 20; i++) frame();
        expect(entered).toBeGreaterThanOrEqual(3);
    });

    it('does the arrow\'s steps, then leaves, then enters: the file\'s steps before the code\'s on the way in, after on the way out', () => {
        const log: string[] = [];
        createGameStore({ key: 'tally', state: { n: 0 } });
        registerScript('pig', () => ({ say: (params: { what?: string }) => { log.push(String(params.what)); } }), { actions: [{ name: 'say' }] });
        const call = (what: string) => ({ do: 'call', box: '', script: 'pig', action: 'say', params: { what } });
        const file = fileOf(machine({ states: {
            a: { exit: [call('file exit a')], go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'b', do: [call('arrow'), { do: 'store', store: 'tally', field: 'n', add: 1 }] }] },
            b: { enter: [call('file enter b')] },
        } }));
        const { store } = createTestGame({}, createFakeCanvas());
        let tell!: () => boolean;
        startTestScene(store, 'Level', () => {
            useScript('pig');
            tell = useReport('poked');
            useStateMachine(file, {
                a: { onExit: () => log.push('code exit a') },
                b: { onEnter: () => log.push('code enter b') },
            });
            return createScene();
        });
        frames(store)();
        tell();
        expect(log).toEqual(['arrow', 'code exit a', 'file exit a', 'file enter b', 'code enter b']);
        expect((getGameStore('tally')!.state as { n: number }).n).toBe(1);
    });

    it('runs the code\'s onUpdate first, and the arrows after it only while it stays', () => {
        const log: string[] = [];
        const FILE = machine({ states: { a: { go: [{ after: 0, to: 'c' }] }, b: {}, c: {} } });
        const sent = running(fileOf(FILE), { a: { onUpdate: () => { log.push('update a'); sent.life().go('b'); } } });
        sent.frame();
        expect(log).toEqual(['update a']);
        expect(sent.life().state).toBe('b');

        const stayed = running(fileOf(FILE), { a: { onUpdate: () => { log.push('update a again'); } } });
        stayed.frame();
        expect(stayed.life().state).toBe('c');
        expect(log).toEqual(['update a', 'update a again']);
    });

    it('waits for the player\'s actions, after the state\'s frame', () => {
        const JUMP: TActionMap = [{ name: 'jump', bindings: [{ type: 'key', key: 'x' }] }];
        const { life, frame } = running(fileOf(machine({ states: { a: { go: [{ when: { on: 'action', action: 'jump' }, to: 'b' }] }, b: {} } })), {}, JUMP);
        frame();
        globalThis.dispatchEvent(Object.assign(new Event('keydown'), { key: 'x' }));
        frame();
        frame();
        expect(life().state).toBe('b');
    });

    it('is told to a tool as any machine is', () => {
        const { store, life, tell, frame } = running(fileOf(machine({ states: { a: { go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'b' }] }, b: {} } })));
        const told: string[] = [];
        listenStateMachineChanges(store, ({ name, from, to }) => told.push(`${name}: ${from}>${to}`));
        frame();
        tell();
        expect(life().state).toBe('b');
        expect(told).toEqual(['life: null>a', 'life: a>b']);
    });

    it('says which file it is made from, to a tool', () => {
        const file = newMachineFile('machines/lamp.machine', '/machines/lamp.machine');
        file.doc = parseMachineDoc(machine({ states: { a: {} } }), file.src);
        file.status = 'ready';
        const { store } = createTestGame({}, createFakeCanvas());
        const root = startTestScene(store, 'Level', () => {
            useStateMachine(file, {}, { name: 'life' });
            useStateMachine('on', { on: {} }, { name: 'code' });
            return createScene();
        });
        frames(store)();
        expect(stateMachinesOf(root).map((m) => [m.name, m.file])).toEqual([['life', 'machines/lamp.machine'], ['code', null]]);
    });
});

describe('useStateMachine from a file: in a scene', () => {
    const FILE = machine({ states: {
        a: { go: [{ when: { on: 'click', box: '' }, to: 'b' }] },
        b: { go: [{ when: { on: 'report', box: 'Bell', report: 'rang' }, to: 'a' }] },
    } });
    const docWith = (): TSceneDoc => parseSceneDoc({
        format: SCENE_FORMAT, version: 1, name: 'Level', assets: [],
        root: { id: 'root', name: 'Level', transform: { x: 0, y: 0 }, components: [], children: [
            { id: 'p', name: 'Pig', transform: { x: 0, y: 0 }, components: [
                { type: 'sprite', id: 'ps', transform: { x: 50, y: 100 }, width: 20, height: 20 },
                { type: 'script', id: 'life', ref: 'pig', props: {} },
            ], children: [] },
            { id: 'b', name: 'Bell', transform: { x: 0, y: 0 }, components: [{ type: 'script', id: 'bell', ref: 'bell', props: {} }], children: [] },
        ] },
    }, 'scenes/level.scene');

    it('a click on its box and a report from another box take their arrows; saved, it opens where it was', () => {
        const file = fileOf(FILE);
        let life!: TStateMachine<string>;
        let ring!: () => boolean;
        registerScript('pig', () => { life = useStateMachine(file, {}, { name: 'life' }); });
        registerScript('bell', () => { ring = useReport('rang'); });
        const canvas = createFakeCanvas();
        const { store } = createTestGame({}, canvas);
        const root = startTestScene(store, 'Level', sceneFromDoc(docWith()));
        const frame = frames(store);
        frame();
        expect(life.state).toBe('a');
        const point = (type: string): void => {
            canvas.dispatchEvent(Object.assign(new Event(type), { clientX: 50, clientY: 100, button: 0, pointerId: 1, pointerType: 'mouse' }));
        };
        point('pointerdown'); point('pointerup'); frame();
        expect(life.state).toBe('b');
        ring();
        expect(life.state).toBe('a');
        life.go('b');
        frame();

        const saved = serializeScene(root);
        expect(saved.root.children.find((b) => b.name === 'Pig')!.data).toEqual([{ value: { state: 'b', time: expect.any(Number) }, by: 'life', machine: 'life' }]);
        const again = createTestGame({}, createFakeCanvas());
        registerScene(again.store, saved.name, sceneFromDoc(saved));
        startScene(again.store, saved.name);
        frames(again.store)();
        expect(life.state).toBe('b');
    });

    it('a scene loads the files it lists, and lists those its behaviours run when it is saved', async () => {
        const fetched: string[] = [];
        const spied = spyOn(globalThis, 'fetch').mockImplementation((async (src: string) => {
            fetched.push(src);
            return { ok: true, json: async () => FILE };
        }) as unknown as typeof fetch);
        try {
            let life!: TStateMachine<string>;
            registerScript('pig', (_self, props: { life?: unknown }) => { life = useStateMachine(useLoadMachine({ src: String(props.life) }), {}, { name: 'life' }); });
            registerScript('bell', () => {});
            const doc = docWith();
            doc.assets.push({ type: 'machine', key: '/machines/pig.machine', src: 'machines/pig.machine' });
            (doc.root.children[0]!.components.find((c) => c.type === 'script') as { props?: Record<string, unknown> }).props = { life: 'machines/pig.machine' };
            const { store } = createTestGame({}, createFakeCanvas());
            const root = startTestScene(store, 'Level', sceneFromDoc(parseSceneDoc(JSON.parse(JSON.stringify(doc)), 'scenes/level.scene')));
            // Listed by the scene and asked for by the behaviour: fetched once.
            expect(store.get('assets').machines.get('/machines/pig.machine')?.src).toBe('machines/pig.machine');
            await new Promise((resolve) => setTimeout(resolve, 0));
            frames(store)();
            expect(fetched).toEqual(['machines/pig.machine']);
            expect(life.state).toBe('a');
            expect(serializeScene(root).assets).toContainEqual({ type: 'machine', key: '/machines/pig.machine', src: 'machines/pig.machine' });

            // A scene that did not list it lists it once saved: its behaviour runs it.
            const plain = docWith();
            (plain.root.children[0]!.components.find((c) => c.type === 'script') as { props?: Record<string, unknown> }).props = { life: 'machines/pig.machine' };
            const other = createTestGame({}, createFakeCanvas());
            const again = startTestScene(other.store, 'Level', sceneFromDoc(plain));
            expect(serializeScene(again).assets.filter((a) => a.type === 'machine')).toEqual([{ type: 'machine', key: '/machines/pig.machine', src: 'machines/pig.machine' }]);
        } finally {
            spied.mockRestore();
        }
    });

    it('saved before its file came, it keeps where it will start: what go picked, or nothing', () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const late = newMachineFile('machines/late.machine', 'machines/late.machine');
        let life!: TStateMachine<string>;
        registerScript('pig', () => { life = useStateMachine(late, {}, { name: 'life' }); });
        registerScript('bell', () => {});
        const { store } = createTestGame({}, createFakeCanvas());
        const root = startTestScene(store, 'Level', sceneFromDoc(docWith()));
        frames(store)();
        const pigData = (): unknown => serializeScene(root).root.children.find((b) => b.name === 'Pig')!.data;
        expect(pigData()).toEqual([{ value: null, by: 'life', machine: 'life' }]);
        life.go('b');
        const saved = serializeScene(root);
        expect(pigData()).toEqual([{ value: { state: 'b', time: 0 }, by: 'life', machine: 'life' }]);

        const file = fileOf(FILE);
        registerScript('pig', () => { life = useStateMachine(file, {}, { name: 'life' }); });
        const again = createTestGame({}, createFakeCanvas());
        registerScene(again.store, saved.name, sceneFromDoc(saved));
        startScene(again.store, saved.name);
        frames(again.store)();
        expect(life.state).toBe('b');
        expect(warn).not.toHaveBeenCalled();
    });
});

describe('useStateMachine from a file: what the review found', () => {
    const refused = (raw: unknown): string => {
        try {
            parseMachineDoc(raw, 'machines/bad.machine');
        } catch (error) {
            return (error as Error).message;
        }
        return 'read';
    };

    it('refuses a state called __proto__, "except" on a state\'s own arrow, a version or an editor it cannot read', () => {
        expect(refused(JSON.parse('{"format":"nacatamalon-machine","start":"a","states":{"a":{},"__proto__":{}}}'))).toContain('"__proto__"');
        expect(refused(machine({ states: { a: {}, '@any': {} } }))).toContain('does not start with "@"');
        expect(refused(machine({ states: { a: { go: [{ after: 1, to: 'a', except: ['a'] }] } } }))).toContain('only an arrow from any state does');
        expect(refused(machine({ version: '2', states: { a: {} } }))).toContain('"version"');
        expect(refused(machine({ version: 0.5, states: { a: {} } }))).toContain('"version"');
        expect(refused(machine({ states: { a: {} }, editor: [1, 2] }))).toContain('"editor"');
        // The shapes it offers are the ones it takes.
        expect(refused(machine({ states: { a: { go: [{ when: { on: 'click' }, to: 'a' }] } } }))).toContain('{ on: "click", box }');
    });

    it('says the keys it does not know, and keeps each state left out once', () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        const doc = parseMachineDoc(machine({
            states: { a: { onEnter: [], go: [{ wen: { on: 'click', box: '' }, after: 1, to: 'a' }] }, b: {} },
            any: [{ after: 1, to: 'b', except: ['a', 'a'] }],
            colour: 'red',
        }), 'machines/typo.machine');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"wen"'));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"onEnter"'));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('"colour"'));
        expect(doc.any![0]!.except).toEqual(['a']);
    });

    it('what an arrow\'s steps set off waits until it has gone, and is then taken from there', () => {
        const { life, tell, frame } = running(fileOf(machine({
            states: { a: { go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'b', do: [{ do: 'report', report: 'x' }] }] }, b: {}, c: {} },
            any: [{ when: { on: 'report', box: '', report: 'x' }, to: 'c' }],
        })));
        frame();
        const changes: string[] = [];
        life().onChange((to, from) => changes.push(`${from}>${to}`));
        tell();
        expect(changes).toEqual(['a>b', 'b>c']);
        expect(life().state).toBe('c');
    });

    it('arrows that set one another off stop, and say so', () => {
        warn = spyOn(console, 'warn').mockImplementation(() => {});
        createGameStore({ key: 'tally', state: { n: 0 } });
        const loop = { when: { on: 'report', box: '', report: 'poked' }, do: [{ do: 'store', store: 'tally', field: 'n', add: 1 }, { do: 'report', report: 'poked' }] };
        const { tell, frame } = running(fileOf(machine({ states: { a: { go: [{ ...loop, to: 'b' }] }, b: { go: [{ ...loop, to: 'a' }] } } })));
        frame();
        tell();
        const n = (getGameStore('tally')!.state as { n: number }).n;
        expect(n).toBeGreaterThan(1);
        expect(n).toBeLessThanOrEqual(40);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('set one another off'));
    });

    it('back goes to the last other state, even after the state came in again', () => {
        const { life, tell, frame } = running(fileOf(machine({ states: {
            a: { go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'hurt' }] },
            hurt: { go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'hurt' }, { after: 0.5, back: true }] },
        } })));
        frame();
        tell();
        tell();
        expect(life().state).toBe('hurt');
        for (let i = 0; i < 40; i++) frame();
        expect(life().state).toBe('a');
    });

    it('a step of the arrow that sends it elsewhere leaves it there', () => {
        let life!: TStateMachine<string>;
        registerScript('pig', () => ({ flee: () => { life.go('c'); } }), { actions: [{ name: 'flee' }] });
        const file = fileOf(machine({ states: {
            a: { go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'b', do: [{ do: 'call', box: '', script: 'pig', action: 'flee' }] }] },
            b: {}, c: {},
        } }));
        const { store } = createTestGame({}, createFakeCanvas());
        let tell!: () => boolean;
        startTestScene(store, 'Level', () => {
            useScript('pig');
            tell = useReport('poked');
            life = useStateMachine(file, {});
            return createScene();
        });
        frames(store)();
        tell();
        expect(life.state).toBe('c');
    });
});

describe('useStateMachine from a file: saved again while the game runs', () => {
    /** A file fetched from the site, as the game keeps one. */
    const fetchedFile = (raw: unknown): TMachineFile => {
        const file = newMachineFile('machines/test.machine', '/machines/test.machine');
        file.doc = parseMachineDoc(raw, file.src);
        file.status = 'ready';
        return file;
    };
    it('takes the new arrows on its next frame, staying in its state', () => {
        const file = fetchedFile(machine({ states: { a: { go: [{ after: 10, to: 'b' }] }, b: {} } }));
        const { store, life, frame } = running(file);
        store.get('assets').machines.set(file.key, file);
        frame();
        expect(life().state).toBe('a');
        const changed = replaceMachineDoc(store, '/machines/test.machine', parseMachineDoc(machine({ states: { a: { go: [{ after: 0.1, to: 'c' }] }, b: {}, c: {} } }), file.src));
        expect(changed).toBe(1);
        const changes: string[] = [];
        life().onChange((to, from) => changes.push(`${from}>${to}`));
        for (let i = 0; i < 12; i++) frame();
        expect(changes).toEqual(['a>c']);
    });

    it('leaves a state the new file has not got, its way out done, for the new start', () => {
        const log: string[] = [];
        const file = fetchedFile(machine({ states: { a: { go: [{ after: 0, to: 'b' }] }, b: {} } }));
        const { store, life, frame } = running(file, {
            b: { onExit: () => log.push('exit b') },
            c: { onEnter: () => log.push('enter c') },
        });
        store.get('assets').machines.set(file.key, file);
        frame();
        frame();
        expect(life().state).toBe('b');
        replaceMachineDoc(store, 'machines/test.machine', parseMachineDoc(machine({ start: 'c', states: { a: {}, c: {} } }), file.src));
        frame();
        expect(life().state).toBe('c');
        // The state it left is not one of its states any more.
        expect(life().previous).toBeNull();
        expect(log).toEqual(['exit b', 'enter c']);
    });

    it('the new start is told as any change, and what the old way out sets off waits until it is there', () => {
        const file = fetchedFile(machine({ states: {
            a: { go: [{ after: 0, to: 'b' }] },
            b: { exit: [{ do: 'report', report: 'poked' }], go: [{ when: { on: 'report', box: '', report: 'poked' }, to: 'a' }] },
        } }));
        const log: string[] = [];
        const { store, life, frame } = running(file, {
            a: { onEnter: () => log.push('enter a') },
            b: { onExit: () => log.push('exit b') },
            c: { onEnter: () => log.push('enter c') },
        });
        store.get('assets').machines.set(file.key, file);
        frame();
        frame();
        expect(life().state).toBe('b');
        log.length = 0;
        const changes: string[] = [];
        life().onChange((to, from) => changes.push(`${from}>${to}`));
        replaceMachineDoc(store, file.src, parseMachineDoc(machine({ start: 'c', states: { a: {}, c: {} } }), file.src));
        frame();
        expect(log).toEqual(['exit b', 'enter c']);
        expect(changes).toEqual(['b>c']);
        expect(life().state).toBe('c');
        expect(life().previous).toBeNull();
    });

    it('back never goes to a state the new file has not got', () => {
        const file = fetchedFile(machine({ states: { a: { go: [{ after: 0, to: 'b' }] }, b: { go: [{ after: 0.2, back: true }] } } }));
        const { store, life, frame } = running(file);
        store.get('assets').machines.set(file.key, file);
        frame();
        frame();
        expect(life().state).toBe('b');
        replaceMachineDoc(store, file.src, parseMachineDoc(machine({ start: 'b', states: { b: { go: [{ after: 0.2, back: true }] }, z: {} } }), file.src));
        for (let i = 0; i < 30; i++) frame();
        expect(store.get('loop').failure).toBeNull();
        expect(life().state).toBe('b');
    });
});
