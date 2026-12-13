/** The replacement decision survives a host that has no `when`.
 *
 * 0.2.x hid an official tool by registering a same-name copy whose `when` answered
 * "keep the official". 0.3.0 removed `when`, so that copy is always active and hides
 * nothing: the replacement silently became a no-op. The hiding decision is now a scope
 * restriction, and these tests pin both halves.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { restrictionTargets } from '../../lib/publication/replacements.js';

const source = readFileSync(new URL('../../lib/publication/replacements.js', import.meta.url), 'utf8');
const targets = new Map([
    ['read', 'ops_inspect_local_file'],
    ['glob', 'ops_glob'],
    ['grep', 'ops_grep'],
]);

test('a kept-official mode, a closed gate and a latched agent hide nothing', () => {
    const live = () => true;
    assert.deepEqual(restrictionTargets({ targets, keep: true, allowed: true, broken: false, live }), []);
    assert.deepEqual(restrictionTargets({ targets, keep: false, allowed: false, broken: false, live }), []);
    assert.deepEqual(restrictionTargets({ targets, keep: false, allowed: true, broken: true, live }), []);
});

test('only a counterpart with a live admission is hidden, in target order', () => {
    const hidden = restrictionTargets({
        targets,
        keep: false,
        allowed: true,
        broken: false,
        live: (name) => name !== 'ops_glob',
    });
    assert.deepEqual(hidden, ['read', 'grep']);
});

test('the controller registers a shadow only where the host still evaluates it', () => {
    assert.match(source, /const restrictSupported = typeof tools\.restrict === 'function' && !hostShape\(tools\)\.captured;/u);
    assert.match(source, /if \(restrictSupported\)\s+return;/u, 'a restrict host must not register a shadow copy');
});

test('hiding is one scope restriction per change, and it is lifted with the entry', () => {
    assert.match(source, /scoped\.restrict\(\{ deny: names \}\)/u);
    assert.match(source, /entry\.restriction\?\.\(\);/u, 'lift must hand the restriction back');
    assert.match(source, /syncRestrictions\(agent, entry\);/u, 'reconcile must recompute what the scope hides');
});

test('a PTC scope hides through the publisher, not through a host lookup', () => {
    assert.match(source, /listed\.length === 1 && listed\[0\]\?\.name === 'run_code'/u);
    assert.match(source, /ptc\?\.servable\?\.\(agent\)/u, 'bindings are not entries: ask the publisher');
    assert.match(source, /served\.has\(RAW_OFFICIAL_REPLACEMENTS\[official\] \?\? official\)/u);
});

test('prompt guidance follows a restriction, not only a shadow', () => {
    assert.match(source, /entry\.restricted\?\.has\(official\) === true/u);
});
