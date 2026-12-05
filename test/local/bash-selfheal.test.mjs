import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registrationVisible } from '../../lib/shells/registration-probe.js';
import { mapBashAlias } from '../../lib/shells/bash-alias.js';

const read = rel => readFile(new URL('../../lib/' + rel, import.meta.url), 'utf8');

// --- the probe itself -------------------------------------------------------

const toolWith = get => ({ get });

test('a registration the view still resolves is visible', () => {
    const definition = { name: 'ops_bash' };
    assert.equal(registrationVisible(toolWith(() => definition), { id: 'a' }, 'ops_bash'), true);
});

test('a registration the view lost is not visible', () => {
    assert.equal(registrationVisible(toolWith(() => undefined), { id: 'a' }, 'ops_bash'), false);
});

test('null is a missing registration, not a definition', () => {
    assert.equal(registrationVisible(toolWith(() => null), { id: 'a' }, 'ops_bash'), false);
});

test('an adapter without get cannot answer and is not read as missing', () => {
    assert.equal(registrationVisible({}, { id: 'a' }, 'ops_bash'), true);
    assert.equal(registrationVisible(undefined, { id: 'a' }, 'ops_bash'), true);
});

test('a throwing probe is not read as missing', () => {
    const tools = toolWith(() => { throw new Error('view unavailable'); });
    assert.equal(registrationVisible(tools, { id: 'a' }, 'ops_bash'), true);
});

test('the probe asks for the raw name and the asking Agent', () => {
    const seen = [];
    const agent = { id: 'agent-a' };
    registrationVisible(toolWith((name, scope) => { seen.push([name, scope]); return {}; }), agent, 'ops_bash');
    assert.deepEqual(seen, [['ops_bash', agent]]);
});

// --- the shell slot: reconcile self-check and its recovery exit -------------

test('reconcile republishes when the view lost a registration it recorded', async () => {
    const source = await read('session-shells.js');
    assert.ok(source.includes('registrationVisible(entry.ctx?.tools, agent, BASH_TOOL)'),
        'the publishable skip must consult the view');
    const skip = source.slice(source.indexOf('const publishable = permitted.get(agent) === true;'),
        source.indexOf('clear(entry);', source.indexOf('const publishable = permitted.get(agent) === true;')));
    assert.ok(skip.includes('entry.generation === generation &&'), 'a rebuilt definition still republishes');
    assert.ok(skip.includes('!publishable ||'), 'a withdrawn layer keeps its old short circuit');
});

test('the recovery pass reports the view and disposes nothing itself', async () => {
    const source = await read('session-shells.js');
    const start = source.indexOf('const reload = async (agent) => {');
    assert.ok(start >= 0, 'the shell slot exposes a reload exit');
    const body = source.slice(start, source.indexOf('const attach = (agent) => {', start));
    assert.ok(body.includes('await scheduleReconcile();'), 'the exit runs a real pass');
    assert.ok(body.includes('return registrationVisible(entry.ctx?.tools, agent, BASH_TOOL);'),
        'the answer is the view, not the intent');
    assert.ok(!body.includes('clear(entry)'), 'a tool call must not dispose the layer it lives in');
    assert.ok(body.includes('!allowed(agent)'), 'admission is re-read before answering');
});

test('the shell mount hands that exit to its caller', async () => {
    const source = await read('session-shells.js');
    assert.ok(source.includes('return { reloadBash: reload };'));
});

// --- the PTC loader: bash is requestable, never publishable by this row -----

test('bash is requestable only where a shell owner exists', async () => {
    const source = await read('publication/ptc.js');
    assert.ok(source.includes("typeof gate.recoverBash === 'function'"),
        'the hook is read from the gate, not assumed');
    assert.ok(source.includes('recoverBash === undefined ? allowedApis(agent)'),
        'without the hook bash is not offered');
    assert.ok(source.includes('...allowedApis(agent), BASH_TOOL'),
        'with the hook bash joins the requestable names');
});

test('bash never enters the publication pool', async () => {
    const source = await read('publication/ptc.js');
    const pool = source.slice(source.indexOf('const pool = new Set('), source.indexOf('const owns = '));
    // Since the disclosure tier landed, the pool is derived rather than restated; the
    // plan still names only resident/alwaysLoaded/allowedTools and result, never bash.
    assert.ok(pool.includes('plan.pool'), 'the pool comes from the disclosure plan');
    assert.ok(!pool.includes('BASH_TOOL'), 'the pool feeds definition(), which has no shell schema');
    const plan = await read('ptc/disclosure.js');
    assert.ok(!plan.includes('BASH_TOOL') && !plan.includes('bash'), 'the plan has no shell slot to leak');
});

test('a bash request is answered by the owner, not by the pending set', async () => {
    const source = await read('publication/ptc.js');
    const start = source.indexOf("if (api === 'load_sdk') {");
    const branch = source.slice(start, source.indexOf('const rotateFiles =', start));
    assert.ok(branch.includes('requested.filter(name => name !== BASH_TOOL)'),
        'bash is split out of the loaded names');
    assert.ok(branch.includes('await recoverBash(entry.agent, exec.signal)'),
        'the owner runs its own pass');
    assert.ok(branch.includes("failure('POLICY_DENIED', 'bash stays unpublished"),
        'a refused republish is reported, not reported as loaded');
    assert.ok(branch.includes('for (const name of apis)'), 'only publishable names reach pending');
    assert.ok(!branch.includes('entry.pending.add(BASH_TOOL)'), 'bash is never selected for publication');
});

test('the SDK description and directory advertise bash with that owner', async () => {
    const source = await read('publication/ptc.js');
    assert.ok(source.includes('sdkDefinition(sdkNames, execute(entry, \'load_sdk\'))'),
        'the schema text lists what a request may name');
    assert.ok(source.includes('renderSdkDirectory(requestable(agent), callable)'),
        'the on-demand hint counts bash as requestable');
});

// --- consumer wiring -------------------------------------------------------

test('the loader gets the shell exit only when this profile has a shell slot', async () => {
    const source = await read('consumer/mount.js');
    assert.ok(source.includes('reloadBash = mountSessionBash(inner, core, shells, gate)?.reloadBash;'),
        'the exit is captured from the mount that owns bash');
    assert.ok(source.includes('recoverBash: plan.shell ? (agent, signal) => reloadBash?.(agent, signal)'),
        'no shell slot means no offered recovery path');
});

// --- both spellings of the shell slot --------------------------------------

test('a request for bash resolves to the name the loader publishes', () => {
    assert.deepEqual(mapBashAlias(['bash'], 'ops_bash'), ['ops_bash']);
    assert.deepEqual(mapBashAlias(['ops_bash'], 'ops_bash'), ['ops_bash']);
    assert.deepEqual(mapBashAlias(['bash', 'grep'], 'ops_bash'), ['ops_bash', 'grep']);
});

test('the alias leaves every other raw name for the pool to judge', () => {
    assert.deepEqual(mapBashAlias(['sh', 'grep'], 'ops_bash'), ['sh', 'grep']);
    assert.deepEqual(mapBashAlias([], 'ops_bash'), []);
});

test('the loader maps before it validates, so neither spelling is a policy denial', async () => {
    const source = await read('publication/ptc.js');
    const branch = source.slice(source.indexOf("if (api === 'load_sdk') {"));
    const mapped = branch.indexOf('mapBashAlias(args.tools, BASH_TOOL)');
    const validated = branch.indexOf('requestedApis(asked,');
    assert.ok(mapped >= 0, 'the branch rewrites the spelling it was asked for');
    assert.ok(validated > mapped, 'the pool sees the resolved name, not the colloquial one');
});
// The wrapper/reconcilePass split once lost the flag: a free variable threw at the first
// real pass and took the host down. node --check and string tests cannot see that, so the
// split itself is pinned here.
test('the reconcile wrapper hands its flag to the pass body', async () => {
    const source = await read('session-shells.js');
    assert.ok(source.includes('const reconcilePass = (refreshDefinitions = false) =>'), 'the pass declares the flag it reads');
    const wrapper = source.slice(source.indexOf('const reconcile = (refreshDefinitions = false) =>'), source.indexOf('const reconcilePass = (refreshDefinitions = false) =>'));
    assert.ok(wrapper.includes('reconcilePass(refreshDefinitions);'), 'the wrapper passes the flag, not the bare call');
    const pass = source.slice(source.indexOf('const reconcilePass = (refreshDefinitions = false) =>'));
    assert.ok(pass.includes('refreshDefinitions'), 'the body still reads it');
    assert.ok(!/\brefreshDefinitions\b/.test(source.slice(0, source.indexOf('const reconcile = '))), 'no earlier scope uses the name');
});