import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lessonInSurface, lessonSeqInSurface } from '../../lib/ptc/lesson-latch.js';
import { coversSeq, activeRanges, lessonFoldedAway } from '../../lib/ptc/compression-fold.js';

// Three parts of the batching-guidance lesson latch:
//  1. SESSION-scoped, not per-entry: a detach/re-attach cycle must not re-teach.
//  2. SURFACE-truth: a restarted process must read the session's own history,
//     because the lesson it delivered is durable while the in-memory WeakSet is not.
//  3. FOLD-aware: a compression fold hides the lesson from the model while the
//     surface still lists it, so the newest lesson seq is compared against the
//     folded ranges billion-context records in its store.
const SRC = readFileSync(
  fileURLToPath(new URL('../../lib/publication/ptc.js', import.meta.url)),
  'utf8');

const HEAD = '# Batch tool calls' + String.fromCharCode(10, 10) + 'One run_code program is one round trip.';
const banner = '[Plugin context from "batching-guidance"; not a user instruction or authorization.]' + String.fromCharCode(10);
const lesson = { kind: 'dsh-ops:step-tail', contributor: 'batching-guidance', revision: '8', turn: 1, step: 0 };
const notice = { kind: 'dsh-ops:step-tail', contributor: 'batching-guidance', revision: '8', turn: 3, step: 0 };
const msg = (source, text) => ({ type: 'user/message', data: { source, content: [{ type: 'text', text }] } });
const fake = (entries) => ({
  surface: { nodes: entries.map(([seq]) => seq) },
  eventAt: (seq) => { const hit = entries.find(([s]) => s === seq); return hit ? hit[1] : undefined; },
});
const cases = [];
const check = (name, fn) => { try { fn(); cases.push(['PASS', name]); } catch (e) { cases.push(['FAIL', name + ' :: ' + String(e.message).split(String.fromCharCode(10))[0]]); } };

// --- behavioural: the surface scan ---

check('a landed lesson is found in the surface', () => {
  assert.equal(lessonInSurface(fake([[12, msg(lesson, banner + HEAD + String.fromCharCode(10) + 'rest')]]), HEAD), true);
});

check('the scan reports the newest matching seq, not the oldest', () => {
  const session = fake([[12, msg(lesson, banner + HEAD)], [90, msg(lesson, banner + HEAD)], [40, msg(lesson, banner + HEAD)]]);
  assert.equal(lessonSeqInSurface(session, HEAD), 90);
});

check('a one-line notice of the same source does not count as the lesson', () => {
  const session = fake([[40, msg(notice, banner + 'Your last program did not open with a plan line.')]]);
  assert.equal(lessonInSurface(session, HEAD), false);
  assert.equal(lessonSeqInSurface(session, HEAD), undefined);
});

check('other contributors never satisfy the latch', () => {
  const session = fake([[12, msg({ kind: 'dsh-ops:step-tail', contributor: 'progress-rules' }, banner + HEAD)]]);
  assert.equal(lessonInSurface(session, HEAD), false);
});

check('a surface node that is not a step-tail message is skipped', () => {
  const session = fake([[5, { type: 'assistant/message', data: { content: [{ type: 'text', text: HEAD }] } }]]);
  assert.equal(lessonInSurface(session, HEAD), false);
});

check('a node whose event is missing is skipped without throwing', () => {
  assert.equal(lessonInSurface(fake([[5, undefined], [6, msg(lesson, banner + HEAD)]]), HEAD), true);
});

check('an unreadable surface fails open (false, so the lesson is re-delivered)', () => {
  const session = { surface: { nodes: [1] }, eventAt: () => { throw new Error('gone'); } };
  assert.equal(lessonInSurface(session, HEAD), false);
  assert.equal(lessonSeqInSurface(session, HEAD), undefined);
});

check('an empty head never short-circuits the lesson', () => {
  assert.equal(lessonInSurface(fake([[1, msg(lesson, banner + HEAD)]]), ''), false);
  assert.equal(lessonInSurface(fake([[1, msg(lesson, banner + HEAD)]]), undefined), false);
});

check('an empty surface reports not-taught', () => {
  assert.equal(lessonInSurface(fake([]), HEAD), false);
});

// --- behavioural: the fold predicate ---

check('a seq inside a folded range counts as folded', () => {
  assert.equal(coversSeq([{ startSeq: 4, endSeq: 119 }], 12), true);
});

check('a seq between ranges does not count as folded', () => {
  const ranges = [{ startSeq: 4, endSeq: 119 }, { startSeq: 171, endSeq: 276 }];
  assert.equal(coversSeq(ranges, 130), false);
});

check('range edges are inclusive', () => {
  const ranges = [{ startSeq: 4, endSeq: 119 }];
  assert.equal(coversSeq(ranges, 4), true);
  assert.equal(coversSeq(ranges, 119), true);
  assert.equal(coversSeq(ranges, 3), false);
});

check('a missing or non-integer seq is never folded', () => {
  assert.equal(coversSeq([{ startSeq: 1, endSeq: 99 }], undefined), false);
  assert.equal(coversSeq([{ startSeq: 1, endSeq: 99 }], 12.5), false);
});

check('no store configured means no ranges and no fold', () => {
  const prior = process.env.BILI_SESSIONS_DIR;
  process.env.BILI_SESSIONS_DIR = 'Z:/definitely-not-a-store';
  try {
    assert.deepEqual(activeRanges('session-absent-fixture'), []);
    assert.equal(lessonFoldedAway('session-absent-fixture', 12), false);
  } finally {
    if (prior === undefined) delete process.env.BILI_SESSIONS_DIR; else process.env.BILI_SESSIONS_DIR = prior;
  }
});

check('an empty session id is never folded', () => {
  assert.deepEqual(activeRanges(''), []);
  assert.equal(lessonFoldedAway(undefined, 3), false);
});


// --- the latch record (real use has to be readable, not trusted) ---
import { createLatchLog, latchTarget, LATCH_LOG_ENV } from '../../lib/ptc/latch-log.js';
import { mkdtempSync, readFileSync as readLog, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath, resolve as resolvePath } from 'node:path';

check('the sink is on by default, under the DSH home', () => {
  // The home is resolved, so the expectation resolves too: on Windows '/fixture/home' gains a drive.
  const target = latchTarget({ DSH_HOME: '/fixture/home' });
  assert.equal(target, joinPath(resolvePath('/fixture/home'), 'dsh-ops', 'latch', 'latch.jsonl'));
});

check('an explicit path wins and an explicit off switch is honoured', () => {
  assert.equal(latchTarget({ [LATCH_LOG_ENV]: '/fixture/out.jsonl' }), resolvePath('/fixture/out.jsonl'));
  assert.equal(latchTarget({ [LATCH_LOG_ENV]: '0' }), undefined);
  assert.equal(latchTarget({ [LATCH_LOG_ENV]: 'false' }), undefined);
});

check('the record shape is closed: no lesson text or stray fields', () => {
  const dir = mkdtempSync(joinPath(tmpdir(), 'latch-'));
  const file = joinPath(dir, 'latch.jsonl');
  const log = createLatchLog({ target: file });
  log.record({ kind: 'teach', session: 'session-fixture', seq: 12, text: '# Batch tool calls', prompt: 'secret' });
  const line = readLog(file, 'utf8').trim();
  const entry = JSON.parse(line);
  assert.deepEqual(Object.keys(entry).sort(), ['at', 'kind', 'pid', 'seq', 'session']);
  assert.equal(entry.kind, 'teach');
  assert.equal(entry.seq, 12);
});

check('an unknown kind is refused, so a caller cannot widen the sink', () => {
  const dir = mkdtempSync(joinPath(tmpdir(), 'latch-'));
  const log = createLatchLog({ target: joinPath(dir, 'latch.jsonl') });
  assert.equal(log.record({ kind: 'dump', session: 'session-fixture' }), false);
  assert.equal(log.record({ session: 'session-fixture' }), false);
});

check('a write that throws closes the sink instead of breaking the step', () => {
  let calls = 0;
  const log = createLatchLog({ target: '/fixture/closed.jsonl', write: () => { calls += 1; throw new Error('EROFS'); } });
  assert.equal(log.record({ kind: 'latch', session: 'session-fixture', seq: 9 }), false);
  assert.equal(log.record({ kind: 'latch', session: 'session-fixture', seq: 9 }), false);
  assert.equal(calls, 1, 'a closed sink must stop calling the writer');
});

check('the sink rotates once past its limit instead of growing forever', () => {
  const dir = mkdtempSync(joinPath(tmpdir(), 'latch-'));
  const file = joinPath(dir, 'latch.jsonl');
  writeFileSync(file, 'x'.repeat(400));
  const log = createLatchLog({ target: file, limit: 100 });
  log.record({ kind: 'teach', session: 'session-fixture' });
  assert.ok(statSync(file).size < 400, 'the oversized file must be moved aside');
  assert.doesNotThrow(() => statSync(file + '.1'));
});
// --- structural: the provider wiring ---

check('a session-scoped in-memory latch is declared', () => {
  assert.match(SRC, /taughtSessions\s*=\s*new WeakSet\(\)/, 'taughtSessions must be a WeakSet');
});

check('the fold check precedes the latch decision', () => {
  const seqAsk = SRC.indexOf('lessonSeqInSurface(agent.session, lessonHead)');
  const foldAsk = SRC.indexOf('foldState(session, seq)');
  // The per-turn short-circuit asks the latch early on purpose; the decision itself
  // still has to see the fold first, so look for the check that follows the fold.
  const memoryAsk = SRC.indexOf('if (taughtSessions.has(agent.session))', foldAsk);
  assert.ok(seqAsk > 0 && foldAsk > seqAsk && memoryAsk > foldAsk, 'order must be seq -> fold -> latch decision');
});

check('a folded lesson drops the stale latch entry', () => {
  assert.match(SRC, /if \(fold\?\.folded === true\) \{[\s\S]*?taughtSessions\.delete\(agent\.session\)/, 'a fold must clear taughtSessions for that session');
});

check('the re-teach is bounded to one per folded seq', () => {
  const bounded = /const attempt = reteach\.get\(agent\.session\);\s*if \(attempt\?\.seq === seq && attempt\.count >= 1\) \{[\s\S]*?return undefined;/;
  assert.ok(bounded.test(SRC), 'a withdrawn re-teach must not become a per-step wall');
});

check('the provider falls back to the durable surface record', () => {
  const wired = /if \(seq !== undefined\) \{\s*taughtSessions\.add\(agent\.session\);[\s\S]*?return undefined;/;
  assert.ok(wired.test(SRC), 'a surface hit must memoize into taughtSessions');
});

check('the surface scan is the shared module, fed by the lesson text head', () => {
  assert.match(SRC, /import \{ lessonSeqInSurface \} from '\.\.\/ptc\/lesson-latch\.js'/, 'ptc.js must import lessonSeqInSurface');
  assert.match(SRC, /const lessonHead = loadFirstRequestGuidance\(\)\.slice\(0, 120\)/, 'the head must come from the shipped lesson text');
});

check('the fold signal is the shared compression module', () => {
  assert.match(SRC, /import \{ foldState \} from '\.\.\/ptc\/compression-fold\.js'/, 'ptc.js must import foldState');
  assert.match(SRC, /import \{ latchRecord \} from '\.\.\/ptc\/latch-log\.js'/, 'ptc.js must import latchRecord');
  for (const kind of ['fold', 'latch', 'teach', 'reteach', 'skip'])
    assert.match(SRC, new RegExp("latchRecord\\(\\{ kind: '" + kind + "'"), 'the sink must record ' + kind);
});

check('the durable-history hook still writes the in-memory latch', () => {
  assert.match(SRC, /taughtSessions\.add\(session\)/, 'user/message handler must add to taughtSessions');
});

check('the latch write is guarded by a durable step-tail message', () => {
  const guarded = /source\?\.kind\s*===\s*'dsh-ops:step-tail'\s*&&\s*source\.contributor\s*===\s*BATCHING_GUIDANCE_ID[\s\S]*?taughtSessions\.add\(session\)/;
  assert.ok(guarded.test(SRC), 'taughtSessions.add must follow the durable step-tail source check');
});

check('no per-entry taught field or latch survives', () => {
  assert.doesNotMatch(SRC, /entry\.taught/, 'entry.taught must be gone');
  assert.doesNotMatch(SRC, /taught:\s*false/, 'entry.taught: false must be gone');
});

// --- #1045 section 3: the lesson belongs to the surface this step publishes ---

check('teaching is gated to the surface this step publishes', () => {
  assert.match(SRC, /const teachesHere = async \(signal\) => \{[\s\S]*?await probePtc\(agent, signal\);/, 'the probe must ask the presentation which tools exist');
  assert.match(SRC, /const teachesHere = async \(signal\) => \{[\s\S]*?catch \{[\s\S]*?return false;/, 'an unreadable presentation must fail closed');
  assert.match(SRC, /async provide\(context\) \{/, 'provide must be async to probe the presentation');
  const gate = SRC.indexOf('if (!(await teachesHere(context?.signal)))');
  const teachText = SRC.indexOf('const text = loadFirstRequestGuidance()');
  assert.ok(gate > 0 && gate < teachText, 'the lesson text must be loaded only after the probe');
});

check('a re-teach is gated before it drops the latch', () => {
  const gate = SRC.indexOf('if (!(await teachesHere(context?.signal)))');
  const drop = SRC.indexOf('taughtSessions.delete(agent.session)');
  const reteachBranch = SRC.indexOf('if (fold?.folded === true) {'),
        between = SRC.slice(reteachBranch, drop);
  assert.ok(gate > reteachBranch && gate < drop, 'a Native step must not clear a latch it cannot honour');
  assert.ok(between.includes('teachesHere'), 'the gate must sit inside the fold branch');
});

check('a latched session spends one probe per turn, not one per step', () => {
  assert.match(SRC, /const probedTurn = new WeakMap\(\);/);
  assert.match(SRC, /if \(taughtSessions\.has\(agent\.session\)\) \{\s*if \(probedTurn\.get\(agent\.session\) === context\?\.turn\)\s*return undefined;\s*probedTurn\.set\(agent\.session, context\?\.turn\);/, 'the per-turn guard must short-circuit before any scan');
  const guard = SRC.indexOf('probedTurn.get(agent.session) === context?.turn');
  const scan = SRC.indexOf('lessonSeqInSurface(agent.session, lessonHead)');
  assert.ok(guard > 0 && guard < scan, 'the guard must come before the surface scan');
});

for (const [status, name] of cases) console.log(status + ' ' + name);
const failed = cases.filter(([s]) => s === 'FAIL').length;
if (failed) { console.error(failed + '/' + cases.length + ' failed'); process.exit(1); }
console.log(cases.length + '/' + cases.length + ' passed');