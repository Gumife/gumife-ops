// A host may keep either edge of a cut stream. When it keeps the tail, appending the tail again
// duplicated the last 8,000 characters and left the receipt with no statement that the start was
// dropped. These cases pin both shapes through the exported collector.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { collectStream } from '../../lib/shells/execution.js';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DIR = path.resolve(ROOT, '..', '.scratch', 'bash-tail-duplicated');
const FILE = path.join(DIR, 'spill.log');
const SIZE = 24000;
const CONTENT = Array.from({ length: SIZE / 20 }, (_, i) => `line-${String(i).padStart(5, '0')}-abcdefgh\n`).join('');

function spill() {
    rmSync(DIR, { recursive: true, force: true });
    mkdirSync(DIR, { recursive: true });
    writeFileSync(FILE, CONTENT);
    return { readFrom: () => ({ text: '', lossy: true, spillPath: FILE, nextOffset: CONTENT.length }) };
}

test('a host that kept the tail is not given the tail twice', () => {
    spill();
    const text = CONTENT.slice(-12000);
    const reader = { readFrom: () => ({ text, lossy: true, spillPath: FILE, nextOffset: CONTENT.length }) };
    const { stream } = collectStream(reader, false);
    assert.equal(stream.truncated, true, 'the cut is still reported');
    assert.doesNotMatch(stream.text, /前面省略/u, 'no middle marker, the text already ends at the end');
    assert.match(stream.text, /the first 12000 of 24000 bytes are missing/u, 'the dropped beginning is stated');
    assert.ok(stream.text.endsWith(CONTENT.slice(-200)), 'the receipt still ends where the stream ends');
    const ending = CONTENT.slice(-200);
    assert.equal(stream.text.split(ending).length - 1, 1, 'the ending appears once, not twice');
});

test('a host that kept the head still gets the spilled tail', () => {
    spill();
    const text = CONTENT.slice(0, 12000);
    const reader = { readFrom: () => ({ text, lossy: true, spillPath: FILE, nextOffset: CONTENT.length }) };
    const { stream } = collectStream(reader, false);
    assert.match(stream.text, /前面省略/u, 'the middle marker survives');
    assert.ok(stream.text.endsWith(CONTENT.slice(-8000)), 'the tail comes from the spill file');
});

test('a cut with no spill file keeps the explicit notice', () => {
    const reader = { readFrom: () => ({ text: 'a'.repeat(500), lossy: true, nextOffset: 900 }) };
    const { stream } = collectStream(reader, false);
    assert.match(stream.text, /no spill file was written/u, 'the missing middle is named');
});