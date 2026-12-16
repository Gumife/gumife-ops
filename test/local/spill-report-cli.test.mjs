// `dsh-ops bash-runtime spill-report` decides what the retention sweep may delete, and it reads a
// ledger the operator can corrupt. These cases drive the real CLI with a private DSH_HOME.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, '..', '..', 'bin', 'dsh-ops.mjs');
const run = (home, args) => spawnSync(process.execPath, [CLI, 'bash-runtime', 'spill-report', ...args], { encoding: 'utf8', env: { ...process.env, DSH_HOME: home } });

test('a ledger that cannot be read is reported as degraded, not as an empty ledger', () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-spill-report-bad-'));
    try {
        mkdirSync(join(home, 'ops-spill-ledger.jsonl'));
        const result = run(home, ['--json']);
        assert.equal(result.status, 0, result.stderr.slice(0, 200));
        const report = JSON.parse(result.stdout);
        assert.equal(typeof report.ledger.degraded, 'string', JSON.stringify(report.ledger));
        assert.equal(report.ledger.entries, 0);
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});

test('an entry whose file is gone is counted as missing, and the report still parses', () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-spill-report-missing-'));
    try {
        const target = join(home, 'dsh-subprocess-abc123', 'dsh-subprocess-1-2-abcdef012345-stdout.log');
        writeFileSync(join(home, 'ops-spill-ledger.jsonl'), JSON.stringify({ path: target, bytes: 5, pid: 1, recordedAt: Date.now() }) + '\n');
        const report = JSON.parse(run(home, ['--json']).stdout);
        assert.equal(report.missing, 1, JSON.stringify(report));
        assert.equal(report.existingFiles, 0);
        assert.equal(report.deleted.length, 0);
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});

test('a sweep without --yes previews and deletes nothing', () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-spill-report-preview-'));
    try {
        writeFileSync(join(home, 'ops-spill-ledger.jsonl'), '');
        const result = run(home, ['--sweep']);
        assert.equal(result.status, 0);
        assert.match(result.stdout, /No file was changed/u);
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});
