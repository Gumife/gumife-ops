import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { discoveryDefinition, requestedIndexQuery } from '../../lib/projections/ptc/discovery.js';
import { toolInfoDefinition, requestedToolInfoId } from '../../lib/projections/ptc/tool-info.js';
import { loadToolIndex, searchToolIndex } from '../../lib/ptc/tool-index.js';

const ROOT = new URL('../../lib/', import.meta.url);
const source = name => readFileSync(new URL(name, ROOT), 'utf8');
const ptc = source('publication/ptc.js');
const defaults = source('presets/defaults.js');
const builtin = source('presets/builtin.js');
const mount = source('consumer/mount.js');

// --- the two index projections
test('an id prefix is the catalog id grammar, not a free string', () => {
    assert.deepEqual(requestedIndexQuery({ query: 'id:glob' }), { query: 'id:glob', limit: 1 });
    assert.equal(requestedIndexQuery({ query: 'id:Glob' }), undefined);
    assert.equal(requestedIndexQuery({ query: 'id:' }), undefined);
    assert.equal(requestedIndexQuery({ query: 'id:glob', extra: true }), undefined);
    assert.equal(requestedIndexQuery({ query: '' }), undefined);
    assert.equal(requestedIndexQuery({ query: ' glob' }), undefined);
    assert.equal(requestedIndexQuery({ query: 'g'.repeat(257) }), undefined);
    assert.equal(requestedIndexQuery({ query: 'glob', limit: 0 }), undefined);
    assert.equal(requestedIndexQuery({ query: 'glob', limit: 17 }), undefined);
    assert.deepEqual(requestedIndexQuery({ query: 'glob', limit: 3 }), { query: 'glob', limit: 3 });
    assert.deepEqual(requestedIndexQuery({ query: 'glob', limit: 16 }), { query: 'glob', limit: 16 });
    assert.equal(requestedIndexQuery(null), undefined);
});

test('a bare query is a search, not a selection', () => {
    assert.deepEqual(requestedIndexQuery({ query: 'glob' }), { query: 'glob', limit: 8 });
    assert.deepEqual(requestedIndexQuery({ query: 'id:glob', limit: 4 }), { query: 'id:glob', limit: 4 });
});

test('tool_info accepts exactly one exact id', () => {
    assert.equal(requestedToolInfoId({ id: 'glob' }), 'glob');
    assert.equal(requestedToolInfoId({ id: 'glob', query: 'x' }), undefined);
    assert.equal(requestedToolInfoId({ id: 'Glob' }), undefined);
    assert.equal(requestedToolInfoId({}), undefined);
    assert.equal(requestedToolInfoId('glob'), undefined);
});

test('the declared output cannot promise a shape the executor never builds', () => {
    const discovery = discoveryDefinition(async () => ({ status: 'completed' })).output.schema;
    assert.deepEqual(discovery.properties.data.properties.status.enum, ['completed', 'not_found']);
    assert.deepEqual(discovery.required, ['status']);
    assert.equal(discovery.properties.data.additionalProperties, false);
    const info = toolInfoDefinition(async () => ({ status: 'completed' })).output.schema;
    // Only the success shape is reachable here: a missing id answers the top-level failure.
    assert.deepEqual(info.properties.data.properties.status.enum, ['completed']);
    assert.equal(info.properties.data.required, undefined);
});

test('a definition hands a completed receipt through untouched', async () => {
    const def = discoveryDefinition(async () => ({ status: 'completed', matches: [{ id: 'glob', name: 'Glob', description: 'd', executor: 'glob' }] }));
    const result = await def.execute({ query: 'glob' }, {});
    assert.equal(result.status, 'completed');
    assert.deepEqual(result.data.matches, [{ id: 'glob', name: 'Glob', description: 'd', executor: 'glob' }]);
});

test('a failed receipt is reported at the top level, not buried in data', async () => {
    const def = discoveryDefinition(async () => ({ status: 'error', error: { code: 'EXECUTOR_UNAVAILABLE', message: 'gone', effectState: 'none', retry: 'never' } }));
    const result = await def.execute({ query: 'glob' }, {});
    assert.equal(result.status, 'error');
    assert.equal(result.error.code, 'EXECUTOR_UNAVAILABLE');
    assert.equal(result.data, undefined);
    const info = toolInfoDefinition(async () => ({ status: 'error', error: { code: 'NOT_FOUND', message: 'gone', effectState: 'none', retry: 'never' } }));
    const failed = await info.execute({ id: 'glob' }, {});
    assert.equal(failed.status, 'error');
    assert.equal(failed.error.code, 'NOT_FOUND');
});

test('the bundled catalog is searchable and deterministic', () => {
    const index = loadToolIndex({});
    assert.equal(index.entries.length, 17);
    const first = searchToolIndex(index, 'file', 8).map(item => item.id);
    const again = searchToolIndex(index, 'file', 8).map(item => item.id);
    assert.deepEqual(first, again);
    assert.ok(first.length > 0 && first.length <= 8);
    assert.equal(searchToolIndex(index, 'file', 99).length <= 16, true);
    assert.deepEqual(searchToolIndex(index, '   ', 8), []);
});

// --- the publication wiring
function catalogIssues(text) {
    const issues = [];
    if (!/const catalog = gate\.typedDiscovery === true;/u.test(text))
        issues.push('the catalog switch is not read from the gate');
    if (!/const pool = new Set\(catalog \? \[\.\.\.PTC_RESIDENT_TOOLS, \.\.\.config\.allowedTools, 'result'\] : plan\.pool\);/u.test(text))
        issues.push('catalog mode does not build its pool from the trusted resident set');
    if (!/const indexable = \(agent, item\) => pool\.has\(item\.executor\) && permitted\(agent, item\.executor\);/u.test(text))
        issues.push('one admission predicate no longer guards every index surface');
    const discoverAt = text.indexOf("if (api === 'discover_tool') {");
    const sdkAt = text.indexOf("if (api === 'load_sdk') {");
    if (discoverAt < 0 || sdkAt < 0 || discoverAt > sdkAt)
        issues.push('discovery is not answered before the loader fall-through');
    if (!/entry\.pendingIndex\.add\(item\.id\);/u.test(text))
        issues.push('a selected id is not carried to the step boundary');
    if (!/for \(const id of entry\.pendingIndex\)\n\s+entry\.selectedIndex\.add\(id\);/u.test(text))
        issues.push('step/end does not promote a selected id');
    if (!/syncIndexTools\(entry\);/u.test(text))
        issues.push('nothing mounts or releases the selected executor');
    if (!/entry\.pendingIndex\.clear\(\);/u.test(text))
        issues.push('a sandbox change leaves a pending selection behind');
    if (!/for \(const dispose of entry\.indexDisposers\.values\(\)\)\n\s+attempt\(dispose\);/u.test(text))
        issues.push('teardown leaves an executor mounted');
    if (!/publish\(entry, 'discover_tool', discoveryDefinition\(execute\(entry, 'discover_tool'\)\)\);/u.test(text))
        issues.push('discover_tool is not published');
    if (!/publish\(entry, 'tool_info', toolInfoDefinition\(execute\(entry, 'tool_info'\)\)\);/u.test(text))
        issues.push('tool_info is not published');
    if (!/if \(plan\.loader && !catalog\)\n\s+publish\(entry, 'load_sdk'/u.test(text))
        issues.push('the loader is still published beside the directory');
    if (!/item\.source === 'ops' && indexable\(agent, item\)/u.test(text))
        issues.push('user catalog entries can reach the authoritative prompt');
    if (!/resident: catalog\n\s+\? gate\.dynamic !== false \? \[publicToolName\('discover_tool'\), publicToolName\('tool_info'\)\] : \[\]/u.test(text))
        issues.push('the guidance surface still names the loader');
    return issues;
}

test('the publication answers discovery instead of publishing a loader', () => {
    assert.deepEqual(catalogIssues(ptc), []);
});

test('the wiring gate catches the loader shape it bans', () => {
    const broken = ptc
        .replace("if (plan.loader && !catalog)", 'if (plan.loader)')
        .replace("entry.pendingIndex.add(item.id);", 'void item;');
    assert.ok(catalogIssues(broken).length >= 2, 'the old loader shape must be caught');
});

test('the ops-ptc row asks for exact-name discovery end to end', () => {
    assert.match(defaults, /'ops-ptc': Object\.freeze\(\{[^}]*typedDiscovery: true/u);
    assert.match(builtin, /modeGate\(root, mode, config\.batchingGuidance, config\.batchingTelemetry, plan\.typedDiscovery === true\)/u);
    assert.match(builtin, /typedDiscovery,/u);
    assert.match(mount, /resident: gate\.typedDiscovery \? false : plan\.residentTools/u);
    assert.match(mount, /if \(plan\.replaceOfficial && !gate\.typedDiscovery\)/u);
});
