// L17: the "owned" flag decides whether Remove is offered. It used optional chaining on
// `snapshot` only, so a snapshot without `managed` threw while rendering the panel, and an
// entry without `owned` threw the same way.
//
// The expression is read out of the shipped files and evaluated, so this test fails if either
// copy drifts: lib/client.js is the bundle the host loads, lib/client/detail.js the source.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

const shipped = {
    'lib/client/detail.js': readFileSync(join(root, 'lib/client/detail.js'), 'utf8'),
    'lib/client.js': readFileSync(join(root, 'lib/client.js'), 'utf8'),
};

const source = (file) => {
    const text = shipped[file];
    const match = text.match(/const owned = ([\s\S]*?=== true\));/u);
    return match?.[1];
};

for (const file of Object.keys(shipped)) {
    console.log(`${file} carries the guarded expression`);
    const expression = source(file);
    check('the expression is still there', typeof expression === 'string');
    check('it does not chain .managed off an optional snapshot only',
        !/\.snapshot\?\.managed\.some/u.test(shipped[file]));
    if (typeof expression !== 'string')
        continue;
    const evaluate = new Function('runtime', `return (${expression});`);
    const snapshot = (value) => evaluate({ snapshot: value });
    check('no snapshot at all is not owned', snapshot(undefined) === false);
    // This is the crash: `snapshot?.managed.some` on {} throws a TypeError.
    check('a snapshot without managed is not owned', snapshot({}) === false);
    check('a snapshot whose managed is undefined is not owned', snapshot({ managed: undefined }) === false);
    check('a managed list of unowned entries is not owned', snapshot({ managed: [{ version: '1.2.3' }] }) === false);
    check('an entry without the flag is not owned', snapshot({ managed: [{ version: '1.2.3', owned: undefined }] }) === false);
    check('a single owned entry is owned', snapshot({ managed: [{ version: '1.2.3' }, { version: '1.2.4', owned: true }] }) === true);
    check('a null entry does not throw', snapshot({ managed: [null, { owned: true }] }) === true);
    // `managed.some` on a non-array is the other throw this guard has to stop.
    check('a non-array managed is not owned', snapshot({ managed: 'broken' }) === false);
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
