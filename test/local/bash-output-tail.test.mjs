// A failed command explains itself in its last lines, and the host's collector keeps the head.
// The tail is read back from the spill file, capped, and never allowed to fail the call.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectStream } from '../../lib/shells/execution.js';
import { TAIL_CHARS, sanitizeStreamText, withTail } from '../../lib/shells/output-tail.js';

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
    assert.ok(tail.length <= TAIL_CHARS + 64, 'tail stays under the cap: ' + tail.length);
});

test('an untruncated stream is untouched', () => {
    const { stream } = collectStream(reader({ text: 'ok\n', lossy: false, nextOffset: 3 }), false);
    assert.equal(stream.text, 'ok\n');
    assert.equal(stream.truncated, false);
});

test('a missing spill file invents no tail, and says the stream was cut', () => {
    const { stream } = collectStream(reader({ text: head, lossy: true, spillPath: path.join(dir, 'gone.log'), nextOffset: 99 }), false);
    // The old shape kept the head alone, which read like the command's own output; the file being
    // gone is a reason to say the middle is missing, not a reason to stay quiet.
    assert.equal(stream.text.startsWith(head), true, 'no tail is invented where the file cannot be read');
    assert.match(stream.text, /output cut by the host: \d+ of 99 bytes shown/);
    assert.match(stream.text, /no spill file was written/);
    assert.equal(stream.truncated, true);
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
// The fast path (persistent shell) keeps its output in memory, so it needs the same treatment
// without a spill file: the head keeps its room, the tail is added under the same marker.
test('an in-memory stream keeps the end of its output, not just the start', () => {
    const body = Array.from({ length: 20000 }, (_, index) => 'line ' + (index + 1)).join('\n');
    const shown = withTail(body, 128 * 1024);
    assert.ok(shown.length <= 128 * 1024 + 8, 'the result stays inside the cap: ' + shown.length);
    assert.match(shown, /前面省略/);
    assert.ok(shown.trimEnd().endsWith('line 20000'), 'the last line survives: ' + shown.slice(-40));
    assert.ok(shown.startsWith('line 1\n'), 'the first line survives too');
});

test('a stream inside the cap is returned untouched', () => {
    assert.equal(withTail('short\n', 1024), 'short\n');
});

// Colour codes are display controls, not content: they cost bytes the model cannot use. A binary
// stream must still arrive byte for byte, so anything with a NUL is left alone.
test('colour codes and carriage returns are removed from text output', () => {
    const raw = '\u001b[31mred\u001b[0m line\r\nsecond\r\n';
    assert.equal(sanitizeStreamText(raw), 'red line\nsecond\n');
});

test('a stream carrying a NUL is data and passes through untouched', () => {
    const binary = '\u001b[31m\u0000\r\n';
    assert.equal(sanitizeStreamText(binary), binary);
});

test('plain text is not rewritten', () => {
    assert.equal(sanitizeStreamText('a\nb\n'), 'a\nb\n');
    assert.equal(sanitizeStreamText(''), '');
});

// The collector is where the two paths meet: sanitizing the helper alone would leave the wiring
// free to pass the raw bytes through, which is exactly what the mutation check noticed.
test('a stream read through the collector is sanitized as well', () => {
    const reader = { readFrom: () => ({ text: '\u001b[31mred\u001b[0m\r\n', lossy: false, nextOffset: 14 }) };
    const { stream } = collectStream(reader, false);
    assert.equal(stream.text, 'red\n');
});
test('a cut stream with no spill file says so instead of looking continuous', () => {
    // Measured live: `seq 1 400000` came back with 131,102 of 2,688,895 bytes, three chunks joined
    // with no seam, and no spillPath - the text read like the command's own output.
    const cut = collectStream({ readFrom: () => ({ text: '1\n2\n9\n', nextOffset: 999, lossy: true }) }, true);
    assert.match(cut.stream.text, /output cut by the host/);
    assert.match(cut.stream.text, /6 of 999 bytes shown/);
    assert.equal(cut.stream.truncated, true);
    assert.equal(cut.stream.spillPath, undefined);
    const whole = collectStream({ readFrom: () => ({ text: 'ok\n', nextOffset: 3, lossy: false }) }, true);
    assert.equal(whole.stream.text, 'ok\n', 'a complete stream is unchanged');
});
test('a cut binary stream keeps its bytes: the flag says it was cut, the text says nothing', () => {
    // `sanitizeStreamText` promises NUL-carrying text passes through byte for byte; a notice
    // appended to it would break exactly that promise.
    const cut = collectStream({ readFrom: () => ({ text: '\u0000abc', nextOffset: 99, lossy: true }) }, true);
    assert.equal(cut.stream.text, '\u0000abc', 'bytes are untouched');
    assert.equal(cut.stream.truncated, true, 'the flag still carries the fact');
});
