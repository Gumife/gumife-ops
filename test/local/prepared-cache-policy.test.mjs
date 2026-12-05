// One prepared Niubash payload is cached per host, so preparing one pin retires another pin's
// finished copy. That is a deliberate disk trade, but it must be observable: the names this call
// actually retired come back to the caller, which logs them.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { preparedNiubashEntries, reclaimPreparedNiubash } from '../../lib/niubash/prepared-cache.js';

const SOURCE = readFileSync(new URL('../../lib/niubash/runtime.js', import.meta.url), 'utf8');
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const sandbox = mkdtempSync(path.join(os.tmpdir(), 'dsh-niubash-'));

function fixture() {
    const parent = path.join(sandbox, 'prepared');
    const current = path.join(parent, HASH_A);
    const other = path.join(parent, HASH_B);
    const otherStaging = path.join(parent, `${HASH_B}.stage-1234`);
    const ownStaging = path.join(parent, `${HASH_A}.stage-5678`);
    const ownRetired = path.join(parent, `${HASH_A}.retired-9f9f`);
    const foreign = path.join(parent, 'not-our-namespace');
    for (const dir of [current, other, otherStaging, ownStaging, ownRetired, foreign])
        mkdirSync(dir, { recursive: true });
    return { parent, current, other, otherStaging, ownStaging, ownRetired, foreign };
}

test('only our exact namespace and real directories are candidates', () => {
    const paths = fixture();
    const listed = preparedNiubashEntries(paths.current).map(entry => path.basename(entry));
    assert.ok(listed.includes(HASH_B));
    assert.ok(listed.includes(`${HASH_B}.stage-1234`));
    assert.ok(!listed.includes('not-our-namespace'));
    assert.ok(!listed.includes(HASH_A), 'the current version is never a candidate');
});

test('a finished sibling is retired and reported by name', () => {
    const paths = fixture();
    const retired = reclaimPreparedNiubash(paths.current);
    assert.ok(retired.includes(HASH_B), 'the superseded pin is named');
    assert.ok(!existsSync(paths.other), 'the superseded pin is gone');
    assert.ok(existsSync(paths.current), 'the version that just succeeded stays');
    assert.ok(existsSync(paths.foreign), 'unrelated names are never touched');
});

test('another pin that is still building is skipped', () => {
    const paths = fixture();
    const retired = reclaimPreparedNiubash(paths.current);
    assert.ok(existsSync(paths.otherStaging), 'a half-written tree of another pin is not idle garbage');
    assert.ok(!retired.includes(`${HASH_B}.stage-1234`));
});

test('our own staging leftovers and retired names are cleaned', () => {
    const paths = fixture();
    reclaimPreparedNiubash(paths.current);
    assert.ok(!existsSync(paths.ownStaging));
    assert.ok(!existsSync(paths.ownRetired));
});

test('the report lists exactly what disappeared', () => {
    const paths = fixture();
    const before = preparedNiubashEntries(paths.current).map(entry => path.basename(entry));
    const retired = reclaimPreparedNiubash(paths.current);
    for (const name of retired)
        assert.ok(!existsSync(path.join(paths.parent, name)), `${name} was reported but is still there`);
    for (const name of before.filter(name => existsSync(path.join(paths.parent, name))))
        assert.ok(!retired.includes(name), `${name} survived but was reported as retired`);
});

test('the caller says which copies it retired', () => {
    assert.match(SOURCE, /const retired = reclaimPreparedNiubash\(target\);/u);
    assert.match(SOURCE, /retired\.length > 0/u);
    assert.match(SOURCE, /One prepared payload is kept per host/u);
    const dts = readFileSync(new URL('../../lib/niubash/prepared-cache.d.ts', import.meta.url), 'utf8');
    assert.match(dts, /reclaimPreparedNiubash\(current: string\): string\[\];/u);
});
