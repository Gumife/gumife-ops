// A deferred publish runs with nobody to answer to, and most of its failures are the host tearing
// down. The ledger keeps one enumerated reason for all of them, so the producer has to say which
// case it was; doctor then stops reporting the shutdown signature as a warning every restart.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { deferredNote, teardownDeferred } from '../../lib/publication/deferred.js';

const root = path.resolve(import.meta.dirname, '..', '..');

test('a live scope is not a teardown', () => {
    assert.equal(teardownDeferred({ tools: { register() {} } }), undefined);
    // `get()` is a safe lookup: it answers undefined for a service the scope has not injected,
    // which is why the first version of this probe could never report a teardown (a retired scope
    // threw only on the property read, and two hosts carrying that version kept writing rows).
    assert.equal(teardownDeferred({ get: () => undefined }), undefined, 'a safe lookup is not a liveness proof');
});

test('a scope that cannot resolve a service is a teardown', () => {
    const retired = { get tools() { throw new Error('cannot get required service "tools" in inactive context'); } };
    assert.equal(teardownDeferred(retired), 'teardown', 'the property read is what a retired Cordis scope throws on');
});

test('a note names the frame that threw, in front of the message', () => {
    const error = new Error('cannot get required service "tools" in inactive context');
    error.stack = 'Error: boom' + String.fromCharCode(10) + '    at publish (E:/deepseek-workspace/dsh-ops-local/lib/session-shells.js:230:41)' + String.fromCharCode(10) + '    at reconcilePass (E:/x/lib/session-shells.js:340:9)';
    const note = deferredNote(error);
    assert.equal(note, 'at publish (session-shells.js:230) | ' + String(error));
    assert.equal(note.includes('E:/'), false, 'the ledger is read far from the machine that wrote it');
});

test('a value without a stack keeps just its message', () => {
    assert.equal(deferredNote('plain string'), 'plain string');
    assert.equal(deferredNote(undefined), 'undefined');
    assert.equal(deferredNote({ stack: 'no frames here' }, 'kept'), 'kept', 'an explicit message is used as given');
});

test('a frame without a function name still names the file and line', () => {
    const error = new Error('boom');
    error.stack = 'Error: boom' + String.fromCharCode(10) + '    at E:/w/lib/publication/registrar.js:340:13';
    assert.equal(deferredNote(error), 'at registrar.js:340 | Error: boom', 'String(error) keeps its prefix, as it did before');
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
