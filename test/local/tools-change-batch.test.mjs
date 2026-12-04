import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createChangeBatch } from '../../lib/publication/change-batch.js';

const ROOT = new URL('../../lib/', import.meta.url);
const source = name => readFileSync(new URL(name, ROOT), 'utf8');
const registrar = source('publication/registrar.js');
const hiding = source('official-tool-hiding.js');

// A manual scheduler: the test decides when the booked pass fires, so a burst is
// provable without waiting on a real tick.
const manual = () => {
    const booked = [];
    const cancelled = [];
    return {
        schedule: (fn) => { booked.push(fn); return { fn }; },
        cancel: (handle) => { cancelled.push(handle); },
        booked, cancelled,
        fire() { const again = booked.splice(0); for (const fn of again) fn(); return again.length; },
    };
};

test('a burst of notifications costs one pass', () => {
    const clock = manual();
    let passes = 0;
    const batch = createChangeBatch(() => { passes += 1; }, clock);
    for (let index = 0; index < 200; index += 1) batch.request();
    assert.equal(clock.booked.length, 1, 'one pass is booked for the whole burst');
    assert.equal(passes, 0, 'nothing runs inside the emitting call');
    assert.equal(clock.fire(), 1);
    assert.equal(passes, 1);
    assert.equal(batch.pending, false, 'the booking is released once the pass runs');
});

test('a rotate inside the burst is not dropped', () => {
    const clock = manual();
    const seen = [];
    const batch = createChangeBatch((rotate) => { seen.push(rotate); }, clock);
    batch.request();
    batch.request(true);
    batch.request();
    assert.equal(batch.request(), false, 'a joined request reports that it did not book');
    clock.fire();
    assert.deepEqual(seen, [true], 'the strongest intent in the burst wins');
});

test('the next tick books again', () => {
    const clock = manual();
    let passes = 0;
    const batch = createChangeBatch(() => { passes += 1; }, clock);
    batch.request();
    clock.fire();
    assert.equal(batch.request(), true);
    clock.fire();
    assert.equal(passes, 2);
});

test('a disposed batch cancels the booked pass and books nothing more', () => {
    const clock = manual();
    let passes = 0;
    const batch = createChangeBatch(() => { passes += 1; }, clock);
    batch.request();
    batch.dispose();
    assert.equal(clock.cancelled.length, 1, 'the booked handle is handed back for cancellation');
    assert.equal(batch.pending, false);
    assert.equal(batch.request(), false, 'a closed batch refuses to book');
    clock.fire();
    assert.equal(passes, 0);
    assert.equal(batch.closed, true);
});

test('a pass already running is not cancelled by dispose', () => {
    const clock = manual();
    let passes = 0;
    let closedDuringPass = null;
    const batch = createChangeBatch(() => {
        passes += 1;
        batch.dispose();
        closedDuringPass = batch.closed;
    }, clock);
    batch.request();
    clock.fire();
    assert.equal(passes, 1, 'disposing inside the pass does not re-enter it');
    assert.equal(closedDuringPass, true);
    clock.fire();
    assert.equal(passes, 1);
});

test('a real tick collapses a burst too', async () => {
    let passes = 0;
    const batch = createChangeBatch(() => { passes += 1; });
    for (let index = 0; index < 50; index += 1) batch.request();
    assert.equal(passes, 0);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(passes, 1);
    batch.dispose();
});

// The helper is only worth having if both listeners go through it. Without the
// helper, createChangeBatch would pass these tests while nothing used it.
function batchIssues(registrarText, hidingText) {
    const issues = [];
    if (!/const changes = createChangeBatch\(\(rotate\) => \{\n\s+try \{\n\s+refresh\(rotate\);/u.test(registrarText))
        issues.push('the replacement registrar books no shared pass');
    if (!/ctx\.on\('tools\/change', \(\) => changes\.request\(\), \{ global: true, prepend: true \}\);/u.test(registrarText))
        issues.push('the replacement registrar refreshes once per event again');
    if (!/const changes = createChangeBatch\(\(\) => \{\n\s+try \{\n\s+reconcile\(\);/u.test(hidingText))
        issues.push('the hiding scope books no shared pass');
    if (!/ctx\.on\('tools\/change', \(\) => changes\.request\(\)\);/u.test(hidingText))
        issues.push('the hiding scope reconciles once per event again');
    if (!/attempt\(errors, \(\) => changes\.dispose\(\)\);/u.test(registrarText))
        issues.push('the registrar closes without dropping a booked pass');
    if (!/changes\.dispose\(\);\n\s+stopped = true;/u.test(hidingText))
        issues.push('the hiding scope stops without dropping a booked pass');
    // A deferred pass has nobody to throw to. Both callers must record instead.
    if (!/site: 'registrar:refresh', reason: 'deferred-failed'/u.test(registrarText))
        issues.push('a failed replacement pass would escape as an uncaught throw');
    if (!/site: 'deny:reconcile', reason: 'deferred-failed'/u.test(hidingText))
        issues.push('a failed reconcile would escape as an uncaught throw');
    return issues;
}

test('both tools/change listeners share one pass per tick', () => {
    assert.deepEqual(batchIssues(registrar, hiding), []);
});

test('the gate catches either listener going back to one pass per event', () => {
    const regressedRegistrar = registrar.replace("ctx.on('tools/change', () => changes.request(), { global: true, prepend: true });", "ctx.on('tools/change', () => refresh(), { global: true, prepend: true });");
    const regressedHiding = hiding.replace("ctx.on('tools/change', () => changes.request());", "ctx.on('tools/change', reconcile);");
    assert.notEqual(regressedRegistrar, registrar, 'the registrar line exists to regress');
    assert.notEqual(regressedHiding, hiding, 'the hiding line exists to regress');
    assert.ok(batchIssues(regressedRegistrar, hiding).includes('the replacement registrar refreshes once per event again'));
    assert.ok(batchIssues(registrar, regressedHiding).includes('the hiding scope reconciles once per event again'));
});

test('a throwing pass is recorded, not thrown at the host', async () => {
    // Proof that the deferral itself does not swallow: the helper's run is called,
    // and the call sites own the try/catch that keeps it off the exception handler.
    let seen = 0;
    const batch = createChangeBatch(() => { seen += 1; });
    batch.request();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(seen, 1);
    assert.ok(batchIssues(registrar, hiding).every(issue => !issue.includes('uncaught')));
    batch.dispose();
});

test('mounting still refreshes synchronously', () => {
    // The first pass cannot be deferred: a lease that mounts and returns would hand the
    // caller a publication that is not registered yet.
    assert.match(registrar, /ctx\.effect\(\(\) => close\);\n\s+refresh\(\);\n\s+return entry\.lease\(ctx\);/u);
});