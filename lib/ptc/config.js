import path from 'node:path';
import { ConfigError } from '../config-error.js';
import { FILE_TOOLS, PTC_TOOLS, PTC_RESIDENT_TOOLS } from '../capabilities/registry.js';
export { PTC_RESIDENT_TOOLS } from '../capabilities/registry.js';
import { migrateRawNames } from '../compat/alias.js';
import { MAX_WORKER_TIMEOUT_MS } from '../execution/protocol.js';
export const PTC_LOADABLE_TOOLS = [...FILE_TOOLS, ...PTC_TOOLS].filter(tool => !PTC_RESIDENT_TOOLS.includes(tool));
export function parsePtcConfig(raw = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new ConfigError('PTC config must be an object');
    const input = raw;
    for (const key of Object.keys(input))
        if (!['binaryPath', 'required', 'allowedTools', 'alwaysLoaded', 'disclosurePolicy', 'toolIndexFile', 'maxLoadedChars', 'toolCallTimeoutMs'].includes(key))
            throw new ConfigError('Unknown PTC config key: ' + key);
    if (input.binaryPath !== undefined && typeof input.binaryPath !== 'string')
        throw new ConfigError('binaryPath must be a string');
    if (input.required !== undefined && typeof input.required !== 'boolean')
        throw new ConfigError('required must be boolean');
    // 'on-demand' is the legacy default; 'full' is an explicit opt-in only. No upgrade,
    // save or switch may pick the full tier for the user (#986/#979).
    const disclosure = input.disclosurePolicy;
    if (disclosure !== undefined && disclosure !== 'on-demand' && disclosure !== 'full')
        throw new ConfigError('disclosurePolicy must be "on-demand" or "full"; got ' + String(JSON.stringify(disclosure)));
    // Character budget for schemas this session loads on demand. Zero turns it off.
    const maxLoadedChars = input.maxLoadedChars;
    if (maxLoadedChars !== undefined && maxLoadedChars !== null
        && (typeof maxLoadedChars !== 'number' || !Number.isInteger(maxLoadedChars) || maxLoadedChars < 0 || maxLoadedChars > 1000000))
        throw new ConfigError('maxLoadedChars must be a whole number of characters from 0 to 1000000 (0 turns the budget off)');
    const toolCallTimeoutMs = input.toolCallTimeoutMs;
    if (toolCallTimeoutMs !== undefined && (typeof toolCallTimeoutMs !== 'number' || !Number.isFinite(toolCallTimeoutMs)
        || toolCallTimeoutMs <= 0 || toolCallTimeoutMs > MAX_WORKER_TIMEOUT_MS))
        throw new ConfigError('toolCallTimeoutMs must be a positive finite number of milliseconds up to ' + MAX_WORKER_TIMEOUT_MS);
    // The user catalog is disk input read relative to the DSH home; an absolute path or
    // a parent hop would let a row point anywhere the process can read.
    const indexFile = input.toolIndexFile;
    if (indexFile !== undefined && (typeof indexFile !== 'string' || indexFile.trim() !== indexFile || !indexFile))
        throw new ConfigError('toolIndexFile must be a non-empty relative path under the DSH home');
    if (typeof indexFile === 'string' && (path.isAbsolute(indexFile) || path.win32.isAbsolute(indexFile)
        || /^[A-Za-z]:/u.test(indexFile) || indexFile.split(/[\\/]/u).includes('..')))
        throw new ConfigError('toolIndexFile must stay under the DSH home');
    const names = (key, fallback) => {
        const value = input[key] ?? fallback;
        if (!Array.isArray(value))
            throw new ConfigError(key + ' must be an array of raw API names');
        const migrated = migrateRawNames(value);
        for (const name of migrated)
            if (typeof name !== 'string' || !PTC_LOADABLE_TOOLS.includes(name))
                throw new ConfigError(key + ' contains unsupported API: ' + String(name));
        return [...new Set(migrated)];
    };
    return { binaryPath: input.binaryPath, required: input.required ?? false,
        allowedTools: names('allowedTools', PTC_LOADABLE_TOOLS), alwaysLoaded: names('alwaysLoaded', []),
        disclosurePolicy: disclosure === 'full' ? 'full' : 'on-demand',
        toolIndexFile: typeof indexFile === 'string' ? indexFile : undefined,
        maxLoadedChars: typeof maxLoadedChars === 'number' && maxLoadedChars > 0 ? maxLoadedChars : undefined,
        toolCallTimeoutMs: toolCallTimeoutMs === undefined ? undefined : Number(toolCallTimeoutMs) };
}
