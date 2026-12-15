/** A fact that decides which mode mounts has to be readable after the fact. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { doctorReport } from '../../lib/cli/doctor.js';
import { presetSourceFile, readPresetSource, recordPresetSource } from '../../lib/presets/preset-source.js';

function home() {
    const root = mkdtempSync(join(tmpdir(), 'ops-preset-source-'));
    const env = { DSH_HOME: root };
    return { root, env, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test('a recorded answer is read back with its source and time', () => {
    const { env, cleanup } = home();
    assert.equal(readPresetSource(env), undefined, 'nothing recorded yet');
    assert.equal(recordPresetSource(env, 'session-a', 'sessionData', 1000), true);
    const record = readPresetSource(env);
    assert.deepEqual(record.sessions, { 'session-a': { source: 'sessionData', at: 1000 } });
    assert.equal(record.at, 1000);
    assert.equal(presetSourceFile(env), join(env.DSH_HOME, 'dsh-ops', 'preset-source.json'));
    cleanup();
});

test('the same source is not rewritten, and a new one is', () => {
    const { env, cleanup } = home();
    recordPresetSource(env, 'session-a', 'agentPresets', 1000);
    const before = readFileSync(presetSourceFile(env), 'utf8');
    assert.equal(recordPresetSource(env, 'session-a', 'agentPresets', 2000), false, 'no rewrite when nothing changed');
    assert.equal(readFileSync(presetSourceFile(env), 'utf8'), before);
    assert.equal(recordPresetSource(env, 'session-a', 'sessionProjections', 3000), true);
    assert.equal(readPresetSource(env).sessions['session-a'].source, 'sessionProjections');
    cleanup();
});

test('a session without an id is not recorded', () => {
    const { env, cleanup } = home();
    assert.equal(recordPresetSource(env, undefined, 'agentPresets', 1000), false);
    assert.equal(recordPresetSource(env, '', 'agentPresets', 1000), false);
    assert.equal(readPresetSource(env), undefined, 'no file is created for a nameless answer');
    cleanup();
});

test('only the newest sessions are kept', () => {
    const { env, cleanup } = home();
    for (let index = 0; index < 20; index += 1)
        recordPresetSource(env, 'session-' + index, 'agentPresets', index);
    const sessions = readPresetSource(env).sessions;
    assert.equal(Object.keys(sessions).length, 16, 'the record does not grow without bound');
    assert.equal(sessions['session-19'] !== undefined, true, 'the newest survive');
    assert.equal(sessions['session-3'] === undefined, true, 'the oldest are dropped');
    cleanup();
});

test('an unreadable record reads as nothing and never throws', () => {
    const { root, env, cleanup } = home();
    mkdirSync(join(root, 'dsh-ops'), { recursive: true });
    writeFileSync(presetSourceFile(env), 'not json');
    assert.equal(readPresetSource(env), undefined);
    assert.equal(recordPresetSource(env, 'session-a', 'none', 1000), true, 'a broken file is replaced, not obeyed');
    assert.equal(readPresetSource(env).sessions['session-a'].source, 'none');
    cleanup();
});

test('doctor names the source that answered', () => {
    const { root, env, cleanup } = home();
    const run = () => doctorReport({ env, home: root });
    const before = run().checks.find((item) => item.id === 'preset');
    assert.equal(before.state, 'skip', 'no record yet is a skip, not a failure');
    recordPresetSource(env, 'session-a', 'sessionData', Date.parse('2026-12-15T03:00:00Z'));
    const after = run().checks.find((item) => item.id === 'preset');
    assert.equal(after.state, 'ok');
    assert.match(after.detail, /sessionData answered for session-a/);
    assert.match(after.detail, /2026-12-15T03:00:00\.000Z/u);
    cleanup();
});
