import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { createFrameContext } from '../src/game/loop/create_frame_context';
import { createScene } from '../src/scene/create_scene';
import { registerScene, startScene } from '../src/scene';
import { destroy } from '../src/destroy/destroy';
import { tick } from '../src/game/loop/tick';
import { useData } from '../src/hooks/state/use_data';
import { useStateMachine } from '../src/hooks/state/use_state_machine';
import { useSpawn } from '../src/hooks/spawn/use_spawn';
import { useScript } from '../src/hooks/script/use_script';
import { registerScript, clearScripts } from '../src/scripts';
import { serializeScene, sceneFromDoc } from '../src/scene/document';
import { stateMachinesOf, onStateMachineChange } from '../src/extend/state_machines';
import { createFakeCanvas, createTestGame, startTestScene } from './helpers/test_game';
import type { TStateMachine, TStateMachineChange } from '../src/hooks/state/use_state_machine';
import type { TSceneDoc } from '../src/scene/document';
import type { TRuntimeStore } from '../src/store';

/**
 * A machine's name: what a tool sees of its machines (`stateMachinesOf`), every change of state
 * told as it happens (`onStateMachineChange`), and a saved machine found again by its name rather
 * than by its place among the object's state.
 */

(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

const frames = (store: TRuntimeStore) => {
    const ctx = createFrameContext();
    let now = 0;
    return (): void => {
        const prev = now;
        now += 16;
        tick(store, ctx, now, prev);
    };
};

const save = (body: () => void): TSceneDoc => {
    const { store } = createTestGame({}, createFakeCanvas());
    const frame = frames(store);
    const root = startTestScene(store, 'Level', () => {
        body();
        return createScene();
    });
    frame();
    frame();
    return serializeScene(root);
};

const open = (doc: TSceneDoc) => {
    const { store } = createTestGame({}, createFakeCanvas());
    registerScene(store, doc.name, sceneFromDoc(doc));
    const root = startScene(store, doc.name);
    return { root, frame: frames(store) };
};

let spied: ReturnType<typeof spyOn> | null = null;
afterEach(() => {
    spied?.mockRestore();
    spied = null;
    clearScripts();
});

describe('stateMachinesOf', () => {
    it('lists the machines of an object, with their names, states and the one each is in', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        let life!: TStateMachine<'rest' | 'walk'>;
        const root = startTestScene(store, 'Level', () => {
            life = useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' });
            useStateMachine('calm', { calm: {}, angry: {} });
            return createScene();
        });
        frame();
        life.go('walk');

        const machines = stateMachinesOf(root);
        expect(machines.map((m) => [m.name, m.states, m.state, m.active, m.inside, m.by])).toEqual([
            ['life', ['rest', 'walk'], 'walk', true, null, undefined],
            ['', ['calm', 'angry'], 'calm', true, null, undefined],
        ]);
        expect(machines[0]!.previous).toBe('rest');
    });

    it('says which machine one lives inside, and in which of its states', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const root = startTestScene(store, 'Level', () => {
            const guard = useStateMachine('calm', { calm: {}, combat: {} }, { name: 'guard' });
            useStateMachine('approach', { approach: {}, swing: {} }, { name: 'combat', parent: guard, state: 'combat' });
            return createScene();
        });
        frame();
        const inner = stateMachinesOf(root)[1]!;
        expect(inner.inside).toEqual({ box: root, name: 'guard', state: 'combat' });
        expect(inner.active).toBe(false);
    });

    it('says which behaviour made it', () => {
        registerScript('pig', () => { useStateMachine('rest', { rest: {} }, { name: 'life' }); });
        const { store } = createTestGame({}, createFakeCanvas());
        const root = startTestScene(store, 'Level', () => {
            useScript('pig');
            return createScene();
        });
        expect(stateMachinesOf(root)[0]!.by).toBe(root.scripts[0]!.id);
    });

    it('takes a machine to another state through the machine it hands over', () => {
        const log: string[] = [];
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const root = startTestScene(store, 'Level', () => {
            useStateMachine('rest', { rest: {}, hurt: { onEnter: () => log.push('hurt') } }, { name: 'life' });
            return createScene();
        });
        frame();
        stateMachinesOf(root)[0]!.machine.go('hurt');
        expect(log).toEqual(['hurt']);
        expect(stateMachinesOf(root)[0]!.state).toBe('hurt');
    });

    it('forgets the machines of an object that is gone', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        let piece!: ReturnType<ReturnType<typeof useSpawn>>;
        startTestScene(store, 'Level', () => {
            piece = useSpawn(function Piece() { useStateMachine('a', { a: {} }); })();
            return createScene();
        });
        frame();
        expect(stateMachinesOf(piece)).toHaveLength(1);
        destroy(piece);
        frame();
        expect(stateMachinesOf(piece)).toHaveLength(0);
    });
});

describe('onStateMachineChange', () => {
    it('tells every change as it happens: in on the first frame, then each go', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const told: string[] = [];
        onStateMachineChange(store, ({ name, from, to }) => told.push(`${name}: ${from} > ${to}`));
        let life!: TStateMachine<'rest' | 'walk'>;
        startTestScene(store, 'Level', () => {
            life = useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' });
            return createScene();
        });
        expect(told).toEqual([]);
        frame();
        life.go('walk');
        life.go('walk');
        life.go('walk', { restart: true });
        expect(told).toEqual(['life: null > rest', 'life: rest > walk', 'life: walk > walk']);
    });

    it('tells a machine inside another coming in and going out with it', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const told: string[] = [];
        onStateMachineChange(store, ({ name, from, to }) => told.push(`${name}: ${from} > ${to}`));
        let guard!: TStateMachine<'calm' | 'combat'>;
        startTestScene(store, 'Level', () => {
            guard = useStateMachine('calm', { calm: {}, combat: {} }, { name: 'guard' });
            useStateMachine('approach', { approach: {}, swing: {} }, { name: 'moves', parent: guard, state: 'combat' });
            return createScene();
        });
        frame();
        guard.go('combat');
        guard.go('calm');
        expect(told).toEqual([
            'guard: null > calm',
            'guard: calm > combat', 'moves: null > approach',
            'moves: approach > null', 'guard: combat > calm',
        ]);
    });

    it('tells the others when one listener throws, and stops telling one that stopped listening', () => {
        spied = spyOn(console, 'error').mockImplementation(() => {});
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const told: TStateMachineChange[] = [];
        onStateMachineChange(store, () => { throw new Error('boom'); });
        const stop = onStateMachineChange(store, (change) => told.push(change));
        let m!: TStateMachine<'a' | 'b'>;
        const root = startTestScene(store, 'Level', () => {
            m = useStateMachine('a', { a: {}, b: {} });
            return createScene();
        });
        frame();
        expect(told).toHaveLength(1);
        expect(told[0]!.box).toBe(root);
        expect(spied).toHaveBeenCalledWith(expect.stringContaining('[NacatamalOn] onStateMachineChange: a listener threw.'), expect.any(Error));
        stop();
        m.go('b');
        expect(told).toHaveLength(1);
    });

    it('tells nothing of another game', () => {
        const a = createTestGame({}, createFakeCanvas());
        const b = createTestGame({}, createFakeCanvas());
        const told: string[] = [];
        onStateMachineChange(a.store, ({ to }) => told.push(String(to)));
        startTestScene(b.store, 'Level', () => {
            useStateMachine('a', { a: {} });
            return createScene();
        });
        frames(b.store)();
        expect(told).toEqual([]);
    });
});

describe('onStateMachineChange: what it tells, and when', () => {
    it('tells a change even when the state entered destroys the object, and before what its onEnter does', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const told: string[] = [];
        onStateMachineChange(store, ({ name, from, to }) => told.push(`${name}: ${from} > ${to}`));
        let lever!: TStateMachine<'off' | 'on'>;
        let piece!: ReturnType<ReturnType<typeof useSpawn>>;
        startTestScene(store, 'Level', () => {
            const door = useStateMachine('shut', { shut: {}, open: {} }, { name: 'door' });
            lever = useStateMachine('off', { off: {}, on: { onEnter: () => door.go('open') } }, { name: 'lever' });
            piece = useSpawn(function Bomb() {
                const self = useStateMachine('ticking', { ticking: {}, boom: { onEnter: () => destroy(piece) } }, { name: 'bomb' });
                return { boom: () => self.go('boom') };
            })();
            return createScene();
        });
        frame();
        told.length = 0;
        lever.go('on');
        (piece.api as { boom: () => void }).boom();
        expect(told).toEqual(['lever: off > on', 'door: shut > open', 'bomb: ticking > boom']);
    });

    it('tells a machine going out when its object is destroyed', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        const told: string[] = [];
        onStateMachineChange(store, ({ name, from, to }) => told.push(`${name}: ${from} > ${to}`));
        let piece!: ReturnType<ReturnType<typeof useSpawn>>;
        startTestScene(store, 'Level', () => {
            piece = useSpawn(function Guard() { useStateMachine('calm', { calm: {} }, { name: 'guard' }); })();
            return createScene();
        });
        frame();
        destroy(piece);
        frame();
        expect(told).toEqual(['guard: null > calm', 'guard: calm > null']);
    });

    it('does not list a machine whose parent machine is gone with another piece', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const frame = frames(store);
        let a!: ReturnType<ReturnType<typeof useSpawn>>;
        let b!: ReturnType<ReturnType<typeof useSpawn>>;
        startTestScene(store, 'Level', () => {
            let guard!: TStateMachine<'calm' | 'combat'>;
            a = useSpawn(function A() { guard = useStateMachine('calm', { calm: {}, combat: {} }, { name: 'guard' }); })();
            b = useSpawn(function B() { useStateMachine('x', { x: {} }, { name: 'inner', parent: guard, state: 'calm' }); })();
            return createScene();
        });
        frame();
        expect(stateMachinesOf(b).map((m) => [m.name, m.inside?.box])).toEqual([['inner', a]]);
        destroy(a);
        frame();
        expect(stateMachinesOf(b)).toEqual([]);
    });
});

describe('a machine saved by its name', () => {
    it('writes its name with what it saves', () => {
        registerScript('pig', () => { useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' }); });
        const doc = save(() => useScript('pig'));
        expect(doc.root.data).toHaveLength(1);
        expect(doc.root.data![0]!.machine).toBe('life');
    });

    it('is found by its name when a useData has come before it since it was saved', () => {
        let life!: TStateMachine<'rest' | 'walk'>;
        registerScript('pig', () => {
            life = useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' });
            life.go('walk');
        });
        const doc = save(() => useScript('pig'));

        let hunger!: { value: number };
        clearScripts();
        registerScript('pig', () => {
            [hunger] = useData(0.5);
            life = useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' });
        });
        open(doc);
        expect(life.state).toBe('walk');
        expect(hunger.value).toBe(0.5);
    });

    it('two machines of one object each get back their own', () => {
        let a!: TStateMachine<'x' | 'y'>;
        let b!: TStateMachine<'x' | 'y'>;
        const body = (): void => {
            a = useStateMachine('x', { x: {}, y: {} }, { name: 'legs' });
            b = useStateMachine('x', { x: {}, y: {} }, { name: 'arms' });
        };
        const doc = save(() => {
            body();
            b.go('y');
        });
        // Opened with the two the other way round.
        open({ ...doc, root: { ...doc.root, data: [...doc.root.data!].reverse() } });
        expect([a.state, b.state]).toEqual(['x', 'y']);
    });

    it('in a file from before machines had names, finds the entry that holds one of its states', () => {
        // Saved by an older engine, positionally and with no name: a useData's value, then the machine's.
        let life!: TStateMachine<'rest' | 'walk'>;
        let hunger!: { value: number };
        registerScript('pig', () => {
            [hunger] = useData(0);
            useStateMachine('rest', { rest: {}, walk: {} });
        });
        const doc = save(() => useScript('pig'));
        const by = doc.root.components.find((component) => component.type === 'script')!.id;
        doc.root.data = [{ value: 0.25, by }, { value: { state: 'walk', time: 1 }, by }];

        // The machine now asks before the useData: it still finds its own, and the useData its own.
        clearScripts();
        registerScript('pig', () => {
            life = useStateMachine('rest', { rest: {}, walk: {} });
            [hunger] = useData(0);
        });
        open(doc);
        expect(life.state).toBe('walk');
        expect(hunger.value).toBe(0.25);
    });

    it('keeps a machine nobody asks for any more, still marked as one, for when it is back', () => {
        registerScript('pig', () => { useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' }).go('walk'); });
        const doc = save(() => useScript('pig'));
        clearScripts();
        registerScript('pig', () => { useData('new'); });
        const { root } = open(doc);
        const again = serializeScene(root).root.data!;
        expect(again.find((entry) => entry.machine === 'life')?.value).toEqual(expect.objectContaining({ state: 'walk' }));
        expect(again.find((entry) => entry.machine === undefined)?.value).toBe('new');
    });

    it('needs a parent and its state together, and says which one is missing', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        expect(() => startTestScene(store, 'Level', () => {
            const guard = useStateMachine('calm', { calm: {}, combat: {} });
            // @ts-expect-error: a parent without the state of it it lives in.
            useStateMachine('a', { a: {} }, { parent: guard });
            return createScene();
        })).toThrow("[NacatamalOn] useStateMachine: it was given a parent but not the state of it it lives in. Give both: { parent: guard, state: 'combat' }.");
    });

    it('in a file from before names, a machine whose saved state is gone still takes its own entry', () => {
        spied = spyOn(console, 'warn').mockImplementation(() => {});
        let machine!: TStateMachine<'a' | 'b'>;
        let n!: { value: number };
        registerScript('pig', () => {
            machine = useStateMachine('a', { a: {}, b: {} });
            [n] = useData(0);
        });
        const doc = save(() => useScript('pig'));
        const by = doc.root.components.find((component) => component.type === 'script')!.id;
        doc.root.data = [{ value: { state: 'gone', time: 2 }, by }, { value: 7, by }];
        open(doc);
        expect(machine.state).toBe('a');
        expect(n.value).toBe(7);
        expect(spied).toHaveBeenCalledWith(expect.stringContaining("it was saved in 'gone'"));
    });

    it('in a file from before names, two machines each take their own place', () => {
        spied = spyOn(console, 'warn').mockImplementation(() => {});
        let first!: TStateMachine<'x' | 'y'>;
        let second!: TStateMachine<'y' | 'z'>;
        registerScript('pig', () => {
            first = useStateMachine('x', { x: {}, y: {} });
            second = useStateMachine('z', { y: {}, z: {} });
        });
        const doc = save(() => useScript('pig'));
        const by = doc.root.components.find((component) => component.type === 'script')!.id;
        doc.root.data = [{ value: { state: 'q', time: 0 }, by }, { value: { state: 'y', time: 0 }, by }];
        open(doc);
        expect([first.state, second.state]).toEqual(['x', 'y']);
    });

    it('given a name since it was saved without one, it still gets its state back, and only once', () => {
        let life!: TStateMachine<'rest' | 'walk'>;
        registerScript('pig', () => { useStateMachine('rest', { rest: {}, walk: {} }).go('walk'); });
        const doc = save(() => useScript('pig'));
        expect(doc.root.data![0]!.machine).toBe('');
        clearScripts();
        registerScript('pig', () => { life = useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' }); });
        const { root } = open(doc);
        expect(life.state).toBe('walk');
        expect(serializeScene(root).root.data!.map((entry) => entry.machine)).toEqual(['life']);
    });

    it('a named machine added before an unnamed one already saved leaves it its state', () => {
        spied = spyOn(console, 'warn').mockImplementation(() => {});
        let patrol!: TStateMachine<'guard' | 'patrol'>;
        let life!: TStateMachine<'rest' | 'walk'>;
        registerScript('pig', () => { useStateMachine('guard', { guard: {}, patrol: {} }).go('patrol'); });
        const doc = save(() => useScript('pig'));
        clearScripts();
        registerScript('pig', () => {
            life = useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' });
            patrol = useStateMachine('guard', { guard: {}, patrol: {} });
        });
        const { root } = open(doc);
        expect(patrol.state).toBe('patrol');
        expect(life.state).toBe('rest');
        // The named one is not told about a state that was never its own.
        expect(spied).not.toHaveBeenCalled();
        expect(serializeScene(root).root.data!.map((entry) => entry.machine).sort()).toEqual(['', 'life']);
    });

    it('two unnamed machines saved, a named one added before them: each unnamed gets its own back', () => {
        let first!: TStateMachine<'a' | 'b'>;
        let second!: TStateMachine<'x' | 'y'>;
        registerScript('pig', () => {
            useStateMachine('a', { a: {}, b: {} }).go('b');
            useStateMachine('x', { x: {}, y: {} }).go('y');
        });
        const doc = save(() => useScript('pig'));
        clearScripts();
        registerScript('pig', () => {
            useStateMachine('rest', { rest: {}, walk: {} }, { name: 'life' });
            first = useStateMachine('a', { a: {}, b: {} });
            second = useStateMachine('x', { x: {}, y: {} });
        });
        open(doc);
        expect([first.state, second.state]).toEqual(['b', 'y']);
    });
});
