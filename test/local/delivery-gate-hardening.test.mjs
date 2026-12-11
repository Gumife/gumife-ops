import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildSteerText, findAcceptanceScript, fenceFor, isWslNoDistroOutput, runAcceptance, taskkillExe } from '../../lib/delivery-gate/gate.js';

// Every check is queued and awaited in order; an unawaited assertion would
// silently pass after the process exits.
const checks = [];
const check = (name, fn) => { checks.push({ name, fn }); };
const BT = String.fromCharCode(96);
const WIN = process.platform === 'win32';

const scratch = mkdtempSync(path.join(tmpdir(), 'dg-hardening-'));
const workspace = path.join(scratch, 'ws');
mkdirSync(workspace);
writeFileSync(path.join(workspace, 'verify.sh'), 'exit 0\n');
const outside = path.join(scratch, 'outside.sh');
writeFileSync(outside, 'exit 0\n');

// --- script discovery stays inside the workspace ---------------------------
check('a script inside the workspace is accepted', () => {
    assert.equal(findAcceptanceScript(workspace, ['verify.sh']), path.join(workspace, 'verify.sh'));
});
check('a traversal name is refused even when the target exists', () => {
    assert.equal(findAcceptanceScript(workspace, ['..' + path.sep + path.basename(outside)]), null);
    assert.equal(findAcceptanceScript(workspace, ['../outside.sh']), null);
});
check('an absolute candidate is refused', () => {
    assert.equal(findAcceptanceScript(workspace, [outside]), null);
});
check('a link that escapes the workspace is refused', () => {
    const stat = () => ({ isFile: () => true });
    const escaping = (file) => file.endsWith('link.sh') ? outside : file;
    assert.equal(findAcceptanceScript(workspace, ['link.sh'], stat, escaping), null);
    const inward = (file) => file.endsWith('link.sh') ? path.join(workspace, 'verify.sh') : file;
    assert.equal(findAcceptanceScript(workspace, ['link.sh'], stat, inward), path.join(workspace, 'link.sh'));
});
check('a workspace that is itself a link still resolves', () => {
    const linked = path.join(scratch, 'lnk-enter');
    const real = (file) => file.startsWith(linked) ? file.replace(linked, workspace) : file;
    assert.equal(findAcceptanceScript(linked, ['verify.sh'], () => ({ isFile: () => true }), real), path.join(linked, 'verify.sh'));
});
check('non-string and empty names are skipped, not fatal', () => {
    assert.equal(findAcceptanceScript(workspace, [42, '', null, 'verify.sh']), path.join(workspace, 'verify.sh'));
    assert.equal(findAcceptanceScript(workspace, ['']), null);
});

// --- the fence grows past the data it wraps -------------------------------
check('a plain tail keeps a three-backtick fence', () => {
    assert.equal(fenceFor('plain output'), BT.repeat(3));
    assert.equal(fenceFor(''), BT.repeat(3));
});
check('a tail containing a fence gets a longer one', () => {
    assert.equal(fenceFor('a\n' + BT.repeat(3) + '\nb'), BT.repeat(4));
    assert.equal(fenceFor(BT.repeat(5)), BT.repeat(6));
});
check('the steer text wraps its tail with the computed fence', () => {
    const tail = 'line one\n' + BT.repeat(3) + '\nline two';
    const text = buildSteerText({ cwd: workspace, script: path.join(workspace, 'verify.sh'), code: 1, seconds: 2.5, tail });
    assert.ok(text.includes(BT.repeat(4) + '\n' + tail + '\n' + BT.repeat(4)));
    const runs = text.match(/`{3,}/g) || [];
    assert.equal(runs.filter((run) => run.length === 4).length, 2, 'open and close use four backticks');
    assert.equal(runs.filter((run) => run.length === 3).length, 1, 'only the tail keeps its own three');
});

// --- cleanup uses the system taskkill, and only while the shell lives -----
check('taskkill resolves under SystemRoot', () => {
    assert.equal(taskkillExe({ SystemRoot: 'D:\\Win' }), 'D:\\Win\\System32\\taskkill.exe');
    assert.equal(taskkillExe({ SYSTEMROOT: 'E:\\W' }), 'E:\\W\\System32\\taskkill.exe');
    assert.equal(taskkillExe({ windir: 'F:\\W' }), 'F:\\W\\System32\\taskkill.exe');
    assert.equal(taskkillExe({}), 'C:\\Windows\\System32\\taskkill.exe');
    assert.equal(path.win32.isAbsolute(taskkillExe({})), true);
});
check('wsl no-distribution output is recognised', () => {
    assert.equal(isWslNoDistroOutput('Windows Subsystem for Linux has no installed distributions.'), true);
    assert.equal(isWslNoDistroOutput('\u0000Windows Subsystem for Linux has no installed distributions'), true);
    assert.equal(isWslNoDistroOutput('\u6ca1\u6709\u5df2\u5b89\u88c5\u7684\u5206\u53d1\u3002'), true);
    assert.equal(isWslNoDistroOutput('bash: command not found'), false);
    assert.equal(isWslNoDistroOutput(''), false);
});

const fakeChild = (pid = 4242) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = pid;
    child.exitCode = null;
    child.signalCode = null;
    child.kill = () => { };
    return child;
};

check('an exited shell is not swept by a possibly-reused pid', async () => {
    if (!WIN) return;
    const calls = [];
    const child = fakeChild();
    child.exitCode = 0;
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: (cmd, args) => { calls.push([cmd, args]); return child; }, timeoutMs: 5000 });
    child.emit('exit', 0);
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(calls.length, 1, 'only the shell was spawned');
});
check('a live shell is swept through the absolute taskkill', async () => {
    if (!WIN) return;
    const calls = [];
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: (cmd, args) => { calls.push([cmd, args]); return child; }, timeoutMs: 5000 });
    child.emit('exit', 1);
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(calls.length, 2);
    assert.ok(path.win32.isAbsolute(calls[1][0]), 'sweep uses an absolute path');
    assert.ok(calls[1][0].endsWith('taskkill.exe'));
    assert.deepEqual(calls[1][1], ['/T', '/F', '/PID', '4242']);
});
check('a timed-out shell is killed through taskkill /T', async () => {
    if (!WIN) return;
    const calls = [];
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: (cmd, args) => { calls.push([cmd, args]); return child; }, timeoutMs: 5 });
    await new Promise((resolve) => setTimeout(resolve, 40));
    child.emit('exit', 1);
    const result = await pending;
    assert.equal(result.timedOut, true);
    assert.equal(calls.length, 2, 'the shell and one tree kill');
    assert.ok(calls[1][0].endsWith('taskkill.exe'));
    assert.deepEqual(calls[1][1], ['/T', '/F', '/PID', '4242']);
});
check('a cancelled run kills the tree too', async () => {
    if (!WIN) return;
    const calls = [];
    const child = fakeChild();
    const controller = new AbortController();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: controller.signal, spawnFn: (cmd, args) => { calls.push([cmd, args]); return child; }, timeoutMs: 60000 });
    controller.abort();
    child.emit('exit', 1);
    const result = await pending;
    // A cancel is its own event: reporting it as a timeout made the caller's timeout
    // branch unreachable and hid which of the two actually happened.
    assert.equal(result.aborted, true);
    assert.equal(calls.length, 2);
    assert.ok(calls[1][0].endsWith('taskkill.exe'));
});
check('a wsl launcher without a distro is skipped, not failed', async () => {
    if (!WIN) return;
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: () => child, timeoutMs: 5000 });
    child.stdout.emit('data', 'Windows Subsystem for Linux has no installed distributions.\n');
    child.emit('exit', 1);
    const result = await pending;
    assert.equal(result.skipped, true);
    assert.equal(result.ok, true);
});

check('a UTF-16LE wsl message is still recognised', async () => {
    if (!WIN) return;
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: () => child, timeoutMs: 5000 });
    child.stderr.emit('data', Buffer.from('适用于 Linux 的 Windows 子系统没有已安装的分发。\r\n', 'utf16le'));
    child.emit('exit', 1);
    const result = await pending;
    assert.equal(result.skipped, true);
    assert.ok(result.out.includes('没有已安装的分发'), 'the skip note reports readable text');
});

let failed = 0;
for (const { name, fn } of checks) {
    try {
        await fn();
        console.log('ok   ' + name);
    }
    catch (error) {
        failed += 1;
        console.log('FAIL ' + name + ': ' + (error && error.message));
    }
}
rmSync(scratch, { recursive: true, force: true });
console.log(failed === 0 ? 'all ' + checks.length + ' checks passed' : failed + ' of ' + checks.length + ' failed');
if (failed !== 0)
    process.exitCode = 1;