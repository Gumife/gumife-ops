import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { noteRepeat, outcomeStatus, readUsage, recordUsage, repeatKey, summarizeUsage, usagePath } from '../../lib/kernel/tool-usage.js';
import { commandUsage } from '../../lib/cli/usage.js';

const home = () => mkdtempSync(join(tmpdir(), 'dsh-ops-usage-'));
const capture = (run) => { const lines = []; const original = console.log; console.log = (...args) => { lines.push(args.join(' ')); }; try { return { code: run(), text: lines.join('\n') }; } finally { console.log = original; } };

test('a recorded call is one JSON line and reads back', () => {
    const dir = home();
    recordUsage({ api: 'grep', session: 's1', ok: true, ms: 12, inChars: 8, outChars: 40, repeat: false }, { home: dir });
    recordUsage({ api: 'stat', session: 's1', ok: false, ms: 3, inChars: 5, outChars: 9, repeat: true }, { home: dir });
    const rows = readUsage(usagePath(dir));
    assert.equal(rows.length, 2);
    assert.equal(rows[0].api, 'grep');
    assert.equal(rows[1].repeat, true);
    assert.match(rows[0].ts, /^\d{4}-/u);
});

test('a missing ledger reads as empty, not as an error', () => {
    assert.deepEqual(readUsage(join(home(), 'dsh-ops', 'usage.jsonl')), []);
});

test('torn lines are skipped and the rest survive', () => {
    const dir = home();
    const file = usagePath(dir);
    recordUsage({ api: 'glob' }, { home: dir });
    writeFileSync(file, '{"api":"glob"}\nnot json\n{"api":"stat"}\n', 'utf8');
    assert.deepEqual(readUsage(file).map(row => row.api), ['glob', 'stat']);
});

test('the summary counts outcomes, repeats and characters per API', () => {
    const rows = [
        { api: 'grep', ok: true, repeat: false, outChars: 100, inChars: 10 }, { api: 'grep', ok: true, repeat: true, outChars: 100, inChars: 10 },
        { api: 'grep', ok: false, repeat: false, outChars: 50, inChars: 10 }, { api: 'stat', ok: true, repeat: false, outChars: 20, inChars: 4 },
    ];
    const summary = summarizeUsage(rows);
    assert.equal(summary.calls, 4);
    assert.equal(summary.repeats, 1);
    assert.deepEqual(summary.apis.map(row => row.api), ['grep', 'stat']);
    assert.deepEqual(summary.apis[0], { api: 'grep', calls: 3, ok: 2, partial: 0, failed: 1, repeats: 1, outChars: 250, inChars: 30, ms: 0, statuses: { completed: 2, error: 1 }, codes: {} });
});

test('the same call is a repeat only inside the window', () => {
    const at = 1_000_000;
    assert.equal(noteRepeat('s9', 'grep', '{"q":1}', at).repeat, false);
    assert.equal(noteRepeat('s9', 'grep', '{"q":1}', at + 1000).repeat, true);
    assert.equal(noteRepeat('s9', 'grep', '{"q":2}', at + 2000).repeat, false, 'different arguments are a different call');
    assert.equal(noteRepeat('s9', 'stat', '{"q":1}', at + 3000).repeat, false, 'different API too');
    assert.equal(noteRepeat('s9', 'grep', '{"q":1}', at + 10 * 60 * 1000 + 2000).repeat, false, 'outside the window');
});

test('the ledger never claims a token saving', () => {
    const dir = home();
    recordUsage({ api: 'grep', ok: true, outChars: 10 }, { home: dir });
    const value = capture(() => commandUsage({ home: dir }));
    assert.equal(value.code, 0);
    assert.match(value.text, /no token meter/u);
    assert.doesNotMatch(value.text, /token saving/iu);
});

test('json output carries file and totals', () => {
    const dir = home();
    recordUsage({ api: 'grep', ok: true, outChars: 10 }, { home: dir });
    const value = capture(() => commandUsage({ home: dir, json: true }));
    const parsed = JSON.parse(value.text);
    assert.equal(parsed.calls, 1);
    assert.equal(parsed.apis[0].api, 'grep');
    assert.ok(parsed.file.endsWith('usage.jsonl'));
});

test('an empty ledger says so instead of printing a header alone', () => {
    const value = capture(() => commandUsage({ home: home() }));
    assert.match(value.text, /no tool calls recorded yet/u);
});

test('the non-file dispatch records once and leaves file tools to their own wrapper', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/execution/monitored.js', import.meta.url), 'utf8');
    assert.equal((source.match(/recordUsage\(/gu) ?? []).length, 1);
    assert.match(source, /FILE_TOOLS\.includes\(tool\)/u);
    const dispatchAt = source.indexOf('await dispatch(ctx, file, tool, args, exec, controller, config)');
    const recordAt = source.indexOf('recordUsage({');
    assert.ok(dispatchAt !== -1 && recordAt > dispatchAt, 'the line is written after the call settles');
});

test('the recorded status is read off the value, not off the record guard', async () => {
    const { readFileSync } = await import('node:fs');
    for (const rel of ['lib/execution/files.js', 'lib/execution/monitored.js'])
        assert.doesNotMatch(readFileSync(new URL('../../' + rel, import.meta.url), 'utf8'), /record\(value\)\?\.status/u, rel + ' must read value.status directly');
});

test('the file wrapper records after its own dispatch, and only there', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/execution/files.js', import.meta.url), 'utf8');
    assert.equal((source.match(/recordUsage\(/gu) ?? []).length, 1);
    const exported = source.indexOf('export async function invoke(');
    const record = source.indexOf('recordUsage({');
    assert.ok(exported !== -1 && record > exported, 'the wrapper records after dispatch');
    assert.match(source, /async function dispatch\(ctx, file, tool, args, exec, signal, config\)/u);
});

test('the lease path no longer carries its own recorder', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/publication/ptc.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /observedDispatch/u);
    assert.match(source, /dispatch: file\.dispatch,/u);
});

test('a partial outcome is neither a full success nor a failure', () => {
    const summary = summarizeUsage([
        { api: 'inspect_local_file', ok: false, partial: true, status: 'partial' },
        { api: 'inspect_local_file', ok: true, partial: false, status: 'completed' },
    ]);
    assert.equal(summary.apis[0].partial, 1);
    assert.equal(summary.apis[0].ok, 1);
    assert.equal(summary.apis[0].failed, 0);
});

test('a completed worker page that was truncated is recorded as partial', () => {
    assert.equal(outcomeStatus({ status: 'completed', complete: false }), 'partial');
    assert.equal(outcomeStatus({ status: 'completed', truncated: true }), 'partial');
    assert.equal(outcomeStatus({ status: 'completed', scanComplete: false }), 'partial');
    assert.equal(outcomeStatus({ status: 'completed', pageComplete: false }), 'partial', 'the same field projections/ptc/outcome.js:128 reads');
    assert.equal(outcomeStatus({ status: 'completed', complete: true }), 'completed');
    assert.equal(outcomeStatus({ status: 'error' }), 'error');
    assert.equal(outcomeStatus(undefined), undefined);
});

// The repeat cache keeps 512 keys for ten minutes, so a key that carries the arguments makes its
// ceiling the size of the largest calls instead of a constant (F6).
test('the repeat key is a fixed-size digest of the arguments', () => {
    const small = '{"q":1}';
    const large = '{"content":"' + 'A'.repeat(1024 * 1024) + '"}';
    assert.equal(repeatKey('s', 'ops_write', small), repeatKey('s', 'ops_write', small), 'the same arguments are the same key');
    assert.notEqual(repeatKey('s', 'ops_write', large), repeatKey('s', 'ops_write', large.slice(0, -2) + 'B"}'), 'one byte apart is a different key');
    assert.ok(repeatKey('s', 'ops_write', large).length < 64, 'a megabyte of arguments costs a key under 64 characters');
    assert.equal(repeatKey('s', 'ops_write', small).length, repeatKey('s', 'ops_write', large).length, 'the key size does not follow the payload');
    assert.notEqual(repeatKey('a', 'ops_write', small), repeatKey('b', 'ops_write', small), 'the session is part of the key');
    assert.notEqual(repeatKey('s', 'ops_write', small), repeatKey('s', 'grep', small), 'the API is part of the key');
    assert.doesNotMatch(repeatKey('s', 'ops_write', large), /AAAA/u, 'the arguments themselves are never kept');
});

test('a megabyte of identical arguments is still recognised as a repeat', () => {
    const at = 5_000_000;
    const args = '{"content":"' + 'z'.repeat(1024 * 1024) + '"}';
    assert.equal(noteRepeat('big', 'ops_write', args, at).repeat, false);
    assert.equal(noteRepeat('big', 'ops_write', args, at + 1).repeat, true);
});

test('the repeat cache is keyed through that helper, not on the raw text', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/kernel/tool-usage.js', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('export function noteRepeat'), source.indexOf('/**', source.indexOf('export function noteRepeat')));
    assert.match(body, /const key = repeatKey\(session, api, argsText\)/u);
    assert.doesNotMatch(body, /recent\.set\([^)]*argsText/u, 'the raw arguments never reach the map');
});

test('both recorders take their status through that derivation', async () => {
    const { readFileSync } = await import('node:fs');
    for (const rel of ['lib/execution/files.js', 'lib/execution/monitored.js'])
        assert.match(readFileSync(new URL('../../' + rel, import.meta.url), 'utf8'), /const status = outcomeStatus\(value\)/u);
});
test('a ledger directory removed underneath the process is recreated, not lost', async () => {
    const { mkdtempSync, rmSync, readFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const home = mkdtempSync(join(tmpdir(), 'ops-usage-retry-'));
    try {
        recordUsage({ api: 'first', ms: 1 }, { home });
        const file = join(home, 'dsh-ops', 'usage.jsonl');
        rmSync(join(home, 'dsh-ops'), { recursive: true, force: true });
        recordUsage({ api: 'second', ms: 2 }, { home });
        const rows = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
        assert.deepEqual(rows.map((row) => row.api), ['second'], 'the ledger restarts after its directory was removed');
    }
    finally {
        rmSync(home, { recursive: true, force: true });
    }
});
