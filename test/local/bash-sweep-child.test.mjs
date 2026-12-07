// The retired-generation sweep runs in a child process (F14).
//
// A sweep that finds an old generation deletes it: 300 MB over 4,782 files measured 3.0 s of
// synchronous rmSync on this machine, and every confined call entered that work on the host thread.
// maybeReclaim now hands the step to a detached process. What must not change is the outcome, so
// this file runs the exact argv the command path spawns, against a root shaped like the real cache.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { reclaimBashGenerations, sweepCommand } from '../../lib/bash-ipc.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, 'lib', name), 'utf8');
const current = 'a'.repeat(24);
// The sweep keeps the newest `retain` generation (default 1), so a cache needs three retired
// generations before any of them is due for deletion.
const retired = ['d'.repeat(24), 'c'.repeat(24), 'b'.repeat(24)];

/** A cache directory holding the current generation and three idle retired generations. */
function cacheDir() {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-ops-sweep-'));
    for (const id of [current, ...retired]) {
        const generation = path.join(dir, id);
        mkdirSync(path.join(generation, 'usr', 'bin'), { recursive: true });
        writeFileSync(path.join(generation, 'usr', 'bin', 'msys-2.0.dll'), Buffer.alloc(4096, 120));
        writeFileSync(path.join(generation, '.ops-lifecycle.json'), JSON.stringify({ version: 1 }));
    }
    return dir;
}

test('the spawned command removes an idle retired generation and keeps the current one', () => {
    const dir = cacheDir();
    try {
        assert.equal(readdirSync(dir).length, 4);
        const { file, args } = sweepCommand(dir, current);
        const child = spawnSync(file, args, { encoding: 'utf8', timeout: 120_000 });
        assert.equal(child.status, 0, String(child.stderr));
        const left = readdirSync(dir);
        assert.ok(left.includes(current), left.join(','));
        assert.equal(left.length, 2, 'one retired generation is kept beside the current one: ' + left.join(','));
        // Which retired generation survives depends on mtimes that can tie; the count is the contract.
        assert.equal(left.filter(name => name !== current).length, 1);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the spawned command is a no-op when there is nothing to retire', () => {
    const dir = cacheDir();
    try {
        // Reclaim once inline, so the second pass has to decide "nothing to do" rather than delete.
        reclaimBashGenerations(dir, current);
        assert.equal(readdirSync(dir).length, 2);
        const { file, args } = sweepCommand(dir, current);
        const child = spawnSync(file, args, { encoding: 'utf8', timeout: 120_000 });
        assert.equal(child.status, 0, String(child.stderr));
        assert.equal(readdirSync(dir).length, 2);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the command carries the root and the identity, and imports this module by URL', () => {
    const { file, args } = sweepCommand('E:/cache/bash-ipc', current);
    assert.equal(file, process.execPath);
    assert.deepEqual(args.slice(0, 2), ['--input-type=module', '-e']);
    const script = args[2];
    assert.match(script, /E:\/cache\/bash-ipc/u);
    assert.match(script, new RegExp(current, 'u'));
    assert.match(script, /file:\/\/\/.*lib\/bash-ipc\.js/u);
    assert.match(script, /reclaimBashGenerations/u);
});

test('it spawns the command detached and unrefs it, instead of sweeping inline', () => {
    const source = read('bash-ipc.js');
    const start = source.indexOf('function maybeReclaim(');
    assert.ok(start > 0, 'maybeReclaim must exist');
    const body = source.slice(start, source.indexOf('\n}', start) + 2);
    assert.match(body, /spawn\(/u);
    assert.match(body, /detached: true/u);
    assert.match(body, /child\.unref\(\)/u);
    assert.doesNotMatch(body, /reclaimBashGenerations\(root, identity\)/u, 'the sweep must not run on this thread');
    // The only inline callers left are the exported entry point and its documentation.
    assert.equal(source.split('reclaimBashGenerations(').length - 1, 2, 'one definition and the child script');
});
