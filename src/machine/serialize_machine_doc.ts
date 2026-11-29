import { MACHINE_FORMAT, MACHINE_VERSION } from './types/t_machine_doc';
import type { TMachineDoc, TMachineState } from './types/t_machine_doc';

const line = (value: unknown): string => JSON.stringify(value);

/**
 * Writes a state machine back out as the text of a `.machine` file, for a tool that saves one.
 *
 * Each state on lines of its own, and each arrow and each step on one line, so a change of one is one
 * line to review. What is not there (a state with no `exit`, an arrow with no `if`) is not written.
 * What a tool keeps (`editor`) is written back as it was.
 *
 * @param doc - The machine.
 * @returns The file's text.
 *
 * @example
 * ```ts
 * import { parseMachineDoc } from 'nacatamalon/files';
 * import { serializeMachineDoc } from 'nacatamalon/authoring';
 *
 * declare const text: string;
 *
 * const lamp = parseMachineDoc(JSON.parse(text), 'machines/lamp.machine');
 * lamp.states.off!.go = [{ after: 2, to: 'on' }];
 * const written = serializeMachineDoc(lamp);
 * ```
 *
 * @category State
 * @since 1.0.0
 * @author Francisco Pereira Alvarado
 */
export const serializeMachineDoc = (doc: TMachineDoc): string => {
    const list = (items: readonly unknown[] | undefined, indent: string): string =>
        items === undefined || items.length === 0 ? '[]' : `[\n${items.map((item) => `${indent}    ${line(item)}`).join(',\n')}\n${indent}]`;
    const state = (name: string, s: TMachineState): string => {
        const fields = [
            ...(s.enter && s.enter.length > 0 ? [`            "enter": ${list(s.enter, '            ')}`] : []),
            ...(s.exit && s.exit.length > 0 ? [`            "exit": ${list(s.exit, '            ')}`] : []),
            ...(s.go && s.go.length > 0 ? [`            "go": ${list(s.go, '            ')}`] : []),
        ];
        return fields.length === 0 ? `        ${line(name)}: {}` : `        ${line(name)}: {\n${fields.join(',\n')}\n        }`;
    };
    const names = Object.keys(doc.states);
    return [
        '{',
        `    "format": ${line(MACHINE_FORMAT)},`,
        `    "version": ${MACHINE_VERSION},`,
        `    "start": ${line(doc.start)},`,
        `    "states": {\n${names.map((name) => state(name, doc.states[name]!)).join(',\n')}\n    }${doc.any && doc.any.length > 0 || doc.editor ? ',' : ''}`,
        ...(doc.any && doc.any.length > 0 ? [`    "any": ${list(doc.any, '    ')}${doc.editor ? ',' : ''}`] : []),
        ...(doc.editor ? [`    "editor": ${JSON.stringify(doc.editor, null, 4).replace(/\n/g, '\n    ')}`] : []),
        '}',
        '',
    ].join('\n');
};
