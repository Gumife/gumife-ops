// A single-class rule declared twice at the top level is a shadowing bug, not a style choice:
// the later block silently wins, so an edit to the earlier one has no effect at all. `.ops-note`
// was declared twice, the second carrying everything the first had plus `margin:0`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const css = readFileSync(path.join(root, 'lib', 'client', 'styles.js'), 'utf8');

test('no single-class rule is declared twice at the top level', () => {
    const counts = new Map();
    for (const line of css.split('\n')) {
        const hit = /^(\.[\w-]+) \{/.exec(line);
        if (hit === null) continue;
        counts.set(hit[1], (counts.get(hit[1]) ?? 0) + 1);
    }
    const doubled = [...counts].filter(([, n]) => n > 1).map(([selector]) => selector);
    assert.deepEqual(doubled, [], 'each single-class rule has exactly one block');
});

test('the note rule keeps the margin the settings page relies on', () => {
    assert.match(css, /\.ops-note \{[^}]*margin:0/u, 'the surviving .ops-note block sets margin:0');
});
