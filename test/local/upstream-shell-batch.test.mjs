/**
 * Guards four ports from upstream 0.5.5-0.5.7 that this fork had not taken.
 *
 * 1. msys-2.0.dll reports a shared-section conflict as "CreateFileMapping %W, %E."
 *    with no "fatal error" prefix (#409), so a restricted runtime that never
 *    reached the command read like an ordinary non-zero exit.
 * 2. The prepared Niubash root was refused inside the workspace in every mode
 *    (#870); full access keeps the account's own authority, so the refusal guards
 *    only the modes that label and gate the workspace.
 * 3. The typed stream fields said nothing about partiality (#892).
 * 4. Promoted renders offered job_kill as if it stopped one command (#814).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { projectSessionResult } from '../../lib/shells/session-execution.js';
import { BASH_OUTPUT_SCHEMA, bashToolDescription } from '../../lib/shells/tool.js';
import { renderHostBash } from '../../lib/shells/host-contract.js';
import { prepareNiubash, niubashPreparedRoot } from '../../lib/niubash/runtime.js';

const UNSTAMPED = (overrides = {}) => ({ exitCode: 0, stdout: { text: '' }, stderr: { text: '' }, ...overrides });
const CONFLICT = 'CreateFileMapping S-1-5-21-1-2-3-1001.7, Win32 error 5.  Terminating.';

/* ---------------------------------- #409 ---------------------------------- */

test('a shared MSYS section conflict is the runtime failing, not the command', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: CONFLICT } }),
        mode: 'workspace-write',
    });
    assert.match(value.error, /^EXECUTOR_UNAVAILABLE:/u);
    assert.equal(value.sandbox.runnerFailed, true);
    assert.equal(value.sandbox.denied, false, 'this is not a user authorization denial');
    assert.equal(value.restriction, undefined);
    assert.equal(value.status, 'failed');
});

test('the conflict signature needs no "fatal error" prefix', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: 'CreateFileMapping S-1-5-21-9.12, Win32 error 5.' } }),
        mode: 'read-only',
    });
    assert.match(value.error, /^EXECUTOR_UNAVAILABLE:/u);
});

test('the conflict signature stays lowercase-insensitive like its siblings', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 2, stderr: { text: 'createfilemapping x, win32 error 5' } }),
        mode: 'workspace-write',
    });
    assert.match(value.error, /^EXECUTOR_UNAVAILABLE:/u);
});

test('a command that printed the conflict text itself keeps its own verdict', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stdout: { text: 'repro: CreateFileMapping S-1.7, Win32 error 5' }, stderr: { text: '' } }),
        mode: 'workspace-write',
    });
    assert.equal(value.error, undefined, 'stdout proves the command ran');
    assert.equal(value.status, 'failed');
});

test('"createfilemapping" alone is not a runtime failure', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: 'createfilemapping: not supported on this build' } }),
        mode: 'workspace-write',
    });
    assert.equal(value.error, undefined);
});

test('a denial reported alongside the conflict stays a runtime failure', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: CONFLICT + '\nAccess is denied.' } }),
        confinement: { denialSignatures: ['access is denied'], runnerFailureRules: [], enforcement: 'partial' },
        mode: 'workspace-write',
    });
    assert.match(value.error, /^EXECUTOR_UNAVAILABLE:/u);
    assert.equal(value.restriction, undefined, 'unavailable and denied are exclusive');
    assert.equal(value.sandbox.denied, false);
});

test('the signal-pipe signature still classifies as before', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 1, stderr: { text: "couldn't create signal pipe" } }),
        mode: 'workspace-write',
    });
    assert.match(value.error, /^EXECUTOR_UNAVAILABLE:/u);
});

test('a clean exit that mentions the conflict is not retold as a failure', () => {
    const value = projectSessionResult({
        value: UNSTAMPED({ exitCode: 0, stderr: { text: CONFLICT } }),
        mode: 'workspace-write',
    });
    assert.equal(value.error, undefined);
    assert.equal(value.status, 'completed');
});

/* ---------------------------------- #870 ---------------------------------- */

const scratch = () => fs.mkdtempSync(path.join(process.env.TEMP ?? os.tmpdir(), 'dsh-ops-port-'));
function fakeSelection(root) {
    const source = path.join(root, 'payload');
    fs.mkdirSync(source, { recursive: true });
    const selected = path.join(source, 'niu.exe');
    fs.writeFileSync(selected, '');
    return selected;
}

test('a confined mode still refuses a prepared root inside the workspace', async () => {
    const root = scratch();
    try {
        const selected = fakeSelection(root);
        const env = { ...process.env, DSH_HOME: path.join(root, 'home') };
        assert.equal(niubashPreparedRoot(env).startsWith(root), true, 'the fixture really nests the root');
        for (const mode of ['read-only', 'workspace-write']) {
            await assert.rejects(
                prepareNiubash(selected, process.env.PATH, new AbortController().signal, { workspaceRoot: root, mode, env }),
                /outside the session workspace/u, mode + ' labels and gates the workspace');
        }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('full access does not refuse a prepared root inside the workspace', async () => {
    const root = scratch();
    try {
        const selected = fakeSelection(root);
        const env = { ...process.env, DSH_HOME: path.join(root, 'home') };
        // The fixture payload is empty, so preparation itself fails; what matters is
        // that the boundary is not what refused it.
        await assert.rejects(
            prepareNiubash(selected, process.env.PATH, new AbortController().signal, { workspaceRoot: root, mode: 'danger-full-access', env }),
            error => !/outside the session workspace/u.test(error.message));
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('omitting the mode keeps the safe default', async () => {
    const root = scratch();
    try {
        const selected = fakeSelection(root);
        const env = { ...process.env, DSH_HOME: path.join(root, 'home') };
        await assert.rejects(
            prepareNiubash(selected, process.env.PATH, new AbortController().signal, { workspaceRoot: root, env }),
            /outside the session workspace/u, 'an unstated mode must not buy full access');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

/* ---------------------------------- #892 ---------------------------------- */

test('the typed stream fields explain partiality', () => {
    for (const stream of ['stdout', 'stderr']) {
        const fields = BASH_OUTPUT_SCHEMA.properties[stream].properties;
        assert.equal(fields.text.description, 'May be a partial fragment; check truncated before parsing.');
        assert.equal(fields.truncated.description, 'True when text is a lossy fragment, not complete JSON.');
        assert.equal(fields.spillPath.description, 'Optional; not a completeness guarantee.');
        assert.equal(fields.bytes.description, undefined, 'quantities need no advice');
    }
});

test('the tool description keeps the same contract in prose', () => {
    const description = bashToolDescription();
    assert.match(description, /not a completeness guarantee/u);
    assert.match(description, /check truncated before parsing structured output/u);
});

/* ---------------------------------- #814 ---------------------------------- */

const PROMOTED = {
    kind: 'promoted', jobId: 'job-7', label: 'npm run dev', timeoutMs: 120000, output: 'ready',
};

test('a promoted render states what a job kill reaches', () => {
    const text = renderHostBash(PROMOTED);
    assert.match(text, /job-7/u);
    assert.match(text, /whole process tree/u);
    assert.match(text, /adb server/u, 'the daemon that actually goes down');
    assert.match(text, /run_in_background/u, 'and the way to keep it out of the blast radius');
    assert.match(text, /Collect output with job_output/u);
});

test('a background start stays short', () => {
    const text = renderHostBash({ kind: 'background', jobId: 'job-8', label: 'npm run dev' });
    assert.match(text, /started background job job-8/u);
    assert.equal(/process tree/u.test(text), false);
});

test('a promoted render keeps its output and the timeout it outlived', () => {
    const text = renderHostBash(PROMOTED);
    assert.equal(text.startsWith('ready\n[still running after 120000ms'), true);
});
