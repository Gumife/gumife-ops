/** The acceptance script is untrusted: it runs unattended, and its tail lands in the transcript. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { scrubReason, scrubbedEnv } from '../../lib/delivery-gate/child-env.js';
import { keepTail, runAcceptance } from '../../lib/delivery-gate/gate.js';

test('credentials are removed by name, by prefix, and by shape', () => {
    assert.equal(scrubReason('OPENAI_API_KEY'), 'secret');
    assert.equal(scrubReason('GITHUB_TOKEN'), 'secret');
    assert.equal(scrubReason('my_secret_thing'), 'secret');
    assert.equal(scrubReason('DB_PASS'), 'secret');
    assert.equal(scrubReason('DSH_TOKEN'), 'secret', 'every other DSH_ variable is a credential');
    assert.equal(scrubReason('HTTPS_PROXY', 'http://user:pw@proxy:8080'), 'secret', 'credentials inside the value');
    assert.equal(scrubReason('DATABASE_URL', 'Server=db;Password=hunter2'), 'secret');
});

test('interpreter hijacks are removed even though they are not secrets', () => {
    assert.equal(scrubReason('NODE_OPTIONS'), 'exec');
    assert.equal(scrubReason('BASH_ENV'), 'exec');
    assert.equal(scrubReason('LD_PRELOAD'), 'exec');
    assert.equal(scrubReason('GIT_SSH_COMMAND'), 'exec');
    assert.equal(scrubReason('BASH_FUNC_evil%%'), 'exec');
});

test('ordinary variables and this plugin\u2019s own configuration survive', () => {
    for (const name of ['PATH', 'HOME', 'TEMP', 'SystemRoot', 'PWD', 'TERM'])
        assert.equal(scrubReason(name, 'value'), undefined, name);
    assert.equal(scrubReason('DSH_OPS_GATE_LOG', 'C:/tmp/v.jsonl'), undefined, 'our own state directories');
    const env = scrubbedEnv({ PATH: 'x', OPENAI_API_KEY: 'k', DSH_OPS_GATE_LOG: 'p', DSH_TOKEN: 't', NODE_OPTIONS: '--x' });
    assert.deepEqual(Object.keys(env).sort(), ['DSH_OPS_GATE_LOG', 'PATH']);
});

test('the spawned script sees the scrubbed environment, never the raw one', async () => {
    const child = fakeChild();
    const calls = [];
    process.env.DSH_OPS_UNIT_MARKER = 'keep-me';
    process.env.UNIT_TEST_API_KEY = 'nope';
    try {
        // The same spawn helper runs the interpreter and then `taskkill` for the leftover tree, so
        // the assertion picks the interpreter call (the one that carries an environment) - not the
        // last call, which would be the killer's and has no env at all.
        const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', timeoutMs: 5000, signal: undefined, spawnFn: (command, args, options) => { calls.push(options); return child; } });
        child.emit('close', 0);
        await pending;
    }
    finally {
        delete process.env.DSH_OPS_UNIT_MARKER;
        delete process.env.UNIT_TEST_API_KEY;
    }
    const spawned = calls.find(options => options?.env !== undefined);
    assert.ok(spawned, 'the interpreter was spawned with an explicit environment');
    assert.equal(spawned.env.DSH_OPS_UNIT_MARKER, 'keep-me');
    assert.equal(spawned.env.UNIT_TEST_API_KEY, undefined);
});

test('a character split across chunks survives the decoder', async () => {
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', timeoutMs: 5000, signal: undefined, spawnFn: () => child });
    const bytes = Buffer.from('\u597d', 'utf8');
    child.stdout.emit('data', bytes.subarray(0, 1));
    child.stdout.emit('data', bytes.subarray(1));
    child.emit('close', 0);
    const result = await pending;
    assert.equal(result.out, '\u597d', 'decoding each chunk alone would emit replacement characters');
});

test('a cancelled run settles even when the pipes never close', async () => {
    const child = fakeChild();
    const controller = new AbortController();
    const started = Date.now();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', timeoutMs: 60000, signal: controller.signal, postKillMs: 200, spawnFn: () => child });
    setTimeout(() => controller.abort(), 50);
    const result = await pending;
    const elapsed = Date.now() - started;
    // A cancel is not a timeout: the turn went away, the script did not run out of budget.
    // Folding the two into one flag made the caller's timeout branch unreachable.
    assert.equal(result.aborted, true);
    assert.equal(result.timedOut, false);
    assert.ok(elapsed < 2000, 'the deadline, not the stream, ends the run: ' + String(elapsed) + 'ms');
});

test('keepTail never starts inside a surrogate pair', () => {
    const emoji = '\uD83D\uDE00';
    const text = 'ab' + emoji;
    const tail = keepTail('', text, 2);
    assert.equal(tail.length, 2);
    assert.ok(tail.charCodeAt(0) < 0xdc00 || tail.charCodeAt(0) > 0xdfff, 'no orphaned low surrogate');
});

/** A child that only does what the test tells it to. */
function fakeChild() {
    const child = new EventEmitter();
    child.pid = 4242;
    child.exitCode = null;
    child.signalCode = null;
    child.killed = false;
    child.stdout = Object.assign(new EventEmitter(), { destroy() { this.destroyed = true; } });
    child.stderr = Object.assign(new EventEmitter(), { destroy() { this.destroyed = true; } });
    child.kill = () => { child.killed = true; };
    return child;
}

test('an asynchronous spawn error skips the run instead of failing the workspace', async () => {
    // EMFILE / EPERM arrive as an 'error' event after spawn returns. The synchronous branch
    // already reported those as skipped; the asynchronous one used to reach the turn as a
    // delivery failure and spend the re-steer budget on a script that never ran.
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', timeoutMs: 5000, spawnFn: () => {
        setTimeout(() => { const error = new Error('spawn EMFILE'); error.code = 'EMFILE'; child.emit('error', error); }, 5);
        return child;
    } });
    const result = await pending;
    assert.equal(result.skipped, true);
    assert.equal(result.ok, true);
    assert.notEqual(result.broken, true, 'an instrument failure must not spend the steer budget');
    assert.match(String(result.out), /EMFILE/);
});

test('paths that make an interpreter load unwanted code are stripped too', () => {
    const env = scrubbedEnv({
        PYTHONPATH: '/tmp/evil', NODE_PATH: '/tmp/evil', LD_LIBRARY_PATH: '/tmp/evil',
        PYTHONHOME: '/tmp/evil', GIT_CONFIG_GLOBAL: '/tmp/evil', GIT_CONFIG_COUNT: '1',
        NODE_OPTIONS: '--inspect', PYTHONSTARTUP: '/tmp/evil',
        PATH: '/usr/bin', HOME: '/home/u',
    });
    for (const name of ['PYTHONPATH', 'NODE_PATH', 'LD_LIBRARY_PATH', 'PYTHONHOME', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_COUNT', 'NODE_OPTIONS', 'PYTHONSTARTUP'])
        assert.equal(env[name], undefined, name + ' must not reach the script');
    assert.equal(env.PATH, '/usr/bin');
    assert.equal(env.HOME, '/home/u');
});

test('a DSH_OPS_ name that looks like a credential is still a credential', () => {
    // The prefix exception exists so nested tools find their state directory, not so a
    // token survives just because someone spelled it with the plugin prefix.
    assert.equal(scrubbedEnv({ DSH_OPS_API_KEY: 'x' }).DSH_OPS_API_KEY, undefined);
    assert.equal(scrubbedEnv({ DSH_OPS_GATE_LOG: '/tmp/log' }).DSH_OPS_GATE_LOG, '/tmp/log');
});
