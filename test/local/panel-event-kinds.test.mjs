// Upstream 0.5.7 projects seven host event types the local copy dropped on the floor, and records
// the pruner's surfaceOp so a replaced tool result frees its slot instead of being shown twice.

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const { projectEvent, } = await import('../../lib/panel/events.js');
const { foldEvent } = await import('../../lib/panel/types.js');
const { foldRecords } = await import('../../lib/panel/fold.js');

let failed = 0;
const check = (name, ok, note = '') => {
    if (ok) {
        console.log('  ok   ' + name);
        return;
    }
    failed += 1;
    console.log('  FAIL ' + name + (note === '' ? '' : ' — ' + note));
};

let seq = 0;
const event = (type, data, extra = {}) => ({ record: 'event', seq: ++seq, time: 5_000 + seq, type, ...data, ...extra });
const projected = (type, data, extra = {}) => projectEvent({ seq: ++seq, time: 5_000 + seq, type, data, ...extra });

console.log('a PTC sub-call reaches the document');
{
    const started = projected('tool/ptc-dispatch-start', {
        subCallId: 'sub-1', parentCallId: 'sub-0', rootCallId: 'root-1', name: 'ops_grep', arguments: { pattern: 'x' },
    });
    check('the sub-call id is the call id', started.callId === 'sub-1', String(started.callId));
    check('the parent and root call ids survive', started.parentCallId === 'sub-0' && started.rootCallId === 'root-1');
    check('the tool name survives', started.name === 'ops_grep', String(started.name));
    check('detached arguments are kept as JSON text', started.arguments?.text === '{"pattern":"x"}', String(started.arguments?.text));
    check('a started dispatch claims no result', !('payload' in started) && !('isError' in started));

    const settled = projected('tool/ptc-dispatch', {
        subCallId: 'sub-1', rootCallId: 'root-1', name: 'ops_grep', isError: true, error: { code: 'EXECUTION_RESTRICTED' }, content: 'denied',
    });
    check('a settled dispatch carries its failure', settled.isError === true && settled.errorCode === 'EXECUTION_RESTRICTED');
    check('and its content as payload text', settled.payload?.text === 'denied', String(settled.payload?.text));

    const unnamed = projected('tool/ptc-dispatch-start', { subCallId: 'sub-2' });
    check('an unnamed dispatch is named, not blank', unnamed.name === '(unnamed)', String(unnamed.name));
}

console.log('job lifecycle reaches the document');
{
    const registered = projected('job/registered', { jobId: 'job-1', kind: 'bash', label: 'git status', detail: 'cwd E:/x', toolCall: { callId: 'c9', rootCallId: 'c1' } });
    check('the job keeps its id and kind', registered.jobId === 'job-1' && registered.kind === 'bash');
    check('the owning tool call is resolved', registered.callId === 'c9' && registered.rootCallId === 'c1');
    check('the label and detail are joined', registered.payload?.text === 'git status — cwd E:/x', String(registered.payload?.text));

    const settled = projected('job/settled', { jobId: 'job-1', kind: 'bash', status: 'failed', toolCall: { callId: 'c9' } });
    check('a settled job keeps its status', settled.status === 'failed', String(settled.status));
    check('no label still yields an empty payload', settled.payload?.text === '', JSON.stringify(settled.payload?.text));
}

console.log('an inbox splice reaches the document');
{
    const spliced = projected('agent/inbox/spliced', {
        target: 'lead', start: 4, removedCount: 2,
        inserted: [{ content: [{ type: 'text', text: 'first' }] }, { content: [{ type: 'text', text: 'second' }] }, { content: [] }],
    });
    check('the target and start survive', spliced.target === 'lead' && spliced.start === 4);
    check('every inserted message is counted, even one with no text', spliced.insertedCount === 3, String(spliced.insertedCount));
    check('and their text is joined', spliced.payload?.text === 'first\nsecond', JSON.stringify(spliced.payload?.text));
    const bare = projected('agent/inbox/spliced', { target: 'lead' });
    check('a missing removedCount reads as zero', bare.removedCount === 0 && bare.insertedCount === 0);
}

console.log('a todo write reaches the document');
{
    const written = projected('todo/write', { todos: [{ status: 'completed', content: 'read the code' }, { content: 'ship it' }] });
    check('every item is one line', written.payload?.text === 'completed: read the code\nunknown: ship it', JSON.stringify(written.payload?.text));
}

console.log('a surface replacement is projected');
{
    const replacement = projected('tool/result', { message: { content: [{ type: 'text', text: 'short' }] } },
        { surfaceOp: { op: 'replace', startSeq: 2, endSeq: 2 }, sourceEventSeqs: [2] });
    check('the operation is normalised', replacement.surfaceOp?.op === 'replace' && replacement.surfaceOp.startSeq === 2 && replacement.surfaceOp.endSeq === 2);
    check('the named source event is kept', JSON.stringify(replacement.sourceEventSeqs) === '[2]', JSON.stringify(replacement.sourceEventSeqs));

    const noSources = projected('tool/result', { message: { content: [] } }, { surfaceOp: { op: 'replace', startSeq: 1, endSeq: 1 } });
    check('a missing source list stays missing', !('sourceEventSeqs' in noSources));

    const foreignOp = projected('tool/result', { message: { content: [] } }, { surfaceOp: { op: 'insert', startSeq: 1, endSeq: 1 } });
    check('another operation is not recorded', foreignOp.surfaceOp === undefined);
    const range = projected('tool/result', { message: { content: [] } }, { surfaceOp: { op: 'replace', startSeq: 1, endSeq: 2 } });
    check('a multi-node range is not a replacement', range.surfaceOp === undefined);
    const forward = projected('tool/result', { message: { content: [] } }, { surfaceOp: { op: 'replace', startSeq: 99, endSeq: 99 } });
    check('a node that is not earlier is not a replacement', forward.surfaceOp === undefined);
    const unlisted = projected('tool/result', { message: { content: [] } }, { surfaceOp: { op: 'replace', startSeq: 3, endSeq: 3 }, sourceEventSeqs: [4] });
    check('a source list that omits the target is refused', unlisted.surfaceOp === undefined);
}

console.log('the persisted shape is validated');
{
    const base = { type: 'tool/result', seq: 1, time: 1, surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 } };
    check('a well-formed replacement passes', foldEvent({ ...base }));
    check('a reversed range is malformed', !foldEvent({ ...base, surfaceOp: { op: 'replace', startSeq: 2, endSeq: 1 } }));
    check('a fractional position is malformed', !foldEvent({ ...base, surfaceOp: { op: 'replace', startSeq: 0.5, endSeq: 0.5 } }));
    check('another operation is malformed', !foldEvent({ ...base, surfaceOp: { op: 'insert', startSeq: 0, endSeq: 0 } }));
    check('a non-array source list is malformed', !foldEvent({ ...base, sourceEventSeqs: 0 }));
    check('a negative source seq is malformed', !foldEvent({ ...base, sourceEventSeqs: [-1] }));
    check('a well-formed source list passes', foldEvent({ ...base, sourceEventSeqs: [0] }));
    check('a non-string job id is malformed', !foldEvent({ type: 'job/settled', seq: 1, time: 1, jobId: 7 }));
    check('a string job id passes', foldEvent({ type: 'job/settled', seq: 1, time: 1, jobId: 'job-1', status: 'failed', kind: 'bash' }));
    check('a fractional start is malformed', !foldEvent({ type: 'agent/inbox/spliced', seq: 1, time: 1, start: 1.5 }));
    check('an integer start passes', foldEvent({ type: 'agent/inbox/spliced', seq: 1, time: 1, start: 1, insertedCount: 0 }));
}

console.log('the fold renders the new kinds');
{
    const records = [
        event('tool/call', { callId: 'c1', name: 'ops_bash', payload: {} }),
        event('tool/ptc-dispatch-start', { callId: 's1', rootCallId: 'r1', name: 'ops_grep', arguments: { text: '{"pattern":"x"}', chars: 15 }, payload: {} }),
        event('tool/ptc-dispatch', { callId: 's1', rootCallId: 'r1', name: 'ops_grep', isError: true, errorCode: 'EXECUTION_RESTRICTED', payload: { text: 'denied', chars: 6 }, arguments: { text: '' } }),
        event('job/registered', { jobId: 'j1', kind: 'bash', callId: 'c1', payload: { text: 'git status', chars: 10 } }),
        event('job/settled', { jobId: 'j1', kind: 'bash', status: 'failed', callId: 'c1', payload: { text: 'exit 1', chars: 6 } }),
        event('agent/inbox/spliced', { target: 'lead', start: 2, insertedCount: 1, removedCount: 1, payload: { text: 'hello', chars: 5 } }),
        event('todo/write', { payload: { text: 'completed: read the code', chars: 23 } }),
    ];
    const document = foldRecords(records);
    const kind = (name) => document.trace.filter((row) => row.kind === name);
    check('the dispatch start is one row', kind('ptc_dispatch_start').length === 1);
    check('it keeps the arguments text', kind('ptc_dispatch_start')[0].arguments === '{"pattern":"x"}', String(kind('ptc_dispatch_start')[0].arguments));
    check('a failed dispatch is an error row', kind('ptc_dispatch_error').length === 1 && kind('ptc_dispatch_error')[0].lane === 'error');
    check('the job keeps its id and kind', kind('job_registered')[0].jobId === 'j1' && kind('job_registered')[0].jobKind === 'bash');
    check('the job resolves its owning tool name', kind('job_registered')[0].name === 'ops_bash', String(kind('job_registered')[0].name));
    check('a failed job settles as an error row', kind('job_settled')[0].lane === 'error' && kind('job_settled')[0].status === 'failed');
    check('the splice shows its counts', kind('inbox_spliced')[0].inserted === 1 && kind('inbox_spliced')[0].removed === 1);
    check('the todo write shows its lines', kind('todo_write')[0].payload === 'completed: read the code');
    check('the event types are all counted', document.metrics.eventCount === 7 && document.events.types['job/settled'] === 1);
    check('with no replacement there is no prune bookkeeping', !('pruneReplacements' in document.limits)
        && document.verify.notes.every((note) => !note.includes('替换行')));
}

console.log('a replaced result frees its slot');
{
    const records = [
        { record: 'event', seq: 1_001, time: 9_001, type: 'tool/call', callId: 'c1', name: 'ops_bash', arguments: { text: '{}', chars: 2 } },
        { record: 'event', seq: 1_002, time: 9_002, type: 'tool/result', callId: 'c1', isError: true, errorCode: 'EXECUTOR_UNAVAILABLE',
            payload: { text: 'x'.repeat(50), chars: 50, truncated: true, droppedChars: 10 } },
        { record: 'event', seq: 1_003, time: 9_003, type: 'tool/result', callId: 'c1', isError: false, payload: { text: 'trimmed', chars: 7 },
            surfaceOp: { op: 'replace', startSeq: 1_002, endSeq: 1_002 }, sourceEventSeqs: [1_002] },
    ];
    const document = foldRecords(records);
    check('the original result left the conversation', document.conversation.filter((row) => row.role === 'tool').length === 1);
    check('the original result left the trace', document.trace.filter((row) => row.kind === 'tool_result').length === 1);
    check('the surviving row is the replacement', document.trace.find((row) => row.kind === 'tool_result').supersedes === 1_002);
    check('and says it was pruned', document.trace.find((row) => row.kind === 'tool_result').pruned === true);
    check('the failure counter no longer counts it', document.metrics.toolErrors === 0, String(document.metrics.toolErrors));
    check('the dropped characters were returned', document.limits.droppedChars === 0, String(document.limits.droppedChars));
    check('the count is reported', document.limits.pruneReplacements === 1, String(document.limits.pruneReplacements));
    check('and the document says so', document.verify.notes[0].includes('替换行'), document.verify.notes[0]);
}

process.exit(failed === 0 ? 0 : 1);
