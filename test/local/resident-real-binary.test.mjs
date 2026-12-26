import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn as spawnProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createResident } from '../../lib/execution/resident.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The shipped payload is now the locally built frame worker; the two must stay identical,
// because a payload that silently reverts to the pre-frame release would fall back to one-shot
// calls while every other test still passed.
const BUILT = path.join(ROOT, 'native', 'target', 'release', 'dsh-ops-worker.exe');
const SHIPPED = path.join(ROOT, 'runtime', 'win32-x64', 'dsh-ops-worker.exe');
const usable = process.platform === 'win32' && existsSync(BUILT);
const shipped = process.platform === 'win32' && existsSync(SHIPPED);

/** Adapt a real child process to the host handle shape the resident client expects. */
function spawnAdapter(argv, cwd) {
    const child = spawnProcess(argv[0], argv.slice(1), { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    const done = new Promise((resolve) => {
        child.once('exit', (exitCode, signal) => resolve({ exitCode, signal }));
        child.once('error', () => resolve({ exitCode: null, signal: null }));
    });
    return { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, done, terminate: () => child.kill() };
}

function runToText(argv, stdinMode) {
    const child = spawnProcess(argv[0], argv.slice(1), { stdio: [stdinMode, 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (chunk) => { text += chunk.toString('utf8'); });
    return new Promise((resolve) => {
        child.once('exit', (exitCode) => resolve({ exitCode, text }));
        child.once('error', () => resolve({ exitCode: null, text }));
    });
}

function envelope(tool, args, root) {
    return JSON.stringify({
        version: 1,
        requestId: 'frame-' + Math.random().toString(16).slice(2),
        component: 'file',
        budget: { timeoutMs: 10_000, maxBytes: 131_072 },
        request: { root, scope: 'resident-real-binary', tool, args, read_only: true, deny_roots: [], deny_credential_names: true },
    });
}

test('the built worker advertises the frame protocol', { skip: !usable }, async () => {
    const outcome = await runToText([BUILT, '--capabilities'], 'ignore');
    assert.equal(outcome.exitCode, 0);
    const parsed = JSON.parse(outcome.text);
    assert.equal(parsed.serve, true);
    assert.equal(parsed.protocol, 1);
});

test('the shipped payload is a build of this checkout', { skip: !(usable && shipped) }, async () => {
    const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
    // Byte equality with native/target is not enforceable: building the same sources with the same
    // rustc and linker twice gives the same 4,402,176 bytes but a different SHA-256 (measured:
    // a5255d6d… shipped vs 9bf80f95… rebuilt), so asserting "identical bytes" would fail on every
    // honest rebuild and only ever pass when the payload was copied over the build. Two things
    // that do have to hold: the receipt names the bytes actually in the tree, and the payload
    // speaks the same protocol as the local build -- a payload that reverted to the pre-frame
    // release would answer without serve and fall back to one-shot while other tests still passed.
    const receipt = JSON.parse(readFileSync(path.join(ROOT, 'runtime', 'win32-x64', 'provenance.json'), 'utf8'));
    assert.equal(receipt.sha256, digest(SHIPPED), 'provenance.json does not describe the shipped bytes');
    const [shipOutcome, builtOutcome] = await Promise.all([
        runToText([SHIPPED, '--capabilities'], 'ignore'),
        runToText([BUILT, '--capabilities'], 'ignore'),
    ]);
    assert.equal(shipOutcome.exitCode, 0);
    const shipCaps = JSON.parse(shipOutcome.text);
    assert.equal(shipCaps.serve, true);
    assert.equal(shipCaps.protocol, 1);
    assert.equal(shipCaps.bash, true);
    assert.deepEqual(shipCaps, JSON.parse(builtOutcome.text), 'the shipped payload advertises different capabilities than the local build');
});

test('one real process serves several frames', { skip: !usable }, async () => {
    const resident = createResident({ spawn: (spec) => spawnAdapter([BUILT, '--serve'], spec.cwd), spec: { argv: [BUILT, '--serve'], cwd: ROOT } });
    try {
        const targets = ['verify.ps1', 'README.md', 'FORK-NOTES.md'];
        const answers = [];
        for (const name of targets) {
            const result = await resident.request(envelope('stat', { path: path.join(ROOT, name) }, ROOT), { timeoutMs: 10_000, graceMs: 500 });
            answers.push(result);
        }
        const stats = resident.stats();
        assert.equal(stats.spawns, 1, 'the process is reused across frames');
        assert.equal(stats.frames, targets.length);
        for (const [index, answer] of answers.entries()) {
            assert.equal(answer.interrupted, false);
            assert.ok(answer.value && typeof answer.value === 'object', 'frame ' + index + ' answered');
            assert.equal(answer.exitCode, 0);
        }
    }
    finally {
        resident.close();
    }
});

test('a frame that outlives its budget is reported, never invented', { skip: !usable }, async () => {
    const resident = createResident({ spawn: (spec) => spawnAdapter([BUILT, '--serve'], spec.cwd), spec: { argv: [BUILT, '--serve'], cwd: ROOT } });
    try {
        const slow = JSON.stringify({
            version: 1, requestId: 'slow', component: 'file', budget: { timeoutMs: 5, maxBytes: 131_072 },
            request: { root: ROOT, scope: 'resident-real-binary', tool: 'glob', args: { path: ROOT, pattern: ['**/*'] }, read_only: true, deny_roots: [], deny_credential_names: true },
        });
        // Only the worker's budget may fire here. A client timeout of the same 5ms races it, and
        // on a fast runner the client wins: the answer is then a transport interruption, or a
        // completed call with no error at all, and the assertion below fails for the wrong reason.
        const timedOut = await resident.request(slow, { timeoutMs: 5_000, graceMs: 400 });
        // A frame timeout is reported in band: the worker answers with a TIMEOUT error frame and
        // then exits, so the client sees a value, not a transport interruption.
        assert.equal(timedOut.interrupted, false);
        assert.equal(timedOut.value?.error?.code, 'TIMEOUT', 'value was ' + JSON.stringify(timedOut.value).slice(0, 200));
        assert.equal(timedOut.value?.error?.effectState, 'none');
        const after = await resident.request(envelope('stat', { path: path.join(ROOT, 'verify.ps1') }, ROOT), { timeoutMs: 10_000, graceMs: 500 });
        assert.equal(after.interrupted, false, 'a fresh process answers after the timeout');
        assert.equal(resident.stats().spawns, 2);
    }
    finally {
        resident.close();
    }
});

test('file and job calls both route through the resident client', () => {
    const files = [path.join(ROOT, 'lib', 'execution', 'files.js'), path.join(ROOT, 'lib', 'execution', 'jobs.js')];
    for (const file of files) {
        const source = readFileSync(file, 'utf8');
        assert.match(source, /await callWorker\(/u, file + ' calls the resident client');
        assert.doesNotMatch(source, /await exchange\(subprocess/u, file + ' no longer spawns per call');
    }
});
