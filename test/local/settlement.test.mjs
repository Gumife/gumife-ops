import assert from 'node:assert/strict';
import { workerSettlement } from '../../lib/execution/settlement.js';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';
import { ERROR_SCHEMA } from '../../lib/projections/ptc/schema.js';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log('ok ' + name); };

check('budget exit on a read renames the outage as a timeout', () => {
    const s = workerSettlement({ exitCode: 124, stderr: '' }, false);
    assert.equal(s.code, 'TIMEOUT');
    assert.equal(s.effectState, 'none');
    assert.equal(s.phase, 'execute');
    assert.match(s.message, /time budget \(exit 124\)/);
    assert.match(s.message, /no files were changed/);
    assert.match(s.nextAction, /Narrow the request/);
});

check('budget exit on a mutation keeps the effect unknown', () => {
    const s = workerSettlement({ exitCode: 124, stderr: '' }, true);
    assert.equal(s.code, 'RESULT_UNKNOWN');
    assert.equal(s.effectState, 'unknown');
    assert.match(s.message, /whether the write landed is unknown/);
    assert.match(s.nextAction, /Inspect the target path with a read before retrying/);
});

check('an ordinary nonzero exit names the code and keeps stderr', () => {
    const s = workerSettlement({ exitCode: 3, stderr: 'boom\n' }, false);
    assert.equal(s.code, 'EXECUTOR_UNAVAILABLE');
    assert.match(s.message, /code 3/);
    assert.match(s.message, /Worker stderr: boom/);
    assert.match(s.message, /no files were changed/);
    assert.equal(s.nextAction, undefined);
});

check('an empty stderr says so instead of ending on a colon', () => {
    const s = workerSettlement({ exitCode: 1, stderr: '' }, false);
    assert.match(s.message, /Worker stderr was empty\./);
});

check('the projection keeps the timeout advice and appends nothing contradictory', () => {
    const s = workerSettlement({ exitCode: 124, stderr: '' }, false);
    const out = toOutcome('glob', { pattern: ['**/*'] }, { status: 'error', phase: s.phase, changed: 0, matched: 0, failed: 0, complete: false, omitted: 0,
        error: { code: s.code, phase: s.phase, retryable: false, effectState: s.effectState, nextAction: s.nextAction, message: s.message } });
    assert.equal(out.error.code, 'TIMEOUT');
    assert.match(out.error.nextAction, /Narrow the request/);
    assert.match(out.error.nextAction, /executor is healthy/);
});


check('the timeout receipt satisfies the published error schema', () => {
    const s = workerSettlement({ exitCode: 124, stderr: '' }, false);
    const out = toOutcome('glob', { pattern: ['**/*'] }, { status: 'error', phase: s.phase, changed: 0, matched: 0, failed: 0, complete: false, omitted: 0,
        error: { code: s.code, phase: s.phase, retryable: false, effectState: s.effectState, nextAction: s.nextAction, message: s.message } });
    const allowed = Object.keys(ERROR_SCHEMA.properties);
    for (const key of Object.keys(out.error)) assert.ok(allowed.includes(key), 'unexpected error key ' + key);
    for (const key of ERROR_SCHEMA.required) assert.ok(key in out.error, 'missing required key ' + key);
});
console.log(passed + ' passed');
