/**
 * Give a directly-run test file a private state home.
 *
 * `npm test` already isolates the whole run (`scripts/test-local.mjs`), but `node --test
 * test/local/some-file.mjs` inherits the operator home: measured 2026-12-17, running two
 * resident tests that way added 17 records to ~/.dsh/dsh-ops/spawn-trace.jsonl with argv
 * "fake-worker". Import this first; ESM evaluates imports in order, and every path helper reads
 * `DSH_HOME` when it is called rather than when it is imported.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.env.DSH_OPS_TEST_ISOLATED !== '1') {
    const home = mkdtempSync(join(tmpdir(), 'dsh-ops-test-home-'));
    process.env.DSH_HOME = home;
    process.env.DSH_OPS_SPAWN_TRACE_MARKER = join(home, 'no-trace.on');
    process.env.DSH_OPS_TEST_ISOLATED = '1';
}
