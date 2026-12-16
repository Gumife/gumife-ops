/** `--help` is how a person asks what a command does. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const CLI = join(process.cwd(), 'bin', 'dsh-ops.mjs');

/** Run the CLI and capture its streams. */
function run(...args) {
    const result = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

test('--help prints the usage block and succeeds', () => {
    const help = run('--help');
    assert.equal(help.status, 0, 'asking what a command does is not an error: ' + help.stderr);
    assert.match(help.stdout, /^dsh-ops — operator commands/u);
    assert.match(help.stdout, /dsh-ops doctor \[--json\] \[--quick\]/u, 'the command list is the answer');
});

test('-h is the same answer', () => {
    const help = run('-h');
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /Usage:/u);
});

test('an unknown option is still rejected with its own message', () => {
    const bad = run('--bogus');
    assert.equal(bad.status, 1, 'strict parsing is unchanged');
    assert.match(bad.stdout + bad.stderr, /Unknown option '--bogus'/u);
});
