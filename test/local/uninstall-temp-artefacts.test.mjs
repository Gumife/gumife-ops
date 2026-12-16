// The uninstall report used to end by saying it removes the runtime and state the plugin wrote
// outside the profile, while result spills and session fence directories stayed in temp. These
// cases pin the measurement that makes the report truthful.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tempArtefacts } from '../../lib/cli/uninstall.js';

test('the temporary artefacts the report now names are counted, and decoys are not', () => {
    const root = mkdtempSync(join(tmpdir(), 'ops-uninstall-artefacts-'));
    try {
        const fence = join(root, 'dsh-ops-session-' + 'a'.repeat(16));
        const spillOne = join(root, 'dsh-ops-spill-' + 'b'.repeat(16));
        const spillTwo = join(root, 'dsh-ops-spill-' + 'c'.repeat(16));
        for (const dir of [fence, spillOne, spillTwo])
            mkdirSync(dir);
        writeFileSync(join(spillOne, 'spill-' + '1'.repeat(12) + '.json'), 'x'.repeat(100));
        writeFileSync(join(spillTwo, 'spill-' + '2'.repeat(12) + '.json'), 'y'.repeat(32));
        // A file inside a spill directory that this plugin did not write is not a spill.
        writeFileSync(join(spillTwo, 'notes.txt'), 'z');
        // Directory-shaped names that are not the pattern must not count.
        mkdirSync(join(root, 'dsh-ops-spill-not-hex'));
        mkdirSync(join(root, 'other-session-' + 'd'.repeat(16)));
        const counts = tempArtefacts(root);
        assert.deepEqual(counts, { fences: 1, spills: 2, spillFiles: 2, spillBytes: 132 });
    }
    finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('an unreadable temp root reports zero rather than throwing', () => {
    const counts = tempArtefacts(join(tmpdir(), 'ops-uninstall-artefacts-missing-' + String(Date.now())));
    assert.deepEqual(counts, { fences: 0, spills: 0, spillFiles: 0, spillBytes: 0 });
});
