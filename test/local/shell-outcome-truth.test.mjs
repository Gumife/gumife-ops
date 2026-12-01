/**
 * Guards what the bash layer tells the model about a settled result.
 *
 * Two lies used to be reachable from ordinary use: a failing command that printed
 * one of the sandbox wrapper signatures was reported as "the runtime failed, do not
 * bypass confinement", and a background job recorded `exit 1` (and even a denied
 * command) as completed. Both push the next step at the wrong subsystem, so both
 * rules are pinned here as pure functions.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { projectSessionResult } from '../../lib/shells/session-execution.js';
import { startBashJob } from '../../lib/shells/jobs.js';

const UNSTAMPED = (overrides = {}) => ({ exitCode: 0, stdout: { text: '' }, stderr: { text: '' }, ...overrides });

test('a command that mentions a runner signature keeps its own verdict', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stdout: { text: 'build started' }, stderr: { text: "fatal error: win32 error 5" } }),
        mode: 'workspace-write',
    });
    assert.equal(value.error, undefined, 'a failing build must not be blamed on the sandbox runtime');
    assert.equal(value.sandbox.runnerFailed, undefined);
    assert.equal(value.sandbox.denied, false);
    assert.equal(value.status, 'failed', 'the honest word for exit 1 is failed');
});

test('a clean exit is never retold as a sandbox failure', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 0, stderr: { text: "warning: couldn't create signal pipe (ignored by the test)" } }),
        mode: 'read-only',
    });
    assert.equal(value.error, undefined);
    assert.equal(value.sandbox.runnerFailed, undefined);
    assert.equal(value.status, 'completed');
});

test('a wrapper that died before the command still reports EXECUTOR_UNAVAILABLE', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: "couldn't create signal pipe" } }),
        mode: 'workspace-write',
    });
    assert.match(value.error ?? '', /^EXECUTOR_UNAVAILABLE: /);
    assert.equal(value.sandbox.runnerFailed, true);
    assert.equal(value.status, 'failed');
});

test('a denied command is a restriction, not a broken runtime', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: 'Permission denied: /etc/hosts' } }),
        confinement: { enforcement: 'partial', denialSignatures: ['permission denied'] },
        mode: 'workspace-write',
    });
    assert.equal(value.error, undefined);
    assert.notEqual(value.restriction, undefined, 'the model must see an authorization restriction');
    assert.equal(value.sandbox.denied, true);
    assert.equal(value.sandbox.enforcement, 'partial');
    assert.equal(value.status, 'failed');
});

test('the configured runner rules still win when they match', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 126, stderr: { text: 'sandbox_runner: cannot start' } }),
        confinement: {
            enforcement: 'full',
            runnerFailureRules: [{ allowedExitCodes: [126], fatalSignatures: ['sandbox_runner: cannot start'] }],
        },
        mode: 'workspace-write',
    });
    assert.match(value.error ?? '', /^EXECUTOR_UNAVAILABLE: /);
    assert.equal(value.sandbox.runnerFailed, true);
});

function settle(value) {
    const specs = [];
    const jobs = { start: (spec) => { specs.push(spec); return 'job-1'; } };
    const process = {
        started: true,
        observed: { stdout: { readFrom: () => ({ text: '', nextOffset: 0, lossy: false }) }, stderr: { readFrom: () => ({ text: '', nextOffset: 0, lossy: false }) } },
        kill: () => {},
        result: async () => value,
    };
    startBashJob(jobs, { description: 'probe', command: 'false' }, {}, async () => process);
    return specs[0].run().done;
}

test('a background job records exit 1 as failed, not completed', async () => {
    const out = await settle({ exitCode: 1, status: 'failed', stdout: { text: '' }, stderr: { text: '' } });
    assert.equal(out.status, 'failed');
    assert.equal(out.detail, 'exit code: 1');
});

test('a background job records a denied command as failed', async () => {
    const out = await settle({ exitCode: 1, status: 'failed', restriction: { kind: 'authorization' },
        sandbox: { mode: 'workspace-write', denied: true } });
    assert.equal(out.status, 'failed');
    assert.match(out.detail, /sandbox denied file access under workspace-write mode/);
});

test('a clean background job is still completed', async () => {
    const out = await settle({ exitCode: 0, status: 'completed' });
    assert.equal(out.status, 'completed');
    assert.equal(out.detail, 'exit code: 0');
});

test('a killed background job stays killed', async () => {
    const out = await settle({ exitCode: null, status: 'failed', cancelled: true });
    assert.equal(out.status, 'killed');
});

test('a result without a status stamp still falls back to its error field', async () => {
    const failed = await settle({ exitCode: 1, error: 'boom' });
    assert.equal(failed.status, 'failed');
    const clean = await settle({ exitCode: 0 });
    assert.equal(clean.status, 'completed');
});
