import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    rebrandPreset, composePresetFile, recordedSourceSha, checkDrift, derivedDrift, sha256,
    PRESET_ID, PRESET_ROW_ID,
} from '../../lib/presets/preset-sync.js';

const HOST = [
    '# Agent preset ptc: one declaration inserted after the web patch.',
    '- insert:',
    "    - id: preset-ptc",
    "      name: '@deepseek-ai/dsh-agent-preset'",
    '      config:',
    '        id: ptc',
    '        order: 2',
    '        plugins:',
    '          - id: persona',
    "            name: '@deepseek-ai/dsh-persona'",
    '            config:',
    '              prefix: ""',
    '',
].join('\n');

test('the rebrand rewrites the row id, the preset id and the identity triple', () => {
    const out = rebrandPreset(HOST);
    assert.match(out, /^ {4}- id: preset-ops-ptc$/m);
    assert.match(out, new RegExp('^ {8}id: ' + PRESET_ID + '$', 'm'));
    assert.match(out, /^ {8}name: OPS \(PTC\)$/m);
    assert.match(out, /^ {8}order: 6$/m);
    assert.ok(!out.includes('preset-ptc'), 'the host row id must not survive');
    assert.ok(!out.includes('        id: ptc\n'), 'the host preset id must not survive');
    assert.ok(!out.includes('        order: 2'), 'the host order must not survive');
});

test('the identity triple is written in one canonical order after the config id', () => {
    const lines = rebrandPreset(HOST).split('\n');
    const idAt = lines.findIndex((line) => /^ {8}id: ops-ptc$/.test(line));
    assert.ok(idAt > 0);
    assert.match(lines[idAt + 1], /^ {8}name: /);
    assert.match(lines[idAt + 2], /^ {8}description: /);
    assert.match(lines[idAt + 3], /^ {8}order: /);
});

test('every other host byte survives the rebrand', () => {
    const out = rebrandPreset(HOST);
    assert.match(out, /^# Agent preset ptc: one declaration inserted after the web patch\.$/m);
    assert.match(out, /^ {10}- id: persona$/m);
    assert.match(out, /^ {14}prefix: ""$/m);
    assert.equal(out.split('\n').length, HOST.split('\n').length + 2);
});

test('a host file with no config id is a hard error, not a silent half-rewrite', () => {
    assert.throws(() => rebrandPreset('- insert:\n    - id: preset-ptc\n      name: x\n'), /no config id row/);
});

test('the recorded source sha is read from the header and nowhere else', () => {
    const sha = 'a'.repeat(64);
    const file = composePresetFile(HOST, sha, '0.2.2-rc.3');
    assert.equal(recordedSourceSha(file), sha);
    assert.equal(recordedSourceSha('# Source sha256: not-a-hash'), null);
    assert.equal(recordedSourceSha('# Source sha256: ' + sha.toUpperCase()), null);
    assert.equal(recordedSourceSha(undefined), null);
});

test('the composed file carries provenance, the regeneration command and the body verbatim', () => {
    const sha = 'b'.repeat(64);
    const file = composePresetFile(HOST, sha, '0.2.2-rc.3');
    assert.match(file, /node scripts\/sync-preset-ops-ptc\.mjs/);
    assert.match(file, /# Upstream version: 0\.2\.2-rc\.3/);
    assert.ok(file.endsWith(HOST), 'the body must be byte for byte the rebranded host file');
    assert.match(file, /dsh-purge.*carried over/s);
});

test('sync, drift, missing and unrecorded are the only verdicts', () => {
    const sha = 'c'.repeat(64);
    const file = composePresetFile(HOST, sha, '0.2.2-rc.3');
    assert.equal(checkDrift(file, sha).status, 'match');
    assert.deepEqual(checkDrift(file, 'd'.repeat(64)), { status: 'drift', recorded: sha, live: 'd'.repeat(64) });
    assert.equal(checkDrift(file, null).status, 'missing');
    assert.equal(checkDrift('# no header\n', sha).status, 'unrecorded');
});

test('the committed preset and its compatibility record agree with each other', async () => {
    const preset = await readFile(new URL('../../presets/ops-ptc.patch.yml', import.meta.url), 'utf8');
    const compatibility = JSON.parse(await readFile(new URL('../../presets/ops-ptc.compatibility.json', import.meta.url), 'utf8'));
    assert.equal(compatibility.mode, 'derived');
    assert.equal(compatibility.source, '@deepseek-ai/dsh-web-app/presets/ptc.patch.yml');
    assert.equal(compatibility.generatedBy, 'scripts/sync-preset-ops-ptc.mjs');
    assert.equal(recordedSourceSha(preset), compatibility.sourceSha256);
    assert.match(preset, new RegExp('^ {4}- id: ' + PRESET_ROW_ID + '$', 'm'));
    assert.match(preset, /^ {8}order: 6$/m);
});

test('the check script separates drift from a missing host', async () => {
    const source = await readFile(new URL('../../scripts/check-preset-drift.mjs', import.meta.url), 'utf8');
    assert.match(source, /process\.exit\(0\)/);
    assert.match(source, /process\.exit\(1\)/);
    assert.match(source, /process\.exit\(2\)/);
    assert.match(source, /preset:sync/);
    assert.match(source, /drift check skipped/);
});

test('a hand-edited body is not a match even when the header is intact', () => {
    const body = rebrandPreset(HOST);
    const live = sha256(HOST);
    const expected = composePresetFile(body, live, '1.2.3');
    assert.equal(derivedDrift(expected, HOST, '1.2.3').status, 'match');
    const tampered = expected.replace('order: 6', 'order: 7');
    assert.notEqual(tampered, expected, 'the fixture edit has to change a byte');
    assert.equal(recordedSourceSha(tampered), live, 'the header keeps the installed source sha');
    assert.equal(derivedDrift(tampered, HOST, '1.2.3').status, 'local-edit',
        'a body edit under an intact header is not "in sync"');
    const staleVersion = composePresetFile(body, live, '0.9.0');
    assert.equal(derivedDrift(staleVersion, HOST, '1.2.3').status, 'stale-version',
        'an older recorded version is a stale record, not an edit');
    assert.equal(derivedDrift(expected, HOST + '\n# extra\n', '1.2.3').status, 'drift');
});
