import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';

const MODULE = process.env.BG_MODULE ?? fileURLToPath(new URL('../../lib/ptc/batching-guidance.js', import.meta.url));
const { createProgramLatch, analyzeProgram } = await import(pathToFileURL(MODULE).href);

// Fixtures are shaped against the analyzer regexes (BYPASS = node:fs, DISPATCH = tools.x(...),
// BATCHED = Promise.all, THIN_CODE_CHARS = 800, PLAN_LINE = /^[\t ]*\/\/\s*plan\s*:\s*(.*)$/u)
// so each violates exactly the category it is named for.
const BYPASS_ONLY = "// plan: read via fs; read via tools\nconst fs = await import('node:fs');\nconst [a, b] = await Promise.all([fs.readFileSync('a.txt', 'utf8'), tools.ops_read_files({ files: [] })]);";
const PLAN_ONLY = "const [a, b] = await Promise.all([tools.ops_read_files({ files: [] }), tools.ops_read_files({ files: [] })]);";
const SHAPE_ONLY = "// plan: read one file\nconst r = await tools.ops_read_files({ files: [] });";
const ALL_THREE = "const fs = await import('node:fs');\nconst t = fs.readFileSync('a.txt', 'utf8');\nawait tools.ops_read_files({ files: [] });";
const COMPLIANT = "// plan: read a; read b\nconst [a, b] = await Promise.all([tools.ops_read_files({ files: [] }), tools.ops_read_files({ files: [] })]);";

// One program that delivers its notice: observe, then confirm the delivery.
// The confirmation is optional so this same script also runs against the pre-commit build.
const commit = (latch, agent, notice) => (typeof latch.commit === 'function' ? latch.commit(agent, notice.category) : true);
const speak = (latch, agent, code) => {
  const notice = latch.observe(agent, code);
  if (notice === undefined) return undefined;
  assert.equal(commit(latch, agent, notice), true, 'delivery confirmation must close the latch');
  return notice;
};

const cases = [];
const check = (name, fn) => { try { fn(); cases.push(['PASS', name]); } catch (e) { cases.push(['FAIL', name + ' :: ' + String(e.message).split('\n')[0]]); } };

const shapeOf = (code) => {
  const s = analyzeProgram(code);
  return { plan: !s.hasFirstLinePlan, bypass: s.bypassesFileTools, site: s.dispatchSites, batched: s.hasBatchingStructure, thin: s.chars < 800 };
};

check('fixtures classify as designed', () => {
  const b = shapeOf(BYPASS_ONLY), p = shapeOf(PLAN_ONLY), s = shapeOf(SHAPE_ONLY), all = shapeOf(ALL_THREE), c = shapeOf(COMPLIANT);
  assert.deepEqual({ plan: b.plan, bypass: b.bypass, batched: b.batched }, { plan: false, bypass: true, batched: true }, 'BYPASS_ONLY');
  assert.ok(b.site > 0);
  assert.deepEqual({ plan: p.plan, bypass: p.bypass, batched: p.batched }, { plan: true, bypass: false, batched: true }, 'PLAN_ONLY');
  assert.deepEqual({ plan: s.plan, bypass: s.bypass, batched: s.batched, thin: s.thin }, { plan: false, bypass: false, batched: false, thin: true }, 'SHAPE_ONLY');
  assert.deepEqual({ plan: all.plan, bypass: all.bypass, batched: all.batched }, { plan: true, bypass: true, batched: false }, 'ALL_THREE');
  assert.deepEqual({ plan: c.plan, bypass: c.bypass, batched: c.batched }, { plan: false, bypass: false, batched: true }, 'COMPLIANT');
});

// 1. one delivery per category inside one turn
check('bypass speaks once, then stays silent in the same turn', () => {
  const latch = createProgramLatch(), agent = {};
  const first = speak(latch, agent, BYPASS_ONLY);
  assert.ok(first, 'first bypass program must be noticed');
  assert.equal(first.category, 'bypass');
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined, 'bypass must not speak twice');
});

// 2. THE REPORTED DEFECT: a compliant program used to re-arm the category
check('a compliant program no longer re-arms a category', () => {
  const latch = createProgramLatch(), agent = {};
  assert.ok(speak(latch, agent, BYPASS_ONLY), 'first bypass noticed');
  assert.equal(latch.observe(agent, COMPLIANT), undefined, 'compliant program earns nothing');
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined, 'bypass must not speak again after compliance');
});

// 3. advancing the turn no longer resets the latches
check('advancing the turn keeps the latches closed', () => {
  const latch = createProgramLatch(), agent = {};
  latch.noteTurn(agent, 1);
  assert.ok(speak(latch, agent, BYPASS_ONLY));
  latch.noteTurn(agent, 2);
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined, 'new turn must not re-arm bypass');
  latch.noteTurn(agent, 2);
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined, 'repeating the same turn is a no-op');
  latch.noteTurn(agent, 9);
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined, 'later turn still silent');
});

// 4. plan and shape are latched independently, and neither re-arms
check('plan speaks once without re-arming', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(speak(latch, agent, PLAN_ONLY)?.category, 'plan');
  assert.equal(latch.observe(agent, COMPLIANT), undefined);
  assert.equal(latch.observe(agent, PLAN_ONLY), undefined);
});
check('shape speaks once without re-arming', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(speak(latch, agent, SHAPE_ONLY)?.category, 'shape');
  assert.equal(latch.observe(agent, COMPLIANT), undefined);
  assert.equal(latch.observe(agent, SHAPE_ONLY), undefined);
});
check('categories stay independent inside one agent', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(speak(latch, agent, BYPASS_ONLY)?.category, 'bypass');
  assert.equal(speak(latch, agent, PLAN_ONLY)?.category, 'plan');
  assert.equal(speak(latch, agent, SHAPE_ONLY)?.category, 'shape');
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined);
});

// 5. the session ceiling: one program may speak once per category, then nothing
check('a program breaking all three speaks at most three times in a session', () => {
  const latch = createProgramLatch(), agent = {};
  const seen = [];
  for (let i = 0; i < 6; i += 1) {
    const notice = speak(latch, agent, ALL_THREE);
    if (notice) seen.push(notice.category);
  }
  assert.deepEqual(seen, ['bypass', 'plan', 'shape'], 'exactly one delivery per category, then silent');
  assert.equal(latch.stats(agent).total, 3);
});

// 6. forget() is the only way back
check('forget() restores every category', () => {
  const latch = createProgramLatch(), agent = {};
  speak(latch, agent, BYPASS_ONLY); speak(latch, agent, PLAN_ONLY); speak(latch, agent, SHAPE_ONLY);
  assert.equal(latch.observe(agent, BYPASS_ONLY), undefined);
  latch.forget(agent);
  assert.equal(speak(latch, agent, BYPASS_ONLY)?.category, 'bypass');
  assert.equal(speak(latch, agent, PLAN_ONLY)?.category, 'plan');
  assert.equal(speak(latch, agent, SHAPE_ONLY)?.category, 'shape');
});

// 7. a fresh agent is a fresh session
check('a different agent gets its own latches', () => {
  const latch = createProgramLatch(), one = {}, two = {};
  assert.ok(speak(latch, one, BYPASS_ONLY));
  assert.ok(speak(latch, two, BYPASS_ONLY), 'second agent must still be taught');
});

// 8. telemetry counts deliveries and is not reset by a turn change
check('stats count session deliveries across turns', () => {
  const latch = createProgramLatch(), agent = {};
  latch.noteTurn(agent, 3);
  assert.deepEqual(latch.stats(agent), { turn: 3, plan: 0, bypass: 0, shape: 0, total: 0 });
  speak(latch, agent, BYPASS_ONLY); speak(latch, agent, PLAN_ONLY);
  latch.noteTurn(agent, 4);
  assert.deepEqual(latch.stats(agent), { turn: 4, plan: 1, bypass: 1, shape: 0, total: 2 });
  assert.equal(speak(latch, agent, SHAPE_ONLY)?.category, 'shape');
  assert.deepEqual(latch.stats(agent), { turn: 4, plan: 1, bypass: 1, shape: 1, total: 3 });
});

// 9. isArmed tracks the same state
check('isArmed flips once and stays flipped', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(latch.isArmed(agent, 'bypass'), true);
  latch.noteTurn(agent, 7);
  assert.equal(latch.isArmed(agent, 'bypass'), true, 'turn change must not re-arm');
  speak(latch, agent, BYPASS_ONLY);
  assert.equal(latch.isArmed(agent, 'bypass'), false);
  latch.noteTurn(agent, 8);
  assert.equal(latch.isArmed(agent, 'bypass'), false);
});

// 10. the delivery-loss defect: a notice that never reached the host stays offered
check('a notice that was never confirmed is offered again', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(typeof latch.commit, 'function', 'the latch must expose a delivery confirmation');
  const first = latch.observe(agent, PLAN_ONLY);
  assert.equal(first?.category, 'plan', 'first plan program earns the notice');
  assert.equal(latch.isArmed(agent, 'plan'), true, 'an unconfirmed notice must not close the latch');
  const second = latch.observe(agent, PLAN_ONLY);
  assert.equal(second?.category, 'plan', 'the next plan program retries the same notice');
  assert.equal(latch.commit(agent, 'plan'), true, 'confirming the retry closes it');
  assert.equal(latch.observe(agent, PLAN_ONLY), undefined, 'after confirmation it stays silent');
  assert.equal(latch.stats(agent).plan, 1, 'one delivery, counted once');
});

// 11. a failed delivery must not silence the category for the rest of the session
check('a failed delivery does not silence the category', () => {
  const latch = createProgramLatch(), agent = {};
  const reserved = latch.observe(agent, SHAPE_ONLY);
  assert.equal(reserved?.category, 'shape');
  // The host rejected the message before commit() ran.
  assert.equal(latch.isArmed(agent, 'shape'), true, 'reservation is not a delivery');
  assert.equal(latch.observe(agent, SHAPE_ONLY)?.category, 'shape', 'retry after the failure');
  latch.commit(agent, 'shape');
  assert.equal(latch.observe(agent, SHAPE_ONLY), undefined, 'the retry closed it');
});

// 12. confirming twice cannot double count or reopen anything
check('commit is idempotent', () => {
  const latch = createProgramLatch(), agent = {};
  latch.commit(agent, 'bypass');
  assert.equal(latch.commit(agent, 'bypass'), false, 'second confirmation reports no change');
  assert.equal(latch.stats(agent).bypass, 1);
  assert.equal(latch.isArmed(agent, 'bypass'), false);
});

// 13. programs with no dispatch site never earn a notice or spend a latch
check('a value program earns nothing and spends nothing', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(latch.observe(agent, 'return 1 + 1;'), undefined);
  assert.equal(latch.observe(agent, '// just a comment'), undefined);
  assert.equal(latch.stats(agent).total, 0);
});

// 14. an unreadable program is not evidence and must not spend a latch
check('a non-string program is ignored', () => {
  const latch = createProgramLatch(), agent = {};
  assert.equal(latch.observe(agent, undefined), undefined);
  assert.equal(latch.observe(agent, 42), undefined);
  assert.equal(latch.stats(agent).total, 0);
});

const failed = cases.filter(([status]) => status === 'FAIL');
for (const [status, name] of cases) console.log(status + '  ' + name);
console.log('\n' + (cases.length - failed.length) + '/' + cases.length + ' passed');
process.exit(failed.length === 0 ? 0 : 1);
