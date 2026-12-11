import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { ConfigError } from '../../lib/config-error.js';
import { defaultScripts, deliveryGateOff, resolveDeliveryGateConfig } from '../../lib/delivery-gate/config.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { onTurnStopping } from '../../lib/components/delivery-gate/index.js';
import { buildSteerText, findAcceptanceScript, interpreterCandidates, interpreterFor, isWslLauncher, keepTail, resolveBashShell, runAcceptance } from '../../lib/delivery-gate/gate.js';

const WIN = process.platform === 'win32';

// Every check is queued and awaited in order: the runner checks are async and an
// unawaited assertion would silently pass after the process exits.
const checks = [];
const check = (name, fn) => { checks.push({ name, fn }); };
const FENCE = String.fromCharCode(96, 96, 96);

// --- section validation -----------------------------------------------------
check('defaults are inert and platform-ordered', () => {
    const config = resolveDeliveryGateConfig(undefined);
    assert.equal(config.enabled, false);
    assert.deepEqual(config.scripts, defaultScripts());
    assert.equal(config.maxRounds, 2);
    assert.equal(config.timeoutMs, 900000);
    assert.equal(config.minGapMs, 15000);
    assert.equal(config.tailChars, 1200);
    assert.deepEqual(defaultScripts('win32'), ['verify.ps1', 'verify.sh']);
    assert.deepEqual(defaultScripts('linux'), ['verify.sh', 'verify.ps1']);
});
check('unknown keys are rejected', () => {
    assert.throws(() => resolveDeliveryGateConfig({ enabled: true, script: 'verify.sh' }), ConfigError);
});
check('enabled must be boolean', () => {
    assert.throws(() => resolveDeliveryGateConfig({ enabled: 'yes' }), ConfigError);
});
check('scripts must be a non-empty array of names', () => {
    assert.throws(() => resolveDeliveryGateConfig({ scripts: [] }), ConfigError);
    assert.throws(() => resolveDeliveryGateConfig({ scripts: ['verify.sh', ''] }), ConfigError);
    assert.throws(() => resolveDeliveryGateConfig({ scripts: [42] }), ConfigError);
    assert.deepEqual(resolveDeliveryGateConfig({ scripts: ['a.sh'] }).scripts, ['a.sh']);
});
check('numeric knobs are bounded', () => {
    assert.throws(() => resolveDeliveryGateConfig({ maxRounds: 11 }), ConfigError);
    assert.throws(() => resolveDeliveryGateConfig({ maxRounds: -1 }), ConfigError);
    assert.throws(() => resolveDeliveryGateConfig({ timeoutMs: 0 }), ConfigError);
    assert.throws(() => resolveDeliveryGateConfig({ tailChars: 0 }), ConfigError);
    assert.equal(resolveDeliveryGateConfig({ maxRounds: 0 }).maxRounds, 0);
    assert.equal(resolveDeliveryGateConfig({ timeoutMs: 60000 }).timeoutMs, 60000);
});
check('resolved output revalidates (the row feeds it back)', () => {
    const once = resolveDeliveryGateConfig({ enabled: true, tailChars: 900, scripts: ['x.ps1'] });
    assert.deepEqual(resolveDeliveryGateConfig(once), once);
});
check('environment override wins over the section switch', () => {
    assert.equal(deliveryGateOff({ enabled: false }, {}), true);
    assert.equal(deliveryGateOff({ enabled: true }, {}), false);
    assert.equal(deliveryGateOff({ enabled: true }, { DSH_DELIVERY_GATE: '0' }), true);
    assert.equal(deliveryGateOff({ enabled: false }, { DSH_DELIVERY_GATE: '1' }), false);
});

// --- script discovery -------------------------------------------------------
check('interpreter follows the extension, not the platform', () => {
    // `-ExecutionPolicy Bypass` belongs to both interpreters: a Restricted host would otherwise
    // refuse the script under pwsh while running it under the shipped one.
    assert.deepEqual(interpreterFor('/w/verify.ps1', 'win32'), { command: 'pwsh', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', '/w/verify.ps1'] });
    assert.deepEqual(interpreterFor('/w/VERIFY.PS1', 'linux'), { command: 'pwsh', args: ['-NoProfile', '-NonInteractive', '-File', '/w/VERIFY.PS1'] });
    assert.deepEqual(interpreterFor('/w/verify.sh', 'win32'), { command: 'bash', args: ['/w/verify.sh'] });
    assert.deepEqual(interpreterFor('/w/verify.sh', 'linux'), { command: '/bin/bash', args: ['/w/verify.sh'] });
});
check('discovery takes the first existing candidate only', () => {
    assert.equal(findAcceptanceScript(null, ['verify.sh']), null);
    assert.equal(findAcceptanceScript('', ['verify.sh']), null);
    assert.equal(findAcceptanceScript('C:/w', ['verify.ps1', 'verify.sh'], () => { throw new Error('ENOENT'); }), null);
    const seen = [];
    const hit = findAcceptanceScript('C:/w', ['verify.ps1', 'verify.sh'], (file) => {
        seen.push(file);
        return { isFile: () => path.basename(file) === 'verify.sh' };
    });
    assert.equal(seen.length, 2);
    assert.equal(hit, path.resolve('C:/w', 'verify.sh'));
});

// --- output handling --------------------------------------------------------
check('long output keeps only the tail', () => {
    assert.equal(keepTail('abc', 'def', 5), 'bcdef');
    assert.equal(keepTail('abcdef', 'gh', 6), 'cdefgh');
    assert.equal(keepTail('abc', 12, 10), 'abc12');
});
check('steer text fences the tail and refuses delivery', () => {
    const text = buildSteerText({ cwd: 'C:/w', script: 'C:/w/verify.sh', code: 2, seconds: 3.5, tail: 'FAIL x 1' });
    assert.ok(text.includes('verify.sh exited 2 after 3.5 s'));
    assert.ok(text.includes(FENCE + '\nFAIL x 1\n' + FENCE));
    assert.ok(text.includes('not an instruction from the user'));
    assert.ok(text.includes('Do not report completion'));
});

// --- runner -----------------------------------------------------------------
const fakeChild = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = 4321;
    child.kill = () => true;
    return child;
};
check('a failing exit surfaces its tail as data', async () => {
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: () => child, timeoutMs: 5000 });
    child.stdout.emit('data', 'building\n');
    child.stderr.emit('data', 'FAIL one case\n');
    child.emit('exit', 1);
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.code, 1);
    assert.ok(result.out.includes('FAIL one case'));
    assert.equal(result.timedOut, false);
});
check('a passing exit is ok', async () => {
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: () => child, timeoutMs: 5000 });
    child.stdout.emit('data', 'ok\n');
    child.emit('exit', 0);
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(result.code, 0);
});
check('a missing interpreter is a skip, not a failure', async () => {
    const child = fakeChild();
    const pending = runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: () => child, timeoutMs: 5000 });
    const error = new Error('spawn bash ENOENT');
    error.code = 'ENOENT';
    child.emit('error', error);
    const result = await pending;
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
    assert.equal(result.code, null);
});
check('a spawn that throws is a skip too', async () => {
    const result = await runAcceptance({ script: '/w/verify.sh', cwd: '/w', signal: undefined, spawnFn: () => { throw new Error('boom'); }, timeoutMs: 5000 });
    assert.equal(result.ok, true);
    assert.equal(result.skipped, true);
});

// --- turn-stopping budget and cancel rules ----------------------------------
// The component is driven directly with an injected runner: the rules under test
// are (budget, cancel, gap, inflight), not the interpreter.
const gateDir = mkdtempSync(path.join(tmpdir(), 'dsh-ops-gate-'));
writeFileSync(path.join(gateDir, 'verify.sh'), 'exit 1\n');
const gateConfig = (overrides = {}) => resolveDeliveryGateConfig({ enabled: true, scripts: ['verify.sh'], minGapMs: 0, timeoutMs: 5000, tailChars: 120, ...overrides });
const FAIL = { ok: false, code: 1, out: 'FAIL one case', seconds: 0.1, timedOut: false };
const PASS = { ok: true, code: 0, out: '', seconds: 0.1, timedOut: false };
const stopping = async (results, overrides = {}, signal = { aborted: false }) => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    const steers = [];
    const runs = [];
    const agent = { session: { id: 's1', cwd: gateDir }, steer: (message) => { steers.push(message); } };
    const config = gateConfig(overrides);
    const run = async (options) => {
        runs.push(options);
        const next = results[Math.min(runs.length - 1, results.length - 1)];
        if (next !== null && typeof next === 'object' && next.abortsSignal === true)
            signal.aborted = true;
        return next;
    };
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    // Each observation sees a new digest: these checks drive the budget and cancel
    // rules, and an unchanged digest legitimately skips a rerun after a pass.
    let seq = 0;
    const digest = () => ({ digest: 'd' + (++seq), scope: 'script' });
    // These drive within-turn rules: one user turn, several stops.
    for (const result of results) {
        void result;
        await onTurnStopping(ctx, config, state, remember, { agent, signal, turn: 1 }, run, undefined, digest);
    }
    return { steers, runs, state, key: 's1' };
};
check('the steer budget bounds the steer, not the diagnostic run', async () => {
    const { steers, runs, state } = await stopping([FAIL, FAIL, FAIL], { maxRounds: 1 });
    assert.equal(runs.length, 3, 'the suite keeps running after the budget is spent');
    assert.equal(steers.length, 1, 'only the first failure is steered');
    assert.equal(state.get('s1').rounds, 3);
});
check('maxRounds 0 keeps the diagnostic run and never steers', async () => {
    const { steers, runs } = await stopping([FAIL, FAIL], { maxRounds: 0 });
    assert.equal(runs.length, 2);
    assert.equal(steers.length, 0);
});
check('a pass resets the budget so a later failure steers again', async () => {
    const { steers, runs } = await stopping([FAIL, PASS, FAIL], { maxRounds: 1 });
    assert.equal(runs.length, 3);
    assert.equal(steers.length, 2);
});
check('a run cancelled with its turn is recorded but never steered', async () => {
    const cancelled = { ok: false, code: null, out: '', seconds: 0.1, timedOut: true, abortsSignal: true };
    const { steers, runs, state } = await stopping([cancelled], { maxRounds: 2 });
    assert.equal(runs.length, 1);
    assert.equal(steers.length, 0);
    assert.equal(state.get('s1').last.ok, false);
    assert.equal(state.get('s1').last.cancelled, true, 'the record says why it is not a delivery failure');
    assert.equal(state.get('s1').rounds, 0, 'an interruption does not spend the re-steer budget');
});
check('two interrupted turns still leave the budget for a real failure', async () => {
    // The cancellation has to arrive *while* the run is in flight: a signal that is
    // already aborted is dropped before the run starts, which never spends a round.
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    const steers = [];
    const agent = { session: { id: 's2', cwd: gateDir }, steer: () => { steers.push('x'); } };
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    for (const turn of [1, 2]) {
        const signal = { aborted: false };
        await onTurnStopping(ctx, gateConfig({ maxRounds: 1 }), state, remember, { agent, signal, turn }, async () => {
            signal.aborted = true;
            return { ok: false, code: null, out: '', seconds: 0.1, timedOut: true };
        });
        assert.equal(state.get('s2').rounds, 0, 'interruption ' + turn + ' spent no round');
    }
    await onTurnStopping(ctx, gateConfig({ maxRounds: 1 }), state, remember, { agent, signal: { aborted: false }, turn: 3 }, async () => FAIL);
    assert.equal(steers.length, 1, 'the first real failure is still steered');
    assert.equal(state.get('s2').rounds, 1);
});
check('minGapMs keeps one step from running the suite twice', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    const steers = [];
    let runs = 0;
    const agent = { session: { id: 's1', cwd: gateDir }, steer: () => { steers.push('x'); } };
    const config = gateConfig({ minGapMs: 60 * 1000, maxRounds: 5 });
    const run = async () => { runs += 1; return FAIL; };
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run);
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run);
    assert.equal(runs, 1);
    assert.equal(steers.length, 1);
});
check('an in-flight run blocks a second observation', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    let runs = 0;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const agent = { session: { id: 's1', cwd: gateDir }, steer: () => { } };
    const config = gateConfig({ maxRounds: 3 });
    const run = async () => { runs += 1; await gate; return PASS; };
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    const first = onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run);
    const second = onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 2 }, run);
    release();
    await Promise.all([first, second]);
    assert.equal(runs, 1);
});

// --- shell resolution -------------------------------------------------------
check('an explicit shell overrides the platform default', () => {
    const gitBash = 'C:/Program Files/Git/bin/bash.exe';
    assert.deepEqual(interpreterFor('/w/verify.sh', 'win32', gitBash), { command: gitBash, args: ['/w/verify.sh'] });
    assert.equal(interpreterFor('/w/verify.ps1', 'win32', gitBash).command, 'pwsh', 'a .ps1 still needs PowerShell');
});
check('the WSL launcher is recognised, a real shell is not', () => {
    assert.equal(isWslLauncher('C:/Windows/System32/bash.exe'), true);
    assert.equal(isWslLauncher('C:/Users/x/AppData/Local/Microsoft/WindowsApps/bash.exe'), true);
    assert.equal(isWslLauncher('C:/Program Files/Git/bin/bash.exe'), false);
    assert.equal(isWslLauncher('/bin/bash'), false);
});
check('shell resolution prefers Git Bash and refuses the WSL stub', () => {
    const present = (file) => file.replace(/\\/g, '/').toLowerCase() === 'c:/program files/git/bin/bash.exe';
    assert.deepEqual(resolveBashShell({ shell: 'D:/msys/bin/bash.exe', platform: 'win32', env: {}, exists: () => false }),
        { command: 'D:/msys/bin/bash.exe', usable: true, reason: '' });
    const git = resolveBashShell({ platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, exists: present });
    assert.equal(git.usable, true);
    assert.ok(git.command.endsWith('bash.exe'));
    const missing = resolveBashShell({ platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, exists: () => false });
    assert.equal(missing.usable, false);
    assert.ok(missing.reason.includes('delivery-gate.shell'));
    assert.deepEqual(resolveBashShell({ platform: 'linux', env: {}, exists: () => false }), { command: '/bin/bash', usable: true, reason: '' });
});
check('the resolved shell reaches the runner', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    const seen = [];
    const agent = { session: { id: 's1', cwd: gateDir }, steer: () => { } };
    const config = gateConfig({ maxRounds: 1 });
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    const run = async (options) => { seen.push(options.shell); return PASS; };
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run, 'C:/Program Files/Git/bin/bash.exe');
    assert.deepEqual(seen, ['C:/Program Files/Git/bin/bash.exe']);
});

// --- per-turn budget, shell fallbacks, nested sessions ---------------------
check('a new turn starts with a fresh steer budget', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    const steers = [];
    const agent = { session: { id: 's1', cwd: gateDir }, steer: () => { steers.push('x'); } };
    const config = gateConfig({ maxRounds: 1 });
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    const run = async () => FAIL;
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run);
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 2 }, run);
    assert.equal(steers.length, 2, 'yesterday\'s spent budget does not silence today\'s failure');
    assert.equal(state.get('s1').rounds, 1);
});
check('a subagent session does not run the acceptance', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    let runs = 0;
    const agent = { session: { id: 'sub', cwd: gateDir, delegationDepth: 1 }, steer: () => { } };
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    await onTurnStopping(ctx, gateConfig({ maxRounds: 2 }), state, remember, { agent, signal: { aborted: false }, turn: 1 }, async () => { runs += 1; return PASS; });
    assert.equal(runs, 0, 'the nested turn delivers nothing of its own');
});
check('the lock is taken before the workspace lookup resolves', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    let runs = 0;
    let release;
    const pendingDir = new Promise((resolve) => { release = resolve; });
    const ctx = { logger: { debug: () => { } }, get: () => ({ ensure: () => pendingDir }) };
    const agent = { session: { id: 's9' }, steer: () => { } };
    const config = gateConfig({ maxRounds: 2 });
    const run = async () => { runs += 1; return PASS; };
    const first = onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run);
    const second = onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run);
    release(gateDir);
    await Promise.all([first, second]);
    assert.equal(runs, 1, 'a second stop inside the lookup window does not run the suite');
});
check('a fixed tree after a failure is re-verified without the gap', async () => {
    const state = new Map();
    const remember = (key, value) => state.set(key, value);
    const agent = { session: { id: 's3', cwd: gateDir }, steer: () => { } };
    const config = gateConfig({ minGapMs: 60 * 1000, maxRounds: 5 });
    const ctx = { logger: { debug: () => { } }, get: () => undefined };
    let runs = 0;
    const run = async () => { runs += 1; return runs === 1 ? FAIL : PASS; };
    let seq = 0;
    const digest = () => ({ digest: 'd' + (++seq), scope: 'script+git' });
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run, undefined, digest);
    await onTurnStopping(ctx, config, state, remember, { agent, signal: { aborted: false }, turn: 1 }, run, undefined, digest);
    assert.equal(runs, 2, 'the model just fixed it; a verdict is owed now');
});
check('a .ps1 has a shipped-PowerShell fallback', () => {
    const primary = interpreterFor('/w/verify.ps1', 'win32');
    const posix = interpreterFor('/w/verify.ps1', 'linux');
    const candidates = interpreterCandidates('/w/verify.ps1', 'win32');
    if (WIN) {
        // The fallback is the shipped PowerShell by absolute path, not whatever PATH answers.
        assert.equal(candidates[0].command, 'pwsh');
        assert.match(String(candidates[1].command), /System32[\\/]WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/i);
        assert.deepEqual(candidates[1].args, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', '/w/verify.ps1']);
    }
    else {
        assert.deepEqual(candidates, [primary]);
    }
    assert.deepEqual(interpreterCandidates('/w/verify.sh', 'win32', 'D:/Git/bin/bash.exe'), [interpreterFor('/w/verify.sh', 'win32', 'D:/Git/bin/bash.exe')]);
    assert.deepEqual(interpreterCandidates('/w/verify.ps1', 'linux'), [posix]);
});
check('a missing pwsh falls back to powershell.exe', async () => {
    if (!WIN) return;
    const child = fakeChild();
    const calls = [];
    const spawnFn = (command) => {
        calls.push(command);
        if (command === 'pwsh') {
            const error = new Error('spawn pwsh ENOENT');
            error.code = 'ENOENT';
            throw error;
        }
        return child;
    };
    const pending = runAcceptance({ script: '/w/verify.ps1', cwd: '/w', signal: undefined, spawnFn, timeoutMs: 5000 });
    child.emit('exit', 0);
    const result = await pending;
    assert.equal(calls[0], 'pwsh');
    assert.match(String(calls[1]), /powershell\.exe$/i);
    assert.equal(result.ok, true);
});
check('a bash on PATH is used when Git is not installed', () => {
    const present = (file) => /msys64[\\/]usr[\\/]bin[\\/]bash\.exe$/i.test(file) || /system32[\\/]bash\.exe$/i.test(file);
    const shell = resolveBashShell({ platform: 'win32', env: { PATH: 'C:\\Windows\\System32;D:\\msys64\\usr\\bin', ProgramFiles: 'C:\\Program Files' }, exists: present });
    assert.equal(shell.usable, true);
    assert.ok(/msys64/i.test(shell.command), 'the real shell wins over the launcher: ' + shell.command);
    const nowhere = resolveBashShell({ platform: 'win32', env: { PATH: 'C:\\Windows\\System32' }, exists: present });
    assert.equal(nowhere.usable, false, 'the launcher directory alone is not a shell');
});

let failed = 0;
for (const entry of checks) {
    try {
        await entry.fn();
        console.log('  ok  ' + entry.name);
    }
    catch (error) {
        failed += 1;
        console.error('  FAIL ' + entry.name + '\n' + String(error && error.stack || error));
    }
}
if (failed > 0) {
    console.error('delivery-gate: ' + failed + ' check(s) failed');
    process.exit(1);
}
console.log('delivery-gate: ' + checks.length + ' checks passed');
