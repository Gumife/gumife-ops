#!/usr/bin/env node
/** A `.d.ts` may promise only what the module actually exports.
 *
 * The reverse direction is deliberately not enforced: 797 of the 898 lib exports have no
 * declaration at all, so demanding full annotation would be a different, much larger job than
 * this gate. What this gate catches is the drift that accumulates invisibly - a declaration left
 * behind after an export was removed or made internal. That drift has no other signal: the type
 * file is never executed, so nothing fails, and a TypeScript consumer gets a promise the runtime
 * does not keep. A cleanup pass removed 655 such lines by hand; this is the fence around it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// Value declarations only: an `interface` or `type` is a pure type and has no runtime export to
// match, so including them would report 327 false hits on a healthy tree.
const DECLARATION = /^export\s+(?:declare\s+)?(?:async\s+)?(?:function|class|const|let|var|enum)\s+([A-Za-z0-9_$]+)/gmu;

function walk(dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full, out);
            continue;
        }
        out.push(full);
    }
    return out;
}

/** Exported names of one file; an unreadable file contributes none. */
function exportedNames(file) {
    try {
        const text = readFileSync(file, 'utf8');
        DECLARATION.lastIndex = 0;
        return new Set([...text.matchAll(DECLARATION)].map((match) => match[1]));
    }
    catch {
        return new Set();
    }
}

/**
 * Declarations that name something their module does not export.
 * @param {string} root - package root holding `lib/`.
 * @returns {{stale: {file: string, name: string}[], modules: number, declarations: number}}
 */
export function typeDrift(root) {
    const lib = join(root, 'lib');
    if (!existsSync(lib))
        return { stale: [], modules: 0, declarations: 0 };
    const files = walk(lib);
    const stale = [];
    let modules = 0;
    let declarations = 0;
    for (const file of files) {
        if (!file.endsWith('.d.ts'))
            continue;
        const runtime = file.replace(/\.d\.ts$/u, '.js');
        if (!existsSync(runtime))
            continue;
        const declared = exportedNames(file);
        if (declared.size === 0)
            continue;
        modules += 1;
        declarations += declared.size;
        const live = exportedNames(runtime);
        for (const name of declared)
            if (!live.has(name))
                stale.push({ file: relative(root, file), name });
    }
    return { stale, modules, declarations };
}

export function main() {
    const { values } = parseArgs({ options: { root: { type: 'string' } } });
    const root = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
    const result = typeDrift(root);
    if (result.stale.length === 0) {
        process.stdout.write('Types agree: ' + result.declarations + ' declarations across ' + result.modules
            + ' modules, every one of them still exported.\n');
        return;
    }
    for (const entry of result.stale)
        process.stdout.write('STALE ' + entry.file + ': ' + entry.name + ' is declared but the module does not export it\n');
    process.stderr.write('Type drift: ' + result.stale.length + ' declaration(s) name something the module does not export.\n');
    process.exitCode = 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)))
    main();
