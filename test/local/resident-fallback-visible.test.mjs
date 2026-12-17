/** Every way the resident path can be bypassed must leave a reason the model can see. */
import './_isolate-state.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startBashExecution } from '../../lib/shells/execution.js';
import { callWorker } from '../../lib/execution/resident-client.js';
import { degraded, resetHealth } from '../../lib/execution/resident-health.js';
import { foreignValueKeys } from '../../lib/shells/host-contract.js';

function handle(stdout, exitCode = 0) {
    return {
        done: Promise.resolve({ exitCode, signal: null }),
        collected: {
            stdout: { readFrom: () => ({ text: stdout, nextOffset: stdout.length }) },
            stderr: { readFrom: () => ({ text: '', nextOffset: 0 }) },
        },
    };
}

function fakeSubprocess(capabilities) {
    const calls = [];
    return {
        calls,
        spawn(spec) {
            calls.push(spec);
            if (spec.argv.includes('--capabilities')) return handle(JSON.stringify(capabilities));
            return handle('{"status":"completed","done":1}', 0);
        },
    };
}

const BINARY = 'C:/fake/dsh-ops-worker.exe';
const SPEC = { argv: [BINARY], cwd: process.cwd(), stdio: { stdin: { data: '{}' }, stdout: { maxBytes: 65536 }, stderr: { maxBytes: 16384 } } };

function call(subprocess, extra = {}) {
    return callWorker({ subprocess, binary: BINARY, cwd: process.cwd(), spec: SPEC, input: '{}', timeoutMs: 1000, graceMs: 100, channel: 'bash', ...extra });
}

test('a binary without the command capability reports capability-off', async () => {
    resetHealth();
    const subprocess = fakeSubprocess({ serve: true });
    const value = await call(subprocess);
    assert.equal(value.value.status, 'completed', 'the command still runs through the host');
    assert.equal(subprocess.calls.length, 2, 'one probe, one host spawn');
    assert.equal(degraded('bash'), 'capability-off');
});

test('a disabled call and an off switch each record their own reason', async () => {
    resetHealth();
    await call(fakeSubprocess({ serve: true, bash: true }), { enabled: false });
    assert.equal(degraded('bash'), 'disabled');
    resetHealth();
    await call(fakeSubprocess({ serve: true, bash: true }), { config: { residentWorker: 'off' } });
    assert.equal(degraded('bash'), 'config-off');
});

test('a failing probe is recorded, not swallowed', async () => {
    resetHealth();
    const subprocess = {
        calls: [],
        spawn(spec) {
            this.calls.push(spec);
            if (spec.argv.includes('--capabilities')) throw new Error('no such binary');
            return handle('{"status":"completed","done":1}', 0);
        },
    };
    // A distinct binary path keeps this probe out of the pool entry the earlier tests filled.
    const value = await call(subprocess, { binary: 'C:/fake/dsh-ops-worker-missing.exe' });
    assert.equal(value.value.status, 'completed', 'the call is served by the host path');
    assert.equal(subprocess.calls.length, 2, 'the probe is not retried inside the same call');
    assert.equal(degraded('bash'), 'probe-failed');
});

const okValue = {
    status: 'completed', exitCode: 0, signal: false, timedOut: false,
    stdout: { text: 'host-out\n', truncated: false, bytesTotal: 9 },
    stderr: { text: '', truncated: false, bytesTotal: 0 },
};

test('a resident fallback keeps the tool value inside the closed host schema', async () => {
    const subprocess = fakeSubprocess({ serve: true });
    const handleOut = startBashExecution({
        file: 'C:/Program Files/Git/bin/bash.exe', source: 'workspace', subprocess, env: {},
        residentRun: async () => ({ unsupported: true, reason: 'busy', stdout: {}, stderr: {} }),
    }, { command: 'echo hi', workdir: process.cwd(), timeoutMs: 5000, graceMs: 1000 }, {});
    const value = await handleOut.result();
    assert.equal(value.exitCode, 0);
    // The host rejects a value carrying any key its schema does not name, so the reason
    // belongs in the health snapshot; putting it here made every shell call fail.
    assert.deepEqual(foreignValueKeys(value), []);
    // The reason itself is recorded by the client when it decides to fall back; this test
});

test('a served resident command carries no fallback note', async () => {
    const subprocess = fakeSubprocess({ serve: true });
    const handleOut = startBashExecution({
        file: 'C:/Program Files/Git/bin/bash.exe', source: 'workspace', subprocess, env: {},
        residentRun: async () => ({ value: okValue }),
    }, { command: 'echo hi', workdir: process.cwd(), timeoutMs: 5000, graceMs: 1000 }, {});
    const value = await handleOut.result();
    assert.deepEqual(foreignValueKeys(value), []);
    assert.equal(subprocess.calls.length, 0);
});
