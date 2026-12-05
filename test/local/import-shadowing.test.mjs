// A local binding that reuses an imported name silently replaces it for the rest of the block.
// lib/execution/jobs.js did that with `denied`: the confinement runner's stderr signature match
// was called `denied`, so the imported denied() (which builds the policy refusal) was unreachable
// inside that branch. Nothing failed — the block only used its own boolean — but the next edit
// there would have called the wrong one, so the whole tree is checked instead of the one site.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const LIB = path.join(ROOT, 'lib');

function walk(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory())
            return entry.name === 'node_modules' ? [] : walk(full);
        return entry.name.endsWith('.js') ? [full] : [];
    });
}

/** Imported bindings of one module, skipping namespace imports. */
export function importedBindings(source) {
    const names = new Set();
    for (const match of source.matchAll(/import\s+([\s\S]*?)\s+from\s*['"][^'"]+['"];/gu)) {
        const head = match[1];
        const braces = head.match(/\{([^}]*)\}/u);
        if (braces) {
            for (const part of braces[1].split(',')) {
                const name = part.trim().split(/\s+as\s+/u).pop().trim();
                if (/^[A-Za-z_$][\w$]*$/u.test(name))
                    names.add(name);
            }
        }
        const fallback = head.match(/^\s*([A-Za-z_$][\w$]*)\s*(?:,|$)/u);
        if (fallback)
            names.add(fallback[1]);
    }
    return names;
}

/** Declarations that shadow one of those names in the same file. */
export function shadows(source) {
    const found = [];
    for (const name of importedBindings(source)) {
        const pattern = new RegExp('(?:^|\\n)\\s*(?:const|let|var|function)\\s+' + name.replace(/\$/gu, '\\$') + '\\s*[(=]', 'u');
        if (pattern.test(source))
            found.push(name);
    }
    return found;
}

test('the detector sees a shadowed import, so the gate below can fail', () => {
    const dirty = [
        "import { denied } from '../permissions.js';",
        'export function run() {',
        '    const denied = check();',
        '    return denied;',
        '}',
    ].join('\n');
    assert.deepEqual(shadows(dirty), ['denied']);
    const clean = [
        "import { denied } from '../permissions.js';",
        'export function run() {',
        '    const deniedBySignature = check();',
        "    return deniedBySignature ? denied({}, 'x', null) : null;",
        '}',
    ].join('\n');
    assert.deepEqual(shadows(clean), []);
});

test('no module in lib/ shadows one of its own imports', () => {
    const offenders = [];
    for (const file of walk(LIB)) {
        const source = readFileSync(file, 'utf8');
        for (const name of shadows(source))
            offenders.push(path.relative(ROOT, file).split(path.sep).join('/') + ': ' + name);
    }
    assert.deepEqual(offenders, []);
});

test('the confinement signature match is named apart from the policy refusal', () => {
    const source = readFileSync(path.join(LIB, 'execution', 'jobs.js'), 'utf8');
    assert.match(source, /const deniedBySignature = confined\?\.denialSignatures/u);
    assert.match(source, /if \(deniedBySignature\) \{/u);
    assert.ok(!/const denied = confined/u.test(source), 'the shadowing name is back');
});

test('the authority branch still refuses through the imported helper', () => {
    const source = readFileSync(path.join(LIB, 'execution', 'jobs.js'), 'utf8');
    assert.match(source, /import \{[^}]*\bdenied\b[^}]*\} from '\.\.\/permissions\.js';/u);
    assert.match(source, /return denied\(current, operation, required\);/u);
});
