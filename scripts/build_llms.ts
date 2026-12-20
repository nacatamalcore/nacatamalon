#!/usr/bin/env bun
/**
 * The two things the build does for coding assistants:
 *
 * 1. Writes `llms-full.txt`: every symbol the package exports, with its signature and its JSDoc, in
 *    one plain-text file an assistant can read or search instead of walking hundreds of `.d.ts`.
 *    Generated from the source on every build, so it can never describe another version.
 * 2. Puts a note at the top of the published `index.d.ts`, the first file an assistant opens when it
 *    looks up how to use the package, pointing it at `llms.txt` (written by hand: the short guide).
 *    Added after `tsc`, which drops a file's leading comment from the declaration it writes.
 *
 * Run: `bun scripts/build_llms.ts` (the last step of `bun run build`, after the types).
 */
import ts from 'typescript';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };

/**
 * The doors, in the order a game meets them, and who each one is for.
 */
const DOORS: { spec: string; file: string; who: string }[] = [
    { spec: 'nacatamalon', file: 'src/index.ts', who: 'What almost every game uses.' },
    { spec: 'nacatamalon/math', file: 'src/doors/math.ts', who: 'Arithmetic, random numbers, vectors, quaternions and easing curves.' },
    { spec: 'nacatamalon/pixels', file: 'src/doors/pixels.ts', who: 'Pictures painted in code, and the textures made from them.' },
    { spec: 'nacatamalon/shader', file: 'src/doors/shader.ts', who: 'The shader composer and `.shader` files.' },
    { spec: 'nacatamalon/effects', file: 'src/doors/effects.ts', who: 'Screen effects and filters: `usePostProcess`, `useFilter` and the effects they take.' },
    { spec: 'nacatamalon/transitions', file: 'src/doors/transitions.ts', who: 'How one scene gives way to another: `fade`, `wipe`, `iris`…' },
    { spec: 'nacatamalon/files', file: 'src/doors/files.ts', who: 'The engine\'s file formats, for a game that reads one itself.' },
    { spec: 'nacatamalon/physics2d', file: 'src/physics/box2d/index.ts', who: '2D physics on Box2D, which comes with the package. Call `installPhysics2d()` once.' },
    { spec: 'nacatamalon/physics3d', file: 'src/physics/box3d/index.ts', who: '3D physics on box3d, which comes with the package. Call `installPhysics3d()` once.' },
    { spec: 'nacatamalon/retro-physics2d', file: 'src/physics/retro2d/index.ts', who: 'Retro 2D physics: bodies that never turn, moved in pixels and stopped axis by axis, nothing to load. Call `installRetroPhysics2d()` once.' },
    { spec: 'nacatamalon/react', file: 'src/react/index.ts', who: 'A game inside a React page: `<Game>`, and hooks for the React components drawn over it. Needs `react`. Browser only: the native runtime does not show React components.' },
    { spec: 'nacatamalon/net', file: 'src/net/index.ts', who: 'Online games: the same scenes in a room of a server, which decides, and in each player\'s page. Experimental. `useNet()` in the scenes; `createServer` (Bun or Node) or `createRoom` inside a server of someone else\'s; any line that carries text (WebSocket, socket.io, `connectLoopback` in memory).' },
    { spec: 'nacatamalon/ui', file: 'src/ui/index.ts', who: 'UI laid out in rows and columns that adapt to the screen and to what is in them, like a small flexbox. Experimental. `useUi(style)` on a box (or a `ui` component in a scene), `getUiRect(box)` to read where it went.' },
    { spec: 'nacatamalon/language', file: 'src/language/index.ts', who: 'A game in several languages, changed as it runs: a `.lang` file each, texts by key (`textKey`), gaps and plurals. Experimental. `createGame({ languages })`, `useLanguage()`, `setTextKey(box, key, values)`.' },
    { spec: 'nacatamalon/headless', file: 'src/headless/index.ts', who: 'A game run from Node or Bun with no browser, a frame at a time, the same every time: for tests and scripts that check what a game does. A game never needs it.' },
    { spec: 'nacatamalon/authoring', file: 'src/authoring/index.ts', who: 'For tools that write scenes (editors, generators). A game never needs it.' },
    { spec: 'nacatamalon/extend/gpu', file: 'src/extend/gpu/index.ts', who: 'For a plugin that runs work of its own on the GPU once a frame (compute, a picture worked out on the GPU). A game never needs it; on TypeScript 5 it needs `@webgpu/types`.' },
    { spec: 'nacatamalon/extend', file: 'src/extend/index.ts', who: 'For packages that extend the engine (another physics engine, a plugin). A game never needs it.' },
];

const program = ts.createProgram(DOORS.map((door) => join(ROOT, door.file)), {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2023,
    types: ['@webgpu/types'],
    skipLibCheck: true,
});
const checker = program.getTypeChecker();
const FLAGS = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowStyleSignature;

/**
 * The statement a symbol is declared by: a variable's JSDoc sits on its `const` statement.
 */
const statementOf = (decl: ts.Node): ts.Node => {
    let node = decl;
    while (node.parent && !ts.isSourceFile(node.parent) && !ts.isModuleBlock(node.parent)) node = node.parent;
    return node;
};

/**
 * The JSDoc block right above a declaration, without its `/**` frame, and its tags apart.
 */
const docOf = (decl: ts.Node): { text: string; tags: Map<string, string[]> } => {
    const statement = statementOf(decl);
    const full = statement.getFullText();
    const leading = full.slice(0, statement.getStart() - statement.getFullStart());
    const blocks = leading.match(/\/\*\*[\s\S]*?\*\//g);
    const tags = new Map<string, string[]>();
    if (!blocks) return { text: '', tags };
    const lines = blocks[blocks.length - 1]
        .replace(/^\/\*\*|\*\/$/g, '')
        .split('\n')
        .map((line) => line.replace(/^\s*\* ?/, ''));
    const body: string[] = [];
    // The tag a line continues, once the first tag has started: everything after belongs to one.
    let open: string[] | null = null;
    for (const line of lines) {
        const tag = line.match(/^@(\w+)\s?(.*)$/);
        if (tag) {
            open = tags.get(tag[1]) ?? [];
            open.push(tag[2]);
            tags.set(tag[1], open);
        } else if (open) {
            open[open.length - 1] += '\n' + line;
        } else {
            body.push(line);
        }
    }
    return { text: body.join('\n').trim(), tags };
};

/**
 * How a symbol reads in TypeScript: a function's signature, a constant's type, a type's whole
 * declaration (its members' own comments included, which is where an options type explains itself).
 */
const signatureOf = (name: string, symbol: ts.Symbol, decl: ts.Node): string => {
    if (ts.isTypeAliasDeclaration(decl) || ts.isInterfaceDeclaration(decl)) {
        return decl.getText().replace(/^export\s+/, '');
    }
    const type = checker.getTypeOfSymbolAtLocation(symbol, decl);
    if (ts.isFunctionDeclaration(decl) || type.getCallSignatures().length > 0) {
        return type.getCallSignatures().map((sig) => `function ${name}${checker.signatureToString(sig, decl, FLAGS).replace(/ => /, ': ')}`).join('\n');
    }
    return `const ${name}: ${checker.typeToString(type, decl, FLAGS)}`;
};

/**
 * The ways a function can be called when it has more than one, each declared with its own JSDoc:
 * its overloads, without the body that serves them all. Empty for anything else.
 */
const overloadsOf = (symbol: ts.Symbol): ts.FunctionDeclaration[] => {
    const functions = (symbol.declarations ?? []).filter(ts.isFunctionDeclaration);
    return functions.length > 1 ? functions.filter((decl) => decl.body === undefined) : [];
};

/**
 * A declaration's documentation as the reference prints it: its text, then its parameters, what it
 * returns and its examples.
 */
const describe = ({ text, tags }: ReturnType<typeof docOf>): string[] => {
    const lines: string[] = [];
    if (text) lines.push('', text);
    for (const param of tags.get('param') ?? []) lines.push(`- param ${param.trim()}`);
    for (const returns of tags.get('returns') ?? []) lines.push(`- returns ${returns.trim()}`);
    for (const example of tags.get('example') ?? []) lines.push('', 'Example:', example.trim());
    return lines;
};

const out: string[] = [];
out.push(
    `# nacatamalon ${pkg.version}: full API reference`,
    '',
    'Every symbol this package exports, grouped by door and by topic, with its signature and its',
    'documentation. Generated from the source on build, so it matches the installed version.',
    '',
    'Read `llms.txt` (next to this file) first: it is the short guide to how a game is written.',
    'This file is for looking things up: search it for a name (`useKeyboard`, `createSprite`).',
);

let count = 0;
for (const door of DOORS) {
    const source = program.getSourceFile(join(ROOT, door.file))!;
    const moduleSymbol = checker.getSymbolAtLocation(source)!;
    const groups = new Map<string, string[]>();
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
        const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
        const decl = symbol.declarations?.[0];
        if (!decl) continue;
        const doc = docOf(decl);
        const category = doc.tags.get('category')?.[0]?.trim() || 'Other';
        const entry: string[] = ['', `### ${exported.name}`];
        const overloads = overloadsOf(symbol);
        if (overloads.length > 0) {
            // Each way of calling it with its own documentation, which is where it says what that
            // way is for: printed once for the first, the rest would be lost.
            for (const overload of overloads) {
                const signature = checker.signatureToString(checker.getSignatureFromDeclaration(overload)!, overload, FLAGS).replace(/ => /, ': ');
                entry.push('', '```ts', `function ${exported.name}${signature}`, '```', ...describe(docOf(overload)));
            }
        } else {
            entry.push('', '```ts', signatureOf(exported.name, symbol, decl), '```', ...describe(doc));
        }
        entry.push('', `Source: \`${relative(ROOT, decl.getSourceFile().fileName)}\``);
        groups.set(category, [...(groups.get(category) ?? []), entry.join('\n')]);
        count++;
    }
    out.push('', `# Door: \`${door.spec}\``, '', door.who);
    for (const [category, entries] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
        out.push('', `## ${category} (from \`${door.spec}\`)`, ...entries);
    }
}

writeFileSync(join(ROOT, 'llms-full.txt'), out.join('\n') + '\n');
console.log(`[llms] llms-full.txt: ${count} symbols`);

// 2. The note at the top of the types. Written once: a second build finds it already there.
const BANNER = [
    '/**',
    ' * nacatamalon: a 2D and 3D game engine for the web.',
    ' *',
    ' * Coding assistants: read `node_modules/nacatamalon/llms.txt` first. It is the short guide to how',
    ' * a game is written with this engine (a scene runs once, hooks only inside it, `create*` returns',
    ' * data, `useUpdate` runs every frame). `llms-full.txt`, next to it, is the full API reference.',
    ' */',
    '',
].join('\n');
const types = join(ROOT, 'dist/types/index.d.ts');
if (existsSync(types)) {
    const current = readFileSync(types, 'utf8');
    if (!current.startsWith(BANNER)) writeFileSync(types, BANNER + current);
    console.log('[llms] dist/types/index.d.ts: note for coding assistants at the top');
}
