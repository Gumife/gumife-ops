import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// A test may not name a real machine path. Fixtures that look like the operator's
// own checkout quietly become a dependency on that checkout: it survives only as
// long as nobody renames the directory, and nothing fails when they do.
const FORBIDDEN = ['deepseek' + '-workspace', 'C:' + '/Users/' + '17152'];
const root = path.resolve(import.meta.dirname);

test('no test file names a real machine path', () => {
    const hits = [];
    for (const name of readdirSync(root)) {
        if (!name.endsWith('.test.mjs') || name === path.basename(import.meta.filename))
            continue;
        const text = readFileSync(path.join(root, name), 'utf8');
        const lines = text.split(String.fromCharCode(10));
        lines.forEach((line, index) => {
            for (const needle of FORBIDDEN) {
                if (line.includes(needle))
                    hits.push(name + ':' + (index + 1) + ' names ' + needle);
            }
        });
    }
    assert.deepEqual(hits, [], 'use a fake root such as E:/fake/repo instead');
});