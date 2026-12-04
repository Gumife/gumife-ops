import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { unloadRequested, requestedApis } from '../../lib/projections/ptc/loader.js';
import { SDK_CAPABILITIES, SDK_PARAMETERS, SDK_OUTPUT } from '../../lib/capabilities/sdk.js';

const ROOT = new URL('../../lib/', import.meta.url);
const source = name => readFileSync(new URL(name, ROOT), 'utf8');
const ptc = source('publication/ptc.js');

// The PTC row used to register every pool member at attach time. Two costs followed:
// every request evaluated a when() per API, and a loaded name could never be handed
// back. These tests pin the two invariants that replaced it.
function lazyIssues(text) {
    const issues = [];
    if (!/const residentNow = \(api\) => resident\.has\(api\);/u.test(text))
        issues.push('no anchor for what is registered up front');
    if (!/if \(residentNow\(api\)\)\n\s+publish\(entry, api, def\);/u.test(text))
        issues.push('the attach loop registers every pool member again');
    if (!/entry\.published\.set\(api, dispose\);/u.test(text))
        issues.push('a publication keeps no disposer, so it can never be handed back');
    if (!/const unpublish = \(entry, api\) => \{/u.test(text))
        issues.push('no release path');
    if (!/entry\.definitions\.delete\(publicToolName\(api\)\);\n\s+try \{\n\s+dispose\(\);/u.test(text))
        issues.push('a release leaves the definition behind');
    if (!/entry\.pending\.set\(name, !unloading\);/u.test(text))
        issues.push('load_sdk cannot carry a release');
    if (!/for \(const \[api, loading\] of entry\.pending\)/u.test(text))
        issues.push('step/end cannot tell a load from a release');
    if (!/entry\.selected\.delete\(api\);\n\s+unpublish\(entry, api\);\n\s+publicationRecord\(\{ kind: 'publish', layer: 'ptc', site: 'ptc:unload', session: sessionIdOf\(agent\), api: String\(api\), published,/u.test(text))
        issues.push('a release leaves the selection but no ledger line');
    if (!/entry\.selected\.add\(api\);\n\s+publicationRecord\(\{ kind: 'publish', layer: 'ptc', site: 'ptc:load', session: sessionIdOf\(agent\), api: String\(api\), published: activate\(entry, api\) === true,/u.test(text))
        issues.push('a load registers the API but leaves no ledger line');
    return issues;
}

test('the PTC row registers lazily and can hand a publication back', () => {
    assert.deepEqual(lazyIssues(ptc), []);
});

test('the lazy shape gate catches the eager shape it bans', () => {
    const eager = ptc
        .replace("if (residentNow(api))", 'if (true)')
        .replace('entry.published.set(api, dispose);', 'void dispose;')
    assert.ok(lazyIssues(eager).length >= 2, 'an eager registration must be caught');
});

test('a release is recorded once, by the caller', () => {
    const body = ptc.slice(ptc.indexOf('const unpublish = (entry, api) => {'));
    const close = body.indexOf('\n        };');
    const record = body.indexOf('publicationRecord');
    assert.ok(close > 0, 'the release path must still be there');
    assert.ok(record === -1 || record > close, 'unpublish must not write its own ledger line');
});

test('the ledger gate catches a missing line in either direction', () => {
    const noLoad = ptc.replace(/publicationRecord\(\{ kind: 'publish', layer: 'ptc', site: 'ptc:load'[^\n]*\n/u, '\n');
    const noRelease = ptc.replace(/publicationRecord\(\{ kind: 'publish', layer: 'ptc', site: 'ptc:unload'[^\n]*\n/u, '\n');
    assert.notEqual(noLoad, ptc, 'the load line must exist to be removed');
    assert.notEqual(noRelease, ptc, 'the release line must exist to be removed');
    assert.ok(lazyIssues(noLoad).length >= 1, 'a load without a ledger line must be caught');
    assert.ok(lazyIssues(noRelease).length >= 1, 'a release without a ledger line must be caught');
});

test('a release does not wait on the shell slot', () => {
    // recoverBash republishes bash. A release must not trigger it, or unloading bash
    // would silently reload the very slot the caller asked to drop.
    assert.ok(/if \(!unloading && requested\.length !== apis\.length/u.test(ptc));
    assert.ok(!/unloading \|\| requested\.length !== apis\.length/u.test(ptc));
});

test('resident members are named in the description and cannot be selected', () => {
    const description = SDK_CAPABILITIES[0].description;
    assert.match(description, /inspect_local_file is resident/u);
    assert.match(description, /unload: true/u);
});

test('the loader accepts unload and rejects a non-boolean', () => {
    const allowed = ['grep', 'glob'];
    assert.deepEqual(requestedApis({ tools: ['grep'], unload: true }, allowed), ['grep']);
    assert.deepEqual(requestedApis({ tools: ['grep'], unload: false }, allowed), ['grep']);
    assert.equal(requestedApis({ tools: ['grep'], unload: 'yes' }, allowed), 'unload must be a boolean.');
    assert.equal(requestedApis({ tools: ['grep'], purge: true }, allowed), 'Unknown SDK argument: purge');
});

test('unloadRequested reads only an explicit true', () => {
    assert.equal(unloadRequested({ tools: ['grep'], unload: true }), true);
    assert.equal(unloadRequested({ tools: ['grep'] }), false);
    assert.equal(unloadRequested({ tools: ['grep'], unload: 'true' }), false);
    assert.equal(unloadRequested(null), false);
    assert.equal(unloadRequested([]), false);
});

test('the schema advertises unload and a revocable cost', () => {
    assert.equal(SDK_PARAMETERS.properties.unload.type, 'boolean');
    assert.deepEqual(SDK_PARAMETERS.required, ['tools']);
    assert.match(SDK_OUTPUT.properties.costChars.description, /unload: true gives them back/u);
});