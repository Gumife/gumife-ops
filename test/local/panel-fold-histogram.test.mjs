// L16: the fold builds two count dictionaries keyed by strings taken from the append log.
// On a plain object the key __proto__ is an accessor, not a slot, so a tool or event type by
// that name had its count written into the prototype chain and lost from the document.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { foldRecords } = await import('../../lib/panel/fold.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log(`  ok   ${name}`);
        return;
    }
    failed += 1;
    console.log(`  FAIL ${name}${note === '' ? '' : ` — ${note}`}`);
};

let seq = 0;
const call = (name) => ({ record: 'event', seq: ++seq, time: 1000 + seq, type: 'tool/call', name, callId: `c${seq}`, payload: {} });

console.log('a tool named __proto__ keeps its count');
{
    const document = foldRecords([call('__proto__'), call('__proto__'), call('Read')]);
    const counts = document.metrics.toolCallsByName;
    check('the name is an own key', Object.hasOwn(counts, '__proto__'));
    check('and counts both calls', counts.__proto__ === 2, String(counts.__proto__));
    check('the ordinary name is unaffected', counts.Read === 1);
    check('the call counter still counts everything', document.metrics.toolCalls === 3);
    check('the document survives serialization with the key', JSON.parse(JSON.stringify(document)).metrics.toolCallsByName.__proto__ === 2);
    check('nothing was written onto Object.prototype', Object.getOwnPropertyNames(Object.prototype).includes('__proto__')
        && typeof ({}).__proto__ === 'object');
}

console.log('an event type named __proto__ keeps its count');
{
    const document = foldRecords([
        { record: 'event', seq: ++seq, time: 2000, type: '__proto__', payload: {} },
        { record: 'event', seq: ++seq, time: 2001, type: '__proto__', payload: {} },
        { record: 'event', seq: ++seq, time: 2002, type: 'user/message', payload: { text: 'hi', chars: 2 } },
    ]);
    check('the type is an own key', Object.hasOwn(document.events.types, '__proto__'));
    check('and counts both events', document.events.types.__proto__ === 2, String(document.events.types.__proto__));
    check('the ordinary type is unaffected', document.events.types['user/message'] === 1);
}

console.log('inherited names never look like counts');
{
    const document = foldRecords([call('constructor'), call('toString'), call('hasOwnProperty')]);
    const counts = document.metrics.toolCallsByName;
    check('constructor is an own key with the count', Object.hasOwn(counts, 'constructor') && counts.constructor === 1);
    check('toString is an own key with the count', Object.hasOwn(counts, 'toString') && counts.toString === 1);
    check('hasOwnProperty is an own key with the count', Object.hasOwn(counts, 'hasOwnProperty') && counts.hasOwnProperty === 1);
    check('a name that never appeared is not a property', Object.hasOwn(counts, 'valueOf') === false);
}

console.log(`\n${failed === 0 ? 'PASS' : `FAIL ${failed}`}`);
process.exit(failed === 0 ? 0 : 1);
