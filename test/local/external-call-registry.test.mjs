// F71 claimed `row.calls` is an always-empty Set, so unloading an external provider aborts nothing.
// It is populated — by alias: `InvocationLifetime.run(signal, execute, provider)` calls
// `provider?.add(controller)` (`lib/lifecycle/invocations.js:22`), and the discovery controller passes
// `provider.calls` as that third argument (`lib/discovery/controller.js:111`). A grep for
// `\.calls\.add` therefore found nothing while the set was live all along. These assertions pin the
// registry semantics and the wiring that makes the refutation hold.
//
// Every await below is guarded: if the registration ever stops happening, the test must fail fast
// instead of hanging on a promise nobody aborts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { InvocationLifetime } from '../../lib/lifecycle/invocations.js';

const read = (relative) => fs.readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');
const guard = (what) => new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error(`test guard: ${what} never happened`)), 1000);
    timer.unref?.();
});

test('F71 an in-flight call registers exactly one live controller and owns its cancellation', async () => {
    const lifetime = new InvocationLifetime();
    const provider = new Set();
    const work = lifetime.run(undefined, signal => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }), provider);
    await Promise.resolve();
    assert.equal(provider.size, 1, 'the provider set is the live registry');
    for (const controller of provider)
        controller.abort(new Error('Native provider unloaded'));
    await assert.rejects(Promise.race([work, guard('the aborted call')]), { message: 'Native provider unloaded' });
    assert.equal(provider.size, 0, 'a settled call leaves no controller behind');
});

test('F71 aborting the registry cancels work even when the caller signal is fine', async () => {
    const lifetime = new InvocationLifetime();
    const provider = new Set();
    const seen = [];
    const work = lifetime.run(undefined, signal => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => { seen.push(signal.reason?.message); reject(signal.reason); }, { once: true });
    }), provider);
    await Promise.resolve();
    assert.equal(provider.size, 1);
    for (const controller of [...provider])
        controller.abort(new Error('Native provider unloaded'));
    await assert.rejects(Promise.race([work, guard('the aborted call')]), { message: 'Native provider unloaded' });
    assert.deepEqual(seen, ['Native provider unloaded']);
    assert.equal(lifetime.active.size, 0);
});

test('F71 the discovery controller hands the row set to the lifetime', () => {
    const controller = read('lib/discovery/controller.js');
    assert.match(controller, /entry\.calls\.run\(exec\.signal, signal => Promise\.resolve\(source\.execute\(args, \{ \.\.\.exec, signal \}\)\), provider\.calls\)/u,
        'the third argument is what makes row.calls live');
    const providers = read('lib/discovery/providers.js');
    assert.match(providers, /calls: new Set\(\)/u);
    assert.match(providers, /for \(const controller of row\.calls\)\s+controller\.abort\(new Error\('Native provider unloaded'\)\);/u);
});
