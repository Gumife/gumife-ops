// The JSON digest replaces a spilled JSON head with a lossy summary before the model reads it.
// It is optional: anything unexpected must leave the command result untouched.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonDigestProjection } from '../../lib/shells/json-digest.js';
import { renderHostBash } from '../../lib/shells/host-contract.js';

function valueOf(spillPath) {
    return { kind: 'foreground', status: 'completed', exitCode: 0, signal: null, aborted: false, stopped: false,
        stdout: { text: 'x'.repeat(20000), spillPath, truncated: true }, stderr: { text: '', truncated: false } };
}

function resultOf(value) {
    return { value, content: [{ type: 'text', text: renderHostBash(value) }] };
}

test('a spilled JSON head is replaced by a smaller summary, whatever the token is', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-digest-'));
    try {
        const file = join(dir, 'spill.log');
        writeFileSync(file, JSON.stringify({ rows: Array.from({ length: 500 }, (_, index) => ({ id: index, ok: index % 9 !== 0 })), error: { code: 'E_TEST', message: 'row 0 failed' } }));
        const projection = createJsonDigestProjection();
        // A string token used to throw inside `prepared.set` and silently disable the projection.
        const exec = { token: 'token-abc', parent: undefined, signal: { aborted: false } };
        const value = valueOf(file);
        await projection.prepare(value, exec);
        const projected = projection.projectContent(exec, resultOf(value));
        assert.ok(projected, 'no summary was projected for a spilled JSON head');
        const text = projected[0].text;
        assert.match(text, /\[JSON summary; lossy samples, not an exhaustive error check\]/u);
        assert.match(text, /\[full output: /u);
        assert.ok(text.length < renderHostBash(value).length, 'the summary must be shorter than the head');
        // The prepared entry is consumed once.
        assert.equal(projection.projectContent(exec, resultOf(value)), undefined);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a spill that is not JSON, or is too small, leaves the result untouched', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-digest-bad-'));
    try {
        const junk = join(dir, 'junk.log');
        writeFileSync(junk, 'x'.repeat(9000));
        const small = join(dir, 'small.log');
        writeFileSync(small, JSON.stringify({ a: 1 }));
        const projection = createJsonDigestProjection();
        for (const file of [junk, small]) {
            const exec = { token: 'tok-' + file, parent: undefined, signal: { aborted: false } };
            const value = valueOf(file);
            await projection.prepare(value, exec);
            assert.equal(projection.projectContent(exec, resultOf(value)), undefined);
        }
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a result that changed after preparation keeps its own content', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-digest-changed-'));
    try {
        const file = join(dir, 'spill.log');
        writeFileSync(file, JSON.stringify({ rows: Array.from({ length: 500 }, (_, index) => ({ id: index })) }));
        const projection = createJsonDigestProjection();
        const exec = { token: {}, parent: undefined, signal: { aborted: false } };
        const value = valueOf(file);
        await projection.prepare(value, exec);
        const changed = { ...value, stdout: { ...value.stdout, text: 'something else' } };
        assert.equal(projection.projectContent(exec, resultOf(changed)), undefined);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
