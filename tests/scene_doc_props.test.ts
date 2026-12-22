import { afterEach, describe, expect, it } from 'bun:test';
import { parseRules } from '../src/rules/parse_rules';
import { parseSceneDoc, registerScene, sceneFromDoc } from '../src/scene';
import { startScene } from '../src/scene/start_scene';
import { createScene } from '../src/scene/create_scene';
import { useScene } from '../src/hooks/scene/use_scene';
import { clearScripts, registerScript } from '../src/scripts';
import { createFakeCanvas, createTestGame } from './helpers/test_game';
import type { TSceneHandle } from '../src/hooks/scene/use_scene';

(globalThis as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;
afterEach(clearScripts);

/** A scene of a file opened with props: what the behaviours on its top box are given. */
describe('a scene document opened with props', () => {
    const doc = () => parseSceneDoc({
        format: 'nacatamalon-scene', version: 1, name: 'Level', assets: [],
        root: { id: 'root', name: 'Level', transform: null, components: [{ type: 'script', id: 's', ref: 'level', props: { level: 1, door: 'start' } }],
            children: [{ id: 'c', name: 'Child', transform: null, components: [{ type: 'script', id: 't', ref: 'child', props: { level: 7 } }], children: [] }] },
    }, 'level.scene');

    it('gives them to its top box, that time only, and again on a restart', () => {
        const { store } = createTestGame({}, createFakeCanvas());
        const seen: unknown[] = [];
        let scene!: TSceneHandle;
        registerScript('level', (_self, props) => { scene = useScene(); seen.push({ ...props }); }, [{ key: 'level', type: 'number', default: 1 }]);
        registerScript('child', (_self, props) => { seen.push(props.level); });
        const source = doc();
        const before = JSON.stringify(source);
        registerScene(store, 'Menu', () => { scene = useScene(); return createScene(); });
        registerScene(store, 'Level', sceneFromDoc(source));
        startScene(store, 'Menu');
        scene.change('Level', { props: { level: 3, junk: { a: 1 } } });
        expect(seen).toEqual([{ level: 3, door: 'start' }, 7]);
        scene.restart('Level');
        expect(seen.slice(2)).toEqual([{ level: 3, door: 'start' }, 7]);
        scene.change('Menu');
        scene.change('Level');
        expect(seen.slice(4)).toEqual([{ level: 1, door: 'start' }, 7]);
        expect(JSON.stringify(source)).toBe(before);
    });

    it('a rule says them', () => {
        const rule = { id: 'a', when: { on: 'start' }, do: [{ do: 'scene', scene: 'Level', props: { level: 2, bad: null } }] };
        expect(parseRules([rule])[0]!.do).toEqual([{ do: 'scene', scene: 'Level', props: { level: 2 } }]);
    });
});
