import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gitStateText, workspaceDigest } from '../../lib/delivery-gate/gate.js';
import { resolveDeliveryGateConfig } from '../../lib/delivery-gate/config.js';
import { onTurnStopping } from '../../lib/components/delivery-gate/index.js';

const workdir = mkdtempSync(join(tmpdir(), 'dsh-ops-gate-digest-'));
const script = join(workdir, 'verify.sh');
writeFileSync(script, 'exit 0');
const config = resolveDeliveryGateConfig({ enabled: true, scripts: ['verify.sh'], maxRounds: 3, minGapMs: 0 });
const ctx = () => { const messages = []; return { messages, logger: { debug: (line) => messages.push(line) }, get: () => undefined }; };
const agent = (id) => ({ session: { id, cwd: workdir }, steer: () => { } });
const state = () => { const map = new Map(); return { map, remember: (key, value) => map.set(key, value) }; };
const digestOf = (value, scope = 'script') => () => ({ digest: value, scope });

test('without git the digest covers the script bytes and says so', () => {
    const first = workspaceDigest({ script, cwd: workdir, git: () => null });
    assert.equal(first.scope, 'script');
    assert.equal(typeof first.digest, 'string');
    writeFileSync(script, 'exit 1');
    const second = workspaceDigest({ script, cwd: workdir, git: () => null });
    assert.notEqual(second.digest, first.digest, 'editing the instrument changes its digest');
    writeFileSync(script, 'exit 0');
});

test('a git state joins the digest, so either side changing is visible', () => {
    const a = workspaceDigest({ script, cwd: workdir, git: () => 'HEAD-A\0clean' });
    const b = workspaceDigest({ script, cwd: workdir, git: () => 'HEAD-A\0 M file' });
    const c = workspaceDigest({ script, cwd: workdir, git: () => 'HEAD-B\0clean' });
    assert.equal(a.scope, 'script+git');
    assert.notEqual(a.digest, b.digest);
    assert.notEqual(a.digest, c.digest);
});

test('an unreadable script has no digest', () => {
    const value = workspaceDigest({ script: join(workdir, 'missing.sh'), cwd: workdir, git: () => null });
    assert.deepEqual(value, { digest: null, scope: 'unreadable' });
});

test('an unchanged digest skips the rerun', async () => {
    const store = state();
    const log = ctx();
    let runs = 0;
    const run = async () => { runs += 1; return { ok: true, broken: false, code: 0, out: '', seconds: 1, timedOut: false }; };
    const target = agent('s1');
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 1 }, run, undefined, digestOf('d1', 'script+git'));
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 2 }, run, undefined, digestOf('d1', 'script+git'));
    assert.equal(runs, 1, 'the second turn reuses the pass');
    assert.equal(store.map.get('s1').last.unchanged, true);
    assert.ok(log.messages.some(line => line.includes('UNCHANGED')), 'the skip is reported');
});

test('a digest that only covers the script never skips a rerun', async () => {
    // This workspace is not a git work tree, so this is the shape its digest always has: the same
    // bytes after an edit elsewhere. Skipping on it would report a pass for a tree nobody checked.
    const store = state();
    const log = ctx();
    let runs = 0;
    const run = async () => { runs += 1; return { ok: true, broken: false, code: 0, out: '', seconds: 1, timedOut: false }; };
    const target = agent('s5');
    for (const turn of [1, 2])
        await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn }, run, undefined, digestOf('d1'));
    assert.equal(runs, 2, 'a script-only digest is not evidence that the tree is unchanged');
    assert.equal(store.map.get('s5').last.unchanged, undefined);
});
test('a changed digest runs again', async () => {
    const store = state();
    const log = ctx();
    let runs = 0;
    const run = async () => { runs += 1; return { ok: true, broken: false, code: 0, out: '', seconds: 1, timedOut: false }; };
    const target = agent('s2');
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 1 }, run, undefined, digestOf('d1', 'script+git'));
    await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn: 2 }, run, undefined, digestOf('d2', 'script+git'));
    assert.equal(runs, 2);
});

test('a failure is never skipped, even with the same digest', async () => {
    const store = state();
    const log = ctx();
    let runs = 0;
    const run = async () => { runs += 1; return { ok: false, broken: false, code: 1, out: 'no', seconds: 1, timedOut: false }; };
    const target = agent('s3');
    for (const turn of [1, 2])
        await onTurnStopping(log, config, store.map, store.remember, { agent: target, signal: { aborted: false }, turn }, run, undefined, digestOf('d1'));
    assert.equal(runs, 2);
});

test('a pass records the digest and its scope', async () => {
    const store = state();
    const log = ctx();
    await onTurnStopping(log, config, store.map, store.remember, { agent: agent('s4'), signal: { aborted: false }, turn: 1 }, async () => ({ ok: true, broken: false, code: 0, out: '', seconds: 1, timedOut: false }), undefined, digestOf('d9', 'script+git'));
    assert.equal(store.map.get('s4').last.digest, 'd9');
    assert.equal(store.map.get('s4').last.scope, 'script+git');
});

test('the digest is only consulted after a pass', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/components/delivery-gate/index.js', import.meta.url), 'utf8');
    const guard = source.indexOf('prev.last?.ok === true');
    const run = source.indexOf('result = await run(');
    assert.notEqual(guard, -1, 'the guard exists');
    assert.ok(guard < run, 'the unchanged check happens before the run');
});

test('one porcelain-v2 status yields the HEAD the digest needs', () => {
    // F138: the gate runs this at every turn boundary, and each spawnSync blocks the host thread
    // with its own 10s ceiling. One `git status --porcelain=v2 --branch` call answers both
    // questions because it prints `# branch.oid` ahead of the entries.
    const text = '# branch.oid 1a2b3c4d\n# branch.head main\n1 .M N... 100644 100644 100644 0 0 a/b\n';
    const state = gitStateText(text);
    assert.ok(state.startsWith('1a2b3c4d'), state);
    assert.ok(state.includes(text), 'the entries stay in the digest input');
    assert.equal(gitStateText('# branch.head main\n1 .M N... 100644 100644 100644 0 0 a/b\n'), null,
        'a status without an oid is not a HEAD');
    assert.equal(gitStateText('# branch.oid (initial)\n'), null,
        'an uncommitted repository is not in a git state, or every empty repo shares one digest');
    assert.equal(gitStateText(''), null);
});

test('the git state costs one spawn, not two', async () => {
    const { readFileSync } = await import('node:fs');
    const gate = readFileSync(new URL('../../lib/delivery-gate/gate.js', import.meta.url), 'utf8');
    const spawns = gate.match(/spawnSync\(/gu) ?? [];
    assert.equal(spawns.length, 1, 'one synchronous git call: two of them stack two 10s ceilings');
    assert.ok(gate.includes("'--porcelain=v2'") && gate.includes("'--branch'"), 'the branch header carries the HEAD');
    assert.ok(!gate.includes("'rev-parse'"), 'the second spawn is gone, not renamed');
});
