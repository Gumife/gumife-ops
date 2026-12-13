// A failed command explains itself in its last lines, and the host's collector keeps the head.
// The tail is read back from the spill file, capped, and never allowed to fail the call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectStream, SPILL_TAIL_CHARS } from '../../lib/shells/execution.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bash-tail-'));
const spill = path.join(dir, 'out.log');
const full = Array.from({ length: 2000 }, (_, index) => 'line ' + (index + 1)).join('\n') + '\n';
fs.writeFileSync(spill, full);
const head = full.slice(0, 4096);
const reader = (read) => ({ readFrom: () => read });

test('a truncated stream ends with the tail of the spill file', () => {
    const { stream } = collectStream(reader({ text: head, lossy: true, spillPath: spill, nextOffset: Buffer.byteLength(full) }), false);
    assert.equal(stream.truncated, true);
    assert.ok(stream.text.startsWith(head.slice(0, 100)), 'the head is still there');
    assert.match(stream.text, /前面省略/, 'the omission is named, not silent');
    assert.ok(stream.text.trimEnd().endsWith('line 2000'), 'the last line is visible: ' + stream.text.slice(-80));
});

test('the tail is capped, so a huge log cannot flood the result', () => {
    const { stream } = collectStream(reader({ text: head, lossy: true, spillPath: spill, nextOffset: Buffer.byteLength(full) }), false);
    const tail = stream.text.split('前面省略')[1] ?? '';
    assert.ok(tail.length <= SPILL_TAIL_CHARS + 64, 'tail stays under the cap: ' + tail.length);
});

test('an untruncated stream is untouched', () => {
    const { stream } = collectStream(reader({ text: 'ok\n', lossy: false, nextOffset: 3 }), false);
    assert.equal(stream.text, 'ok\n');
    assert.equal(stream.truncated, false);
});

test('a missing spill file leaves the result exactly as it was', () => {
    const { stream } = collectStream(reader({ text: head, lossy: true, spillPath: path.join(dir, 'gone.log'), nextOffset: 99 }), false);
    assert.equal(stream.text, head, 'no tail and no marker when the file cannot be read');
    assert.equal(stream.truncated, true);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));