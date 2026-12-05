import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { diskStatus } from '../../lib/disk/status.js';

const home = mkdtempSync(path.join(os.tmpdir(), 'dsh-disk-status-'));
const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-disk-tmp-'));
const config = { status: { includeRepository: false, maxEntries: 5000 }, retention: { enabled: false, maxAgeDays: 0, maxBytes: 0 } };

const rowR8 = (report) => report.resources.find((row) => row.id === 'R8');

test('current generation unknown when no bash file was named', () => {
    const report = diskStatus({ home, tempRoot, workspace: home, config, bashFile: undefined });
    const row = rowR8(report);
    assert.equal(row.reclaimBlocked.reason, 'current-generation-unknown');
    assert.match(row.reclaimBlocked.evidence, /pass --config <file> holding this row's bashPath/);
    assert.ok(!row.reclaimBlocked.evidence.includes('no resolved confined Bash runtime on this host'), 'the old false claim is gone');
});

test('a bash file that carries no MSYS runtime names itself and the fix', () => {
    const report = diskStatus({ home, tempRoot, workspace: home, config, bashFile: path.join(home, 'not-msys', 'bash.exe') });
    const row = rowR8(report);
    assert.equal(row.reclaimBlocked.reason, 'current-generation-unknown');
    assert.match(row.reclaimBlocked.evidence, /bash file .*bash\.exe/);
    assert.match(row.reclaimBlocked.evidence, /pass --config <file> holding this row's bashPath/);
});
