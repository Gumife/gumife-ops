// L29: a receipt that reports rejected/conflict/error with no structured error used to be flattened
// into one sentence and a forced "unknown" effect — three different answers collapsed into a pointer
// at retained observations that carry no such thing.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { toOutcome } = await import('../../lib/projections/ptc/outcome.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};
const outcome = (value) => toOutcome('write_file', { path: 'C:/tmp/x.txt', content: 'x' }, value);

console.log('the status the worker named survives');
for (const status of ['rejected', 'conflict', 'error']) {
    const result = outcome({ status });
    check(`${status}: the message names the status`, result.error?.message.includes(`"${status}"`), result.error?.message);
    check(`${status}: the effect stays unknown when the receipt does not say`,
        result.error?.effectState === 'unknown', result.error?.effectState);
    check(`${status}: the advice asks for a read first`,
        result.error?.nextAction?.includes('Verify the current state'), result.error?.nextAction);
    check(`${status}: the receipt is retained`, result.data?.status === status, JSON.stringify(result.data));
}

console.log('an effect the receipt does state is not overwritten');
{
    const none = outcome({ status: 'rejected', effectState: 'none' });
    check('the stated effect is kept', none.error?.effectState === 'none', none.error?.effectState);
    check('the advice stops asking about a possible write',
        none.error?.nextAction?.includes('states its effect') === true
        && !none.error?.nextAction?.includes('possible write'), none.error?.nextAction);
    const partial = outcome({ status: 'conflict', effectState: 'partial' });
    check('a partial effect is kept too', partial.error?.effectState === 'partial', partial.error?.effectState);
    const bogus = outcome({ status: 'error', effectState: 'probably-fine' });
    check('an unknown effectState value is not trusted', bogus.error?.effectState === 'unknown', bogus.error?.effectState);
}

console.log('the conservative top-level status is kept on purpose');
{
    // errorPolicy() pins RESULT_UNKNOWN to unknown/never, and this branch cannot say why the worker
    // failed, so the outcome keeps asking for a read instead of pretending the failure is settled.
    const result = outcome({ status: 'rejected', effectState: 'none' });
    check('status stays unknown', result.status === 'unknown', result.status);
    check('retry stays never', result.error?.retry === 'never', result.error?.retry);
    check('the code stays RESULT_UNKNOWN', result.error?.code === 'RESULT_UNKNOWN', result.error?.code);
}

console.log('a structured error still wins');
{
    const result = outcome({ status: 'rejected', error: { code: 'ACCESS_DENIED', message: 'the OS refused it' } });
    check('its code is used', result.error?.code === 'ACCESS_DENIED', result.error?.code);
    check('its message is used', result.error?.message === 'the OS refused it', result.error?.message);
    check('its own advice replaces the fallback',
        result.error?.nextAction?.includes('operating system refused') === true, result.error?.nextAction);
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
