import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { createPersistentShell, deathCode } = await import('../../lib/shells/persistent-shell.js');

test('a stdin write that fails is a death, not an empty frame', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'ps-w-'));
    const handle = {
        stdin: { write() { const error = new Error('broken pipe'); error.code = 'EPIPE'; throw error; } },
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill() {},
        onExit() {},
    };
    const shell = createPersistentShell({ binary: 'bash', spawn: () => handle, tempRoot: root });
    const answer = await shell.run({ command: 'true', cwd: root, env: {}, timeoutMs: 1000 });
    assert.equal(answer.died, true, 'the parent is gone, so there was no frame');
    assert.equal(answer.exitCode, null);
    assert.equal(deathCode(answer.death), 'write-EPIPE');
    assert.equal(shell.stats().instances, 0, 'a dead parent leaves the pool');
    shell.close();
    rmSync(root, { recursive: true, force: true });
});
