// Regression locks for the upstream issues this fork carries itself:
// #909 job/tool-call correlation, #1045 offset-0 replay and declaration line numbers, #871 directory advice.
import assert from 'node:assert/strict';
import { continuationFor, decodeContinuation } from '../../lib/projections/ptc/continuation.js';
import { toOutcome } from '../../lib/projections/ptc/outcome.js';
import { startBashJob } from '../../lib/shells/jobs.js';
import { inspectPresentation } from '../../lib/publication/presentation.js';

// #1045 (1): the worker folds offset 0 onto the first line yet reports offset + limit as the cursor.
const token = continuationFor('inspect_local_file', { path: 'notes.txt', offset: 0, limit: 100 }, { nextOffset: 100 });
assert.ok(token, 'an offset-0 page must still offer a continuation');
assert.equal(decodeContinuation(token).args.offset, 101, 'resuming at the reported cursor would replay the first page');
const normal = continuationFor('inspect_local_file', { path: 'notes.txt', offset: 1, limit: 100 }, { nextOffset: 101 });
assert.equal(decodeContinuation(normal).args.offset, 101, 'a non-zero cursor is passed through untouched');
const shortPage = continuationFor('inspect_local_file', { path: 'notes.txt', offset: 0, limit: 3 }, { nextOffset: 3 });
assert.equal(decodeContinuation(shortPage).args.offset, 4);

// #1045 (2): definitions rows ignore lineNumbers; the projection honors it the way content rows already do.
const grep = (args) => toOutcome('grep', args, { status: 'completed', complete: true,
    items: [{ path: 'a.js', line: 45, text: 'function f()', kind: 'function' }] });
assert.equal(grep({ outputMode: 'definitions', lineNumbers: false }).data.items[0].line, 0, 'line numbers are suppressed on request');
assert.equal(grep({ outputMode: 'definitions' }).data.items[0].line, 45, 'the default keeps the declaration line');
assert.equal(grep({ outputMode: 'definitions', lineNumbers: true }).data.items[0].line, 45);
assert.equal(grep({ outputMode: 'content', lineNumbers: false }).data.items[0].line, 45, 'only definitions rows are rewritten');

// #909: a bash job carries its tool-call identity, and never invents one.
const captured = [];
startBashJob({ start: (descriptor) => { captured.push(descriptor); return 'j-1'; } },
    { command: 'echo hi' }, { agent: { id: 'agent-1' }, callId: 'call-1', rootCallId: 'root-1' },
    async () => { throw new Error('never started'); });
assert.deepEqual(captured[0].toolCall, { callId: 'call-1', rootCallId: 'root-1' });
assert.equal(captured[0].owner, 'agent-1', 'the owner still rides along');
const solo = [];
startBashJob({ start: (d) => { solo.push(d); return 'j-2'; } }, { command: 'echo hi' }, { callId: 'call-9' },
    async () => { throw new Error('never started'); });
assert.deepEqual(solo[0].toolCall, { callId: 'call-9' }, 'a root call id appears only when the host sent one');
const bare = [];
startBashJob({ start: (d) => { bare.push(d); return 'j-3'; } }, { command: 'echo hi' }, {},
    async () => { throw new Error('never started'); });
assert.equal('toolCall' in bare[0], false, 'no call id means no fabricated correlation');

// #871 (3): a directory rejection points at the tool that can list it.
const dir = toOutcome('inspect_local_file', {}, { status: 'error',
    error: { code: 'INVALID_ARGUMENT', effectState: 'none',
        message: 'inspect_local_file: path is a directory; choose a file, or list directory entries with the shell',
        nextAction: 'Correct the request or inspect the manifest.' } });
assert.match(dir.error.nextAction, /enumerate its entries with ops_glob/);

// #954: the presentation probe hands the agent to the assembly, because {{model}} reads context.agent.options.
const seenContexts = [];
const promptOf = { assemble: async (context) => { seenContexts.push(context); return { tools: [], sections: [] }; } };
await inspectPresentation(promptOf, { id: 'agent-1', options: { model: 'deepseek-chat', provider: 'deepseek' } }, undefined);
assert.equal(seenContexts[0].agent?.options?.model, 'deepseek-chat', 'the probe assembly resolves agent-backed variables');
await inspectPresentation(promptOf, undefined, undefined);
assert.equal('agent' in seenContexts[1], false, 'a caller without an agent must not get a fabricated one');
await inspectPresentation(promptOf, { scope: 'plain' }, undefined);
assert.equal('agent' in seenContexts[2], false, 'a scope that is not an agent stays a scope');

console.log('upstream fixes: #909 #1045(1,2) #871(3) #954 locked');
