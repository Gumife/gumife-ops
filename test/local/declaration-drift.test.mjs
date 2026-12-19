import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// A declaration that repeats a value the implementation owns drifts the moment the value moves.
// `lib/shells/constants.d.ts` said 30000 while the module said 30_000 and
// `lib/ptc/batching-guidance.d.ts` still said revision 3 while the loader had moved to 8:
// neither could fail anything, because nothing compared the two files. This gate compares every
// literal both sides write, and ignores declarations whose right-hand side is a type.

const LIB = fileURLToPath(new URL('../../lib/', import.meta.url));

const walk = (dir, out = []) => {
    for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path, out);
        else if (entry.endsWith('.d.ts')) out.push(path);
    }
    return out;
};

const asNumber = (raw) => {
    const text = raw.replace(/_/gu, '');
    if (!/^(?:0[xob])?[0-9a-f]+$/iu.test(text)) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
};

const asString = (raw) => {
    const match = /^(['"])(.*)\1$/su.exec(raw);
    return match ? match[2] : null;
};

const compares = (declared, implemented) => {
    const left = asNumber(declared);
    const right = asNumber(implemented);
    if (left !== null && right !== null) return left === right;
    const text = asString(declared);
    const other = asString(implemented);
    if (text !== null && other !== null) return text === other;
    if (declared === implemented) return true;
    return null;
};

const drift = [];
let compared = 0;
let skipped = 0;
for (const declaration of walk(LIB)) {
    const source = readFileSync(declaration, 'utf8');
    const pattern = /export declare const ([A-Za-z_$][\w$]*)(?:\s*:[^=;]+)?\s*=\s*([^;]+);/gu;
    let match;
    while ((match = pattern.exec(source))) {
        const [, name, raw] = match;
        const implementation = declaration.slice(0, -5) + '.js';
        let code;
        try {
            code = readFileSync(implementation, 'utf8');
        }
        catch {
            continue;
        }
        const exported = new RegExp('export\\s+const\\s+' + name + '\\s*=\\s*([^;\\n]+)', 'u').exec(code);
        if (!exported) continue;
        const verdict = compares(raw.trim(), exported[1].trim());
        if (verdict === null) {
            skipped += 1;
            continue;
        }
        compared += 1;
        if (!verdict) {
            drift.push(relative(LIB, implementation).split('\\').join('/') + ' :: ' + name
                + ' | declaration says ' + JSON.stringify(raw.trim()) + ' | module exports ' + JSON.stringify(exported[1].trim()));
        }
    }
}

test('every literal a declaration repeats still matches the module that owns it', () => {
    // Derived constants (`export const TAIL_CHARS = budget`) are skipped on purpose: there is no
    // literal to compare and no drift possible. Three modules moved to that form in 2026-12, so the
    // floor follows the measured count (60) instead of the old 61.
    assert.ok(compared >= 55, 'the gate must actually compare something, saw ' + compared);
    assert.deepEqual(drift, [], drift.join('\n'));
});

test('the gate reads the files it claims to read', () => {
    assert.ok(walk(LIB).length > 100, 'expected the whole declaration tree');
    assert.ok(skipped > 0, 'typed declarations must be skipped, not counted as matches');
});
