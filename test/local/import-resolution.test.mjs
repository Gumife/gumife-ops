/** Every relative import and require in the shipped tree (lib, bin, scripts) must resolve to a
 * real file. Test sources are excluded on purpose: several of them contain fixture modules
 * written into temp directories, whose specifiers are meant not to resolve from the repo.
 * This is the guard that makes deleting compatibility shims safe: a stale import shows
 * up here instead of at runtime. The shipped client bundle is exempt: it is a single
 * concatenated file whose specifiers were written for the sources it inlines. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// lib/client.js is a concatenated bundle whose specifiers were written for the sources it inlines.
// scripts/mutate-gates.mjs carries deliberately broken specifiers: they are the mutations, not imports.
const EXEMPT = new Set(['lib/client.js', 'scripts/mutate-gates.mjs']);

function walk(dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === 'target')
                continue;
            walk(full, out);
            continue;
        }
        if (/\.(js|mjs|cjs)$/.test(entry.name))
            out.push(full);
    }
    return out;
}

const SPECIFIER = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolves(target) {
    if (/\.(json|node)$/.test(target))
        return existsSync(target);
    const base = target.replace(/\.(js|mjs|cjs)$/, '');
    return [base + '.js', base + '.mjs', base + '.cjs', base + '.json', path.join(base, 'index.js')].some((candidate) => existsSync(candidate));
}

test('every relative import and require resolves', () => {
    const files = ['lib', 'bin', 'scripts'].flatMap((dir) => walk(path.join(root, dir)));
    const broken = [];
    for (const file of files) {
        const relative = path.relative(root, file).replace(/\\/g, '/');
        if (EXEMPT.has(relative))
            continue;
        const source = readFileSync(file, 'utf8');
        for (const match of source.matchAll(SPECIFIER)) {
            const spec = match[1] ?? match[2];
            if (!spec || !spec.startsWith('.'))
                continue;
            if (!resolves(path.resolve(path.dirname(file), spec)))
                broken.push(relative + ' -> ' + spec);
        }
    }
    assert.deepEqual(broken, [], 'unresolved relative imports: ' + broken.slice(0, 10).join('; '));
});

test('the deleted compatibility paths stay deleted', () => {
    const gone = ['lib/presentation.js', 'lib/surface.js', 'lib/modes/plan.js', 'lib/ptc/runtime.js', 'lib/ptc/sdk.js', 'lib/shells/publication-ledger.js', 'lib/file/native/render.js', 'lib/file/runtime.js'];
    for (const dead of gone)
        assert.equal(existsSync(path.join(root, dead)), false, dead + ' came back');
});
