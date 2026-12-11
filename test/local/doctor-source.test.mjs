/** The report has to say which code it is about: the same checks answer different questions on two trees. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doctorReport, renderDoctor, sourceStamp } from '../../lib/cli/doctor.js';

const OID = 'c'.repeat(40);
const PORCELAIN = [
    '# branch.oid ' + OID,
    '# branch.head main',
    '1 .M N... 100644 100644 100644 abc def file.mjs',
    '1 .M N... 100644 100644 100644 abc def other.mjs',
].join('\n');

test('the source stamp names the commit and counts modified paths', () => {
    const stamp = sourceStamp({ git: () => PORCELAIN });
    assert.deepEqual(stamp, { state: 'git', head: OID, dirty: 2 });
});

test('a clean worktree reports no modifications', () => {
    assert.deepEqual(sourceStamp({ git: () => '# branch.oid ' + OID + '\n# branch.head main\n' }), { state: 'git', head: OID, dirty: 0 });
});

test('no worktree, no commit, or a refused git reports none instead of guessing', () => {
    assert.deepEqual(sourceStamp({ git: () => null }), { state: 'none' });
    assert.deepEqual(sourceStamp({ git: () => '# branch.oid (initial)\n' }), { state: 'none' });
    assert.deepEqual(sourceStamp({ git: () => '# branch.oid HEAD-A\n' }), { state: 'none' });
    assert.deepEqual(sourceStamp({ git: () => { throw new Error('git missing'); } }), { state: 'none' });
});

test('the rendered header carries the commit, or says why there is none', () => {
    const two = renderDoctor({ schema: 'dsh-ops/doctor@1', home: 'h', source: { state: 'git', head: OID, dirty: 2 }, checks: [] });
    assert.match(two, /source\s+c{7} 2 changed/);
    const clean = renderDoctor({ schema: 'dsh-ops/doctor@1', home: 'h', source: { state: 'git', head: OID, dirty: 0 }, checks: [] });
    assert.match(clean, /source\s+c{7} clean/);
    const none = renderDoctor({ schema: 'dsh-ops/doctor@1', home: 'h', source: { state: 'none' }, checks: [] });
    assert.match(none, /source\s+none \(not a git worktree\)/);
});

test('the report carries the stamp through', () => {
    const report = doctorReport({ source: { state: 'git', head: OID, dirty: 1 } });
    assert.equal(report.source.head, OID);
    assert.equal(report.source.dirty, 1);
});
