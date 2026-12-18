// The overflow window (how long the extra file instance a burst created stays alive) is
// shipped as five minutes. The reclaim mechanism is driven against the real worker by
// `resident-idle-reclaim` and `resident-burst` (spawn-capable hosts). This file pins the
// shipped value itself by reading the source, so no public export is added (lib export
// surface is budgeted in public-surface.test.mjs) and it runs without spawning a binary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const clientSource = readFileSync(path.join(root, 'lib/execution/resident-client.js'), 'utf8');

test('the file channel ships a five-minute overflow window', () => {
    const match = /const OVERFLOW_IDLE_MS = ([^;]+);/.exec(clientSource);
    assert.ok(match, 'OVERFLOW_IDLE_MS must be declared in resident-client.js');
    assert.equal(Function('return (' + match[1] + ')')?.(), 300_000);
});

test('the client hands that window to createResident as overflowIdleMs', () => {
    assert.match(clientSource, /overflowIdleMs:\s*OVERFLOW_IDLE_MS,/);
});
