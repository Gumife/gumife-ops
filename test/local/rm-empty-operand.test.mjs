// The bundled shell resolves `rm` itself and treats an empty operand as the working directory:
// `rm -rf ""` deletes the cwd and exits 0 (T-Auto/dsh-ops#1144, unixwin/niubash#1243, measured
// 2026-12-17 on niubash 1.5.0). ops_bash refuses that call before approval or spawn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { emptyOperandRemoval } from '../../lib/shells/tool.js';

const SOURCE = readFileSync(new URL('../../lib/shells/host-tool.js', import.meta.url), 'utf8');

test('an rm call with an empty operand is refused', () => {
    const refused = ['rm -rf ""', 'rm ""', 'rm -rf -- ""', "rm -rf ''", 'cd x && rm -rf ""', 'command rm -rf ""', '/usr/bin/rm -rf ""', 'rm -rf "" && ls'];
    for (const command of refused)
        assert.notEqual(emptyOperandRemoval(command), undefined, command);
});

test('everything else keeps running', () => {
    const allowed = ['rm -rf /tmp/x', 'rm -rf "$VAR"', 'echo rm -rf ""', 'echo hi', ''];
    for (const command of allowed)
        assert.equal(emptyOperandRemoval(command), undefined, command);
    assert.equal(emptyOperandRemoval(undefined), undefined);
});

test('the published tool runs the guard before approval, and says why in its description', () => {
    assert.match(SOURCE, /const refusal = emptyOperandRemoval\(args\.command\);/u);
    assert.match(SOURCE, /if \(refusal !== undefined\)\n\s+throw new BashArgumentError\(refusal, 'command'\);/u);
    assert.match(SOURCE, /empty operand to rm as the working directory/u);
});
