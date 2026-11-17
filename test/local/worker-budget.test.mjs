// The worker budget is a shipped key again: it must survive config validation,
// reach the envelope, and widen the per-call deadline instead of being clamped to 30s.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveConfig, LEGACY_FASTCTX_KEYS } from '../../lib/config.js';
import { workerEnvelope, WORKER_TIMEOUT_MS, MAX_WORKER_TIMEOUT_MS } from '../../lib/execution/protocol.js';
import { definition } from '../../lib/projections/ptc/contract.js';
import { resolveModeConfig } from '../../lib/presets/config.js';
import { parsePtcConfig } from '../../lib/ptc/config.js';
import { resolveDiscoveryConfig } from '../../lib/discovery/config.js';
import { FILE_TOOLS } from '../../lib/capabilities/registry.js';
import { resolveMergedConfig, effectiveMode, MODES } from '../../lib/settings/merged.js';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const root = path.resolve(here, '../..');
let passed = 0;
const failures = [];
function check(name, fn) {
    try { fn(); passed += 1; console.log(`ok   ${name}`); }
    catch (err) { failures.push(name); console.log(`FAIL ${name}: ${err.message}`); }
}
const throws = (fn, pattern) => {
    let error;
    try { fn(); } catch (err) { error = err; }
    if (!error) throw new Error('expected a throw');
    if (pattern && !pattern.test(error.message)) throw new Error(`unexpected message: ${error.message}`);
};

check('the shipped default stays 30s', () => {
    if (WORKER_TIMEOUT_MS !== 30000) throw new Error(String(WORKER_TIMEOUT_MS));
});
check('the ceiling is ten minutes', () => {
    if (MAX_WORKER_TIMEOUT_MS !== 600000) throw new Error(String(MAX_WORKER_TIMEOUT_MS));
});
check('toolCallTimeoutMs is no longer a dropped legacy key', () => {
    if (LEGACY_FASTCTX_KEYS.includes('toolCallTimeoutMs')) throw new Error('still legacy');
});
check('an absent budget resolves to undefined', () => {
    if (resolveConfig({}).toolCallTimeoutMs !== undefined) throw new Error('not undefined');
});
check('a configured budget is returned', () => {
    if (resolveConfig({ toolCallTimeoutMs: 45000 }).toolCallTimeoutMs !== 45000) throw new Error('lost');
});
check('a quoted number is still rejected (the key takes a number, not text)', () => throws(() => resolveConfig({ toolCallTimeoutMs: '45000' }), /positive finite number/u));
check('zero is rejected', () => throws(() => resolveConfig({ toolCallTimeoutMs: 0 }), /positive finite number/u));
check('a negative budget is rejected', () => throws(() => resolveConfig({ toolCallTimeoutMs: -5 }), /positive finite number/u));
check('above the ceiling is rejected', () => throws(() => resolveConfig({ toolCallTimeoutMs: 600001 }), /up to 600000/u));
check('non-numeric text is rejected', () => throws(() => resolveConfig({ toolCallTimeoutMs: 'fast' }), /positive finite number/u));
check('the envelope carries the configured budget', () => {
    if (workerEnvelope('file', {}, 45000).budget.timeoutMs !== 45000) throw new Error('clamped');
});
check('the envelope clamps to the ceiling, not to 30s', () => {
    if (workerEnvelope('file', {}, 999999).budget.timeoutMs !== MAX_WORKER_TIMEOUT_MS) throw new Error('wrong clamp');
});
check('an omitted budget still means 30s', () => {
    if (workerEnvelope('file', {}).budget.timeoutMs !== WORKER_TIMEOUT_MS) throw new Error('not 30s');
});
check('a tool definition defaults to the 30s deadline plus slack', () => {
    const def = definition(FILE_TOOLS[0], async () => ({}));
    if (def.timeoutMs !== WORKER_TIMEOUT_MS + 2000) throw new Error(String(def.timeoutMs));
});
check('a tool definition accepts a wider deadline', () => {
    const def = definition(FILE_TOOLS[0], async () => ({}), 47000);
    if (def.timeoutMs !== 47000) throw new Error(String(def.timeoutMs));
});
check('a mode row passes the budget through its own validator', () => {
    if (resolveModeConfig({ toolCallTimeoutMs: 3000 }, 'ptc').toolCallTimeoutMs !== 3000) throw new Error('dropped by the mode row');
});
check('a mode row rejects an out-of-range budget the same way', () => {
    let error;
    try { resolveModeConfig({ toolCallTimeoutMs: 600001 }, 'ptc'); } catch (err) { error = err; }
    if (!error || !/up to 600000/u.test(error.message)) throw new Error(`wrong refusal: ${error && error.message}`);
});
check('the file executor forwards the configured budget', () => {
    const source = readFileSync(path.join(root, 'lib/execution/files.js'), 'utf8');
    if (!source.includes('config?.toolCallTimeoutMs')) throw new Error('no forwarding');
});
check('the job executor forwards the configured budget', () => {
    const source = readFileSync(path.join(root, 'lib/execution/jobs.js'), 'utf8');
    if (!source.includes('config?.toolCallTimeoutMs')) throw new Error('no forwarding');
});
check('the native runtime no longer clamps to 30s', () => {
    const source = readFileSync(path.join(root, 'lib/projections/native/runtime.js'), 'utf8');
    if (!source.includes('MAX_WORKER_TIMEOUT_MS')) throw new Error('clamp unchanged');
});
check('the ptc row validator carries the budget', () => {
    if (parsePtcConfig({ toolCallTimeoutMs: 3000 }).toolCallTimeoutMs !== 3000) throw new Error('dropped by the ptc row');
});
check('the ptc row validator refuses an out-of-range budget', () => {
    throws(() => parsePtcConfig({ toolCallTimeoutMs: 600001 }), /up to 600000/u);
});
check('the discovery row validator carries the budget', () => {
    if (resolveDiscoveryConfig({ toolCallTimeoutMs: 3000 }).toolCallTimeoutMs !== 3000) throw new Error('dropped by discovery');
});
check('every shared file publisher passes the budget to the scope owner', () => {
    for (const file of ['lib/publication/ptc.js', 'lib/publication/native.js', 'lib/discovery/controller.js']) {
        const source = readFileSync(path.join(root, file), 'utf8');
        if (!/acquireSharedFile\([^)]*toolCallTimeoutMs: config\.toolCallTimeoutMs/u.test(source))
            throw new Error(`${file} drops the budget`);
    }
});
check('the resolved consumer plan hands the budget to the ptc publication', () => {
    const source = readFileSync(path.join(root, 'lib/presets/builtin.js'), 'utf8');
    if (!source.includes('toolCallTimeoutMs: config.toolCallTimeoutMs')) throw new Error('plan.ptc drops the budget');
});
const bashPath = 'C:\\Program Files\\Git\\bin\\bash.exe';
const rowConfig = (extra) => ({ enabled: true, residentTools: true, spillRetentionDays: 30, spillTotalBudgetMiB: 256, spillSweepEnabled: true, bashPath, ...extra });
const mergedRow = (globalExtra, rowExtra) => ({
    global: { bash: true, hidePwsh: false, hideOfficialTools: true, dynamicTools: true, ...globalExtra },
    minimal: rowConfig({}),
    standard: rowConfig({}),
    ptc: rowConfig(rowExtra),
    cordis: rowConfig({}),
});
check('the row\'s global section accepts the budget', () => {
    const config = resolveMergedConfig(mergedRow({ toolCallTimeoutMs: 3000 }, {}));
    if (config.global.toolCallTimeoutMs !== 3000) throw new Error('global section dropped the budget');
});
check('a global budget reaches every mode row it gates', () => {
    const config = resolveMergedConfig(mergedRow({ toolCallTimeoutMs: 3000 }, {}));
    for (const mode of MODES) {
        const effective = effectiveMode(config[mode], config.global);
        if (effective.toolCallTimeoutMs !== 3000) throw new Error(`mode ${mode} lost the global budget`);
    }
});
check('a mode-only budget still flows through the row', () => {
    const config = resolveMergedConfig(mergedRow({}, { toolCallTimeoutMs: 4500 }));
    if (effectiveMode(config.ptc, config.global).toolCallTimeoutMs !== 4500) throw new Error('row budget lost');
});
check('the row global section still refuses an out-of-range budget', () => {
    throws(() => resolveMergedConfig(mergedRow({ toolCallTimeoutMs: 600001 }, {})), /up to 600000/u);
});
check('the row global section still refuses an unknown key', () => {
    throws(() => resolveMergedConfig(mergedRow({ nonsense: 1 }, {})), /unknown global key/u);
});
console.log(`=== ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exitCode = 1;
