/**
 * Plugin configuration: one plain object read from the `dsh-ops` row in
 * `cordis.yml`, validated here.
 *
 * Validation uses plain data and Standard Schema without host value imports. This host half must
 * resolve with no `@deepseek-ai/*` value import of its own (the profile loader
 * supplies those names, and every extra one is another way for the plugin to
 * fail to load). Validation is therefore explicit and fails loud, naming the
 * offending key, which is what the loader's own schema would have done.
 *
 * @module dsh-ops/config
 */
/**
 * Keys only the removed FastCtx surface read. Existing rows still carry them
 * (the bundle patch wrote `enableShellTools` and `toolCallTimeoutMs` into every
 * file row), so they stay accepted and type-checked, and config update 2 removes
 * them from saved rows (`lib/config-updates.js`). `toolCallTimeoutMs` is not in
 * this list: the worker budget honours it again (see `lib/execution/protocol.js`),
 * so it is validated and returned like any other key.
 */
export const LEGACY_FASTCTX_KEYS = Object.freeze(['serverName', 'enableShellTools']);
const CORE_CONFIG_KEYS = Object.freeze([
    ...LEGACY_FASTCTX_KEYS, 'binaryPath', 'required', 'shellPolicy', 'residentWorker', 'persistentShell', 'deniedHostTools', 'promptPolicy',
    'extraGuidance', 'bashPath', 'publishBashTool', 'allowSystemShellFallback', 'denyCredentialReads', 'configUpdateVersion', 'indexCache',
    // The worker budget the operator may widen; see MAX_TOOL_CALL_TIMEOUT_MS above.
    'toolCallTimeoutMs',
    'downloadGuard', 'spillRetentionDays', 'spillTotalBudgetMiB', 'spillSweepEnabled', 'resultCache', 'disk',
]);
/** Upper bound accepted for `toolCallTimeoutMs`; the worker envelope clamps to the same value. */
const MAX_TOOL_CALL_TIMEOUT_MS = MAX_WORKER_TIMEOUT_MS;
/** How the plugin treats the host's own shell tools. */
const SHELL_POLICIES = ['advise', 'deny-host-shell'];
/** Resident worker selection: `auto` probes the binary once, `off` keeps one process per call. */
const RESIDENT_WORKER_MODES = ['auto', 'off'];
/** Host tool names the `deny-host-shell` policy refuses by default. */
const DEFAULT_DENIED_HOST_TOOLS = ['pwsh', 'bash', 'pwsh_persistent'];
import { ConfigError } from './config-error.js';
import { MAX_WORKER_TIMEOUT_MS } from './execution/protocol.js';
import { resolveDiskConfig } from './disk-config.js';
/**
 * Spill-retention defaults live here, in the kernel, because `config` validates them and
 * `shells/spill-retention` only consumes them: a feature module importing the kernel is the
 * allowed direction, the reverse is not (see test/local/dependency-direction.test.mjs).
 */
/** Default retention window; aligned with the upstream spill-local `cleanupPeriodDays`. */
export const DEFAULT_SPILL_RETENTION_DAYS = 30;
/** Default total byte budget for retained spill files, in MiB. */
export const DEFAULT_SPILL_TOTAL_BUDGET_MIB = 256;
/** Automatic bounded passes are on by default. */
export const DEFAULT_SPILL_SWEEP_ENABLED = true;
export { ConfigError } from './config-error.js';
/**
 * Reject a key the plugin does not implement instead of silently ignoring it.
 * @param {Record<string, unknown>} raw - the whole row config.
 * @param {string[]} known - accepted keys.
 * @returns {void}
 */
function rejectUnknownKeys(raw, known) {
    const unknown = Object.keys(raw).filter((key) => !known.includes(key));
    if (unknown.length > 0) {
        throw new ConfigError(`unknown key(s) ${unknown.map((key) => JSON.stringify(key)).join(', ')}; `
            + `accepted keys are ${known.map((key) => JSON.stringify(key)).join(', ')}`);
    }
}
/**
 * Read an optional string.
 * @param {Record<string, unknown>} raw - the whole row config.
 * @param {string} key - the key to read.
 * @returns {string|undefined} the value, or undefined when absent.
 */
/**
 * Describe a rejected value without echoing it.
 *
 * A configuration error reaches the model-visible step tail through
 * `settings/config-guard.js`, so quoting the offending value copies whatever sits in
 * that key — a token pasted into `serverName`, or a number field filled with a secret —
 * into the conversation transcript. Type and size are enough for an operator to
 * recognise what they filled in; the content adds nothing they cannot read in their
 * own config file.
 * @param value - the rejected value.
 * @returns a description that carries no user data.
 */
function describe(value) {
    if (value === null)
        return 'null';
    if (Array.isArray(value))
        return `an array of ${value.length} item${value.length === 1 ? '' : 's'}`;
    const type = typeof value;
    if (type === 'string')
        return `a string of ${value.length} character${value.length === 1 ? '' : 's'}`;
    if (type === 'object') {
        const keys = Object.keys(value).length;
        return `an object with ${keys} key${keys === 1 ? '' : 's'}`;
    }
    return `a ${type}`;
}
function optionalString(raw, key) {
    const value = raw[key];
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'string' || value.trim() === '') {
        throw new ConfigError(`${key} must be a non-empty string, got ${describe(value)}`);
    }
    return value;
}
/**
 * Read an optional boolean.
 * @param {Record<string, unknown>} raw - the whole row config.
 * @param {string} key - the key to read.
 * @param {boolean} fallback - the value when the key is absent.
 * @returns {boolean} the value.
 */
function optionalBoolean(raw, key, fallback) {
    const value = raw[key];
    if (value === undefined || value === null)
        return fallback;
    if (typeof value !== 'boolean') {
        throw new ConfigError(`${key} must be a boolean, got ${describe(value)}`);
    }
    return value;
}
/**
 * Read an optional bounded integer.
 * @param raw - the whole row config.
 * @param key - the key to read.
 * @param fallback - the value when the key is absent.
 * @param min - the smallest accepted value.
 * @param max - the largest accepted value.
 * @returns the value.
 */
function optionalInteger(raw, key, fallback, min, max) {
    const value = raw[key];
    if (value === undefined || value === null)
        return fallback;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new ConfigError(`${key} must be an integer from ${min} to ${max}, got ${describe(value)}`);
    }
    return value;
}
/**
 * Read an optional list of non-empty strings.
 * @param {Record<string, unknown>} raw - the whole row config.
 * @param {string} key - the key to read.
 * @param {string[]} fallback - the value when the key is absent.
 * @returns {string[]} the value.
 */
function optionalStringList(raw, key, fallback) {
    const value = raw[key];
    if (value === undefined || value === null)
        return fallback;
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || entry.trim() === '')) {
        throw new ConfigError(`${key} must be an array of non-empty strings, got ${describe(value)}`);
    }
    return [...value];
}
/**
 * Validate the `downloadGuard` block.
 *
 * A malformed block fails loud and names the offending key, matching the rest
 * of this file. An absent block is the normal state and resolves to "no
 * forwarder configured", which leaves every download command alone.
 *
 * @param rawConfig - the raw `downloadGuard` value, or undefined.
 * @returns the resolved configuration.
 */
function resolveDownloadGuard(rawConfig) {
    if (rawConfig === undefined || rawConfig === null)
        return { template: '' };
    if (typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        throw new ConfigError(`downloadGuard must be an object, got ${describe(rawConfig)}`);
    }
    const raw = rawConfig;
    rejectUnknownKeys(raw, ['template', 'shell']);
    // An empty string is how the shipped patch row spells "not set", so it must
    // resolve to the same inert state as an absent key rather than failing the
    // load of an install that never configured anything.
    const value = raw.template;
    if (value !== undefined && value !== null && typeof value !== 'string') {
        throw new ConfigError(`downloadGuard.template must be a string, got ${describe(value)}`);
    }
    const template = typeof value === 'string' ? value.trim() : '';
    if (template.trim() !== '' && !template.includes('{url}')) {
        throw new ConfigError(`downloadGuard.template must contain {url} so the suggested command can identify what to fetch, `
            + `got ${describe(template)}`);
    }
    for (const token of template.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []) {
        if (/\{(?:url|file)\}/.test(token) && token !== '{url}' && token !== '{file}') {
            throw new ConfigError('downloadGuard.template placeholders must be standalone unquoted arguments; the guard quotes literal values');
        }
    }
    let quote = '';
    for (let index = 0; index < template.length; index++) {
        const char = template[index];
        if (char === '\\' && quote !== "'") {
            index++;
            continue;
        }
        if (char === quote)
            quote = '';
        else if (!quote && (char === '"' || char === "'"))
            quote = char;
        if (quote && /^\{(?:url|file)\}/.test(template.slice(index)))
            throw new ConfigError('downloadGuard.template placeholders must be unquoted');
    }
    if (quote)
        throw new ConfigError('downloadGuard.template must use balanced quotes');
    const shell = raw.shell;
    if (shell !== undefined && shell !== 'bash' && shell !== 'pwsh')
        throw new ConfigError('downloadGuard.shell must be bash or pwsh');
    return { template, ...(shell === undefined ? {} : { shell }) };
}
/** Shipped retention defaults; `cordis.patch.yml` repeats them and must stay equal. */
export const DEFAULT_RESULT_CACHE = Object.freeze({
    maxRoots: 0,
    maxTotalBytes: 0,
    maxAgeMs: 3_600_000,
    sweepEnabled: true,
});
/**
 * Validate one plugin row's config.
 * @param {unknown} rawConfig - the `config` value from the loader row.
 * @returns {ResolvedConfig} the resolved configuration.
 */
export function resolveConfig(rawConfig) {
    if (rawConfig === undefined || rawConfig === null)
        rawConfig = {};
    if (typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        throw new ConfigError(`config must be an object, got ${describe(rawConfig)}`);
    }
    const raw = rawConfig;
    rejectUnknownKeys(raw, CORE_CONFIG_KEYS);
    const configUpdateVersion = raw.configUpdateVersion ?? 0;
    if (typeof configUpdateVersion !== 'number' || !Number.isSafeInteger(configUpdateVersion) || configUpdateVersion < 0) {
        throw new ConfigError('configUpdateVersion must be a non-negative safe integer');
    }
    // Legacy FastCtx keys: validated so a malformed row still fails loud, then dropped.
    const serverName = optionalString(raw, 'serverName');
    if (serverName !== undefined && !/^[A-Za-z0-9_-]{1,32}$/.test(serverName)) {
        throw new ConfigError(`serverName must match [A-Za-z0-9_-]{1,32}, got ${describe(serverName)}`);
    }
    optionalBoolean(raw, 'enableShellTools', true);
    const timeout = raw.toolCallTimeoutMs;
    if (timeout !== undefined && timeout !== null
        && (!Number.isFinite(timeout) || Number(timeout) <= 0 || Number(timeout) > MAX_TOOL_CALL_TIMEOUT_MS)) {
        throw new ConfigError(`toolCallTimeoutMs must be a positive finite number of milliseconds up to ${MAX_TOOL_CALL_TIMEOUT_MS}, got ${describe(timeout)}`);
    }
    const toolCallTimeoutMs = timeout === undefined || timeout === null ? undefined : Number(timeout);
    const residentWorker = optionalString(raw, 'residentWorker') ?? 'auto';
    if (!RESIDENT_WORKER_MODES.includes(residentWorker)) {
        throw new ConfigError(`residentWorker must be one of ${RESIDENT_WORKER_MODES.map((value) => JSON.stringify(value)).join(', ')}, `
            + `got ${describe(residentWorker)}`);
    }
    // Off by default: a parent shell kept alive between calls is a behaviour change the
    // operator opts into, never something a mount turns on for them.
    const persistentShell = optionalBoolean(raw, 'persistentShell', false);
    const shellPolicy = optionalString(raw, 'shellPolicy') ?? 'advise';
    if (!SHELL_POLICIES.includes(shellPolicy)) {
        throw new ConfigError(`shellPolicy must be one of ${SHELL_POLICIES.map((value) => JSON.stringify(value)).join(', ')}, `
            + `got ${describe(shellPolicy)}`);
    }
    return {
        configUpdateVersion,
        persistentShell,
        // The worker budget, not a display timer: it reaches the envelope and the per-call deadline.
        toolCallTimeoutMs,
        binaryPath: optionalString(raw, 'binaryPath'),
        required: optionalBoolean(raw, 'required', false),
        shellPolicy: shellPolicy,
        deniedHostTools: optionalStringList(raw, 'deniedHostTools', DEFAULT_DENIED_HOST_TOOLS),
        promptPolicy: optionalBoolean(raw, 'promptPolicy', true),
        extraGuidance: optionalString(raw, 'extraGuidance') ?? '',
        bashPath: optionalString(raw, 'bashPath'),
        publishBashTool: optionalBoolean(raw, 'publishBashTool', true),
        // There is deliberately no `pwshPath`: the host owns its PowerShell
        // selection. `allowSystemShellFallback` is accepted only so rows written
        // before config update 1 keep loading: Windows never falls back to an
        // ambient bash and a POSIX host always runs its own, so no resolution
        // reads this value (see `lib/shells/resolve.js`).
        allowSystemShellFallback: optionalBoolean(raw, 'allowSystemShellFallback', false),
        // The file tools refuse credential locations by default. An operator who
        // needs one of them can turn the fence off for this row; the environment
        // variable only ever widens the list, so a model cannot open it.
        denyCredentialReads: optionalBoolean(raw, 'denyCredentialReads', true),
        // Index caching is off by default: an unconfigured install prepares no
        // directory and every search keeps the live traversal.
        indexCache: optionalBoolean(raw, 'indexCache', false),
        // One native process per worker binary is reused across calls when the binary
        // can serve frames; `off` restores a process per call for operators who want it.
        residentWorker,
        downloadGuard: resolveDownloadGuard(raw.downloadGuard),
        // Host subprocess spill files have no TTL upstream; these three keys bound
        // the plugin's own ledger-driven retention (see shells/spill-retention.ts).
        spillRetentionDays: optionalInteger(raw, 'spillRetentionDays', DEFAULT_SPILL_RETENTION_DAYS, 0, 3650),
        spillTotalBudgetMiB: optionalInteger(raw, 'spillTotalBudgetMiB', DEFAULT_SPILL_TOTAL_BUDGET_MIB, 0, 1_048_576),
        spillSweepEnabled: optionalBoolean(raw, 'spillSweepEnabled', DEFAULT_SPILL_SWEEP_ENABLED),
        resultCache: resolveResultCacheConfig(raw.resultCache),
        disk: resolveDiskConfig(raw.disk),
    };
}
/**
 * Validate the `resultCache` block.
 *
 * Absent is the normal state and resolves to the shipped defaults. A malformed block fails loud
 * and names the offending key, matching the rest of this file, because a budget typo that silently
 * became "unlimited" is the failure mode this feature exists to remove.
 * @param rawConfig - the raw `resultCache` value, or undefined.
 * @returns the resolved retention policy.
 */
export function resolveResultCacheConfig(rawConfig) {
    if (rawConfig === undefined || rawConfig === null)
        return { ...DEFAULT_RESULT_CACHE };
    if (typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        throw new ConfigError(`resultCache must be an object, got ${describe(rawConfig)}`);
    }
    const raw = rawConfig;
    rejectUnknownKeys(raw, ['maxRoots', 'maxTotalBytes', 'maxAgeMs', 'sweepEnabled']);
    const count = (key) => {
        const value = raw[key];
        if (value === undefined || value === null)
            return DEFAULT_RESULT_CACHE[key];
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
            throw new ConfigError(`resultCache.${key} must be a non-negative safe integer, got ${describe(value)}`);
        }
        return value;
    };
    return {
        maxRoots: count('maxRoots'),
        maxTotalBytes: count('maxTotalBytes'),
        maxAgeMs: count('maxAgeMs'),
        sweepEnabled: optionalBoolean(raw, 'sweepEnabled', DEFAULT_RESULT_CACHE.sweepEnabled),
    };
}
export { resolveHidingConfig } from './official-tool-config.js';
/** Independent PTC row configuration uses the same central validation entry point. */
// `resolvePtcConfig` and `resolveDiscoveryConfig` used to be re-exported here. They are feature
// modules' own resolvers, so importing them through the kernel made the kernel depend on features;
// consumers now import them from `ptc/config.js` and `discovery/config.js` directly.
