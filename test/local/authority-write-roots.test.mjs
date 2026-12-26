// An explicit writable grant that cannot be honoured must say which setting is wrong and why.
// It used to escape as the raw ENOENT from realpathSync.native, which the execution catch-all
// re-labelled "DSH execution infrastructure failed": the model was sent to repair the host for a
// misconfigured root.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { additionalWriteRoots, fileWriteRoots, sessionAnchors } from '../../lib/authority-paths.js';

const SOURCE = readFileSync(new URL('../../lib/authority-paths.js', import.meta.url), 'utf8');
// Resolved once, because the product answers with a physical path. On a host whose temporary
// directory carries an 8.3 short name (a GitHub runner's `RUNNER~1`) the literal spelling and
// the resolved one differ with no link involved, so an expectation built from the literal
// spelling fails there while passing anywhere the name is short enough to have no short form.
const sandbox = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'dsh-authority-')));
const real = path.join(sandbox, 'granted');
mkdirSync(real);
const file = path.join(sandbox, 'a.txt');
writeFileSync(file, 'x');

const threw = (roots) => {
    try {
        additionalWriteRoots({ additionalWritableRoots: roots });
    }
    catch (error) {
        return error;
    }
    throw new Error('expected a throw');
};

test('a root that does not exist names the setting, not realpath', () => {
    const missing = path.join(sandbox, 'absent');
    const error = threw([missing]);
    assert.match(error.message, /^SANDBOX_INVALID_ROOT: additional writable root must be an existing physical directory:/u);
    assert.ok(error.message.includes(JSON.stringify(missing)), 'the configured value is quoted back');
    assert.match(error.message, /the path does not exist, ENOENT/u);
    assert.ok(!/^ENOENT/u.test(error.message), 'the bare filesystem error is gone');
    assert.ok(!error.message.includes('realpath'), 'the implementation detail is gone');
});

test('a file is rejected as a directory problem, not as unreadable', () => {
    const error = threw([file]);
    assert.match(error.message, /which is not a directory/u);
    assert.ok(error.message.includes(JSON.stringify(file)));
});

test('a differently spelled grant is named as a spelling problem', { skip: process.platform === 'win32' && process.env.DSH_TEST_SYMLINKS === '0' }, () => {
    // A symlink exercises the realpath branch on POSIX. Windows would need a reparse
    // point, which the test sandbox refuses for minutes before EPERM — so there a
    // case-variant spelling resolves to the same physical directory and still differs
    // from the configured spelling, which is the same branch.
    const link = path.join(sandbox, 'linked');
    let granted;
    if (process.platform === 'win32') {
        granted = path.join(sandbox, 'GRANTED');
    }
    else {
        symlinkSync(real, link, 'junction');
        granted = link;
    }
    if (process.platform === 'win32') {
        // Case folding is the filesystem's, not a redirect: `GRANTED` and `granted` name one
        // directory, and refusing it would be refusing the spelling the operator never wrote.
        // What must still be refused is a second spelling that resolves elsewhere, which the
        // POSIX branch below covers with a real symlink.
        assert.doesNotThrow(() => additionalWriteRoots({ additionalWritableRoots: [granted] }), 'a case variant names the same directory and is accepted');
        return;
    }
    const error = threw([granted]);
    assert.match(error.message, /not the configured spelling/u);
    assert.match(error.message, /resolves to /u);
});

test('an ordinary spelling of an existing directory is accepted canonically', () => {
    const spelled = path.join(sandbox, '.', 'granted', '..', 'granted');
    assert.deepEqual(additionalWriteRoots({ additionalWritableRoots: [spelled] }), [real]);
});

test('no grants means no work', () => {
    assert.deepEqual(additionalWriteRoots({}), []);
    assert.deepEqual(additionalWriteRoots({ additionalWritableRoots: [] }), []);
});

test('the accepted grant still reaches the write fence and the anchors', () => {
    const policy = { workspaceRoot: sandbox, additionalWritableRoots: [real] };
    const roots = fileWriteRoots(policy, path.join(sandbox, 'temp'), sandbox);
    assert.equal(roots[0], sandbox, 'the workspace anchors the list');
    assert.ok(roots.includes(real), 'the grant is a write root');
    assert.ok(sessionAnchors(policy, sandbox).includes(real));
});

test('every resolution on the path is guarded', () => {
    const start = SOURCE.indexOf('export function additionalWriteRoots');
    const end = SOURCE.indexOf('export function sessionAnchors');
    const block = SOURCE.slice(start, end);
    assert.match(block, /try \{\s*physical = fs\.realpathSync\.native\(root\);/u);
    assert.match(block, /throw invalidRoot\(root, code === 'ENOENT' \|\| code === 'ENOTDIR'/u);
    assert.match(block, /try \{\s*directory = fs\.statSync\(physical\)\.isDirectory\(\);/u);
    assert.ok(!/^\s*const physical = fs\.realpathSync/mu.test(block), 'the unguarded form is gone');
});
