// A parent shell is the image of the file it was started from. The pool used to be keyed on the
// binary path alone, so a rebuilt or retired payload kept the old process answering: measured
// 2026-12-16, a live payload rebuild left every ops_bash call answering exit 1 with no output
// until the host was restarted. These cases pin the identity in the key.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistentBash } from '../../lib/shells/persistent-bash.js';

/**
 * A parent that answers every frame with the module's own end marker, so a call settles as a
 * success and the instance stays idle for the next one: only spawn counts matter here.
 */
function answeringHandle() {
    const stdout = new EventEmitter();
    return {
        pid: 42,
        stdin: {
            write() {
                setTimeout(() => stdout.emit('data', '\u0001' + '0' + '\u0002'), 1);
            },
        },
        stdout,
        stderr: new EventEmitter(),
        done: new Promise(() => { }),
        kill() { },
    };
}

test('the same binary file keeps one parent, a changed file starts a new one', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ops-persistent-identity-'));
    const binary = join(root, 'niu.exe');
    writeFileSync(binary, 'payload');
    let spawned = 0;
    let terminated = 0;
    const spawn = () => {
        spawned += 1;
        const handle = answeringHandle();
        return { ...handle, kill() { terminated += 1; handle.kill(); } };
    };
    const bash = createPersistentBash({ binary, spawn, tempRoot: root });
    const once = () => bash.run({ argv: [binary, '-c', 'echo hi'], cwd: root, env: {}, timeoutMs: 2000 });
    try {
        await once();
        assert.equal(spawned, 1, 'the first call starts the parent');
        await once();
        assert.equal(spawned, 1, 'the same file must not pay a second parent');
        // Same path, different file: exactly what a payload rebuild leaves behind.
        const later = new Date(Date.now() + 5000);
        utimesSync(binary, later, later);
        await once();
        assert.equal(spawned, 2, 'a rebuilt binary must be served by a new parent');
            assert.equal(terminated, 1, 'the superseded parent must be closed, not leaked');
        // A vanished binary is a different identity too: the pool keyed to it is never reused.
        rmSync(binary, { force: true });
        await once();
        assert.equal(spawned, 3, 'a missing binary starts its own parent rather than reusing a stale one');
    }
    finally {
        bash.close();
        rmSync(root, { recursive: true, force: true });
    }
});
