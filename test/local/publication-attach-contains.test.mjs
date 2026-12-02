import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const ROOT = new URL('../../lib/publication/', import.meta.url);
const source = name => readFileSync(new URL(name, ROOT), 'utf8');

// The host dispatches agent/created through ctx.serial(): one rejecting listener aborts
// the agent's creation and every listener queued behind it. A publication attachment is
// optional equipment, so its failure may never travel up that chain.
function shapeIssues(text, kind) {
    const issues = [];
    if (/await attach\(agent\)/u.test(text))
        issues.push('a listener awaits attach() directly, so a failed attachment rejects agent/created');
    if (/\.map\(attach\)/u.test(text))
        issues.push('a startup pass maps attach() bare, so the whole row rejects on one agent');
    if (kind === 'ptc' && !/attachSafely/u.test(text))
        issues.push('ptc never contains attachment failures');
    if (kind === 'native') {
        if (/await entries\.get\(agent\)\?\.ready;/u.test(text))
            issues.push('the agent/created listener awaits a bare ready promise');
        if (/\.map\(entry => entry\.ready\)/u.test(text))
            issues.push('the startup pass awaits bare ready promises');
    }
    return issues;
}

test('the PTC row contains attachment failures at every entry point', () => {
    assert.deepEqual(shapeIssues(source('ptc.js'), 'ptc'), []);
});

test('the native row contains attachment failures at every entry point', () => {
    assert.deepEqual(shapeIssues(source('native.js'), 'native'), []);
});

test('the shape gate actually catches the bare shapes it bans', () => {
    const ptc = "ctx.on('agent/created', async ({ agent }) => { await attach(agent); });";
    assert.equal(shapeIssues(ptc, 'ptc').length >= 1, true);
    assert.equal(shapeIssues('await Promise.all(list.map(attach));', 'ptc').length >= 1, true);
    assert.equal(shapeIssues('await entries.get(agent)?.ready;', 'native').length, 1);
    assert.equal(shapeIssues('await Promise.all([...entries.values()].map(entry => entry.ready));', 'native').length, 1);
});

test('the containment helpers are the only path to attach', () => {
    const ptc = source('ptc.js');
    const calls = ptc.match(/attachSafely\(/gu) ?? [];
    assert.ok(calls.length >= 3, 'reconcile, agent/created and startup: ' + calls.length);
    assert.ok(/const attachSafely = \(agent, site\) => attach\(agent\)\.catch/u.test(ptc));
    const warn = ptc.indexOf('attachment failed during ${site}');
    assert.ok(warn > 0, 'the failure names the site it came from');
});