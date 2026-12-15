/** The one command an operator runs before believing anything else: each check names its fix. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOCTOR_SCHEMA, commandDoctor, doctorExitCode, doctorReport, renderDoctor } from '../../lib/cli/doctor.js';

function fixture(options = {}) {
    const root = mkdtempSync(join(tmpdir(), 'ops-doctor-'));
    const home = join(root, 'home');
    const state = join(root, 'state');
    const pkg = join(root, 'pkg');
    const tmpRoot = join(root, 'tmp');
    const workspace = join(root, 'ws');
    for (const dir of [home, state, tmpRoot, workspace])
        mkdirSync(dir, { recursive: true });
    mkdirSync(join(pkg, 'runtime', 'win32-x64'), { recursive: true });
    const body = options.binaryBody ?? 'worker-bytes';
    writeFileSync(join(pkg, 'runtime', 'win32-x64', 'dsh-ops-worker.exe'), body);
    const sha = createHash('sha256').update(body).digest('hex');
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'fixture', version: options.packageVersion ?? '1.0.0' }));
    writeFileSync(join(pkg, 'runtime', 'win32-x64', 'provenance.json'), JSON.stringify({
        version: options.receiptVersion ?? '1.0.0',
        executable: 'dsh-ops-worker.exe',
        sha256: options.receiptSha ?? sha,
    }));
    const env = {
        DSH_HOME: home,
        DSH_OPS_CAPABILITY_CACHE: join(state, 'capabilities.json'),
        DSH_OPS_RESIDENT_HEALTH: join(state, 'resident-health.json'),
        DSH_OPS_PUBLICATION_LOG: join(state, 'publication.jsonl'),
        DSH_OPS_GATE_LOG: join(state, 'verdicts.jsonl'),
        DSH_OPS_SMOKE_FILE: join(state, 'host-smoke.json'),
    };
    const write = (name, value) => writeFileSync(join(state, name), typeof value === 'string' ? value : JSON.stringify(value));
    const run = (extra = {}) => doctorReport({ env, home, packageRoot: pkg, platform: 'win32', arch: 'x64', tmpRoot, workspace, ...extra });
    return { root, home, state, pkg, env, write, run, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const check = (report, id) => report.checks.find((item) => item.id === id);
const ids = (report) => report.checks.map((item) => item.id);

test('a clean install passes every check it can read', () => {
    const box = fixture();
    try {
        box.write('capabilities.json', { abc123: { serve: true, bash: true, at: new Date().toISOString() } });
        box.write('resident-health.json', { at: new Date().toISOString(), pid: 42, channels: { bash: { path: 'resident', frames: 4, fallbacks: 0 }, file: { path: 'resident', frames: 2, fallbacks: 0 } } });
        const report = box.run();
        assert.equal(report.schema, DOCTOR_SCHEMA);
        assert.deepEqual(ids(report), ['payload', 'capabilities', 'resident', 'smoke', 'cache', 'ledger', 'gate', 'disk', 'preset']);
        assert.equal(check(report, 'payload').state, 'ok');
        assert.match(check(report, 'payload').detail, /sha256 .* matches the receipt/);
        assert.equal(check(report, 'capabilities').state, 'ok');
        assert.equal(check(report, 'resident').state, 'ok');
        assert.match(check(report, 'resident').detail, /bash resident/);
        assert.equal(check(report, 'ledger').state, 'skip', 'no ledger has been written yet');
        assert.equal(check(report, 'gate').state, 'skip', 'no verdict has been written yet');
        assert.equal(report.summary.fail, 0);
        assert.equal(doctorExitCode(report), 0);
    }
    finally { box.cleanup(); }
});

test('a payload that does not match its receipt fails the report', () => {
    const box = fixture({ receiptSha: 'de'.repeat(32) });
    try {
        const report = box.run();
        const payload = check(report, 'payload');
        assert.equal(payload.state, 'fail');
        assert.match(payload.detail, /the receipt says dedede/);
        assert.equal(report.summary.fail, 1);
        assert.equal(doctorExitCode(report), 1, 'a failure must reach the exit code');
    }
    finally { box.cleanup(); }
});

test('a receipt for another release is a failure, not a warning', () => {
    const box = fixture({ receiptVersion: '0.9.0' });
    try {
        assert.equal(check(box.run(), 'payload').state, 'fail');
    }
    finally { box.cleanup(); }
});

test('a cache entry from before the bash channel is a warning', () => {
    const box = fixture();
    try {
        box.write('capabilities.json', { abc123: { serve: true, at: new Date().toISOString() } });
        const stale = check(box.run(), 'capabilities');
        assert.equal(stale.state, 'warn');
        assert.match(stale.detail, /predate the bash channel/);
        box.write('capabilities.json', { abc123: { serve: true, bash: false, at: new Date().toISOString() } });
        const off = check(box.run(), 'capabilities');
        assert.equal(off.state, 'warn');
        assert.match(off.detail, /bash channel off/);
        box.write('capabilities.json', {});
        assert.equal(check(box.run(), 'capabilities').state, 'warn', 'an empty map is not a healthy cache');
    }
    finally { box.cleanup(); }
});

test('a stale snapshot with a recent fallback says both', () => {
    const box = fixture();
    try {
        const now = Date.now();
        box.write('resident-health.json', {
            at: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
            pid: 7,
            channels: { bash: { path: 'resident', frames: 9, fallbacks: 3, lastReason: 'busy', lastAt: new Date(now - 60 * 1000).toISOString() } },
        });
        const resident = check(box.run(), 'resident');
        assert.equal(resident.state, 'warn');
        assert.match(resident.detail, /fell back 3 time\(s\), last: busy/);
        assert.match(resident.detail, /min old/);
    }
    finally { box.cleanup(); }
});

test('a fallback older than the window is history', () => {
    const box = fixture();
    try {
        const now = Date.now();
        box.write('resident-health.json', {
            at: new Date(now).toISOString(),
            pid: 7,
            channels: { bash: { path: 'resident', frames: 9, fallbacks: 3, lastReason: 'busy', lastAt: new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString() } },
        });
        assert.equal(check(box.run(), 'resident').state, 'ok');
    }
    finally { box.cleanup(); }
});

test('only recent ledger errors count', () => {
    const box = fixture();
    try {
        const now = Date.now();
        const records = [
            JSON.stringify({ at: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(), kind: 'error', layer: 'kernel', site: 'kernel:result', reason: 'cleanup-failed' }),
            JSON.stringify({ at: new Date(now).toISOString(), kind: 'publish', layer: 'ptc', site: 'ptc:register' }),
        ].join('\n');
        box.write('publication.jsonl', records + '\n');
        assert.equal(check(box.run(), 'ledger').state, 'ok', 'old errors are history');
        box.write('publication.jsonl', records + '\n' + JSON.stringify({ at: new Date(now - 3600 * 1000).toISOString(), kind: 'error', layer: 'shell', site: 'shell:reconcile', reason: 'attach-failed' }) + '\n');
        const ledger = check(box.run(), 'ledger');
        assert.equal(ledger.state, 'warn');
        assert.match(ledger.detail, /shell:shell:reconcile attach-failed/);
        // An unclassified cleanup failure says nothing without the message that classified it.
        box.write('publication.jsonl', records + '\n' + JSON.stringify({ at: new Date(now - 1800 * 1000).toISOString(), kind: 'error', layer: 'kernel', site: 'kernel:result', reason: 'cleanup-failed', action: 'other', note: 'cleanup refused: EBUSY' }) + '\n');
        const withNote = check(box.run(), 'ledger');
        assert.match(withNote.detail, /cleanup refused: EBUSY/, 'the note travels with the warning');
    }
    finally { box.cleanup(); }
});

test('a deferred failure at teardown is expected, one during a live session is not', () => {
    const box = fixture();
    try {
        const now = Date.now();
        const at = new Date(now - 600 * 1000).toISOString();
        box.write('publication.jsonl', JSON.stringify({ at, kind: 'error', layer: 'shell', site: 'shell:reconcile', reason: 'deferred-failed', action: 'teardown', note: 'cannot get required service "tools" in inactive context' }) + '\n');
        const tagged = check(box.run(), 'ledger');
        assert.equal(tagged.state, 'ok', 'the shutdown signature is not a warning: ' + tagged.detail);
        assert.match(tagged.detail, /expected teardown or cleanup refusals/);
        // The message alone is not a classification: counting it as expected would be reading the meaning
        // out of text. An untagged row stays an error and ages out of the window on its own.
        box.write('publication.jsonl', JSON.stringify({ at, kind: 'error', layer: 'shell', site: 'shell:reconcile', reason: 'deferred-failed', note: 'cannot get required service "tools" in inactive context' }) + '\n');
        const legacy = check(box.run(), 'ledger');
        assert.equal(legacy.state, 'warn', 'an untagged row is not classified by its message');
        assert.match(legacy.detail, /inactive context/);
        // A deferred failure with a different cause stays a warning.
        box.write('publication.jsonl', JSON.stringify({ at, kind: 'error', layer: 'shell', site: 'shell:reconcile', reason: 'deferred-failed', note: 'reconcile threw: TypeError' }) + '\n');
        const live = check(box.run(), 'ledger');
        assert.equal(live.state, 'warn', 'a real deferred failure is still a warning');
        assert.match(live.detail, /deferred-failed: reconcile threw: TypeError/);
    }
    finally { box.cleanup(); }
});

test('the last gate verdict decides, and a pass clears a warning', () => {
    const box = fixture();
    try {
        box.write('verdicts.jsonl', JSON.stringify({ at: new Date().toISOString(), verdict: 'unavailable', reason: 'prompt-section' }) + '\n');
        const warned = check(box.run(), 'gate');
        assert.equal(warned.state, 'warn');
        assert.match(warned.detail, /unavailable \(prompt-section\)/);
        box.write('verdicts.jsonl', JSON.stringify({ at: new Date().toISOString(), verdict: 'pass' }) + '\n');
        assert.equal(check(box.run(), 'gate').state, 'ok');
        // A pass that names its commit lets the reader answer "which code was this?" without
        // recomputing the digest; only a real oid (7+ hex) is worth printing.
        box.write('verdicts.jsonl', JSON.stringify({ at: new Date().toISOString(), verdict: 'pass', head: 'a1b2c3d4'.repeat(5) }) + '\n');
        assert.match(check(box.run(), 'gate').detail, / on a1b2c3d/);
        // A workspace with no acceptance script has nothing to run: that is a skip, not a broken gate,
        // so it must not leave the report permanently yellow.
        box.write('verdicts.jsonl', JSON.stringify({ at: new Date().toISOString(), verdict: 'skipped', reason: 'no-script' }) + '\n');
        assert.equal(check(box.run(), 'gate').state, 'ok', 'nothing to run is not a failure');
    }
    finally { box.cleanup(); }
});

test('the rendered report names each check and its fix', () => {
    const box = fixture({ receiptSha: 'de'.repeat(32) });
    try {
        const text = renderDoctor(box.run());
        assert.match(text, /dsh-ops doctor \(dsh-ops\/doctor@1\)/);
        assert.match(text, /payload +fail/);
        assert.match(text, /-> /, 'a failed check carries the command that fixes it');
        assert.match(text, /summary +FAIL/);
    }
    finally { box.cleanup(); }
});

test('--json reports the same verdict through the exit code', () => {
    const box = fixture({ receiptSha: 'de'.repeat(32) });
    const original = console.log;
    const printed = [];
    console.log = (line) => printed.push(String(line));
    try {
        const code = commandDoctor({ json: true, env: box.env, home: box.home, packageRoot: box.pkg, platform: 'win32', arch: 'x64', tmpRoot: join(box.root, 'tmp'), workspace: join(box.root, 'ws') });
        assert.equal(code, 1, 'a failing check must reach the exit code in JSON mode too');
        const parsed = JSON.parse(printed.join(''));
        assert.equal(parsed.schema, DOCTOR_SCHEMA);
        assert.equal(parsed.summary.fail, 1);
    }
    finally {
        console.log = original;
        box.cleanup();
    }
});


test('--quick skips only the two inventory walks', () => {
    const box = fixture();
    try {
        const report = box.run({ quick: true });
        assert.deepEqual(ids(report), ['payload', 'capabilities', 'resident', 'smoke', 'ledger', 'gate'], 'the walks are the expensive part, not the checks that matter');
        assert.equal(report.quick, true);
        assert.equal(report.summary.fail, 0);
        assert.match(renderDoctor(report), /doctor@1\) quick/, 'the quick scope is visible in the output');
    }
    finally { box.cleanup(); }
});


test('a read-only cleanup refusal is expected, not an error', () => {
    const box = fixture();
    try {
        const now = Date.now();
        const refusal = { at: new Date(now - 60 * 1000).toISOString(), kind: 'error', layer: 'kernel', site: 'kernel:result', reason: 'cleanup-failed', action: 'read-only' };
        box.write('publication.jsonl', JSON.stringify(refusal) + '\n' + JSON.stringify(refusal) + '\n');
        const ledger = check(box.run(), 'ledger');
        assert.equal(ledger.state, 'ok');
        assert.match(ledger.detail, /2 expected teardown or cleanup refusals/u);
    }
    finally { box.cleanup(); }
});

test('a real error still warns and names itself beside the expected ones', () => {
    const box = fixture();
    try {
        const now = Date.now();
        const at = new Date(now - 60 * 1000).toISOString();
        box.write('publication.jsonl', [
            JSON.stringify({ at, kind: 'error', layer: 'kernel', site: 'kernel:result', reason: 'cleanup-failed', action: 'read-only' }),
            JSON.stringify({ at, kind: 'error', layer: 'kernel', site: 'kernel:result', reason: 'cleanup-failed', action: 'other' }),
        ].join('\n') + '\n');
        const ledger = check(box.run(), 'ledger');
        assert.equal(ledger.state, 'warn');
        assert.match(ledger.detail, /^1 of \d+ recent records are errors \(1 expected teardown or read-only cleanup refusals not counted\)/u);
        assert.match(ledger.detail, /kernel:kernel:result cleanup-failed/u);
    }
    finally { box.cleanup(); }
});

// A channel nothing has asked for yet is not a channel that fell back: a fresh host has "unused",
// and reporting it as ONE-SHOT made every restart warn about a path that had never run.
test('a channel with no calls yet is unused, not one-shot', () => {
    const box = fixture();
    try {
        box.write('resident-health.json', { at: new Date().toISOString(), pid: 42, channels: { bash: { path: 'unused', frames: 0, fallbacks: 0 } } });
        const resident = check(box.run({ quick: true }), 'resident');
        assert.equal(resident.state, 'ok');
        assert.match(resident.detail, /bash unused \(0 frames, 0 fallbacks\)/);
        assert.doesNotMatch(resident.detail, /one-shot/);
    }
    finally { box.cleanup(); }
});

// A fast path that stopped being used is invisible in tool answers, so the mount leaves a record
// and this check is the only place that reads it back.
test("the mount proof is reported by the step that failed", () => {
    const box = fixture();
    try {
        assert.equal(check(box.run({ quick: true }), "smoke").state, "skip", "no mount yet is a skip, not a pass");
        const at = new Date().toISOString();
        box.write("host-smoke.json", { schema: "dsh-ops/host-smoke@1", at, pid: 7, ok: false, totalMs: 30, steps: [
            { step: "spawn", ok: true, ms: 1 },
            { step: "pipes", ok: false, ms: 0, error: "the handle has no stdout.on" },
        ] });
        const warned = check(box.run({ quick: true }), "smoke");
        assert.equal(warned.state, "warn");
        assert.match(warned.detail, /pipes: the handle has no stdout\.on/);
        box.write("host-smoke.json", { schema: "dsh-ops/host-smoke@1", at, pid: 7, ok: true, totalMs: 9, steps: [
            { step: "spawn", ok: true, ms: 1 },
            { step: "pipes", ok: true, ms: 0 },
            { step: "frame", ok: true, ms: 6, reply: "completed" },
            { step: "terminate", ok: true, ms: 2 },
        ] });
        const good = check(box.run({ quick: true }), "smoke");
        assert.equal(good.state, "ok");
        assert.match(good.detail, /proved the frame path in 9 ms \(4 steps/);
        box.write("host-smoke.json", { schema: "dsh-ops/host-smoke@1", at, pid: 7, ok: false, totalMs: 0, steps: [], skipped: "the --serve payload ships on win32 only" });
        assert.equal(check(box.run({ quick: true }), "smoke").state, "skip");
    }
    finally { box.cleanup(); }
});

test('a parent shell is a fast path, not a one-shot fallback', () => {
    const box = fixture();
    try {
        box.write('resident-health.json', { at: new Date().toISOString(), pid: 42, channels: { bash: { path: 'parent', frames: 3, fallbacks: 0 } } });
        const report = box.run();
        assert.equal(check(report, 'resident').state, 'ok');
        assert.match(check(report, 'resident').detail, /parent shell/);
    }
    finally { box.cleanup(); }
});
