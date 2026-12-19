/**
 * Validation for the `disk` section of the plugin row.
 *
 * It lives in the kernel because `config` calls it and a kernel module may not import a feature;
 * the ownership registry keeps the data, this keeps the schema.
 */
import { ConfigError } from './config-error.js';
/** Shipped defaults; keep `cordis.patch.yml` equal to these values. */
export const DEFAULT_DISK_CONFIG = Object.freeze({
    status: Object.freeze({ includeRepository: false, maxEntries: 5000 }),
    retention: Object.freeze({ enabled: false, maxAgeDays: 0, maxBytes: 0 }),
});
const STATUS_KEYS = ['includeRepository', 'maxEntries'];
const RETENTION_KEYS = ['enabled', 'maxAgeDays', 'maxBytes'];
function rejectKeys(raw, known, prefix) {
    const unknown = Object.keys(raw).filter((key) => !known.includes(key));
    if (unknown.length > 0) {
        throw new ConfigError(`unknown key(s) ${unknown.map((key) => JSON.stringify(`${prefix}${key}`)).join(', ')}; accepted keys are ${known.map((key) => JSON.stringify(`${prefix}${key}`)).join(', ')}`);
    }
}
function section(raw, key) {
    if (raw === undefined || raw === null)
        return {};
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ConfigError(`disk.${key} must be an object, got ${JSON.stringify(raw)}`);
    }
    return raw;
}
function integer(raw, key, fallback, min, max, prefix) {
    const value = raw[key];
    if (value === undefined || value === null)
        return fallback;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
        throw new ConfigError(`${prefix}${key} must be an integer from ${min} to ${max}, got ${JSON.stringify(value)}`);
    }
    return value;
}
function boolean(raw, key, fallback, prefix) {
    const value = raw[key];
    if (value === undefined || value === null)
        return fallback;
    if (typeof value !== 'boolean')
        throw new ConfigError(`${prefix}${key} must be a boolean, got ${JSON.stringify(value)}`);
    return value;
}
/**
 * Validate the `disk` section, applying every default.
 * @param raw - the raw `disk` value, or undefined for the defaults.
 * @returns the resolved disk configuration.
 * @throws {ConfigError} naming the offending key.
 */
export function resolveDiskConfig(raw) {
    if (raw === undefined || raw === null)
        return DEFAULT_DISK_CONFIG;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ConfigError(`disk must be an object, got ${JSON.stringify(raw)}`);
    }
    const input = raw;
    // The merged row carries a section-level `enabled`; it is accepted and reserved.
    rejectKeys(input, ['enabled', 'status', 'retention'], 'disk.');
    boolean(input, 'enabled', true, 'disk.');
    const status = section(input.status, 'status');
    rejectKeys(status, STATUS_KEYS, 'disk.status.');
    const retention = section(input.retention, 'retention');
    rejectKeys(retention, RETENTION_KEYS, 'disk.retention.');
    return {
        status: {
            includeRepository: boolean(status, 'includeRepository', false, 'disk.status.'),
            maxEntries: integer(status, 'maxEntries', 5000, 1, 100_000, 'disk.status.'),
        },
        retention: {
            enabled: boolean(retention, 'enabled', false, 'disk.retention.'),
            maxAgeDays: integer(retention, 'maxAgeDays', 0, 0, 3650, 'disk.retention.'),
            maxBytes: integer(retention, 'maxBytes', 0, 0, Number.MAX_SAFE_INTEGER, 'disk.retention.'),
        },
    };
}
