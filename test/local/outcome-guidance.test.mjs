// Regression for the graded failure guidance in the PTC projection.
import assert from 'node:assert/strict';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';
import { ERROR_SCHEMA, outcomeSchema } from '../../lib/projections/ptc/schema.js';

let passed = 0;
let failed = 0;
function check(name, fn) {
    try {
        fn();
        passed += 1;
        console.log('PASS ' + name);
    }
    catch (error) {
        failed += 1;
        console.log('FAIL ' + name + ' :: ' + error.message);
    }
}
const generic = 'Correct the request or inspect the manifest.';
const invalid = (message) => ({ error: { code: 'INVALID_ARGUMENT', message, effectState: 'none', nextAction: generic } });


// A successful put stores the rows and returns a handle; the operation finished, and the envelope
// carries no rows on purpose. Reporting that as RESULT_PARTIAL told the model to refine a request
// that had already succeeded, while the pageable reference sat unused in the same payload.
const putReceipt = (status) => ({ status, complete: status === 'completed',
    id: 'ref://sess/result/11111111-1111-4111-8111-111111111111',
    reference: { refId: 'ref://sess/result/11111111-1111-4111-8111-111111111111', producerTool: 'result', totalItems: 2, totalBytes: 99, schemaVersion: '1' },
    total: 2, omitted: 2, nextAction: 'Page this reference; it grants no authority.' });
check('a completed put is a completed operation, not an incomplete observation', () => {
    const out = toOutcome('result', { action: 'put' }, putReceipt('completed'), undefined);
    assert.equal(out.status, 'completed');
    assert.equal(out.error, undefined);
});
check('a put from a worker that still says partial_completion is accepted too', () => {
    const out = toOutcome('result', { action: 'put' }, putReceipt('partial_completion'), undefined);
    assert.equal(out.status, 'completed');
    assert.equal(out.error, undefined);
});
check('paging stays governed by action, so a partial page is still partial', () => {
    const out = toOutcome('result', { action: 'page' }, putReceipt('partial_completion'), undefined);
    assert.notEqual(out.status, 'completed');
});
check('bad regex gets regex advice', () => {
    const out = toOutcome('grep', {}, invalid('grep: regex parse error: ( ^ error: unclosed group'));
    assert.equal(out.error.code, 'INVALID_ARGUMENT');
    assert.match(out.error.nextAction, /fix the regular expression/);
});
check('unknown field gets schema advice', () => {
    const out = toOutcome('glob', {}, invalid('glob: unknown field includeHidden, expected one of path, pattern'));
    assert.match(out.error.nextAction, /remove or rename it/);
});
check('directory read gets listing advice', () => {
    const out = toOutcome('inspect_local_file', {}, invalid('inspect_local_file: path is a directory; choose a file, or list directory entries with the shell'));
    assert.match(out.error.nextAction, /enumerate its entries with ops_glob/);
});
check('relative root gets absolute path advice', () => {
    const out = toOutcome('batch', {}, invalid('root must be an absolute path.'));
    assert.match(out.error.nextAction, /Pass an absolute path/);
});
check('an OS-level refusal says the permission selector will not help', () => {
    const out = toOutcome('write_file', {}, { error: { code: 'ACCESS_DENIED', message: 'write_file: 拒绝访问。 (os error 5)', effectState: 'none' } });
    assert.equal(out.error.code, 'ACCESS_DENIED');
    assert.match(out.error.nextAction, /executor process/);
    assert.match(out.error.nextAction, /does not lift that/);
    assert.doesNotMatch(out.error.nextAction, /change the DSH permission selector to danger-full-access/);
});
check('NOT_FOUND keeps the generic sentence and adds the listing step', () => {
    const out = toOutcome('glob', {}, { error: { code: 'NOT_FOUND', message: 'glob: path not found', effectState: 'none', nextAction: generic } });
    assert.match(out.error.nextAction, /^Correct the request/);
    assert.match(out.error.nextAction, /prior listing/);
});
check('NOT_FOUND without worker advice still gets one', () => {
    const out = toOutcome('glob', {}, { error: { code: 'NOT_FOUND', message: 'glob: path not found', effectState: 'none' } });
    assert.match(out.error.nextAction, /prior listing/);
});
check('IS_DIRECTORY write gets file-path advice', () => {
    const out = toOutcome('write_file', {}, { error: { code: 'IS_DIRECTORY', message: 'write_file: read open: Expected a regular file', effectState: 'none', nextAction: generic } });
    assert.match(out.error.nextAction, /Address a file path/);
});
check('batch failure names the retained detailsRef', () => {
    const out = toOutcome('batch', { action: 'plan' }, {
        error: { code: 'NOT_FOUND', message: 'batch: 系统找不到指定的文件。 (os error 2)', effectState: 'none', nextAction: generic },
        done: 0, failed: 1, detailsRef: 'j-abc123',
    });
    assert.equal(out.error.code, 'NOT_FOUND');
    assert.match(out.error.nextAction, /prior listing/);
    assert.match(out.error.nextAction, /j-abc123/);
    // a job id is not a pageable observation: ops_result rejects it, so never advertise paging
    assert.doesNotMatch(out.error.nextAction, /page them with ops_result/);
    assert.doesNotMatch(out.error.nextAction, /can be paged with ops_result/);
});
check('a genuine reference is advertised as pageable', () => {
    const out = toOutcome('glob', {}, {
        error: { code: 'RESULT_PARTIAL', message: 'too many rows', effectState: 'none' },
        detailsRef: 'ref://session-abc',
    });
    assert.match(out.error.nextAction, /ref:\/\/session-abc can be paged with ops_result/);
});
check('unsupported document names the right reader', () => {
    const out = toOutcome('read_docx', { path: 'x.pdf' }, { error: { code: 'UNSUPPORTED_DOCUMENT', message: 'Only PDF 1.0-1.7 with an exact header and classic xref table is supported', effectState: 'none' } });
    assert.match(out.error.nextAction, /ops_read_pdf/);
    assert.match(out.error.nextAction, /CSV\/TSV/);
});
check('document parse error asks for a format check', () => {
    const out = toOutcome('read_docx', { path: 'x.pdf' }, { error: { code: 'DOCUMENT_PARSE_ERROR', message: 'ZIP end record is missing or has trailing data', effectState: 'none' } });
    assert.match(out.error.nextAction, /not truncated/);
});
check('batch receipt without a structured error still names detailsRef', () => {
    const out = toOutcome('batch', { action: 'plan' }, { status: 'error', done: 0, failed: 1, detailsRef: 'j-abc123' });
    assert.equal(out.error.code, 'RESULT_UNKNOWN');
    assert.match(out.error.nextAction, /j-abc123/);
});
check('batch advice already naming detailsRef is not duplicated', () => {
    const out = toOutcome('batch', { action: 'plan' }, { status: 'error', done: 1, failed: 1, detailsRef: 'j-abc123', nextAction: 'page detailsRef j-abc123 for the failures' });
    assert.equal(out.error.nextAction, 'page detailsRef j-abc123 for the failures');
});
check('null receipt carries a next step', () => {
    const out = toOutcome('glob', {}, null);
    assert.equal(out.error.code, 'RESULT_UNKNOWN');
    assert.ok(out.error.nextAction && out.error.nextAction.length > 0);
});
check('unrecognized status carries a next step', () => {
    const out = toOutcome('glob', {}, { status: 'weird', items: [] });
    assert.equal(out.error.code, 'RESULT_UNKNOWN');
    assert.ok(out.error.nextAction);
});
check('omitted receipt carries a next step', () => {
    const out = toOutcome('glob', {}, {});
    assert.equal(out.error.code, 'RESULT_UNKNOWN');
    assert.match(out.error.nextAction, /do not repeat a possible write/);
});
check('unknown effects warn against retrying a write', () => {
    const out = toOutcome('glob', {}, { status: 'unknown', items: [] });
    assert.match(out.error.nextAction, /do not repeat a possible write/);
});
check('worker advice on an unknown code is preserved', () => {
    const out = toOutcome('glob', {}, { status: 'rejected', items: [], nextAction: 'retry with a narrower pattern' });
    assert.equal(out.error.nextAction, 'retry with a narrower pattern');
});
check('unknown code without advice still gets a default', () => {
    const out = toOutcome('glob', {}, { error: { code: 'SOMETHING_NEW', message: 'x', effectState: 'none' } });
    assert.ok(out.error.nextAction);
});
check('failed items get a per-receipt step', () => {
    const out = toOutcome('glob', {}, { status: 'completed', failed: 1, items: [{ ok: false }] });
    assert.equal(out.error.code, 'RESULT_PARTIAL');
    assert.match(out.error.nextAction, /re-send only those/);
});
check('incomplete without continuation gets a fresh-query step', () => {
    const out = toOutcome('grep', {}, { status: 'partial', complete: false, items: [] });
    assert.equal(out.error.code, 'RESULT_PARTIAL');
    assert.match(out.error.nextAction, /start a fresh bounded query/);
});
check('good worker guidance passes through untouched', () => {
    const advice = 'Discard the continuation and start a fresh bounded query; the cursor grants no authority.';
    const out = toOutcome('grep', {}, { error: { code: 'SEARCH_STALE', message: 'stale', effectState: 'none', nextAction: advice } });
    assert.equal(out.error.nextAction, advice);
});
check('revision conflict guidance passes through untouched', () => {
    const advice = 'Inspect the current revision before preparing a new request; do not blindly retry.';
    const out = toOutcome('write_file', {}, { error: { code: 'REVISION_CONFLICT', message: 'stale revision', effectState: 'none', nextAction: advice } });
    assert.equal(out.error.nextAction, advice);
});
check('complete observation stays completed', () => {
    const out = toOutcome('grep', {}, { complete: true, scanComplete: true, scannedFiles: 3, matchedObserved: 5, items: [] });
    assert.equal(out.status, 'completed');
    assert.equal(out.error, undefined);
    assert.equal(out.coverage.isComplete, true);
});

check('per-item failure gets the same next step as a top-level failure', () => {
    const out = toOutcome('read_files', {}, {
        status: 'partial', failed: 1, changed: 0, total: 1, items: [{
            path: 'nope.txt', status: 'error', complete: false, items: [],
            error: { code: 'NOT_FOUND', message: '系统找不到指定的文件。 (os error 2)', effectState: 'none', retryable: false, nextAction: generic },
        }],
    });
    assert.equal(out.status, 'error');
    assert.equal(out.error.message, 'Some items failed; inspect each retained receipt.');
    const item = out.data.items[0].error;
    assert.match(item.nextAction, /^Correct the request/);
    assert.match(item.nextAction, /Confirm the path from a prior listing/);
    assert.equal(item.detail.osError, 2);
    assert.equal(item.message, '系统找不到指定的文件。 (os error 2)');
});
check('an incomplete traversal without a cursor still reports its coverage', () => {
    const out = toOutcome('grep', {}, { complete: false, scanComplete: false, matchedObserved: 7, scannedFiles: 120, skipReasons: { 'invalid-encoding': 2 }, items: [] });
    assert.equal(out.error.code, 'RESULT_PARTIAL');
    assert.ok(out.coverage, 'coverage must survive the error branch');
    assert.equal(out.coverage.matchedCount, 7);
    assert.equal(out.coverage.matchedFrom, 'matchedObserved');
    assert.equal(out.coverage.scannedFiles, 120);
    assert.equal(out.coverage.isComplete, false);
    assert.equal(out.coverage.skipReasons['invalid-encoding'], 2);
});
check('a row page reports hits without claiming a directory scan', () => {
    const out = toOutcome('read_files', { files: [{ path: 'a.js', offset: 1, limit: 3 }] },
        { complete: false, matched: 1, nextIndex: 1, items: [{ path: 'a.js', status: 'completed', complete: false, nextOffset: 4, total: 118 }] });
    assert.equal(out.status, 'partial');
    assert.equal(out.coverage.matchedCount, 1);
    assert.equal(out.coverage.matchedFrom, 'matched');
    assert.ok(!('scannedFiles' in out.coverage), 'an unknown scan is omitted, never reported as zero');
});
check('OS error detail is machine readable while the message stays intact', () => {
    const raw = 'inspect_local_file: 系统找不到指定的文件。 (os error 2)';
    const out = toOutcome('inspect_local_file', {}, { error: { code: 'NOT_FOUND', message: raw, effectState: 'none' } });
    assert.equal(out.error.detail.osError, 2);
    assert.equal(out.error.message, raw);
});
// A projection the host cannot validate loses the whole receipt, so coverage and schema must agree.
check('projected coverage always matches the published outcome schema', () => {
    const branches = outcomeSchema({ type: 'object', properties: {}, required: [] }).oneOf;
    const cases = [
        toOutcome('glob', { pattern: ['*'] }, { scanComplete: true, pageComplete: true, scannedFiles: 5, matchedObserved: 3 }),
        toOutcome('grep', { path: '.', pattern: 'x' }, { complete: false, scannedFiles: 120, matchedObserved: 7, skipReasons: { 'invalid-encoding': 2 }, failed: 2 }),
        toOutcome('read_files', { files: [{ path: 'a' }] }, { complete: false, matched: 118, nextOffset: 40, items: [] }),
        toOutcome('inspect_local_file', { path: 'missing' }, { error: { code: 'NOT_FOUND', message: '系统找不到指定的文件。 (os error 2)' } }),
    ];
    for (const out of cases) {
        const branch = branches.find((b) => {
            const s = b.properties.status;
            return s && (s.const === out.status || (Array.isArray(s.enum) && s.enum.includes(out.status)));
        });
        assert.ok(branch, 'no schema branch accepts status ' + String(out.status));
        if (!out.coverage)
            continue;
        const shape = branch.properties.coverage;
        assert.ok(shape, 'status ' + String(out.status) + ' cannot carry coverage');
        const allowed = Object.keys(shape.properties);
        for (const key of Object.keys(out.coverage))
            assert.ok(allowed.includes(key), 'coverage key absent from schema: ' + key);
        for (const key of shape.required)
            assert.ok(key in out.coverage, 'coverage missing a required key: ' + key);
        if (shape.properties.isComplete.const !== undefined)
            assert.equal(out.coverage.isComplete, shape.properties.isComplete.const);
        const allowedError = Object.keys(ERROR_SCHEMA.properties);
        for (const key of Object.keys(out.error || {}))
            assert.ok(allowedError.includes(key), 'error key absent from ERROR_SCHEMA: ' + key);
    }
});

check('a batch partial advertises its job audit as a pageable target', () => {
    // `Store::validate_id` accepts a `j-` prefix around a full UUID and `results::run` pages a job
    // audit, so the advice must point at the rows rather than away from them. The id below carries
    // the full 38 characters: a shorter fixture is refused by that validator for its LENGTH, which
    // is what once made this read as "ops_result cannot page a job".
    const job = toOutcome('batch', { action: 'run' }, { status: 'partial', detailsRef: 'j-f0328189-b420-42d7-9c1e-5a6b7c8d9e0f', done: 1, total: 2 });
    assert.equal(job.error.code, 'RESULT_PARTIAL');
    assert.match(job.error.nextAction, /ops_result/, 'a job audit is pageable: ' + job.error.nextAction);
    assert.match(job.error.nextAction, /j-f0328189/);
    assert.equal(/cannot page/.test(job.error.nextAction), false, job.error.nextAction);
    const ref = toOutcome('batch', { action: 'run' }, { status: 'partial', detailsRef: 'ref://s/x/y', done: 1, total: 2 });
    assert.match(ref.error.nextAction, /ops_result/, 'a genuine reference is still advertised as pageable');
});
if (failed > 0) {
    console.log(failed + ' failed, ' + passed + ' passed');
    process.exit(1);
}
console.log(passed + ' passed');
