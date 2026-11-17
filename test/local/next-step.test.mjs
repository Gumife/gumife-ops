import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { nextStepFor } from '../../lib/execution/next-step.js';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log('ok ' + name); };
const AUTHORITY = 'Correct the request or restore host authority.';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const source = (name) => fs.readFileSync(path.join(here, '../../lib/execution', name), 'utf8');

check('a timeout sends the caller back with a smaller request', () => {
    const advice = nextStepFor('TIMEOUT');
    assert.match(advice, /Narrow the request/);
    assert.match(advice, /executor is healthy/);
    assert.doesNotMatch(advice, /host authority/);
});

check('a cancellation says nothing was changed', () => {
    const advice = nextStepFor('ABORTED');
    assert.match(advice, /cancelled/);
    assert.match(advice, /nothing was changed/);
    assert.doesNotMatch(advice, /host authority/);
});

check('an output limit asks for a smaller page', () => {
    assert.match(nextStepFor('OUTPUT_LIMIT'), /smaller page|Ask for less/);
});

check('an executor outage points at configuration, not the request', () => {
    const advice = nextStepFor('EXECUTOR_UNAVAILABLE');
    assert.match(advice, /configuration/);
    assert.doesNotMatch(advice, /host authority/);
});

check('permission codes keep the authority sentence', () => {
    assert.equal(nextStepFor('POLICY_DENIED'), AUTHORITY);
    assert.equal(nextStepFor('ACCESS_DENIED'), AUTHORITY);
});

check('an unknown effect outranks the code', () => {
    assert.match(nextStepFor('TIMEOUT', 'unknown'), /do not blindly retry/);
    assert.match(nextStepFor('SOMETHING_NEW', 'unknown'), /do not blindly retry/);
});

check('an unmapped code still gets a request-shaped next step', () => {
    const advice = nextStepFor('INVALID_ARGUMENT');
    assert.match(advice, /Correct the request/);
    assert.doesNotMatch(advice, /host authority/);
});

check('no guidance is empty and none repeats the authority sentence by default', () => {
    for (const code of ['TIMEOUT', 'ABORTED', 'OUTPUT_LIMIT', 'EXECUTOR_UNAVAILABLE'])
        assert.ok(nextStepFor(code).length > 20, code + ' has guidance');
    assert.notEqual(nextStepFor('INVALID_ARGUMENT'), AUTHORITY);
});

check('both executors route their default through the shared table', () => {
    for (const name of ['files.js', 'jobs.js']) {
        const text = source(name);
        assert.match(text, /import \{ nextStepFor \} from '\.\/next-step\.js';/, name + ' imports the helper');
        assert.match(text, /nextAction: [^,\n]*nextStepFor\(code, effectState\)/u, name + ' calls the helper');
        assert.doesNotMatch(text, /\? 'Correct the request or restore host authority\.'/u, name + ' has no inline default');
    }
});

console.log('=== next-step ' + passed + ' passed');
