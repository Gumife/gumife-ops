import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    maskProgramSource, callArguments, programPauseIssue, programPauseDenial, mountProgramPauseDenial,
    PROGRAM_PAUSE_DENY_MS, PROGRAM_PAUSE_DENIAL,
} from '../../lib/shells/program-pause-guard.js';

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

await check('the deny threshold matches the shell one', () => {
    assert.equal(PROGRAM_PAUSE_DENY_MS, 5000);
});

await check('masking keeps offsets and newlines while hiding strings and comments', () => {
    const code = "const a = 'setTimeout(x, 9000)'; // setTimeout(y, 9000)\n/* z */ setTimeout(z, 9000);";
    const masked = maskProgramSource(code);
    assert.equal(masked.length, code.length, 'offsets survive');
    assert.equal(masked.split('\n').length, code.split('\n').length, 'newlines survive');
    assert.equal(masked.includes('9000)'), true, 'the real call survives');
    assert.equal(masked.split('9000').length - 1, 1, 'only one of the three literals survives');
});

await check('callArguments splits top-level arguments only', () => {
    const call = callArguments('setTimeout(fn(a, b), 1000)', 'setTimeout('.length - 1);
    assert.deepEqual(call.args, ['fn(a, b)', '1000']);
    assert.equal(callArguments('setTimeout(fn', 'setTimeout('.length - 1), undefined);
});

await check('a long literal timer is a real wait', () => {
    assert.equal(programPauseIssue('await new Promise(r => setTimeout(r, 6000));').ms, 6000);
    assert.equal(programPauseIssue('setInterval(tick, 30_000);').ms, 30000);
    assert.equal(programPauseIssue('await setTimeout(7 * 1000);').ms, 7000, 'timers/promises form');
});

await check('a short or unreadable timer passes', () => {
    assert.equal(programPauseIssue('await new Promise(r => setTimeout(r, 1000));'), undefined);
    // The shared constant is documented as "5 seconds or more", and the shell sleep guard denies
    // exactly 5 s, so this guard denies it too: two guards on one threshold must agree.
    assert.equal(programPauseIssue('setTimeout(r, 5000);')?.ms, 5000, 'the boundary is inclusive');
    assert.equal(programPauseIssue('setTimeout(r, 4999);'), undefined);
    assert.equal(programPauseIssue('setTimeout(r, delay);'), undefined, 'unresolved duration');
    assert.equal(programPauseIssue('setTimeout(r, config.timeoutMs);'), undefined);
    assert.equal(programPauseIssue('void 0;'), undefined);
    assert.equal(programPauseIssue(undefined), undefined);
});

await check('a named constant or product resolves', () => {
    const code = 'const DELAY = 12 * 1000;\nawait new Promise(r => setTimeout(r, DELAY));';
    assert.equal(programPauseIssue(code).ms, 12000);
    assert.equal(programPauseIssue('const WAIT = 60; setTimeout(r, WAIT);'), undefined, 'seconds are not milliseconds');
});

await check('text and comments are not waits', () => {
    assert.equal(programPauseIssue('console.log("setTimeout(r, 999999)");'), undefined);
    assert.equal(programPauseIssue('// setTimeout(r, 999999)\nvoid 0;'), undefined);
    assert.equal(programPauseIssue('/* await setTimeout(999999) */ void 0;'), undefined);
});

await check('a template interpolation is code, and a regex literal is not', () => {
    assert.equal(programPauseIssue("const s = `x ${setTimeout(r, 60000)} y`;").ms, 60000, 'a wait inside ... is a wait');
    assert.equal(programPauseIssue("const s = `${`${setTimeout(r, 60000)}`}`;").ms, 60000, 'nested templates keep their expressions');
    assert.equal(programPauseIssue("const s = `setTimeout(r, 60000)`;"), undefined, 'template text is text');
    assert.equal(programPauseIssue("const s = `\\${setTimeout(r, 60000)}`;"), undefined, 'an escaped dollar-brace is text');
    assert.equal(programPauseIssue("const re = /setTimeout(r, 60000)/;"), undefined, 'a regex literal is not a call');
    assert.equal(programPauseIssue("const re = /`/; setTimeout(r, 9000);").ms, 9000, 'a backtick inside a regex does not open a template');
    assert.equal(programPauseIssue("const a = x / 2; setTimeout(r, 9000);").ms, 9000, 'division stays code');
    assert.equal(maskProgramSource("const s = `x ${setTimeout(r, 60000)} y`;").length, "const s = `x ${setTimeout(r, 60000)} y`;".length, 'offsets survive template masking');
});

await check('Atomics.wait is read from its fourth argument', () => {
    assert.equal(programPauseIssue('Atomics.wait(view, 0, 0, 9000);').ms, 9000);
    assert.equal(programPauseIssue('Atomics.wait(view, 0, 0, 100);'), undefined);
    const endless = programPauseIssue('Atomics.wait(view, 0, 0);');
    assert.ok(endless && /without a timeout/.test(endless.what));
});

await check('the denial names the replacement', () => {
    const decision = programPauseDenial('await new Promise(r => setTimeout(r, 60000));');
    assert.equal(decision.kind, 'deny');
    assert.ok(decision.reason.includes('job_output'), 'reason names job_output');
    assert.equal(decision.info.pauseMs, 60000);
    assert.ok(PROGRAM_PAUSE_DENIAL.includes('run_in_background'));
    assert.equal(programPauseDenial('void 0;'), null);
});

const mountFor = (options = {}) => {
    const handlers = new Map();
    const ctx = {
        effect: (fn) => { const dispose = fn(); assert.equal(typeof dispose, 'function'); return dispose; },
        on: (name, fn) => { handlers.set(name, fn); },
        logger: { debug: () => { } },
    };
    mountProgramPauseDenial(ctx, 'test-program-pause', { allows: () => options.allowed !== false });
    assert.ok(handlers.has('tools/pre-execute'));
    return handlers.get('tools/pre-execute');
};
const call = async (handler, exec) => {
    let nexted = 0;
    const decision = await handler(exec, async () => { nexted += 1; return { kind: 'accept' }; });
    return { decision, nexted };
};

await check('a waiting program never reaches next()', async () => {
    const handler = mountFor();
    const { decision, nexted } = await call(handler, { name: 'run_code', agent: {}, arguments: { code: 'await new Promise(r => setTimeout(r, 30000));' } });
    assert.equal(nexted, 0);
    assert.equal(decision.kind, 'deny');
});

await check('everything else runs', async () => {
    const cases = [
        { exec: { name: 'run_code', agent: {}, arguments: { code: 'const rows = [];' } }, allowed: true },
        { exec: { name: 'run_code', agent: {}, arguments: {} }, allowed: true },
        { exec: { name: 'bash', agent: {}, arguments: { code: 'await new Promise(r => setTimeout(r, 30000));' } }, allowed: true },
        { exec: { name: 'run_code', agent: { blocked: true }, arguments: { code: 'setTimeout(r, 60000);' } }, allowed: false },
    ];
    for (const item of cases) {
        const handler = mountFor({ allowed: item.allowed });
        const { nexted } = await call(handler, item.exec);
        assert.equal(nexted, 1, JSON.stringify(item.exec));
    }
});

await check('a parser throw cannot block a program', async () => {
    const handler = mountFor();
    const poison = { toString: () => { throw new Error('boom'); } };
    const { nexted } = await call(handler, { name: 'run_code', agent: {}, arguments: { code: poison } });
    assert.equal(nexted, 1);
});

await check('both guards are mounted together', () => {
    const source = readFileSync(here('lib/consumer/mount.js'), 'utf8');
    assert.ok(source.includes('mountProgramPauseDenial(inner, plan.id, gate)'));
    assert.ok(source.includes("from '../shells/program-pause-guard.js'"));
});

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
if (fail > 0)
    process.exitCode = 1;
