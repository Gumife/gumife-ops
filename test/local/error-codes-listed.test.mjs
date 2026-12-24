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

/**
 * Codes only the native worker emits.
 *
 * The scan below walks every `.rs` file, which includes `#[cfg(test)] mod tests` blocks; this
 * one is emitted from a test-only release channel and cannot reach a caller.
 */
const NATIVE_TEST_ONLY = new Set(['TEST_RELEASE']);

function nativeFiles(dir, out = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) nativeFiles(full, out);
        else if (entry.name.endsWith('.rs')) out.push(full);
    }
    return out;
}

test('every code the native worker emits is in the same contract', () => {
    // The listing below only scans `failure('X')` in `lib/`, so a code that only Rust produces
    // never appeared in it: seven of them were missing from the contract while the test passed.
    const emitted = new Map();
    for (const file of nativeFiles(join(PACKAGE_ROOT, 'native', 'crates'))) {
        const text = readFileSync(file, 'utf8');
        for (const match of text.matchAll(/Failure::new\(\s*"([A-Z][A-Z_0-9]+)"/g)) {
            if (!emitted.has(match[1])) emitted.set(match[1], []);
            emitted.get(match[1]).push(relative(PACKAGE_ROOT, file));
        }
    }
    assert.ok(emitted.size > 0, 'the native scan found no emission; the pattern has moved');
    const missing = [...emitted.keys()].filter(code => !ERROR_CODES.includes(code) && !NATIVE_TEST_ONLY.has(code));
    assert.deepEqual(missing, [], 'native codes absent from the published contract: ' + missing.join(', '));
});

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