import { ConfigError } from '../config-error.js';
/**
 * Names the gate looks for in a session workspace, most specific first.
 *
 * Windows usually has no `verify.sh` and PowerShell cannot run a shell script,
 * so the default order follows the platform; naming both candidates in a profile
 * is fine, the first existing file wins.
 *
 * @param {string} platform - `process.platform` of the host.
 * @returns {string[]} candidate file names.
 */
export function defaultScripts(platform = process.platform) {
    return platform === 'win32' ? ['verify.ps1', 'verify.sh'] : ['verify.sh', 'verify.ps1'];
}
/** Accepted keys of the `delivery-gate` row section. */
const ACCEPTED_KEYS = ['enabled', 'scripts', 'shell', 'maxRounds', 'timeoutMs', 'minGapMs', 'tailChars'];
/** Upper bound for one acceptance run; a hung script must not hold a turn for hours. */
const MAX_TIMEOUT_MS = 60 * 60 * 1000;
/**
 * Read a bounded non-negative integer.
 *
 * @param {Record<string, unknown>} raw - the section body.
 * @param {string} key - the field to read.
 * @param {number} fallback - value used when the field is absent.
 * @param {number} max - inclusive upper bound.
 * @returns {number} the value.
 */
function boundedInt(raw, key, fallback, min, max) {
    const value = raw[key];
    if (value === undefined || value === null)
        return fallback;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new ConfigError(`${key} must be an integer between ${min} and ${max}, got ${JSON.stringify(value)}`);
    }
    return value;
}
/**
 * Validate the `delivery-gate` section.
 *
 * The section is opt-in (`enabled: false`) on purpose: a profile that installs
 * the bundle and never names a script must not gain a turn-stopping listener.
 *
 * @param {unknown} rawConfig - the section body, or undefined.
 * @returns {{ enabled: boolean, shell: string, scripts: string[], maxRounds: number, timeoutMs: number, minGapMs: number, tailChars: number }} the resolved section.
 */
export function resolveDeliveryGateConfig(rawConfig) {
    if (rawConfig === undefined || rawConfig === null)
        rawConfig = {};
    if (typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
        throw new ConfigError(`delivery-gate must be an object, got ${JSON.stringify(rawConfig)}`);
    }
    const raw = rawConfig;
    const unknown = Object.keys(raw).filter((key) => !ACCEPTED_KEYS.includes(key));
    if (unknown.length > 0) {
        throw new ConfigError(`unknown delivery-gate key(s) ${unknown.map((key) => JSON.stringify(key)).join(', ')}; `
            + `accepted keys are ${ACCEPTED_KEYS.map((key) => JSON.stringify(key)).join(', ')}`);
    }
    const enabled = raw.enabled ?? false;
    if (typeof enabled !== 'boolean') {
        throw new ConfigError(`delivery-gate.enabled must be boolean, got ${JSON.stringify(enabled)}`);
    }
    let scripts = raw.scripts;
    if (scripts === undefined || scripts === null) {
        scripts = defaultScripts();
    }
    else if (!Array.isArray(scripts) || scripts.length === 0 || scripts.some((name) => typeof name !== 'string' || name.trim() === '')) {
        throw new ConfigError(`delivery-gate.scripts must be a non-empty array of non-empty file names, got ${JSON.stringify(scripts)}`);
    }
    // An explicit shell is the only way to be right on a Windows host whose PATH
    // starts with the WSL launcher: that stub exits 1 without running anything.
    let shell = raw.shell;
    if (shell === undefined || shell === null)
        shell = '';
    else if (typeof shell !== 'string')
        throw new ConfigError(`delivery-gate.shell must be a string path, got ${JSON.stringify(shell)}`);
    shell = shell.trim();
    return {
        enabled,
        shell,
        scripts: scripts.map((name) => name.trim()),
        // 0 turns the re-steer off while keeping the diagnostic run.
        maxRounds: boundedInt(raw, 'maxRounds', 2, 0, 10),
        // A fresh profile may run a slow suite; the bound only exists so a hung
        // script cannot hold the turn forever.
        timeoutMs: boundedInt(raw, 'timeoutMs', 15 * 60 * 1000, 1, MAX_TIMEOUT_MS),
        // turn-stopping also fires between steps of one turn; this keeps one step
        // from running the suite twice.
        minGapMs: boundedInt(raw, 'minGapMs', 15 * 1000, 0, 60 * 60 * 1000),
        tailChars: boundedInt(raw, 'tailChars', 1200, 1, 20 * 1000),
    };
}
/**
 * Whether the gate stays silent for this row.
 *
 * `DSH_DELIVERY_GATE=0` turns it off and `=1` turns it on without editing the
 * row, matching the documented escape hatch of the preset this was ported from.
 *
 * @param {{ enabled: boolean }} config - the resolved section.
 * @param {Record<string, string|undefined>} env - environment to read.
 * @returns {boolean} true when the gate must not act.
 */
export function deliveryGateOff(config, env = process.env) {
    const flag = env.DSH_DELIVERY_GATE;
    if (flag === '0')
        return true;
    if (flag === '1')
        return false;
    return config.enabled !== true;
}
