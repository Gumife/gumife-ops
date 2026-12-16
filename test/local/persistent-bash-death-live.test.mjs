// The ledger's death path was proved against fakes that registered their own `onExit`; this
// case drives the real adapter and a real bash parent, kills it mid-call, and reads back what
// the snapshot says. It is the only test that exercises exit status end to end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPersistentBash } from '../../lib/shells/persistent-bash.js';
import { healthSnapshot, resetHealth } from '../../lib/execution/resident-health.js';

const CANDIDATES = [process.env.DSH_OPS_TEST_BASH, 'C:/Program Files/Git/bin/bash.exe', '/bin/bash', '/usr/bin/bash'];
const BASH = CANDIDATES.find((candidate) => candidate && existsSync(candidate));
const skip = BASH === undefined ? 'no bash on this machine' : false;

test('a parent killed mid-call is recorded with the signal that killed it', { skip }, async () => {
    const home = mkdtempSync(join(tmpdir(), 'ops-death-live-'));
    const tempRoot = join(home, 't');
    mkdirSync(tempRoot, { recursive: true });
    const previous = process.env.DSH_OPS_RESIDENT_HEALTH;
    process.env.DSH_OPS_RESIDENT_HEALTH = join(home, 'health.json');
    const children = [];
    let bash;
    try {
        resetHealth();
        const subprocess = { spawn: (spec) => {
            const child = spawn(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
            children.push(child);
            const done = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ exitCode: code, signal })));
            return { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, kill: () => child.kill(), done };
        } };
        bash = createPersistentBash({ subprocess, binary: BASH, tempRoot });
        const warm = await bash.run({ argv: [BASH, '-c', 'echo warm'], cwd: tempRoot, env: {}, timeoutMs: 5000 });
        assert.equal(warm.exitCode, 0, JSON.stringify(warm));
        const inflight = bash.run({ argv: [BASH, '-c', 'sleep 2; echo never'], cwd: tempRoot, env: {}, timeoutMs: 10000 });
        await new Promise((resolve) => setTimeout(resolve, 400));
        children.at(-1).kill();
        const died = await inflight;
        assert.equal(died.unsupported, 'parent-died', JSON.stringify(died));
        const reasons = Object.keys(healthSnapshot().channels.bash.reasons);
        assert.equal(reasons.length, 1, JSON.stringify(reasons));
        assert.match(reasons[0], /^parent-died:(signal-[A-Z]+|exit-\d+)$/, reasons[0]);
        const refused = await bash.run({ argv: [BASH, '-c', 'echo again'], cwd: tempRoot, env: {}, timeoutMs: 5000 });
        assert.equal(refused.unsupported, 'parent-broken', JSON.stringify(refused));
        // The window repeats the cause instead of forgetting what opened it.
        assert.equal(healthSnapshot().channels.bash.lastReason, reasons[0].replace('parent-died:', 'parent-broken:'));
    }
    finally {
        bash?.close();
        for (const child of children)
            if (child.exitCode === null)
                try { child.kill(); } catch { /* already gone */ }
        if (previous === undefined) delete process.env.DSH_OPS_RESIDENT_HEALTH;
        else process.env.DSH_OPS_RESIDENT_HEALTH = previous;
        rmSync(home, { recursive: true, force: true });
    }
});