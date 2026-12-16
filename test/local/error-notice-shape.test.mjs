import assert from 'node:assert/strict';
import test from 'node:test';
import { ERROR_CODES } from '../../lib/kernel/errors.js';
import { renderNative } from '../../lib/projections/native/render.js';

const flat = (value) => (Array.isArray(value) ? value.join('\n') : String(value));
const render = (error) => flat(renderNative('file', { path: 'E:/x/y.txt' }, { status: 'error', error }));

test('every declared error code renders its own name and no placeholder', () => {
    for (const code of [...ERROR_CODES, 'NOT_A_CODE']) {
        for (const effectState of ['none', 'applied', 'partial', 'unknown']) {
            const text = render({ code, effectState, message: 'boom', phase: 'verify' });
            assert.ok(text.includes(code), `${code}/${effectState} names the code: ${text}`);
            assert.doesNotMatch(text, /undefined|NaN|\[object Object\]/, `${code}/${effectState}: ${text}`);
            assert.doesNotMatch(text, /;\s*\.\]/, `${code}/${effectState} leaves a dangling separator: ${text}`);
        }
    }
});

test('an error with no phase and no reason ends the notice cleanly', () => {
    const text = render({ code: 'EXECUTOR_UNAVAILABLE', effectState: 'none' });
    assert.match(text, /\[Notice: effectState=none; retry=after-state-change\.\]/, text);
    assert.doesNotMatch(text, /;\s*\.\]/, text);
});

test('an error that carries a phase still shows it', () => {
    const text = render({ code: 'NOT_FOUND', effectState: 'none', phase: 'resolve', reason: 'no-entry' });
    assert.match(text, /phase="?resolve"?/, text);
    assert.match(text, /reason="?no-entry"?/, text);
});