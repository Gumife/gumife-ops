/** Both `ops_bash` deadlines have a ceiling.
 *
 * `graceMs` used to accept any positive number even though the host holds a
 * terminated child for the whole period before forcing the kill: one mistyped value
 * could keep a stuck command alive for hours while the model waited.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bashBudget } from '../../lib/shells/tool.js';
import { DEFAULT_BASH_TIMEOUT_MS, DEFAULT_GRACE_MS, MAX_BASH_TIMEOUT_MS, MAX_GRACE_MS } from '../../lib/shells/constants.js';

test('defaults apply when the caller says nothing', () => {
    assert.deepEqual(bashBudget(undefined), { timeoutMs: DEFAULT_BASH_TIMEOUT_MS, graceMs: DEFAULT_GRACE_MS });
    assert.deepEqual(bashBudget({}), { timeoutMs: DEFAULT_BASH_TIMEOUT_MS, graceMs: DEFAULT_GRACE_MS });
});

test('values at the ceiling are accepted', () => {
    assert.deepEqual(bashBudget({ timeoutMs: MAX_BASH_TIMEOUT_MS, graceMs: MAX_GRACE_MS }), { timeoutMs: MAX_BASH_TIMEOUT_MS, graceMs: MAX_GRACE_MS });
});

test('a grace period above the ceiling is refused with the number that applies', () => {
    assert.throws(() => bashBudget({ graceMs: MAX_GRACE_MS + 1 }), /invalid graceMs: must be no greater than 60000/);
    assert.throws(() => bashBudget({ graceMs: Number.MAX_SAFE_INTEGER }), /no greater than 60000/);
});

test('the timeout keeps its own ceiling', () => {
    assert.throws(() => bashBudget({ timeoutMs: MAX_BASH_TIMEOUT_MS + 1 }), /invalid timeoutMs: must be no greater than/);
});

test('non-positive and non-finite values are refused, not clamped', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        assert.throws(() => bashBudget({ timeoutMs: bad }), /timeoutMs/, String(bad));
        assert.throws(() => bashBudget({ graceMs: bad }), /graceMs/, String(bad));
    }
});
