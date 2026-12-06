import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { noteRepeat, outcomeStatus, readUsage, recordUsage, summarizeUsage, usagePath } from '../../lib/kernel/tool-usage.js';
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
    assert.deepEqual(summary.apis[0], { api: 'grep', calls: 3, ok: 2, partial: 0, failed: 1, repeats: 1, outChars: 250, inChars: 30, ms: 0 });
});

test('the same call is a repeat only inside the window', () => {
    const at = 1_000_000;
    assert.equal(noteRepeat('s9', 'grep', '{"q":1}', at), false);
    assert.equal(noteRepeat('s9', 'grep', '{"q":1}', at + 1000), true);
    assert.equal(noteRepeat('s9', 'grep', '{"q":2}', at + 2000), false, 'different arguments are a different call');
    assert.equal(noteRepeat('s9', 'stat', '{"q":1}', at + 3000), false, 'different API too');
    assert.equal(noteRepeat('s9', 'grep', '{"q":1}', at + 10 * 60 * 1000 + 2000), false, 'outside the window');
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

test('both recorders take their status through that derivation', async () => {
    const { readFileSync } = await import('node:fs');
    for (const rel of ['lib/execution/files.js', 'lib/execution/monitored.js'])
        assert.match(readFileSync(new URL('../../' + rel, import.meta.url), 'utf8'), /const status = outcomeStatus\(value\)/u);
});
