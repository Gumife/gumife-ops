// A regex literal is not code, and a program with no dispatch site is not automatically innocent (F181).
//
// readProgram separated comments and string bodies but not regex bodies, so /["']/ ended the line at the
// quote: `const re = /["]/; tools.ops_read_files(...)` reported zero dispatch sites and earned no notice
// at all, and a raw `fs.` call later on the same line was invisible to the bypass check. The zero-site
// rule then read "no dispatch" as "nothing to correct", which is exactly backwards for a program that
// never dispatches a tool and does its file work through Node.
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeProgram, violationsOf } from '../../lib/ptc/batching-guidance.js';

const shapeOf = (code) => analyzeProgram(code);

test('a regex body does not swallow the rest of the line', () => {
    const shape = shapeOf('// plan: read\nconst re = /["]/; const r = await tools.ops_read_files({ paths: [] });');
    assert.equal(shape.dispatchSites, 1, 'the dispatch after the regex must still be visible');
    assert.equal(shape.hasFirstLinePlan, true);
    assert.deepEqual(violationsOf(shape), { plan: false, bypass: false, shape: true });
});

test('a raw file call after a regex is still a bypass', () => {
    const shape = shapeOf('const re = /["]/; const w = fs.writeFileSync(\'a\', \'b\');');
    assert.equal(shape.bypassesFileTools, true);
    assert.equal(violationsOf(shape).bypass, true);
});

test('an escaped slash and a character class stay inside the regex', () => {
    const shape = shapeOf('// plan: read\nconst re = /a\\/b[/"]/gu; const r = await tools.ops_read_files({ paths: [] });');
    assert.equal(shape.dispatchSites, 1, 'an escaped slash must not end the literal early');
});

test('a dispatch inside a regex body is not a dispatch', () => {
    const shape = shapeOf('const re = /tools\\.ops_read_files\\(/u;');
    assert.equal(shape.dispatchSites, 0);
});

test('division is still division', () => {
    const shape = shapeOf('// plan: x\nconst q = total / count; const r = await tools.ops_read_files({ paths: [] });');
    assert.equal(shape.dispatchSites, 1);
    assert.equal(shape.directFileCalls, false, 'a quotient is not a file call');
    assert.equal(violationsOf(shape).bypass, false);
});

test('a program with no dispatch is judged on its own file calls, not exempted', () => {
    const raw = shapeOf('const fs = await import(\'node:fs\'); fs.writeFileSync(\'a\', \'b\');');
    assert.equal(raw.dispatchSites, 0);
    assert.deepEqual(violationsOf(raw), { plan: false, bypass: true, shape: false });

    const child = shapeOf('const { spawnSync } = await import(\'node:child_process\'); spawnSync(\'ls\', []);');
    assert.equal(violationsOf(child).bypass, true, 'a process outside the shell slot is the same bypass');

    // An unused import is not file work: the module specifier alone must not accuse.
    const unused = shapeOf('import fs from \'node:fs\';\nconst value = 41 + 1;');
    assert.equal(unused.directFileCalls, false);
    assert.deepEqual(violationsOf(unused), { plan: false, bypass: false, shape: false });

    // And a dispatch-free program still earns no plan or shape notice: there is no call shape to fix.
    const valueOnly = shapeOf('const total = [1, 2, 3].reduce((a, b) => a + b, 0);');
    assert.deepEqual(violationsOf(valueOnly), { plan: false, bypass: false, shape: false });
});
