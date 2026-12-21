import { describe, expect, it } from 'bun:test';
import path from 'node:path';
import ts from 'typescript';
import * as CONST from '../src/CONST';

/**
 * A browser keeps the objects written `{ x, y, … }` with as many fields in the same way, numbers stored
 * as numbers, for as long as all of them hold numbers. One `{ x: false, y: false }` anywhere, made once
 * as the engine loads, has it store the `x` and `y` of all the others as objects from then on: a scene of texts
 * cost 26 % more for a constant it never used. So what is not a number goes by other names (`across`,
 * `down`), or is written `y` first where the names have to stay. A map filled in by name, whose names may
 * be an `x` and a `y`, has no prototype (`Object.create(null)`).
 *
 * Nor is one of them frozen: a single frozen `{ x, y }`, anywhere, made the letters of every text slower
 * to read (the same scene, 14 % more). What must not be written into says so with its type (`readonly`).
 *
 * It catches what is written out, which is how both that slowed every game came in. It does not follow
 * an object filled in later, the order each branch of a conditional copy makes its fields in, nor an
 * optional field that is there and holds `undefined`.
 */
const ALLOWED = [
    // A panel's mode, one for each axis: what a game and a scene file write themselves, saved back in
    // that order.
    /^src\/gameobjects\/nine_slice\/create_nine_slice\.ts:\d+ \{ x: options\.mode\.x, /,
    /^src\/scene\/document\/parse_scene_doc\.ts:\d+ \{ x: asOneOf\(axes\.x, NINE_SLICE_MODES, /,
    /^src\/scene\/document\/scene_from_doc\.ts:\d+ \{ \.\.\.component\.mode \}$/,
    /^src\/scene\/document\/serialize_scene\.ts:\d+ \{ \.\.\.mode \}$/,
];

const isNumber = (type: ts.Type): boolean =>
    type.isUnion() ? type.types.every(isNumber) : (type.flags & ts.TypeFlags.NumberLike) !== 0;

type TField = { name: string; number: boolean };

/**
 * The fields an object literal makes, in the order it makes them: a spread's, then, are those of what it
 * copies. One written twice holds a number only if both were: the first is kept, even for an instant.
 */
const fieldsOf = (literal: ts.ObjectLiteralExpression, checker: ts.TypeChecker): TField[] => {
    const fields = new Map<string, boolean>();
    const write = (name: string, number: boolean): void => {
        fields.set(name, number && fields.get(name) !== false);
    };
    for (const property of literal.properties) {
        if (ts.isSpreadAssignment(property)) {
            // Each of the objects it may be copying, on its own: `...(moved ? { x } : {})`.
            const from = checker.getNonNullableType(checker.getTypeAtLocation(property.expression));
            for (const copied of (from.isUnion() ? from.types : [from]).flatMap((one) => checker.getPropertiesOfType(one))) {
                const type = checker.getTypeOfSymbolAtLocation(copied, property);
                // One that may be missing is not copied when it is.
                const missing = (copied.flags & ts.SymbolFlags.Optional) !== 0;
                const held = (type.isUnion() ? type.types : [type]).filter((one) => !missing || (one.flags & ts.TypeFlags.Undefined) === 0);
                if (held.length > 0) write(copied.name, held.every(isNumber));
            }
            continue;
        }
        // Quoted, or worked out from a constant, it is the same field.
        const named = property.name;
        const computed = ts.isComputedPropertyName(named) ? checker.getTypeAtLocation(named.expression) : null;
        const name = computed !== null ? (computed.isStringLiteral() ? computed.value : '')
            : ts.isIdentifier(named) || ts.isStringLiteralLike(named) ? named.text : '';
        const value = ts.isPropertyAssignment(property) ? property.initializer
            : ts.isShorthandPropertyAssignment(property) ? property.name : null;
        write(name, value !== null && isNumber(checker.getTypeAtLocation(value)));
    }
    return [...fields].map(([name, number]) => ({ name, number }));
};

/** Where `file` writes an object from `x` on with an `x`, a `y` or a `z` that is not a number, and how many it writes. */
const lookIn = (file: ts.SourceFile, checker: ts.TypeChecker): { seen: number; found: string[] } => {
    const found: string[] = [];
    let seen = 0;
    const look = (node: ts.Node): void => {
        if (ts.isObjectLiteralExpression(node)) {
            const fields = fieldsOf(node, checker);
            if (fields[0]?.name === 'x') {
                seen += 1;
                const end = fields.findIndex((field) => !['x', 'y', 'z'].includes(field.name));
                if (fields.slice(0, end < 0 ? 3 : end).some((field) => !field.number)) {
                    found.push(`${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1} ${node.getText(file).slice(0, 80)}`);
                }
            }
        }
        ts.forEachChild(node, look);
    };
    look(file);
    return { seen, found };
};

/** Where `file` freezes an object it writes from `x` on. */
const frozenIn = (file: ts.SourceFile, checker: ts.TypeChecker): string[] => {
    const found: string[] = [];
    const look = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && /^Object\.(freeze|seal|preventExtensions)$/.test(node.expression.getText(file))) {
            let given: ts.Expression | undefined = node.arguments[0];
            while (given !== undefined && (ts.isAsExpression(given) || ts.isSatisfiesExpression(given) || ts.isParenthesizedExpression(given))) given = given.expression;
            if (given !== undefined && ts.isObjectLiteralExpression(given) && fieldsOf(given, checker)[0]?.name === 'x') {
                found.push(`${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1} ${node.getText(file).slice(0, 80)}`);
            }
        }
        ts.forEachChild(node, look);
    };
    look(file);
    return found;
};

describe('objects written { x, y }', () => {
    it('hold numbers and nothing else, and are not frozen', () => {
        const root = path.resolve(import.meta.dir, '..');
        const { config } = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
        const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root);
        const src = path.join(root, 'src') + path.sep;
        const program = ts.createProgram(parsed.fileNames.filter((name) => path.resolve(name).startsWith(src)), parsed.options);
        const checker = program.getTypeChecker();
        const found: string[] = [];
        const frozen: string[] = [];
        let seen = 0;

        for (const file of program.getSourceFiles()) {
            const name = path.relative(root, file.fileName).split(path.sep).join('/');
            if (!name.startsWith('src/')) continue;
            const here = lookIn(file, checker);
            seen += here.seen;
            found.push(...here.found.map((at) => `${name}:${at}`));
            frozen.push(...frozenIn(file, checker).map((at) => `${name}:${at}`));
        }

        expect(seen).toBeGreaterThan(100);
        expect(found.filter((at) => !ALLOWED.some((allowed) => allowed.test(at)))).toEqual([]);
        expect(frozen).toEqual([]);
    }, 60_000);

    it('are not among the constants, which are frozen all the way down', () => {
        const found: string[] = [];
        const look = (value: unknown, at: string): void => {
            if (value === null || typeof value !== 'object') return;
            if (Object.keys(value)[0] === 'x') found.push(at);
            for (const [name, inner] of Object.entries(value)) look(inner, `${at}.${name}`);
        };
        for (const [name, group] of Object.entries(CONST)) look(group, name);
        expect(Object.keys(CONST).length).toBeGreaterThan(3);
        expect(found).toEqual([]);
    });

    it('are found with their names quoted, worked out, in short or copied', () => {
        const text = "const y = 'a'; const n = 1; const all = [{ x: 0, 'y': false }, { 'x': false, y: false }, { x: 0, y }, { x: null }, { x: n, y: 2, z: 3 }, { y: false, x: false }, { x: 1, name: 'a' }, { x: 0, ['y']: false }]; const v = { x: false, y: false }; const w = { x: 1, y: 2 }; const copies = [{ ...v }, { ...w }, { ...v, x: 1, y: 2 }, { y: 1, ...v }]; const some = (a: { x: number | null; y: number }, b: { x?: number; y?: number }) => [{ ...a }, { ...b }, { ...(n > 0 ? { x: n } : {}), y: 1 }];";
        const file = ts.createSourceFile('a.ts', text, ts.ScriptTarget.ESNext, true);
        const program = ts.createProgram(['a.ts'], { noLib: true, strict: true }, {
            getSourceFile: (name) => (name === 'a.ts' ? file : undefined), getDefaultLibFileName: () => 'lib.d.ts', writeFile: () => {},
            getCurrentDirectory: () => '', getCanonicalFileName: (name) => name, useCaseSensitiveFileNames: () => true, getNewLine: () => '\n',
            fileExists: (name) => name === 'a.ts', readFile: () => undefined,
        });
        expect(lookIn(file, program.getTypeChecker())).toEqual({
            seen: 16,
            found: ["1 { x: 0, 'y': false }", "1 { 'x': false, y: false }", '1 { x: 0, y }', '1 { x: null }', "1 { x: 0, ['y']: false }", '1 { x: false, y: false }', '1 { ...v }', '1 { ...v, x: 1, y: 2 }', '1 { ...a }'],
        });
    });
});
