/** The resident shell path must never turn a broken host chain into a failed command. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startBashExecution } from '../../lib/shells/execution.js';
import { createResidentBash, interpreterCrashed, mapResidentBash } from '../../lib/shells/resident-bash.js';

const CRASH_TEXT = '      0 [main] bash (87012) C:\\Program Files\\Git\\bin\\..\\usr\\bin\\bash.exe: *** fatal error - NtCreateDirectoryObject(\\BaseNamedObjects\\msys-2.0S5-1888ae32e00d56aa): 0xC0000022';

const crashValue = {
    status: 'completed',
    exitCode: -1073741502,
    signal: false,
    timedOut: false,
    stdout: { text: '', truncated: false, bytesTotal: 0 },
    stderr: { text: CRASH_TEXT, truncated: false, bytesTotal: CRASH_TEXT.length },
};

const okValue = {
    status: 'completed',
    exitCode: 0,
    signal: false,
    timedOut: false,
    stdout: { text: 'resident-out\n', truncated: false, bytesTotal: 13 },
    stderr: { text: '', truncated: false, bytesTotal: 0 },
};

function fakeSubprocess() {
    const calls = [];
    const subprocess = {
        calls,
        spawn(spec) {
            calls.push(spec);
            return {
                done: Promise.resolve({ exitCode: 0, signal: null }),
                collected: {
                    stdout: { readFrom: () => ({ text: 'host-out\n', nextOffset: 9 }) },
                    stderr: { readFrom: () => ({ text: '', nextOffset: 0 }) },
                },
            };
        },
    };
    return subprocess;
}

const SPEC = { command: 'echo hi', workdir: process.cwd(), timeoutMs: 5000, graceMs: 1000 };

test('the cygwin startup crash is recognised and nothing else is', () => {
    assert.equal(interpreterCrashed(mapResidentBash({ value: crashValue })), true);
    assert.equal(interpreterCrashed(mapResidentBash({ value: okValue })), false);
    assert.equal(interpreterCrashed(mapResidentBash({ value: { ...crashValue, exitCode: 1 } })), false);
    assert.equal(interpreterCrashed(mapResidentBash({ value: { ...crashValue, stderr: { text: 'plain failure', bytesTotal: 14 } } })), false);
    assert.equal(interpreterCrashed(undefined), false);
});

test('one crash retires the resident path for that binary', async () => {
    let calls = 0;
    const run = createResidentBash({
        subprocess: fakeSubprocess(), binary: 'C:/fake/worker-a.exe', workdir: process.cwd(),
        call: async () => { calls += 1; return { value: crashValue }; },
    });
    const first = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 1000 });
    assert.equal(first.unsupported, true);
    assert.equal(first.exitCode, -1073741502);
    const second = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 1000 });
    assert.equal(second.unsupported, true);
    assert.equal(calls, 1, 'the failing frame is paid once, not on every call');
});

test('a command that arrives mid-run reaches the worker instead of waiting for the first', async () => {
    let calls = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const run = createResidentBash({
        subprocess: fakeSubprocess(), binary: 'C:/fake/worker-c.exe', workdir: process.cwd(),
        call: async () => {
            calls += 1;
            if (calls === 1)
                await gate;
            return { value: okValue };
        },
    });
    const first = run.run({ argv: ['bash', '-c', 'sleep 5'], timeoutMs: 5000 });
    const second = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 5000 });
    assert.equal(second.unsupported, undefined, 'the second command answers on its own instance');
    assert.equal(second.exitCode, 0);
    assert.equal(calls, 2, 'how many commands may overlap is the pool cap, not this object');
    release();
    const firstAnswer = await first;
    assert.equal(firstAnswer.exitCode, 0);
});

test('a healthy answer is returned untouched', async () => {
    const run = createResidentBash({
        subprocess: fakeSubprocess(), binary: 'C:/fake/worker-b.exe', workdir: process.cwd(),
        call: async () => ({ value: okValue }),
    });
    const answer = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 1000 });
    assert.equal(answer.unsupported, undefined);
    assert.equal(answer.exitCode, 0);
    assert.equal(answer.stdout.text, 'resident-out\n');
});

test('an unsupported resident shell falls back to the host spawn', async () => {
    const subprocess = fakeSubprocess();
    let residentCalls = 0;
    const handle = startBashExecution({
        file: 'C:/Program Files/Git/bin/bash.exe', source: 'workspace', subprocess,
        env: {},
        residentRun: async () => { residentCalls += 1; return { unsupported: true, stdout: {}, stderr: {} }; },
    }, SPEC, {});
    const value = await handle.result();
    assert.equal(residentCalls, 1);
    assert.equal(subprocess.calls.length, 1, 'the command still runs through the host');
    assert.equal(value.exitCode, 0);
    assert.equal(value.stdout.text, 'host-out\n');
    assert.equal(value.error, undefined);
});

test('a healthy resident shell never touches the host spawn', async () => {
    const subprocess = fakeSubprocess();
    const handle = startBashExecution({
        file: 'C:/Program Files/Git/bin/bash.exe', source: 'workspace', subprocess,
        env: {},
        residentRun: async () => mapResidentBash({ value: okValue }),
    }, SPEC, {});
    const value = await handle.result();
    assert.equal(subprocess.calls.length, 0);
    assert.equal(value.exitCode, 0);
    assert.equal(value.stdout.text, 'resident-out\n');
});
test('the interpreter blacklist decays instead of lasting the whole process', async () => {
    let calls = 0;
    const run = createResidentBash({
        subprocess: fakeSubprocess(), binary: 'C:/fake/worker-decay.exe', workdir: process.cwd(),
        brokenTtlMs: 20,
        call: async () => {
            calls += 1;
            return { value: calls === 1 ? crashValue : okValue };
        },
    });
    const first = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 1000 });
    assert.equal(first.reason, 'interpreter-crash');
    const second = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 1000 });
    assert.equal(second.reason, 'interpreter-broken');
    assert.equal(calls, 1, 'the frame is not paid again inside the window');
    await new Promise((resolve) => setTimeout(resolve, 40));
    const third = await run.run({ argv: ['bash', '-c', 'echo hi'], timeoutMs: 1000 });
    assert.equal(third.unsupported, undefined, 'a later attempt may find the chain healthy again');
    assert.equal(third.exitCode, 0);
    assert.equal(calls, 2);
});

