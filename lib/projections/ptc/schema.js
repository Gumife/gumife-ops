const string = { type: 'string' };
const integer = { type: 'integer' };
const object = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
// scannedFiles is a scan fact: a row page never scanned a directory, so it may be absent.
const coverage = (complete) => object({ scannedFiles: integer, matchedCount: integer,
    matchedFrom: { type: 'string', enum: ['matchedObserved', 'matched', 'done'] },
    isComplete: { type: 'boolean', const: complete },
    truncatedBy: { type: 'string', enum: ['scan-budget', 'output-budget', 'time-limit', 'row-limit'] },
    skipReasons: { type: 'object' },
}, ['matchedCount', 'isComplete']);
export const ERROR_SCHEMA = object({ code: string, message: string, nextAction: string,
    effectState: { type: 'string', enum: ['none', 'applied', 'partial', 'unknown'] },
    retry: { type: 'string', enum: ['never', 'after-input-change', 'after-state-change', 'bounded-transient'] },
    // Machine-readable failure facts (e.g. osError); the message itself stays as the worker wrote it.
    detail: { type: 'object' },
}, ['code', 'message', 'effectState', 'retry']);
export function outcomeSchema(data) {
    const failureData = { ...data, required: [], properties: { ...data.properties, error: { type: 'object' } } };
    return { oneOf: [
            object({ status: { type: 'string', const: 'completed' }, data, coverage: coverage(true) }, ['status', 'data']),
            // A partial result may recommend the next read; the branch is strict, so the key
            // must be declared here or the host rejects an outcome the worker produced.
            object({ status: { type: 'string', const: 'partial' }, data, coverage: coverage(false), continuation: string, nextAction: string }, ['status', 'data', 'coverage', 'continuation']),
            // A refusal can still carry the counts it already computed.
            object({ status: { type: 'string', enum: ['rejected', 'conflict', 'error', 'unknown'] }, error: ERROR_SCHEMA, data: failureData, coverage: coverage(false) }, ['status', 'error']),
        ] };
}
