import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    CONFIG_FAILURE_ID,
    CONFIG_FAILURE_REVISION,
    configFailureReason,
    configFailureText,
    configNoticeLanded,
    mountConfigFailureNotice,
    recordConfigFailure,
} from '../../lib/settings/config-guard.js';

// The guard exists because a rejected row used to disappear without a word: the label went,
// every ops tool with it, and the session kept running with an agent that had quietly switched
// to pwsh. Three properties are load-bearing:
//  1. The failure is recorded where a later reader can find it (layer config, its own reason).
//  2. The notice names the consequence and the fallback, not just the exception.
//  3. The notice is said once per session, judged from the session's own surface, so a withdrawn
//     batch does not silence it for good and a landed one does not repeat every step.

const NL = String.fromCharCode(10);
const REJECTED = new Error('unknown global key "toolCallTimeoutMs"' + NL + '    at resolveMergedConfig');

test('the reason keeps the first line and drops the stack', () => {
    assert.equal(configFailureReason(REJECTED), 'unknown global key "toolCallTimeoutMs"');
    assert.equal(configFailureReason('plain failure'), 'plain failure');
    assert.equal(configFailureReason(undefined), '');
});

test('an overlong reason is clipped instead of entering history whole', () => {
    const reason = configFailureReason(new Error('x'.repeat(900)));
    assert.equal(reason.length, 403, 'clipped to 400 plus the ellipsis');
    assert.ok(reason.endsWith('...'));
});

test('the notice states the consequence, the fallback and the cause', () => {
    const text = configFailureText(REJECTED);
    assert.match(text, /did not mount/);
    assert.match(text, /pwsh/);
    assert.match(text, /unknown global key/);
    assert.equal(text.includes(NL), false, 'a notice is one line');
});

test('the rejected configuration is recorded as a config failure, not a generic error', () => {
    const rows = [];
    const text = recordConfigFailure(REJECTED, (fields) => { rows.push(fields); return true; });
    assert.deepEqual(rows, [{ kind: 'error', layer: 'config', site: 'config:apply', reason: 'config-invalid' }]);
    assert.equal(text, configFailureText(REJECTED), 'the caller still receives the notice text');
});

test('a sinking ledger does not replace the error being reported', () => {
    const text = recordConfigFailure(REJECTED, () => { throw new Error('disk gone'); });
    assert.match(text, /did not mount/);
});

const session = (nodes, eventAt) => ({
    surface: nodes === undefined ? undefined : { nodes },
    eventAt: eventAt ?? ((seq) => (nodes && nodes.includes(seq) ? { data: {
        source: { kind: 'dsh-ops:step-tail', contributor: CONFIG_FAILURE_ID }, content: [] } } : undefined)),
});

test('a session without the notice has not landed it', () => {
    assert.equal(configNoticeLanded(session([])), false);
    assert.equal(configNoticeLanded(undefined), false);
    assert.equal(configNoticeLanded({}), false, 'an unreadable surface counts as undelivered');
});

test('a landed notice is read back from the surface', () => {
    assert.equal(configNoticeLanded(session([7, 9])), true);
});

test('another plugin contributor writing a step-tail is not this notice', () => {
    const other = session([4], () => ({ data: { source: { kind: 'dsh-ops:step-tail', contributor: 'batching-guidance' } } }));
    assert.equal(configNoticeLanded(other), false);
});

test('a throwing surface read does not fabricate delivery', () => {
    const broken = { surface: { nodes: [1] }, eventAt: () => { throw new Error('gone'); } };
    assert.equal(configNoticeLanded(broken), false);
});

const host = () => {
    const modules = [];
    return { modules, plugin(module) { modules.push(module); return {}; } };
};

const context = (existing = []) => {
    const listeners = new Map();
    return {
        listeners,
        ctx: {
            on(event, listener) { listeners.set(event, listener); return () => {}; },
            get: (service) => (service === 'agents' ? { list: () => existing } : undefined),
        },
    };
};

test('the rejected row mounts a notice-only fiber instead of vanishing', () => {
    const root = host();
    mountConfigFailureNotice(root, REJECTED, { registerStepTailProvider: () => () => {} });
    assert.equal(root.modules.length, 1);
    assert.equal(root.modules[0].name, 'dsh-ops/config-failure-notice');
});

test('every agent created after the mount receives the provider once', () => {
    const registers = [];
    const root = host();
    const { ctx, listeners } = context();
    mountConfigFailureNotice(root, REJECTED, { registerStepTailProvider: (...args) => { registers.push(args); return () => {}; } });
    root.modules[0].apply(ctx);
    assert.equal(registers.length, 0, 'no agent exists yet');
    const agent = { session: session([]) };
    listeners.get('agent/created')({ agent });
    assert.equal(registers.length, 1);
    const [, registered, options] = registers[0];
    assert.equal(registered, agent);
    assert.equal(options.id, CONFIG_FAILURE_ID);
    assert.equal(options.revision, CONFIG_FAILURE_REVISION);
    assert.equal(options.provide(), configFailureText(REJECTED));
});

test('an agent that already existed when the row was rejected is attached too', () => {
    const registers = [];
    const root = host();
    const existing = { session: session([]) };
    const { ctx } = context([existing]);
    mountConfigFailureNotice(root, REJECTED, { registerStepTailProvider: (...args) => { registers.push(args); return () => {}; } });
    root.modules[0].apply(ctx);
    assert.equal(registers.length, 1);
    assert.equal(registers[0][1], existing);
});

test('the provider stays silent once the session carries the notice', () => {
    const registers = [];
    const root = host();
    const landed = { session: session([31]) };
    const { ctx, listeners } = context();
    mountConfigFailureNotice(root, REJECTED, { registerStepTailProvider: (...args) => { registers.push(args); return () => {}; } });
    root.modules[0].apply(ctx);
    listeners.get('agent/created')({ agent: landed });
    assert.equal(registers[0][2].provide(), undefined);
});

test('one agent that cannot be attached does not stop the others', () => {
    const registers = [];
    const root = host();
    const { ctx, listeners } = context();
    let first = true;
    mountConfigFailureNotice(root, REJECTED, {
        registerStepTailProvider: (...args) => {
            if (first) { first = false; throw new Error('system prompt unavailable'); }
            registers.push(args);
            return () => {};
        },
    });
    root.modules[0].apply(ctx);
    listeners.get('agent/created')({ agent: { session: session([]) } });
    listeners.get('agent/created')({ agent: { session: session([]) } });
    assert.equal(registers.length, 1, 'the second agent is still attached');
});

test('the entry point alone decides to keep the row alive', () => {
    const source = readFileSync(fileURLToPath(new URL('../../lib/index.js', import.meta.url)), 'utf8');
    assert.match(source, /import \{ ConfigError \} from '\.\/config-error\.js'/, 'the rejection is recognised by type');
    assert.match(source, /if \(!\(error instanceof ConfigError\)\)/, 'every other failure keeps its old behaviour');
    assert.match(source, /recordConfigFailure\(error\)/, 'the ledger row is written before the notice');
    assert.match(source, /mountConfigFailureNotice\(root, error\);/, 'the row stays mounted to say so');
    assert.match(source, /mountConfigFailureNotice\(root, error\);\s*return;/, 'the guarded branch returns instead of rethrowing');
});

import { resolveMergedConfig } from '../../lib/settings/merged.js';
import { ConfigError } from '../../lib/config-error.js';

test('the guard recognises the error the row resolver actually throws', () => {
    let caught;
    try {
        resolveMergedConfig({ global: { notAKey: true } });
    }
    catch (error) {
        caught = error;
    }
    assert.ok(caught instanceof ConfigError, 'a rejected row raises ConfigError, which is what the entry point tests');
    assert.match(configFailureText(caught), /unknown global key/);
});
