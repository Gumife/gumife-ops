// One session closes its cache roots a few at a time, not one after another (F224).
//
// Every purge is a subprocess with its own five-second cap, and the closing loop awaited them
// serially, so a session that had opened N roots could hold host teardown for 5 s × N. Roots are
// independent, so the work is bounded-parallel: at most CLEANUP_CONCURRENCY purges at once.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// A purge that fails is a real finding, so the code records it — into whatever sink the
// environment names. Left alone, every run of this file appended a "kernel:result
// cleanup-failed" line to the operator's own publication ledger, where it read as a live fault.
process.env.DSH_OPS_PUBLICATION_LOG = join(mkdtempSync(join(tmpdir(), 'dsh-ops-cleanup-race-')), 'publication.jsonl');

// The sink binds at import (publication-ledger.js:144), so the environment has to be set first —
// a static import here would capture the operator's real ledger before this line runs.
const { CLEANUP_CONCURRENCY, expireResultSession, registerResultCleanup } = await import('../../lib/kernel/result-lifecycle.js');

/** A context whose root is itself; the lifecycle keys its state off rootOf(ctx). */
function ctxWithLog() {
    const warnings = [];
    return { logger: { warn: (line) => { warnings.push(line); } }, warnings };
}

/** A session handle distinct from every other one; the lifecycle keys sessions by identity. */
const session = () => ({ id: 'session-' + Math.random().toString(36).slice(2) });

test('a session closes its roots in bounded batches', async () => {
    const ctx = ctxWithLog(), agent = session();
    const shared = { inFlight: 0, peak: 0, batches: 0 };
    const done = [];
    for (let index = 0; index < 7; index += 1) {
        registerResultCleanup(ctx, agent, 'root-' + index, async () => {
            // A batch starts when the previous one has settled; the edge is how batching is
            // observed without a clock.
            if (shared.inFlight === 0)
                shared.batches += 1;
            shared.inFlight += 1;
            shared.peak = Math.max(shared.peak, shared.inFlight);
            await new Promise((resolve) => { setTimeout(resolve, 20); });
            shared.inFlight -= 1;
            done.push(index);
        });
    }
    await expireResultSession(ctx, agent);
    assert.deepEqual([...done].sort((left, right) => left - right), [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(shared.peak, CLEANUP_CONCURRENCY, 'the batch size is the bound: ' + shared.peak);
    // Batches, not milliseconds: a loaded machine stretches every timer, and the wall-clock bound
    // this replaced failed on a busy suite while the pool was provably closing four at a time.
    assert.equal(shared.batches, Math.ceil(7 / CLEANUP_CONCURRENCY),
        'seven roots close in ' + Math.ceil(7 / CLEANUP_CONCURRENCY) + ' batches, not one at a time: ' + shared.batches);
});

test('a single root still closes on its own', async () => {
    const ctx = ctxWithLog(), agent = session();
    let ran = 0;
    registerResultCleanup(ctx, agent, 'only', async () => { ran += 1; });
    await expireResultSession(ctx, agent);
    assert.equal(ran, 1);
    assert.deepEqual(ctx.warnings, []);
});

test('one refused purge does not stop the others in its batch', async () => {
    const ctx = ctxWithLog(), agent = session();
    const ran = [];
    for (let index = 0; index < 4; index += 1) {
        registerResultCleanup(ctx, agent, 'root-' + index, async () => {
            if (index === 1)
                throw new Error('read-only authority');
            ran.push(index);
        });
    }
    await expireResultSession(ctx, agent);
    assert.deepEqual([...ran].sort((left, right) => left - right), [0, 2, 3]);
    assert.equal(ctx.warnings.length, 1, ctx.warnings.join(' | '));
    assert.match(ctx.warnings[0], /read-only/u, 'the refusal is classified and reported');
});

test('a session closes once, however many times it is asked', async () => {
    const ctx = ctxWithLog(), agent = session();
    let ran = 0;
    registerResultCleanup(ctx, agent, 'once', async () => { ran += 1; });
    await Promise.all([expireResultSession(ctx, agent), expireResultSession(ctx, agent)]);
    await expireResultSession(ctx, agent);
    assert.equal(ran, 1);
});
