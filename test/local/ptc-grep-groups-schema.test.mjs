import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalOutput } from '../../lib/projections/ptc/canonical-schema.js';

// A content page that spans several files carries `groups`. The schema used to declare it in a
// second `else if (tool === 'grep')` that the first grep branch had already consumed, so the
// field grep really emits was never described - the model saw an undocumented key and a strict
// host could reject the whole result.
test('grep declares the groups field its multi-file pages emit', () => {
    const properties = canonicalOutput('grep').properties;
    assert.ok(properties.items, 'items stays declared');
    const groups = properties.groups;
    assert.ok(groups, 'groups is declared for grep');
    assert.equal(groups.type, 'array');
    assert.equal(groups.items.type, 'object');
    assert.deepEqual(Object.keys(groups.items.properties).sort(), ['matches', 'path']);
    assert.equal(groups.items.properties.matches.type, 'array');
});

test('no other tool grows a groups field', () => {
    for (const tool of ['glob', 'inspect_local_file', 'read_files', 'stat', 'diff'])
        assert.equal(canonicalOutput(tool).properties.groups, undefined, tool + ' must not declare groups');
});