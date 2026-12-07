// A test that exercises a failure path also writes the failure down. Both files below use the
// operator's own sinks by default — the publication ledger and the usage ledger under DSH_HOME —
// so a plain `node --test` run used to append "tui:panel declined" and "kernel:result
// cleanup-failed" to the real ledger, where those lines read as live production faults.
//
// The fix is in those files (point DSH_HOME or DSH_OPS_PUBLICATION_LOG at a temp directory), and
// this test is the proof it stays fixed: it spawns them the way the suite does, with nothing
// redirected, and requires that not one ledger file appears. Asserting on the source text would
// pass while the behaviour broke; running them is the only honest check.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Every *.jsonl a run left under a home, at any depth. */
function ledgerFiles(home) {
    const found = [];
    const walk = (dir, depth) => {
        if (depth > 4 || !existsSync(dir)) return;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full, depth + 1);
            else if (entry.name.endsWith('.jsonl')) found.push(path.relative(home, full));
        }
    };
    walk(home, 0);
    return found.sort();
}

const cases = ['tui-panel-lookup', 'session-cleanup-concurrency', 'executor-failure-detail'];

for (const name of cases) {
    test(`${name} writes no ledger under an untouched DSH_HOME`, () => {
        const home = mkdtempSync(path.join(tmpdir(), 'dsh-ops-ledger-hygiene-'));
        try {
            // The environment mirrors a normal run: DSH_HOME is whatever the child would inherit,
            // minus our overrides. `DSH_OPS_PUBLICATION_LOG` is deleted so a value inherited from
            // the suite cannot mask the file's own redirection.
            const env = { ...process.env, DSH_HOME: home };
            delete env.DSH_OPS_PUBLICATION_LOG;
            delete env.DSH_OPS_SHELL_LOG;
            // This file itself runs under `node --test`, and a child that inherits
            // NODE_TEST_CONTEXT treats the nested runner as already-inside-a-worker: it exits 0
            // and runs nothing, so the guard would pass while the leak stayed. Strip it.
            delete env.NODE_TEST_CONTEXT;
            const run = spawnSync(process.execPath, ['--test', path.join('test', 'local', `${name}.test.mjs`)], {
                cwd: ROOT,
                env,
                encoding: 'utf8',
                timeout: 120_000,
            });
            assert.equal(run.status, 0, `${name} failed: ${(run.stderr || run.stdout || '').slice(-800)}`);
            assert.deepEqual(ledgerFiles(home), [], `${name} wrote a ledger: ${ledgerFiles(home).join(', ')}`);
        }
        finally {
            rmSync(home, { recursive: true, force: true });
        }
    });
}
