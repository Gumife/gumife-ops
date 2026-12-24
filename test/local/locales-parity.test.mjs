import test from 'node:test';
import assert from 'node:assert/strict';
import { en, zh, PLAN_KEYS } from '../../lib/client/locales.js';

test('both dictionaries define exactly the same keys, and none is blank', () => {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), 'zh must define exactly the keys en does');
    for (const [key, value] of Object.entries(en)) {
        assert.equal(typeof value, 'string', 'en.' + key);
        assert.notEqual(value.trim(), '', 'en.' + key + ' is blank');
    }
    for (const [key, value] of Object.entries(zh)) {
        assert.equal(typeof value, 'string', 'zh.' + key);
        assert.notEqual(value.trim(), '', 'zh.' + key + ' is blank');
    }
});

test('every runtime action names a headline that exists in both dictionaries', () => {
    for (const [action, key] of Object.entries(PLAN_KEYS)) {
        assert.ok(key in en, action + ' names en.' + key + ', which is not defined');
        assert.ok(key in zh, action + ' names zh.' + key + ', which is not defined');
    }
});
