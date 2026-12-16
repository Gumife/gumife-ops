// Every other report prints JSON for --json; uninstall printed prose and exited 0, which a
// pipeline reads as success. These cases pin the refusal and the positive control.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, '..', '..', 'bin', 'dsh-ops.mjs');
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('uninstall refuses --json instead of printing prose with exit 0', () => {
    const result = run(['uninstall', '--dry-run', '--json']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--json is not supported/u);
    assert.equal(result.stdout.includes('managed files'), false, 'the human report still ran');
});

test('a report that does support --json still prints it', () => {
    const result = run(['disk', 'status', '--json']);
    assert.equal(result.status, 0, result.stderr.slice(0, 200));
    assert.equal(JSON.parse(result.stdout).schema.startsWith('dsh-ops/disk'), true);
});

test('the human report still works without the flag', () => {
    const result = run(['uninstall', '--dry-run']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /dsh-ops uninstall/u);
});
