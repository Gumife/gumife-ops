import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { admitsAmong } from '../../lib/publication/admission.js';
import { admitsDefinition } from '../../lib/publication/identity.js';

const activation = { agent: { id: 'agent-1' } };
const quiet = { dispatch: async () => ({}) };
const says = (value) => ({ ...quiet, present: async () => value });
const throws = (error) => ({ ...quiet, present: async () => { throw error; } });

test('a grant with no predicate admits the activation', async () => {
    assert.deepEqual(await admitsAmong([quiet], activation), { admitted: true, failed: 0 });
});

test('an answering predicate decides it', async () => {
    assert.deepEqual(await admitsAmong([says(true)], activation), { admitted: true, failed: 0 });
    assert.deepEqual(await admitsAmong([says(false)], activation), { admitted: false, failed: 0 });
});

test('a failing predicate does not mask a later grant that can answer', async () => {
    const verdict = await admitsAmong([throws(new Error('policy unavailable')), says(true)], activation);
    assert.deepEqual(verdict, { admitted: true, failed: 1 });
});

test('the failing grant is counted, not mistaken for a refusal', async () => {
    assert.deepEqual(await admitsAmong([says(false), throws(new Error('boom'))], activation), { admitted: false, failed: 1 });
    assert.deepEqual(await admitsAmong([throws(new Error('a')), throws(new Error('b'))], activation), { admitted: false, failed: 2 });
});

test('a synchronous throw is contained the same way as a rejected promise', async () => {
    const sync = { ...quiet, present: () => { throw new Error('sync'); } };
    assert.deepEqual(await admitsAmong([sync, says(true)], activation), { admitted: true, failed: 1 });
});

test('a non-Error rejection still counts as a predicate that could not answer', async () => {
    const string = { ...quiet, present: async () => { throw 'denied'; } };
    assert.deepEqual(await admitsAmong([string], activation), { admitted: false, failed: 1 });
});

test('predicates are asked in order and no further once one admits', async () => {
    const asked = [];
    const seen = (name, answer) => ({ ...quiet, present: async () => { asked.push(name); return answer; } });
    assert.equal((await admitsAmong([seen('a', false), seen('b', true), seen('c', true)], activation)).admitted, true);
    assert.deepEqual(asked, ['a', 'b']);
});

test('an empty grant list admits nothing and fails nothing', async () => {
    assert.deepEqual(await admitsAmong([], activation), { admitted: false, failed: 0 });
});

test('the activation is handed to every predicate unchanged', async () => {
    const received = [];
    const spy = { ...quiet, present: async (value) => { received.push(value); return false; } };
    await admitsAmong([spy, spy], activation);
    assert.equal(received.length, 2);
    assert.equal(received[0], activation);
});


// The identity decision moved into lib/publication/identity.js: 0.3.0 hands the executor no
// captured tool set and no tools.executable(), and its registry views answer for the caller
// (a PTC step sees only the outer tool), so the old guard refused every published call.
test('a captured tool set still proves the definition exactly', () => {
    const definition = { name: 'ops_stat' };
    const same = admitsDefinition({ toolSet: {}, tools: { executable: () => definition }, definition, next: definition });
    const other = admitsDefinition({ toolSet: {}, tools: { executable: () => ({ name: 'ops_stat' }) }, definition, next: definition });
    assert.equal(same, true);
    assert.equal(other, false, 'a different object is a stale or foreign registration');
});

test('an executable that cannot answer refuses instead of guessing', () => {
    const definition = { name: 'ops_stat' };
    const verdict = admitsDefinition({ toolSet: {}, tools: { executable: () => { throw new Error('registry closed'); } }, definition, next: definition });
    assert.equal(verdict, false);
});

test('without a captured set the live registration is the whole proof', () => {
    const definition = { name: 'ops_stat' };
    assert.equal(admitsDefinition({ definition, next: definition }), true,
        '0.3.0 keeps no captured set, so refusing here would refuse every published call');
    assert.equal(admitsDefinition({ definition: { name: 'ops_stat' }, next: definition }), false, 'a withdrawn registration is stale');
    assert.equal(admitsDefinition({ definition, next: definition, retired: true }), false, 'a retired publication serves nothing');
});

test('the registrar routes dispatch through the shared decision', async () => {
    const source = await readFile(new URL('../../lib/publication/registrar.js', import.meta.url), 'utf8');
    assert.match(source, /admitsDefinition\(\{ toolSet: exec\.toolSet, tools, agent: exec\.agent/, 'the dispatch path asks identity.js with the host service');
    assert.doesNotMatch(source, /tools\.executable\(name, exec\.agent, exec\.toolSet\)/, 'no second, private copy of the check is left behind');
});
// The registrar must keep routing through the helper: a bare await on a predicate would restore the
// old behaviour where one unreadable policy silently retracted the tool.
test('the registrar admits through the helper and files a failed predicate apart', async () => {
    const source = await readFile(new URL('../../lib/publication/registrar.js', import.meta.url), 'utf8');
    assert.ok(source.includes("from './admission.js'"), 'registrar imports the helper');
    assert.ok(source.includes('admitsAmong(matching, activation)'), 'the grant loop routes through admitsAmong');
    assert.ok(!source.includes('await grant.present(activation)'), 'no bare predicate await is left behind');
    assert.ok(source.includes("noteRefusal('predicate-failed'"), 'a failed predicate has its own reason');
    assert.ok(source.includes("noteRefusal('grant-absent'"), 'an ordinary miss keeps its reason');
});

test('a refusal reason other than no-match is filed as an error', async () => {
    const source = await readFile(new URL('../../lib/publication/registrar.js', import.meta.url), 'utf8');
    assert.ok(source.includes("const kind = reason === 'no-match' ? 'skip' : 'error';"), 'only no-match is a skip');
});
