import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { onTurnStopping } from '../../lib/components/delivery-gate/index.js';
import { resolveDeliveryGateConfig } from '../../lib/delivery-gate/config.js';
import {
    createGateLog,
    GATE_LOG_LIMIT,
    gateLogSuppressed,
    inTestProcess,
    gateLogPath,
    gateLogTarget,
    gateVerdict,
    MAX_WRITE_FAILURES,
    REASONS,
    VERDICTS,
} from '../../lib/delivery-gate/verdict-log.js';

const tempDir = () => mkdtempSync(path.join(os.tmpdir(), 'dsh-gate-verdict-'));
const lines = (file) => readFileSync(file, 'utf8').split(String.fromCharCode(10)).filter((line) => line.length > 0);

// --- where the sink goes ----------------------------------------------------

test('the sink is off only when the environment says so, and redirectable', () => {
    assert.equal(gateLogTarget({ DSH_OPS_GATE_LOG: '0' }), undefined);
    assert.equal(gateLogTarget({ DSH_OPS_GATE_LOG: 'false' }), undefined);
    assert.equal(gateLogTarget({ DSH_HOME: 'C:/home' }), path.join('C:/home', 'dsh-ops', 'gate', 'verdicts.jsonl'));
    assert.equal(gateLogTarget({ DSH_OPS_GATE_LOG: '1', DSH_HOME: 'C:/home' }), path.join('C:/home', 'dsh-ops', 'gate', 'verdicts.jsonl'));
    assert.equal(gateLogTarget({ DSH_OPS_GATE_LOG: 'C:/tmp/some.jsonl' }), path.resolve('C:/tmp/some.jsonl'));
    const off = createGateLog({ env: { DSH_OPS_GATE_LOG: 'false' } });
    assert.equal(off.path, undefined);
    assert.equal(off.record({ verdict: 'pass' }), false);
});

// --- what a record may say --------------------------------------------------

test('only the closed field set is written; unknown keys never reach the file', () => {
    const dir = tempDir();
    const file = path.join(dir, 'verdicts.jsonl');
    const log = createGateLog({ env: {}, target: file });
    assert.equal(log.record({
        verdict: 'fail',
        session: 's1',
        turn: 3,
        code: 1,
        digest: 'abc',
        scope: 'script',
        durationMs: 12,
        steered: true,
        rounds: 1,
        reason: 'budget-spent',
        promptText: 'secret work content',
        cwd: 'C:/private/project',
    }), true);
    const [entry] = lines(file).map((line) => JSON.parse(line));
    assert.equal(entry.verdict, 'fail');
    assert.equal(entry.session, 's1');
    assert.equal(entry.turn, 3);
    assert.equal(entry.reason, 'budget-spent');
    assert.equal(entry.steered, true);
    assert.equal(typeof entry.at, 'string');
    assert.equal(typeof entry.pid, 'number');
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'promptText'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(entry, 'cwd'), false);
    rmSync(dir, { recursive: true, force: true });
});

test('an unshaped record is refused rather than guessed at', () => {
    const dir = tempDir();
    const file = path.join(dir, 'verdicts.jsonl');
    const log = createGateLog({ env: {}, target: file });
    assert.equal(log.record({ verdict: 'passed' }), false);
    assert.equal(log.record({ verdict: 'fail', reason: 'because' }), false);
    assert.equal(log.record({ verdict: 'pass', durationMs: -1 }), false);
    assert.equal(log.record({ verdict: 'pass', turn: 'two' }), false);
    assert.equal(log.record({ verdict: 'pass', steered: 'yes' }), false);
    assert.equal(log.record(undefined), false);
    assert.equal(existsSync(file), false);
    // Every enumerated verdict opens a row; every reason is a word, not a sentence.
    for (const verdict of VERDICTS)
        assert.equal(log.record({ verdict }), true, verdict);
    assert.equal(lines(file).length, VERDICTS.length);
    for (const reason of REASONS)
        assert.equal(log.record({ verdict: 'fail', reason }), true, reason);
    rmSync(dir, { recursive: true, force: true });
});

test('identifiers are clipped so one long session id cannot bloat a row', () => {
    const dir = tempDir();
    const file = path.join(dir, 'verdicts.jsonl');
    const log = createGateLog({ env: {}, target: file });
    log.record({ verdict: 'pass', session: 'x'.repeat(200), digest: 'y'.repeat(200), scope: 'z'.repeat(200) });
    const [entry] = lines(file).map((line) => JSON.parse(line));
    assert.equal(entry.session.length, 64);
    assert.equal(entry.digest.length, 64);
    assert.equal(entry.scope.length, 64);
    rmSync(dir, { recursive: true, force: true });
});

// --- size and failure policy ------------------------------------------------

test('a sink past its limit rotates once and keeps appending', () => {
    const dir = tempDir();
    const file = path.join(dir, 'verdicts.jsonl');
    writeFileSync(file, 'x'.repeat(GATE_LOG_LIMIT + 10));
    const log = createGateLog({ env: {}, target: file });
    assert.equal(log.record({ verdict: 'pass' }), true);
    assert.equal(existsSync(file + '.1'), true);
    assert.equal(lines(file).length, 1);
    // A second record does not rotate again: the old file is gone, the current one grows.
    writeFileSync(file, 'x'.repeat(GATE_LOG_LIMIT + 10));
    assert.equal(log.record({ verdict: 'fail' }), true);
    assert.equal(lines(file).length, 1);
    rmSync(dir, { recursive: true, force: true });
});

test('consecutive write failures close the sink without ever throwing', () => {
    let attempts = 0;
    const log = createGateLog({
        env: {},
        target: path.join(tempDir(), 'verdicts.jsonl'),
        write: () => { attempts += 1; throw new Error('disk full'); },
    });
    assert.equal(log.record({ verdict: 'pass' }), false);
    assert.equal(log.record({ verdict: 'pass' }), false);
    assert.equal(attempts, 2);
    assert.equal(log.record({ verdict: 'pass' }), false);
    assert.equal(attempts, MAX_WRITE_FAILURES);
    // Closed: further records do not touch the writer at all.
    assert.equal(log.record({ verdict: 'pass' }), false);
    assert.equal(attempts, MAX_WRITE_FAILURES);
    // A failure that is never reported is still not an exception to the caller.
    assert.doesNotThrow(() => log.record({ verdict: 'fail' }));
});

// --- the component actually feeds it ---------------------------------------

const workspace = (script = 'verify.ps1') => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-gate-ws-'));
    if (script !== null)
        writeFileSync(path.join(dir, script), 'exit 0');
    return dir;
};
const harness = (dir, run, digest = () => ({ digest: 'd1', scope: 'script' })) => {
    const records = [];
    const steers = [];
    const agent = { session: { id: 's1', cwd: dir }, steer: (message) => { steers.push(message); } };
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    const state = new Map();
    const remember = (key, value) => { state.set(key, value); };
    const config = resolveDeliveryGateConfig({ enabled: true });
    const call = (payload) => onTurnStopping(ctx, config, state, remember, payload, run, undefined, digest, (fields) => { records.push(fields); });
    return { records, steers, agent, call };
};

test('a pass is recorded with its digest, scope and duration', async () => {
    const dir = workspace();
    const digest = () => ({ digest: 'd1', scope: 'script+git' });
    const { records, agent, call } = harness(dir, async () => ({ ok: true, code: 0, seconds: 1.25, out: 'PASS' }), digest);
    await call({ agent, turn: 7 });
    assert.deepEqual(records, [{ session: 's1', turn: 7, verdict: 'pass', scope: 'script+git', digest: 'd1', durationMs: 1250 }]);
    // A second stop on a tree the digest actually watched is its own verdict, not silence.
    await call({ agent, turn: 7 });
    assert.equal(records[1].verdict, 'unchanged');
    rmSync(dir, { recursive: true, force: true });
});

test('a script-only digest records a rerun, not an unchanged verdict', async () => {
    // This workspace is not a git work tree, so its digest always looks like this and never
    // proves the tree stayed put. Reporting `unchanged` here would excuse a tree nobody checked.
    const dir = workspace();
    let runs = 0;
    const { records, agent, call } = harness(dir, async () => { runs += 1; return { ok: true, code: 0, seconds: 1, out: 'PASS' }; });
    await call({ agent, turn: 7 });
    // A new turn resets the gap, so the second observation reaches the run instead of the throttle.
    await call({ agent, turn: 8 });
    assert.equal(runs, 2, 'the acceptance ran again');
    assert.deepEqual(records.map(r => r.verdict), ['pass', 'pass']);
    rmSync(dir, { recursive: true, force: true });
});

test('a failure that is steered and one whose budget is spent are distinguishable', async () => {
    const dir = workspace();
    let n = 0;
    const { records, steers, agent, call } = harness(
        dir,
        async () => ({ ok: false, code: 1, seconds: 0.5, out: 'boom' }),
        () => ({ digest: 'd' + (++n), scope: 'script' }),
    );
    for (const turn of [1, 1, 1])
        await call({ agent, turn });
    // The duration is what tells a 0.5 s verdict apart from one that spent the deadline; a
    // failing row without it leaves the reader with an exit code and nothing else.
    assert.deepEqual(records.map((row) => [row.verdict, row.steered, row.rounds, row.reason, row.durationMs]), [
        ['fail', true, 1, undefined, 500],
        ['fail', true, 2, undefined, 500],
        ['fail', false, 3, 'budget-spent', 500],
    ]);
    assert.equal(steers.length, 2);
    rmSync(dir, { recursive: true, force: true });
});

test('a broken instrument is recorded with why, and a cancelled turn as cancelled', async () => {
    const dir = workspace();
    const broken = harness(dir, async () => ({ ok: false, broken: true, code: 127, seconds: 0, out: 'exec format error' }));
    await broken.call({ agent: broken.agent, turn: 1 });
    assert.deepEqual(broken.records, [{
        session: 's1', turn: 1, verdict: 'broken', code: 127, digest: 'd1', scope: 'script', reason: 'interpreter-missing', steered: false,
    }]);

    const signal = { aborted: false };
    const cancelled = harness(dir, async () => { signal.aborted = true; return { ok: false, code: 130, seconds: 0, out: '' }; });
    await cancelled.call({ agent: cancelled.agent, turn: 2, signal });
    assert.equal(cancelled.records[0].verdict, 'cancelled');
    assert.equal(cancelled.records[0].code, 130);
    assert.equal(cancelled.steers.length, 0);
    rmSync(dir, { recursive: true, force: true });
});

test('a workspace with no acceptance script is recorded once, not every turn', async () => {
    const dir = workspace(null);
    const { records, agent, call } = harness(dir, async () => { throw new Error('must not run'); });
    await call({ agent, turn: 1 });
    await call({ agent, turn: 2 });
    assert.deepEqual(records, [{ session: 's1', turn: 1, verdict: 'skipped', reason: 'no-script' }]);
    rmSync(dir, { recursive: true, force: true });
});

test('a stop that repeats inside the gap is recorded as throttled, not dropped', async () => {
    const dir = workspace();
    const { records, steers, agent, call } = harness(dir, async () => ({ ok: false, code: 1, seconds: 0.1, out: '' }));
    await call({ agent, turn: 1 });
    // Same tree, same turn: the failure has not moved, so the gap applies.
    await call({ agent, turn: 1 });
    assert.deepEqual(records.map((row) => row.verdict), ['fail', 'throttled']);
    assert.equal(steers.length, 1);
    rmSync(dir, { recursive: true, force: true });
});

// --- the process-wide sink never writes during a test run -------------------
test('under node --test the default sink is inert, so a suite cannot fake a verdict', () => {
    assert.equal(gateLogSuppressed, true);
    assert.equal(gateLogPath, undefined);
    assert.equal(gateVerdict({ verdict: 'pass', session: 's-test', turn: 1 }), false);
    // An explicit target is unaffected: the caller named that file on purpose.
    const dir = tempDir();
    const target = path.join(dir, 'verdicts.jsonl');
    assert.equal(createGateLog({ target }).record({ verdict: 'pass', session: 's-test', turn: 1 }), true);
    assert.equal(lines(target).length, 1);
    rmSync(dir, { recursive: true, force: true });
});

test('a test process is recognised by the runner mark or by the file name', () => {
    assert.equal(inTestProcess({ NODE_TEST_CONTEXT: 'child-v8' }, 'C:/x/bin/run.mjs'), true);
    assert.equal(inTestProcess({}, 'C:/x/test/local/anything.test.mjs'), true);
    assert.equal(inTestProcess({}, 'C:/x/test/local/anything.test.js'), true);
    assert.equal(inTestProcess({}, 'C:/x/lib/index.js'), false);
    // An undefined argument falls back to process.argv[1], which is this test file.
    assert.equal(inTestProcess({}, ''), false);
    // A hand-run suite (no NODE_TEST_CONTEXT) is still a test process.
    assert.equal(inTestProcess({}, 'C:/x/test/local/delivery-gate-live.test.mjs'), true);
});
