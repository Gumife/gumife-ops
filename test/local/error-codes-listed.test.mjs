// The contract generator publishes exactly ERROR_CODES, so a code emitted by `failure('X')` and
// missing from that table is a code the documentation says cannot happen. This keeps the two
// in step without anyone having to remember.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ERROR_CODES, errorPolicy } from '../../lib/kernel/errors.js';
import { PACKAGE_ROOT } from '../../lib/paths.js';

function libFiles(dir = join(PACKAGE_ROOT, 'lib'), out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) libFiles(full, out);
        else if (entry.name.endsWith('.js')) out.push(full);
    }
    return out;
}

test('every code the code emits is in the published contract', () => {
    const emitted = new Map();
    for (const file of libFiles()) {
        const text = readFileSync(file, 'utf8');
        for (const match of text.matchAll(/failure\('([A-Z][A-Z_0-9]+)'/g)) {
            const at = emitted.get(match[1]) ?? [];
            at.push(relative(PACKAGE_ROOT, file));
            emitted.set(match[1], at);
        }
    }
    assert.equal(emitted.size > 0, true, 'the scan found no emission; the pattern has moved');
    const missing = [...emitted].filter(([code]) => !ERROR_CODES.includes(code)).map(([code, files]) => code + ' (' + files[0] + ')');
    assert.deepEqual(missing, [], 'emitted but unlisted: ' + missing.join(', '));
});

test('the three codes that used to fall through are named, and still answer settled', () => {
    for (const code of ['TIMEOUT', 'ABORTED', 'INVALID_BASH_ARGUMENT']) {
        assert.equal(ERROR_CODES.includes(code), true, code);
        assert.deepEqual(errorPolicy(code), { status: 'error', retry: 'never' }, code);
    }
});