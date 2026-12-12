import { bashFailure } from './failure.js';
import { BASH_OUTPUT_SCHEMA, renderBashResult, withBashStatus } from './tool.js';
const nullable = (type) => ({ oneOf: [{ type }, { type: 'null' }] });
const directoryProperties = { resolvedFrom: { type: 'string' }, cwdSource: { type: 'string' } };
export const HOST_BASH_OUTPUT_SCHEMA = {
    oneOf: [
        { type: 'object', additionalProperties: false, required: ['kind', 'jobId', 'label'], properties: {
                ...directoryProperties, kind: { type: 'string', const: 'background' }, jobId: { type: 'string' }, label: { type: 'string' },
            } },
        { type: 'object', additionalProperties: false, required: ['kind', 'jobId', 'label', 'timeoutMs', 'output'], properties: {
                ...directoryProperties, kind: { type: 'string', const: 'promoted' }, jobId: { type: 'string' }, label: { type: 'string' }, timeoutMs: { type: 'number' }, output: { type: 'string' },
            } },
        { ...BASH_OUTPUT_SCHEMA, required: [...(BASH_OUTPUT_SCHEMA.required ?? []), 'kind', 'exitCode', 'signal', 'aborted'], properties: {
                ...BASH_OUTPUT_SCHEMA.properties, ...directoryProperties,
                failure: { type: 'object', additionalProperties: false, required: ['code', 'message', 'effectState', 'retry'], properties: {
                        code: { type: 'string' }, message: { type: 'string' }, effectState: { type: 'string', enum: ['none', 'unknown'] },
                        retry: { type: 'string', enum: ['never', 'after-input-change'] }, nextAction: { type: 'string' },
                    } },
                kind: { type: 'string', const: 'foreground' }, exitCode: nullable('integer'), signal: nullable('string'),
                aborted: { type: 'boolean' }, stopped: { type: 'string' },
            } },
    ],
};
/** Every key a foreground value may carry. The host schema is closed: one extra key voids the
 * whole tool result, which is how a fallback note once made every shell call fail. */
const FOREGROUND_VALUE_KEYS = new Set(Object.keys(HOST_BASH_OUTPUT_SCHEMA.oneOf[2].properties));
/**
 * Keys on a foreground value that the host schema does not allow.
 * @param {object} value - foreground value, before it is handed to the host.
 * @returns {string[]} keys that must be removed or renamed.
 */
export function foreignValueKeys(value) {
    return Object.keys(value ?? {}).filter((key) => !FOREGROUND_VALUE_KEYS.has(key));
}
export function hostForeground(value, effects = 'unknown') {
    const settled = withBashStatus(value);
    return { ...settled, ...(settled.status === 'failed' ? { failure: bashFailure(value, effects) } : {}), kind: 'foreground', exitCode: value.exitCode ?? null,
        signal: value.signal ?? null, aborted: value.cancelled === true };
}
export function hostFailure(message, timeoutMs = 120_000, effects = 'none', cancelled = false) {
    return hostForeground({ error: message, timedOut: false, timeoutMs, ...(cancelled ? { cancelled: true } : {}),
        stdout: { text: '', truncated: false }, stderr: { text: '', truncated: false } }, effects);
}
export function renderHostBash(value) {
    const directory = value.resolvedFrom === undefined ? '' : `[cwd: resolvedFrom=${JSON.stringify(value.resolvedFrom)}; cwdSource=${JSON.stringify(value.cwdSource)}]\n`;
    if (value.kind === 'background')
        return directory + `started background job ${value.jobId} (${JSON.stringify(value.label)})`;
    if (value.kind === 'promoted')
        return directory + `${value.output || '(no output)'}\n[still running after ${value.timeoutMs}ms; moved to background job ${value.jobId} (${JSON.stringify(value.label)})]\nCollect output with job_output, or stop the command with job_kill. job_kill terminates the whole process tree, including daemons this command started and left attached to it (an adb server, a dev-server watcher); stop such daemons on their own channel first, or start them detached, so a job kill cannot reach them. Daemon-like or long-lived work belongs in run_in_background from the start.`;
    const { exitCode, signal, ...rest } = value;
    const body = renderBashResult(rest);
    const markers = [];
    if (value.failure)
        markers.push(`[${value.failure.code}; effects: ${value.failure.effectState}; retry: ${value.failure.retry}] ${value.failure.nextAction ?? ''}`);
    if (value.sandbox?.denied)
        markers.push(`[sandbox: file access denied under ${value.sandbox.mode} mode]`);
    if (value.stopped)
        markers.push(`[stopped: ${value.stopped}]`);
    if (signal !== null)
        markers.push(`[killed by signal: ${signal}]`);
    if (exitCode !== null)
        markers.push(`[exit code: ${exitCode}]`);
    return directory + [body, ...markers].join('\n');
}
