/** The report an operator reads; the pool counters are the part a task manager used to tell. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderHealth } from '../../lib/cli/resident.js';

const snapshot = {
    at: '2026-12-09T00:00:00.000Z',
    pid: 42,
    channels: {
        bash: { path: 'resident', frames: 7, fallbacks: 0, reasons: {}, instances: 2, peak: 3, busy: 1 },
        file: { path: 'resident', frames: 3, fallbacks: 0, reasons: {} },
    },
};

test('the resident report shows how wide the pool grew', () => {
    const lines = renderHealth(snapshot, 'C:/state/resident-health.json').split('\n');
    const bash = lines.find((line) => line.trimStart().startsWith('bash'));
    const file = lines.find((line) => line.trimStart().startsWith('file'));
    assert.match(bash, /instances 2 \(peak 3\), busy 1/);
    assert.equal(file.includes('instances'), false, 'a channel without counters keeps the old line');
});

test('a snapshot written before the counters existed still renders', () => {
    const lines = renderHealth({ at: 'x', pid: 7, channels: { bash: { path: 'one-shot', frames: 1, fallbacks: 2, reasons: { busy: 2 }, lastReason: 'busy', lastAt: 'y' } } }, 'f').split('\n');
    const bash = lines.find((line) => line.trimStart().startsWith('bash'));
    assert.match(bash, /ONE-SHOT \(slow\)/);
    assert.match(bash, /last busy at y/);
    assert.equal(bash.includes('instances'), false);
});

test('the report adds the rebuild counters under the width', () => {
    const withCounters = {
        at: 'x',
        pid: 7,
        channels: { bash: { path: 'resident', frames: 9, fallbacks: 0, reasons: {}, instances: 1, peak: 2, busy: 0, spawns: 2, deaths: 0, timeouts: 0, aborts: 1, restarts: 1 } },
    };
    const lines = renderHealth(withCounters, 'f').split('\n');
    const bash = lines.findIndex((line) => line.trimStart().startsWith('bash'));
    assert.match(lines[bash + 1], /spawns 2, deaths 0, timeouts 0, aborts 1, restarts 1/);
    const plain = renderHealth(snapshot, 'f').split('\n');
    const file = plain.find((line) => line.trimStart().startsWith('file'));
    assert.equal(file.includes('spawns'), false, 'a channel with no counters gains no extra line');
});

test('a parent shell is not reported as unused', () => {
    // The snapshot said `path: 'parent', frames: 6` while this line said `unused`: the two
    // surfaces disagreed about the same file, and doctor was the one telling the truth.
    const lines = renderHealth({ at: 'x', pid: 7, channels: { bash: { path: 'parent', frames: 6, fallbacks: 0, reasons: {} } } }, 'f').split('\n');
    const bash = lines.find((line) => line.trimStart().startsWith('bash'));
    assert.match(bash, /parent shell/);
    assert.equal(bash.includes('unused'), false, bash);
});

test('a channel nothing has asked for still says unused', () => {
    const lines = renderHealth({ at: 'x', pid: 7, channels: { bash: { path: 'unused', frames: 0, fallbacks: 0, reasons: {} } } }, 'f').split('\n');
    const bash = lines.find((line) => line.trimStart().startsWith('bash'));
    assert.match(bash, /unused/);
});
// The snapshot is JSON on disk. These are the shapes a damaged file can hold, and each one used
// to produce a channel report the file never contained.
test('a channels field that is not a map names no channels', () => {
    const asString = renderHealth({ channels: 'bash' }, 'f').split('\n');
    assert.match(asString.join('\n'), /no channel map \(string\)/);
    assert.equal(asString.some((line) => /^  0 /.test(line)), false, 'a string has no channels 0..3');
    assert.match(renderHealth({ channels: [] }, 'f'), /no channel map \(array\)/);
});

test('a channel that is not a record is reported as unreadable', () => {
    const lines = renderHealth({ channels: { bash: 'string', file: null } }, 'f').split('\n');
    const bash = lines.find((line) => line.trimStart().startsWith('bash'));
    assert.match(bash, /unreadable +the entry is not a channel record \(string\)/);
    assert.equal(lines.some((line) => line.includes('frames 0')), false, 'nothing is counted from nothing');
});

test('a counter that is not a number is unknown, not zero', () => {
    const lines = renderHealth({ channels: { bash: { path: 'resident', frames: 'many', fallbacks: 2 } } }, 'f').split('\n');
    const bash = lines.find((line) => line.trimStart().startsWith('bash'));
    assert.match(bash, /frames unknown, fallbacks 2/);
});

