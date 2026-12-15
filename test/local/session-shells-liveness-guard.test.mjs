/** An entry's injected scope dies with its Agent fiber, and a retired scope throws on the first
 * service read. The pass reads `entry.ctx.tools` before it can decide anything, so one dead Agent
 * took every other session's reconcile with it; the ledger row named the line
 * (`at reconcilePass (session-shells.js:336)`), which is how the guard found its place. Production
 * is the only place that state exists, so the invariant is pinned at the source instead. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const source = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'lib', 'session-shells.js'), 'utf8');

test('every place that touches an entry context asks whether it is still live', () => {
    assert.match(source, /const liveEntry = \(entry\) => entry\.ctx !== undefined && teardownDeferred\(entry\.ctx\) === undefined;/u, 'the probe is one decision');
    const gates = source.split('liveEntry(entry)').length - 1;
    assert.equal(gates, 3, 'the publish loop, the mask loop and reloadBash, found ' + gates);
    assert.match(source, /if \(!liveEntry\(entry\)\)\s*\n\s*continue;/u, 'the publish loop asks first');
    assert.match(source, /!liveEntry\(entry\) \|\|/u, 'the mask loop asks first');
    assert.match(source, /!allowed\(agent\) \|\| !liveEntry\(entry\)/u, 'reloadBash asks first');
    assert.equal(/registrationVisible\(entry\.ctx\?\.tools/u.test(source), true, 'the read that threw is still there, behind the gate');
});
