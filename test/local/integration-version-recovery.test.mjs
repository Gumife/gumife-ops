/**
 * An applied change must survive an observer that throws.
 *
 * `joinIntegration` pushed its row, notified, and only then returned the disposer, so a listener
 * that threw left a live row whose owner never received a way to dispose it: mounting the same
 * preset again failed with "already owns". The state now carries a version that moves before any
 * observer runs, so the change is never invisible, and a notification failure can no longer turn
 * an applied change into a failed operation.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { joinIntegration } from '../../lib/consumer/registry.js';

/** `loadScopes()` needs a live host; this seam keeps the test about the registry itself. */
const scopes = { scopeOf: () => undefined, scopeChainOf: () => [undefined] };

function context() {
    const emitted = [];
    return { emitted, emit: (name) => { emitted.push(name); } };
}

test('a throwing observer cannot make an applied change look failed', async () => {
    const ctx = context();
    const first = await joinIntegration(ctx, { preset: 'alpha' }, scopes);
    first.watch(() => { throw new Error('observer exploded'); });
    const before = first.version();
    const second = await joinIntegration(ctx, { preset: 'beta' }, scopes);
    assert.equal(second.version(), before + 1, 'the change is recorded before the observer runs');
});

test('the disposer still arrives after a failing notification', async () => {
    const ctx = context();
    const first = await joinIntegration(ctx, { preset: 'alpha' }, scopes);
    first.watch(() => { throw new Error('observer exploded'); });
    const second = await joinIntegration(ctx, { preset: 'beta' }, scopes);
    second.dispose();
    // The regression this pins: the old code threw out of joinIntegration, so a caller holding
    // this binding never ran its dispose and the row stayed live for the rest of the session.
    const again = await joinIntegration(ctx, { preset: 'beta' }, scopes);
    assert.equal(typeof again.dispose, 'function');
});

test('dispose is idempotent and still moves the version', async () => {
    const ctx = context();
    const only = await joinIntegration(ctx, { preset: 'alpha' }, scopes);
    const before = only.version();
    only.dispose();
    const afterFirst = only.version();
    only.dispose();
    assert.equal(afterFirst, before + 1);
    assert.equal(only.version(), afterFirst, 'a second dispose is a no-op');
});

test('a normal change notifies once and emits once', async () => {
    const ctx = context();
    const first = await joinIntegration(ctx, { preset: 'alpha' }, scopes);
    let notified = 0;
    first.watch(() => { notified += 1; });
    const second = await joinIntegration(ctx, { preset: 'beta' }, scopes);
    assert.equal(notified, 1);
    assert.deepEqual(ctx.emitted, ['dsh-ops/modes', 'dsh-ops/modes']);
    assert.equal(second.version(), first.version());
});

test('a throwing observer does not starve the observers registered after it', async () => {
    const ctx = context();
    const first = await joinIntegration(ctx, { preset: 'alpha' }, scopes);
    first.watch(() => { throw new Error('observer exploded'); });
    let reached = 0;
    first.watch(() => { reached += 1; });
    const before = ctx.emitted.length;
    first.dispose();
    assert.equal(reached, 1, 'the observer registered after the throwing one still runs');
    assert.equal(ctx.emitted.length, before + 1, 'the mode emit still happens');
});

