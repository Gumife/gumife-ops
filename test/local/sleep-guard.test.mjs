import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    standaloneSleepSeconds, isLongStandaloneSleep, longSleepDenial, mountLongSleepDenial,
    LONG_SLEEP_DENY_SECONDS, LONG_SLEEP_HINT_SECONDS,
} from '../../lib/shells/job-wait-guidance.js';

let pass = 0;
let fail = 0;
const check = async (name, fn) => {
    try {
        await fn();
        pass += 1;
        console.log('PASS  ' + name);
    }
    catch (error) {
        fail += 1;
        console.log('FAIL  ' + name + ': ' + (error && error.message ? error.message : String(error)));
    }
};
const here = (p) => fileURLToPath(new URL('../../' + p, import.meta.url));

await check('posix sleeps parse to seconds', () => {
    assert.equal(standaloneSleepSeconds('sleep 3'), 3);
    assert.equal(standaloneSleepSeconds('sleep 10s'), 10);
    assert.equal(standaloneSleepSeconds('sleep 1m'), 60);
    assert.equal(standaloneSleepSeconds('sleep 0.5h'), 1800);
    assert.equal(standaloneSleepSeconds('/bin/sleep 30'), 30);
    assert.equal(standaloneSleepSeconds('/usr/bin/sleep 30'), 30);
    assert.equal(standaloneSleepSeconds('sudo sleep 2'), 2);
    assert.equal(standaloneSleepSeconds('sudo -n sleep 2'), 2);
    assert.equal(standaloneSleepSeconds('sleep.exe 4'), 4);
    assert.equal(standaloneSleepSeconds('  sleep 7  '), 7);
});

await check('powershell sleeps parse to seconds', () => {
    assert.equal(standaloneSleepSeconds('Start-Sleep -Seconds 6'), 6);
    assert.equal(standaloneSleepSeconds('start-sleep -seconds 6'), 6);
    assert.equal(standaloneSleepSeconds('Start-Sleep -Milliseconds 5000'), 5);
    assert.equal(standaloneSleepSeconds('Start-Sleep -Milliseconds 250'), 0.25);
});

await check('anything that is not one bounded sleep command parses to null', () => {
    const opaque = ['echo sleep 30', 'sleep 10 && ls', 'ls && sleep 10',
        'for i in 1 2; do sleep 1; done', 'sleep abc', 'sleep', 'sleep 5; echo done',
        'Start-Sleep -Seconds 5; ls', 'timeout 10 sleep 5', './sleep 5', 'sleep-5',
        42, null, undefined, {}, []];
    for (const command of opaque)
        assert.equal(standaloneSleepSeconds(command), null, JSON.stringify(command));
});

await check('the post-execute hint keeps its 20 second threshold', () => {
    assert.equal(LONG_SLEEP_HINT_SECONDS, 20);
    assert.equal(isLongStandaloneSleep('sleep 19'), false);
    assert.equal(isLongStandaloneSleep('sleep 20'), true);
    assert.equal(isLongStandaloneSleep('sleep 1m'), true);
    assert.equal(isLongStandaloneSleep('ls && sleep 60'), false);
});

await check('the denial threshold is five seconds and inclusive', () => {
    assert.equal(LONG_SLEEP_DENY_SECONDS, 5);
    assert.equal(longSleepDenial('sleep 4.9'), null);
    const five = longSleepDenial('sleep 5');
    assert.ok(five);
    assert.equal(five.kind, 'deny');
    assert.equal(five.info.sleepSeconds, 5);
    assert.ok(five.reason.includes('job_output'), 'reason names the replacement');
    assert.ok(five.info.alternatives.length >= 1);
    assert.equal(longSleepDenial('sleep 30').info.sleepSeconds, 30);
    assert.equal(longSleepDenial('Start-Sleep -Seconds 6').info.sleepSeconds, 6);
    assert.equal(longSleepDenial('sleep 1m').kind, 'deny');
});

await check('short sleeps and unreadable shapes are not denied', () => {
    for (const command of ['sleep 3', 'sleep 0', 'Start-Sleep -Milliseconds 500', 'ls && sleep 60', 'sleep 1m && ls'])
        assert.equal(longSleepDenial(command), null, command);
});

const mountFor = (options = {}) => {
    const handlers = new Map();
    let disposed = false;
    const ctx = {
        effect: (fn) => { const dispose = fn(); assert.equal(typeof dispose, 'function'); return () => { disposed = true; dispose(); }; },
        on: (name, fn) => { handlers.set(name, fn); },
        logger: { debug: () => { } },
    };
    const gate = { allows: () => options.allowed !== false };
    mountLongSleepDenial(ctx, 'test-sleep-guard', gate);
    assert.ok(handlers.has('tools/pre-execute'), 'the guard registers on tools/pre-execute');
    return { handler: handlers.get('tools/pre-execute'), isDisposed: () => disposed };
};
const call = async (handler, exec) => {
    let nexted = 0;
    const decision = await handler(exec, async () => { nexted += 1; return { kind: 'accept' }; });
    return { decision, nexted };
};

await check('a denied sleep never reaches next()', async () => {
    const { handler } = mountFor();
    const { decision, nexted } = await call(handler, { name: 'bash', agent: {}, arguments: { command: 'sleep 30' } });
    assert.equal(nexted, 0);
    assert.equal(decision.kind, 'deny');
    assert.ok(decision.reason.includes('job_output'));
});

await check('every shape that is not a bare sleep runs', async () => {
    const cases = [
        { exec: { name: 'bash', agent: {}, arguments: { command: 'sleep 3' } }, allowed: true },
        { exec: { name: 'bash', agent: {}, arguments: { command: 'sleep 60', run_in_background: true } }, allowed: true },
        { exec: { name: 'bash', agent: {}, arguments: { command: 'sleep 60', script_path: 'w.mjs' } }, allowed: true },
        { exec: { name: 'bash', agent: {}, arguments: { command: 'ls && sleep 60' } }, allowed: true },
        { exec: { name: 'opaque_tool', agent: {}, arguments: { command: 'sleep 60' } }, allowed: true },
        { exec: { name: 'bash', agent: {}, arguments: {} }, allowed: true },
        { exec: { name: 'bash', agent: { blocked: true }, arguments: { command: 'sleep 60' } }, allowed: false },
    ];
    for (const item of cases) {
        const { handler } = mountFor({ allowed: item.allowed });
        const { nexted } = await call(handler, item.exec);
        assert.equal(nexted, 1, JSON.stringify(item.exec));
    }
});

await check('a parser throw cannot block a command', async () => {
    const { handler } = mountFor();
    const poison = { toString: () => { throw new Error('boom'); } };
    const { nexted } = await call(handler, { name: 'bash', agent: {}, arguments: { command: poison } });
    assert.equal(nexted, 1);
});

await check('the deny guard mounts on the tool surface, outside the promptPolicy gate', () => {
    const source = readFileSync(here('lib/consumer/mount.js'), 'utf8');
    const lines = source.split('\n');
    const hint = lines.findIndex(line => line.includes('mountJobWaitGuidance(inner'));
    const deny = lines.findIndex(line => line.includes('mountLongSleepDenial(inner'));
    const pause = lines.findIndex(line => line.includes('mountProgramPauseDenial(inner'));
    assert.ok(hint >= 0 && deny >= 0 && pause >= 0, 'all three mounts are present');
    // A denial is behaviour: turning the routing text off must not re-enable the wait it refuses.
    const gate = lines.findIndex(line => line.includes('if (core.promptPolicy)'));
    assert.ok(deny < gate, 'the sleep denial mounts before the promptPolicy branch');
    assert.ok(pause < gate, 'the program-pause denial mounts before the promptPolicy branch');
    assert.ok(hint > gate, 'the post-execute hint stays inside the promptPolicy branch');
    assert.ok(source.includes("from '../shells/job-wait-guidance.js'"));
});

await check('the tiers and the reminder semantics live in the standing section, not the taught message', () => {
    const standing = readFileSync(here('lib/ptc/standing-guidance.js'), 'utf8');
    assert.ok(standing.includes('[~12min]'), 'the time tier example is in the section');
    assert.ok(standing.includes('over ~20 minutes'), 'the ask tier is in the section');
    assert.ok(standing.includes('once per session'), 'the reminder cadence is in the section');
    assert.ok(standing.includes('withdraws'), 'the withdrawn-notice case is in the section');
    const taught = readFileSync(here('prompts/batching-guidance.md'), 'utf8');
    assert.equal(taught.includes('[~12min]'), false, 'the durable message no longer carries it');
    const ptc = readFileSync(here('lib/publication/ptc.js'), 'utf8');
    assert.ok(ptc.includes('registerStandingGuidance(entry.ctx, agent)'), 'the section is registered per agent');
});

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
if (fail > 0)
    process.exitCode = 1;
