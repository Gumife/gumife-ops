/** Doctor is the one report an operator trusts; a damaged state file must be named, not answered. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { doctorReport } from '../../lib/cli/doctor.js';

function fixture(files) {
    const root = mkdtempSync(path.join(tmpdir(), 'doctor-shapes-'));
    const state = path.join(root, 'dsh-ops');
    mkdirSync(path.join(state, 'gate'), { recursive: true });
    mkdirSync(path.join(state, 'publication'), { recursive: true });
    const env = {
        DSH_HOME: root,
        DSH_OPS_CAPABILITY_CACHE: path.join(state, 'capabilities.json'),
        DSH_OPS_RESIDENT_HEALTH: path.join(state, 'resident-health.json'),
        DSH_OPS_PUBLICATION_LOG: path.join(state, 'publication', 'publication.jsonl'),
        DSH_OPS_GATE_LOG: path.join(state, 'gate', 'verdicts.jsonl'),
        DSH_OPS_SMOKE_FILE: path.join(state, 'host-smoke.json'),
    };
    for (const [name, value] of Object.entries(files))
        writeFileSync(path.join(state, name), typeof value === 'string' ? value : JSON.stringify(value));
    return { root, env, run: () => doctorReport({ env, home: root }), cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
const check = (report, id) => report.checks.find(item => item.id === id);

test('a preset record with no usable source is reported as damage, not as an answer', () => {
    const box = fixture({ 'preset-source.json': { at: 'x', sessions: { a: 5, b: null } } });
    const preset = check(box.run(), 'preset');
    assert.equal(preset.state, 'warn');
    assert.match(preset.detail, /names no source for a/u);
    assert.match(preset.action, /Delete it/u);
    assert.equal(String(preset.detail).includes('?'), false, 'no placeholder stands in for an answer');
    box.cleanup();
});

test('a resident snapshot with no readable frame count never prints NaN', () => {
    const box = fixture({ 'resident-health.json': { channels: { bash: { frames: 'many' } } } });
    const resident = check(box.run(), 'resident');
    assert.equal(resident.state, 'warn');
    assert.match(resident.detail, /records no frame count/u);
    assert.equal(String(resident.detail).includes('NaN'), false);
    box.cleanup();
});

test('well-formed records still report the answer and the numbers', () => {
    const box = fixture({
        'preset-source.json': { at: 1000, sessions: { 'session-a': { source: 'agentPresets', at: Date.parse('2026-12-16T01:00:00Z') } } },
        'resident-health.json': { channels: { bash: { frames: 24, fallbacks: 0, path: 'parent' } } },
    });
    const report = box.run();
    assert.deepEqual([check(report, 'preset').state, check(report, 'resident').state], ['ok', 'ok']);
    assert.match(check(report, 'preset').detail, /agentPresets answered for session-a at 2026-12-16T01:00:00\.000Z/u);
    assert.match(check(report, 'resident').detail, /bash parent shell \(24 frames, 0 fallbacks\)/u);
    box.cleanup();
});

test('a capability entry whose bash flag is neither true nor false is named, not called healthy', () => {
    const box = fixture({ 'capabilities.json': { 'sha-abc': { bash: 'many', serve: true, at: '2026-12-26T00:00:00.000Z' } } });
    const capabilities = check(box.run(), 'capabilities');
    assert.equal(capabilities.state, 'warn');
    assert.match(capabilities.detail, /predate the bash channel/u);
    box.cleanup();
});
