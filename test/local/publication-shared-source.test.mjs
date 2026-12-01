// Publication shared-source regressions: L3 (row removal), L1 (waiting-descendant retry),
// L30 (withdrawing a presentation must not cut a sibling's call), L2 (one refused source must
// not detach the whole native publication).
//
// removeRow() and soleHolder() are the two decisions, so they are exercised directly. The
// retry loop and the per-API refusal live inside functions that resolve the host module tree
// (loadScopes), so those two are asserted as source shape and marked as such.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lib = join(root, 'lib', 'publication');
const read = name => readFileSync(join(lib, name), 'utf8');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const { removeRow } = await import('../../lib/publication/ownership.js');
const { soleHolder } = await import('../../lib/publication/scope-owner.js');

console.log('removeRow');
{
    const a = { id: 'a' };
    const b = { id: 'b' };
    const rows = [a, b];
    check('a missing row removes nothing', removeRow(rows, { id: 'ghost' }) === false && rows.length === 2);
    check('the last survivor is still there after a miss', rows[1] === b);
    check('a present row is removed', removeRow(rows, b) === true && rows.length === 1 && rows[0] === a);
    check('removing the same row twice is a no-op, not a last-row delete', removeRow(rows, b) === false && rows.length === 1 && rows[0] === a);
    const empty = [];
    check('an empty list stays empty', removeRow(empty, a) === false && empty.length === 0);
}

console.log('soleHolder');
{
    check('no holder at all is not a sole holder', soleHolder(new Map(), 'me') === false);
    check('a single other holder is not mine', soleHolder(new Map([['other', 4]]), 'me') === false);
    check('a single holder that is me counts', soleHolder(new Map([['me', 3]]), 'me') === true);
    check('two holders are never a sole holder', soleHolder(new Map([['me', 1], ['other', 1]]), 'me') === false);
    check('per-agent counts do not change the answer', soleHolder(new Map([['me', 99]]), 'me') === true);
}

console.log('source shape');
{
    const owner = read('scope-owner.js');
    check('a disposed source built for a waiting descendant is retried once',
        /for \(let attempt = 0; ; \+\+attempt\)/.test(owner) && /if \(attempt === 0\) \{\s*release\(\);\s*continue;/.test(owner));
    check('the retry happens before the disposed error is raised',
        owner.indexOf('if (attempt === 0)') > -1 && owner.indexOf("throw new Error('Shared file source is disposed')") > owner.indexOf('if (attempt === 0)'));
    check('each acquired lease registers the agent as a holder',
        /owned\.holders\.set\(agent, \(owned\.holders\.get\(agent\) \?\? 0\) \+ 1\);/.test(owner));
    check('release drops the holder record before stopping the source',
        /const left = \(owned\.holders\.get\(agent\) \?\? 1\) - 1;/.test(owner) && /owned\.holders\.delete\(agent\)/.test(owner));
    check('withdrawing cancels the shared source only through soleHolder', /if \(!soleHolder\(source\.holders, agent\)\)/.test(owner));

    const native = read('native.js');
    check('a refused shared source is caught per API', /catch \(error\) \{\s*const reason = error instanceof Error/.test(native));
    check('the refusal is reported once per reason and the loop continues',
        /if \(reason !== reported\)/.test(native) && /shared file source refused/.test(native) && /continue;/.test(native));
    check('a withdrawal cancels the shared source too', /cancelOwnedSharedFile\(context\.scope, 'Native presentation withdrawn'\)/.test(native));
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
