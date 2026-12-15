// A deferred publish runs with nobody to answer to, and most of its failures are the host tearing
// down. The ledger keeps one enumerated reason for all of them, so the producer has to say which
// case it was; doctor then stops reporting the shutdown signature as a warning every restart.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { teardownDeferred } from '../../lib/publication/deferred.js';

const root = path.resolve(import.meta.dirname, '..', '..');

test('a live scope is not a teardown', () => {
    assert.equal(teardownDeferred({ get: () => ({ register() {} }) }), undefined);
    assert.equal(teardownDeferred({ get: () => undefined }), undefined, 'a missing service is still a live scope');
});

test('a scope that cannot resolve a service is a teardown', () => {
    const retired = { get() { throw new Error('cannot get required service "tools" in inactive context'); } };
    assert.equal(teardownDeferred(retired), 'teardown');
});

test('every deferred failure records what kind of failure it was', () => {
    const sites = [
        ['lib/session-shells.js', 'shell:reconcile'],
        ['lib/official-tool-hiding.js', 'deny:reconcile'],
        ['lib/publication/registrar.js', 'registrar:refresh'],
    ];
    for (const [file, site] of sites) {
        const text = readFileSync(path.join(root, file), 'utf8');
        const line = text.split(String.fromCharCode(10))
            .find(row => row.includes("site: '" + site + "'") && row.includes("'deferred-failed'"));
        assert.ok(line, file + ' no longer records ' + site);
        assert.match(line, /action: teardownDeferred\(ctx\)/u, file + ' records a deferred failure without saying whether the scope was retired');
    }
});
