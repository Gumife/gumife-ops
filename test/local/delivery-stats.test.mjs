import assert from 'node:assert/strict';
import { renderNative } from '../../lib/projections/native/render.js';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';
import { deliverySnapshot, resetDeliveryStats, noteNativeDelivery, notePtcDelivery } from '../../lib/projections/delivery-stats.js';
let pass = 0;
let fail = 0;
const check = (name, fn) => {
    try {
        fn();
        pass += 1;
        console.log('PASS  ' + name);
    }
    catch (error) {
        fail += 1;
        console.log('FAIL  ' + name + ': ' + (error && error.message ? error.message : String(error)));
    }
};
check('native counts one call and its utf8 bytes', () => {
    resetDeliveryStats();
    noteNativeDelivery('abc');
    const s = deliverySnapshot();
    assert.equal(s.native.calls, 1);
    assert.equal(s.native.bytes, 3);
});
check('native counts multibyte text by utf8 bytes, not characters', () => {
    resetDeliveryStats();
    noteNativeDelivery('中文');
    assert.equal(deliverySnapshot().native.bytes, 6);
});
check('ptc counts the serialized outcome bytes', () => {
    resetDeliveryStats();
    notePtcDelivery({ a: 1 });
    assert.equal(deliverySnapshot().ptc.calls, 1);
    assert.equal(deliverySnapshot().ptc.bytes, Buffer.byteLength(JSON.stringify({ a: 1 }), 'utf8'));
});
check('a non-string native payload never throws and adds no bytes', () => {
    resetDeliveryStats();
    noteNativeDelivery(undefined);
    noteNativeDelivery(null);
    const s = deliverySnapshot();
    assert.equal(s.native.calls, 2);
    assert.equal(s.native.bytes, 0);
});
check('an unserializable ptc payload never throws', () => {
    resetDeliveryStats();
    const cyclic = {};
    cyclic.self = cyclic;
    notePtcDelivery(cyclic);
    assert.equal(deliverySnapshot().ptc.calls, 1);
    assert.equal(deliverySnapshot().ptc.bytes, 0);
});
check('reset zeroes both paths', () => {
    noteNativeDelivery('x');
    notePtcDelivery({ b: 2 });
    resetDeliveryStats();
    const s = deliverySnapshot();
    assert.equal(s.native.calls + s.ptc.calls + s.native.bytes + s.ptc.bytes, 0);
});
check('renderNative is wired: a real presentation increments the native path only', () => {
    resetDeliveryStats();
    const text = renderNative('stat', {}, { status: 'completed', exists: true, bytes: 12 });
    const s = deliverySnapshot();
    assert.equal(typeof text, 'string');
    assert.equal(s.native.calls, 1);
    assert.ok(s.native.bytes > 0);
    assert.equal(s.ptc.calls, 0);
});
check('toOutcome is wired: a real settlement increments the ptc path only', () => {
    resetDeliveryStats();
    const outcome = toOutcome('stat', {}, { status: 'completed', exists: true, bytes: 12 });
    const s = deliverySnapshot();
    assert.ok(outcome && typeof outcome === 'object');
    assert.equal(s.ptc.calls, 1);
    assert.ok(s.ptc.bytes > 0);
    assert.equal(s.native.calls, 0);
});
check('the snapshot keeps the two paths apart and says so', () => {
    resetDeliveryStats();
    noteNativeDelivery('abc');
    notePtcDelivery({ a: 1, b: 2 });
    const s = deliverySnapshot();
    assert.equal(s.native.bytes, 3);
    assert.ok(s.ptc.bytes > 0);
    assert.equal(typeof s.note, 'string');
    assert.ok(!('total' in s));
});
console.log(`\n${pass}/${pass + fail} passed`);
if (fail > 0)
    process.exitCode = 1;
