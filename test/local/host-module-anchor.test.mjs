import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'lib/adapter/dsh/host.js'), 'utf8');

// A behavioural test would need a real symlink at `bin/dsh`, and Windows only allows creating
// one with SeCreateSymbolicLinkPrivilege (this machine answers EPERM). The shape is asserted
// instead, with the measurement that motivated it recorded here: with the host copy living in
// `lib/node_modules`, an anchor at `bin/dsh` throws MODULE_NOT_FOUND while an anchor at the
// real `lib/bin.js` resolves it.
const body = (() => {
    const start = source.indexOf('function hostModuleUrl(name)');
    assert.notEqual(start, -1, 'hostModuleUrl is gone; this test needs rewriting');
    return source.slice(start, source.indexOf('\n}', start));
})();

test('the host module lookup re-anchors on the real path when the plain entry misses', () => {
    assert.match(body, /for \(const anchor of \[entry, hostEntryAnchor\(entry\)\]\)/);
    assert.match(body, /createRequire\(anchor\)\.resolve\(name\)/);
});

test('the plain entry leads the anchor list, so an ordinary install resolves as before', () => {
    const listAt = body.indexOf('[entry, hostEntryAnchor(entry)]');
    const firstUse = body.indexOf('createRequire(anchor)');
    assert.ok(listAt !== -1 && firstUse !== -1, 'both the anchor list and its use must exist');
    assert.ok(listAt < firstUse, 'the list is built before any anchor is used');
    assert.ok(body.indexOf('for (const anchor of [entry,') < firstUse, 'entry comes first in the list');
});
