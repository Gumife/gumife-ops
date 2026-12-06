import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { noteRepeat, readUsage, recordUsage, summarizeUsage, usagePath } from '../../lib/kernel/tool-usage.js';
import { commandUsage } from '../../lib/cli/usage.js';
import { observedDispatch } from '../../lib/execution/monitored.js';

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
    assert.deepEqual(summary.apis[0], { api: 'grep', calls: 3, ok: 2, failed: 1, repeats: 1, outChars: 250, inChars: 30, ms: 0 });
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

test('every dispatch is recorded once, around the shared choke point', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/execution/monitored.js', import.meta.url), 'utf8');
    assert.equal((source.match(/recordUsage\(/gu) ?? []).length, 2, 'one for the direct dispatch, one for a leased shared file API');
    const dispatchAt = source.indexOf('await dispatch(ctx, file, tool, args, exec, controller, config)');
    const recordAt = source.indexOf('recordUsage({');
    assert.ok(dispatchAt !== -1 && recordAt > dispatchAt, 'the line is written after the call settles');
});

test('a leased shared-file dispatch is recorded too', async () => {
    const dir = home();
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = dir;
    try {
        const wrapped = observedDispatch('inspect_local_file', 's1', async () => ({ status: 'completed', content: 'x' }));
        const value = await wrapped({ path: 'a' }, { agent: { session: { id: 's1' } } });
        assert.equal(value.status, 'completed');
        const rows = readUsage(usagePath(dir));
        assert.equal(rows.length, 1);
        assert.equal(rows[0].api, 'inspect_local_file');
        assert.equal(rows[0].ok, true);
    }
    finally {
        if (previous === undefined)
            delete process.env.DSH_HOME;
        else
            process.env.DSH_HOME = previous;
    }
});

test('the leased path wraps its dispatch before handing it to the host', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../../lib/publication/ptc.js', import.meta.url), 'utf8');
    assert.match(source, /dispatch: observedDispatch\(api, entry\.agent\?\.session\?\.id, file\.dispatch\)/u);
});
