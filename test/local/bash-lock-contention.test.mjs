/**
 * A lock held by a *running* process is contention, not a crash.
 *
 * `withLifecycleLock` used to answer both with `bash-lifecycle-lock-busy`, which the replacement
 * layer lists as unrecoverable (#962): one five-second overlap with another process staging the
 * private runtime permanently lifted the official-tool fallback for that agent. The two cases now
 * have their own stage, their own message and their own remedy.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { withLifecycleLock, lockOwnerState } from '../../lib/bash-ipc-lifecycle.js';
import { bashRuntimeFailure, bashRuntimeFailureCode, executorUnavailableMessage, isRetryableBashRuntimeFailure } from '../../lib/bash-runtime-failure.js';
import { unrecoverableCounterpartRuntime } from '../../lib/publication/replacements.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const scratch = path.join(ROOT, '..', '.scratch');
fs.mkdirSync(scratch, { recursive: true });
const temporary = [];
const sandbox = () => {
    const dir = fs.mkdtempSync(path.join(scratch, 'lock-race-'));
    temporary.push(dir);
    return dir;
};
const lockIn = (root, owner) => {
    const lock = path.join(root, '.ops-lifecycle-lock');
    fs.mkdirSync(lock, { recursive: true });
    if (owner !== undefined)
        fs.writeFileSync(path.join(lock, 'owner.json'), owner);
    return lock;
};
/** A pid the operating system agrees is not running. */
const deadPid = () => {
    for (let pid = 1_000_000; pid < 1_000_200; pid += 1) {
        try { process.kill(pid, 0); }
        catch (error) { if (error.code === 'ESRCH') return pid; }
    }
    throw new Error('no dead pid found');
};
const attempt = (root) => {
    try {
        withLifecycleLock(root, () => 'ran', { attempts: 2, delayMs: 1, wait: () => {} });
        return { ran: true };
    }
    catch (error) { return { ran: false, error }; }
};

// lockOwnerState answers "who", and "still there?".
const empty = sandbox();
ok('1 a missing lock names no owner', JSON.stringify(lockOwnerState(path.join(empty, '.ops-lifecycle-lock'))) === JSON.stringify({ alive: false }));
const live = sandbox();
const liveLock = lockIn(live, JSON.stringify({ pid: process.pid, token: 'x' }));
const liveOwner = lockOwnerState(liveLock);
ok('2 the running owner is reported alive', liveOwner.alive === true && liveOwner.pid === process.pid, JSON.stringify(liveOwner));
const gone = sandbox();
const goneLock = lockIn(gone, JSON.stringify({ pid: 4242, token: 'x' }));
ok('3 ESRCH means the recorded owner is gone', JSON.stringify(lockOwnerState(goneLock, { probe: () => { const error = new Error('gone'); error.code = 'ESRCH'; throw error; } })) === JSON.stringify({ pid: 4242, alive: false }));
ok('4 EPERM keeps the owner alive (another account)', lockOwnerState(goneLock, { probe: () => { const error = new Error('denied'); error.code = 'EPERM'; throw error; } }).alive === true);
const junk = sandbox();
ok('5 an unreadable owner.json names no owner', lockOwnerState(lockIn(junk, 'not json')).alive === false);
ok('6 a non-pid owner.json names no owner', lockOwnerState(lockIn(sandbox(), JSON.stringify({ pid: 0 }))).alive === false);

// The lock path itself.
const liveRun = attempt(live);
ok('7 a live holder is contention, not a crash', liveRun.ran === false && bashRuntimeFailureCode(liveRun.error) === 'bash-lifecycle-lock-contended', liveRun.ran ? 'the lock was taken' : String(liveRun.error?.message));
ok('8 the message names the live pid', String(liveRun.error?.message).includes(String(process.pid)), String(liveRun.error?.message));
ok('9 the message says the lock was not released, not that a process died', !String(liveRun.error?.message).includes('interrupted process') && String(liveRun.error?.message).includes('had not released it yet'));
const dead = sandbox();
const deadOwner = deadPid();
lockIn(dead, JSON.stringify({ pid: deadOwner, token: 'x' }));
const deadRun = attempt(dead);
ok('10 a dead owner is the lock-busy stage', bashRuntimeFailureCode(deadRun.error) === 'bash-lifecycle-lock-busy', String(deadRun.error?.message));
ok('11 the message says the owner is no longer running', String(deadRun.error?.message).includes('no longer running') && String(deadRun.error?.message).includes(String(deadOwner)));
const anonymous = sandbox();
lockIn(anonymous);
const anonymousRun = attempt(anonymous);
ok('12 a lock with no recorded owner is still lock-busy', bashRuntimeFailureCode(anonymousRun.error) === 'bash-lifecycle-lock-busy' && !String(anonymousRun.error?.message).includes('recorded owner pid'), String(anonymousRun.error?.message));
fs.rmSync(path.join(live, '.ops-lifecycle-lock'), { recursive: true, force: true });
ok('13 once the owner finishes, the same lock is acquired', attempt(live).ran === true);

// Remedies and the consequence that motivated the split.
const contended = bashRuntimeFailure('bash-lifecycle-lock-contended', 'x');
const busy = bashRuntimeFailure('bash-lifecycle-lock-busy', 'x');
ok('14 contention is retryable, a leftover lock is not', isRetryableBashRuntimeFailure(contended) === true && isRetryableBashRuntimeFailure(busy) === false);
const contendedText = executorUnavailableMessage(contended);
ok('15 the contended message tells the caller to retry', contendedText.startsWith('EXECUTOR_UNAVAILABLE: bash-lifecycle-lock-contended: x ') && /Retry this call in a few seconds/u.test(contendedText), contendedText);
ok('16 the leftover-lock message keeps the operator remedy', /clean-cache --yes --all-hosts-stopped/u.test(executorUnavailableMessage(busy)));
ok('17 contention never lifts the official fallback', unrecoverableCounterpartRuntime({ error: contendedText }) === false);
ok('18 a leftover lock still does', unrecoverableCounterpartRuntime({ error: executorUnavailableMessage(busy) }) === true);

// A lock directory that cannot name its owner must not outlive the attempt that created it (F164):
// leaving it behind turned one refused write into a permanent `bash-lifecycle-lock-busy`.
const unrecorded = sandbox();
let unrecordedFailure;
const refuseWrite = () => {
    const error = new Error('a refused write');
    error.code = 'EACCES';
    throw error;
};
try { withLifecycleLock(unrecorded, () => 'ran', { attempts: 2, delayMs: 1, wait: () => {}, writeOwner: refuseWrite }); }
catch (error) { unrecordedFailure = error; }
const lockGone = !fs.existsSync(path.join(unrecorded, '.ops-lifecycle-lock'));
ok('19 a refused owner record releases the lock directory', lockGone, String(unrecordedFailure?.message));
ok('20 the refused record is its own retryable stage', bashRuntimeFailureCode(unrecordedFailure) === 'bash-lifecycle-lock-unrecorded' && isRetryableBashRuntimeFailure(unrecordedFailure) === true, String(unrecordedFailure?.message));
ok('21 the refused record names the filesystem cause', String(unrecordedFailure?.message).includes('EACCES') && String(unrecordedFailure?.message).includes('no command was executed'), String(unrecordedFailure?.message));
ok('22 a refused record does not lift the official fallback', unrecoverableCounterpartRuntime({ error: executorUnavailableMessage(unrecordedFailure) }) === false, executorUnavailableMessage(unrecordedFailure));
ok('23 the next attempt after a refused record is clean', attempt(unrecorded).ran === true);
const recorded = sandbox();
const recordedBody = JSON.parse(withLifecycleLock(recorded, () => fs.readFileSync(path.join(recorded, '.ops-lifecycle-lock', 'owner.json'), 'utf8'), { attempts: 2, delayMs: 1, wait: () => {} }));
ok('24 the default writer still records this pid and a token', recordedBody.pid === process.pid && typeof recordedBody.token === 'string' && recordedBody.token.length > 8, JSON.stringify(recordedBody));

// Static gates: the two answers must stay separate in the source.
const lifecycle = fs.readFileSync(path.join(ROOT, 'lib', 'bash-ipc-lifecycle.js'), 'utf8');
const remedies = fs.readFileSync(path.join(ROOT, 'lib', 'bash-runtime-failure.js'), 'utf8');
const replacements = fs.readFileSync(path.join(ROOT, 'lib', 'publication', 'replacements.js'), 'utf8');
ok('25 the lock asks liveness before classifying', lifecycle.includes('const owner = lockOwnerState(lock);') && lifecycle.includes('if (owner.alive)\n            throw bashRuntimeFailure(\'bash-lifecycle-lock-contended\''));
ok('26 the contended stage is not on the unrecoverable list', !/UNRECOVERABLE_BASH_STAGES = new Set\(\[[^\]]*bash-lifecycle-lock-contended/u.test(replacements));
ok('27 every stage still has one remedy', ['bash-runtime-missing', 'bash-runtime-incompatible', 'bash-ipc-mismatch', 'bash-staging-failed', 'bash-generation-quarantine-failed', 'bash-lifecycle-lock-busy', 'bash-lifecycle-lock-contended', 'bash-lifecycle-lock-unrecorded', 'bash-cache-unusable'].every(code => remedies.includes("'" + code + "': {")));

// Two real processes on one cache root: owner.json names a live pid, so the loser must be told it is
// contention rather than a crash, and the holder's release must hand the directory over.
const raceDir = sandbox();
const raceRoot = path.join(raceDir, 'cache');
const childScript = path.join(raceDir, 'lock-concurrency-child.mjs');
const moduleUrl = pathToFileURL(path.join(ROOT, 'lib', 'bash-ipc-lifecycle.js')).href;
fs.writeFileSync(childScript, [
    "import fs from 'node:fs';",
    'import { withLifecycleLock } from ' + JSON.stringify(moduleUrl) + ';',
    "const [, , root, holdMs, resultPath] = process.argv;",
    'let bag;',
    'try {',
    '    withLifecycleLock(root, () => {',
    '        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(holdMs));',
    "        return 'ran';",
    '    }, { attempts: 2, delayMs: 50 });',
    '    bag = { acquired: true };',
    '} catch (error) {',
    '    bag = { acquired: false, code: error?.code, message: error?.message };',
    '}',
    'fs.writeFileSync(resultPath, JSON.stringify(bag));',
].join('\n'));
const runChild = (label, holdMs) => new Promise((resolve) => {
    const resultPath = path.join(raceDir, label + '.json');
    const child = spawn(process.execPath, [childScript, raceRoot, String(holdMs), resultPath], { stdio: 'ignore' });
    child.on('exit', () => resolve(fs.existsSync(resultPath) ? JSON.parse(fs.readFileSync(resultPath, 'utf8')) : { missing: true }));
});
const holderRun = runChild('holder', 1500);
const ownerPath = path.join(raceRoot, '.ops-lifecycle-lock', 'owner.json');
const deadline = Date.now() + 5_000;
while (!fs.existsSync(ownerPath) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 25));
const challengerRun = runChild('challenger', 0);
const [heldRace, blockedRace] = await Promise.all([holderRun, challengerRun]);
ok('28 a second process is contention, not a crash', heldRace.acquired === true && blockedRace.code === 'bash-lifecycle-lock-contended', JSON.stringify(blockedRace));
ok('29 the contention message names the live holder pid', /\(pid \d+\)/u.test(String(blockedRace.message)), String(blockedRace.message));
const handedOver = await runChild('after', 0);
ok('30 the holder release hands the lock over', handedOver.acquired === true, JSON.stringify(handedOver));
ok('31 no lock directory is left behind', !fs.existsSync(path.join(raceRoot, '.ops-lifecycle-lock')));

for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
