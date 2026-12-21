import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const MODULE = process.env.BG_MODULE ?? fileURLToPath(new URL('../../lib/ptc/batching-guidance.js', import.meta.url));
const { createProgramLatch, analyzeProgram, loadBatchingGuidance, loadFirstRequestGuidance, firstRequestExcerpt, FIRST_REQUEST_MARKER, BATCHING_GUIDANCE_REVISION, noticeText, NOTICE_HEADS, deliveredCategoriesInSurface, violationsOf } = await import(pathToFileURL(MODULE).href);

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

// 15. the first-request excerpt is the whole shipped file: the reference sections moved to docs.
check('the shipped guidance is only the delivered excerpt', () => {
  const full = loadBatchingGuidance(), excerpt = loadFirstRequestGuidance();
  assert.ok(full.length > 0, 'the shipped guidance file must be readable');
  assert.ok(excerpt.length > 0, 'the excerpt must not be empty');
  assert.equal(excerpt, full.trim().slice(0, full.indexOf('<!-- first-request-excerpt-end -->')).trim(), 'the excerpt is everything before the marker');
  assert.ok(!full.includes('## Trajectory 1'), 'worked examples live in docs/batching-guidance-reference.md');
  assert.ok(!full.includes('## Anti-pattern'), 'the anti-pattern lives in the reference document');
});

// 16. what a first program needs is inside the excerpt, what it does not is outside
check('the excerpt keeps the rules and drops the reference sections', () => {
  const excerpt = loadFirstRequestGuidance();
  assert.ok(excerpt.includes('## Core rules'), 'the core rules belong to the first request');
  assert.ok(excerpt.includes('// plan:'), 'the plan directive belongs to the first request');
  assert.ok(excerpt.includes('## Step 0'), 'the plan-line section belongs to the first request');
  assert.ok(excerpt.includes('ONE `ops_load_sdk`'), 'rule 7 tells the reader to batch the load into one call');
  assert.ok(excerpt.includes('uncached input tokens'), 'rule 7 names the cost of changing the loaded tool set');
  assert.ok(!excerpt.includes('## Trajectory'), 'worked examples stay off the first request');
  assert.ok(!excerpt.includes('## Anti-pattern'), 'the anti-pattern belongs to the reference');
  assert.ok(!excerpt.includes('## Common mistakes'), 'common mistakes belong to the reference');
  assert.ok(!excerpt.includes('## Step 1'), 'later steps belong to the reference');
});

// 17. the marker itself is never taught, and nothing dangles after the cut
check('the excerpt carries no marker and ends on a complete line', () => {
  const excerpt = loadFirstRequestGuidance();
  assert.equal(excerpt.includes(FIRST_REQUEST_MARKER), false, 'the marker must not reach the model');
  assert.equal(excerpt.includes('<!--'), false, 'no comment may survive the cut');
  assert.equal(excerpt, excerpt.trim(), 'the excerpt must be trimmed');
  assert.equal(/\n{3,}/u.test(excerpt), false, 'the cut must not leave a run of blank lines');
});

// 18. a file without the marker is taught whole, so an edited copy never loses its lesson
check('a marker-less file is taught whole', () => {
  const location = path.join(tmpdir(), 'bg-' + process.pid + '-' + Date.now() + '.md');
  writeFileSync(location, '# Small guidance\n\n1. Call tools inside run_code.\n', 'utf8');
  try {
    const full = loadBatchingGuidance(location), excerpt = loadFirstRequestGuidance(location);
    assert.equal(excerpt, full, 'without a marker the excerpt is the whole file');
  }
  finally { rmSync(location, { force: true }); }
});

// 19. derivation is pure: the same text always cuts at the same place
check('the excerpt derivation is pure and idempotent', () => {
  const full = loadBatchingGuidance();
  const once = firstRequestExcerpt(full), twice = firstRequestExcerpt(once);
  assert.equal(once, twice, 'cutting an excerpt again must change nothing');
  assert.equal(firstRequestExcerpt('no marker here'), 'no marker here');
  assert.equal(firstRequestExcerpt(''), '');
});

// 20. the revision moved with the format change
check('the revision was bumped for the excerpt format and the live sandbox note', () => {
  assert.equal(BATCHING_GUIDANCE_REVISION, '10');
});

// 21. an unreadable override yields no excerpt instead of throwing
check('an unreadable guidance file yields an empty excerpt', () => {
  assert.equal(loadFirstRequestGuidance(path.join(tmpdir(), 'bg-missing-' + process.pid + '.md')), '');
});

// 9. the latch outlives the agent handle, because it belongs to the session
check('a re-attached handle for the same session keeps the latch closed', () => {
  const latch = createProgramLatch(), session = { id: 'session-x' };
  const first = { session };
  assert.equal(speak(latch, first, BYPASS_ONLY)?.category, 'bypass');
  const second = { session };
  assert.equal(latch.observe(second, BYPASS_ONLY), undefined, 'the category must not speak twice');
  assert.equal(latch.observe(second, PLAN_ONLY)?.category, 'plan', 'the other categories stay armed');
});

// 10. detaching an agent must not hand the categories a second voice
check('detach does not forget the shape latch', () => {
  const source = readFileSync(fileURLToPath(new URL('../../lib/publication/ptc.js', import.meta.url)), 'utf8');
  assert.equal(source.includes('shapeLatch.forget(agent)'), false, 'a detach must not re-arm the categories');
});


// 11. a program whose only dispatch ends the turn has nothing to batch with
const TERMINAL_ONLY = 'await tools.present({ files: [] });';
const TERMINAL_PLANNED = '// plan: hand the report over' + String.fromCharCode(10) + 'await tools.present({ files: [] });';
check('a terminal-only program earns no shape notice', () => {
  const shape = analyzeProgram(TERMINAL_ONLY);
  assert.equal(shape.terminalOnly, true);
  assert.equal(violationsOf(shape).shape, false, 'present ends the turn: one round trip is the correct shape');
});
check('the terminal exemption does not mute the other categories', () => {
  assert.equal(violationsOf(analyzeProgram(TERMINAL_ONLY)).plan, true, 'a missing plan line is still a plan miss');
  assert.equal(violationsOf(analyzeProgram(TERMINAL_PLANNED)).plan, false);
});
check('a single non-terminal dispatch still earns the shape notice', () => {
  assert.equal(analyzeProgram(SHAPE_ONLY).terminalOnly, false);
  assert.equal(violationsOf(analyzeProgram(SHAPE_ONLY)).shape, true);
});
check('batching stays the stronger reason, whatever the tools are', () => {
  const code = '// plan: ask; hand over' + String.fromCharCode(10) + 'const [a, b] = await Promise.all([tools.todo_write({ todos: [] }), tools.present({ files: [] })]);';
  assert.equal(analyzeProgram(code).terminalOnly, true, 'both dispatches are terminal tools');
  assert.equal(violationsOf(analyzeProgram(code)).shape, false, 'a batched program never earns a shape notice');
});

// 11b. a load-only program cannot be batched with what it loads: the load lands next program
const LOAD_ONLY = "await tools.ops_load_sdk({ tools: ['grep'] });";
const LOAD_PLANNED = '// plan: load grep' + String.fromCharCode(10) + LOAD_ONLY;
check('a load-only program earns no shape notice', () => {
  const shape = analyzeProgram(LOAD_ONLY);
  assert.equal(shape.dispatchSites, 1);
  assert.equal(shape.terminalOnly, true, 'the loader is the whole program: nothing in it could have used the load');
  assert.equal(violationsOf(shape).shape, false, 'the load lands on the next program, so one round trip is the right shape');
});
check('a load-only program still owes its plan line', () => {
  assert.equal(violationsOf(analyzeProgram(LOAD_ONLY)).plan, true);
  assert.equal(violationsOf(analyzeProgram(LOAD_PLANNED)).plan, false);
});
check('a release-only program is exempt the same way', () => {
  const code = "await tools.ops_load_sdk({ tools: ['grep'], unload: true });";
  assert.equal(analyzeProgram(code).terminalOnly, true);
  assert.equal(violationsOf(analyzeProgram(code)).shape, false);
});
check('pairing the loader with a resident call still counts as batching', () => {
  const code = '// plan: load glob; read the manifest head' + String.fromCharCode(10) + "const [load, head] = await Promise.all([tools.ops_load_sdk({ tools: ['glob'] }), tools.ops_inspect_local_file({ path: 'package.json', limit: 30 })]);";
  const shape = analyzeProgram(code);
  assert.equal(shape.terminalOnly, false, 'a resident call sits in the same program');
  assert.equal(violationsOf(shape).shape, false);
});
check('the exemption cannot be used to dodge a thin real call', () => {
  const code = '// plan: load grep; search once' + String.fromCharCode(10) + "await tools.ops_load_sdk({ tools: ['grep'] });" + String.fromCharCode(10) + "await tools.ops_grep({ query: 'x' });";
  const shape = analyzeProgram(code);
  assert.equal(shape.terminalOnly, false);
  assert.equal(violationsOf(shape).shape, true, 'one real call in the program means the program had work to batch');
});
check('the loader is named in the terminal set', () => {
  const source = readFileSync(fileURLToPath(new URL('../../lib/ptc/batching-guidance.js', import.meta.url)), 'utf8');
  assert.match(source, /const TERMINAL_TOOL = \/\^\(\?:present\|todo_write\|ask_user_question\|ops_load_sdk\)\$\/u;/);
});

// 12. after a restart the latch reads its own history instead of re-arming
const surfaceSession = (texts, options = {}) => {
  const entries = texts.map((text) => ({ data: { source: { kind: 'dsh-ops:step-tail', contributor: options.contributor ?? 'batching-guidance' }, content: [{ type: 'text', text }] } }));
  return { id: options.id ?? 'session-s', surface: { nodes: entries.map((_, index) => index + 1) }, eventAt: (seq) => entries[seq - 1] };
};
check('each head opens its own notice', () => {
  for (const category of ['plan', 'bypass', 'shape']) {
    assert.equal(noticeText(category).startsWith(NOTICE_HEADS[category]), true, category + ' head must open its own notice');
  }
});
check('a surface scan finds every delivered category', () => {
  const session = surfaceSession(['a ' + NOTICE_HEADS.plan, 'b ' + NOTICE_HEADS.bypass, 'c ' + NOTICE_HEADS.shape]);
  assert.deepEqual([...deliveredCategoriesInSurface(session)].sort(), ['bypass', 'plan', 'shape']);
});
check('a scan ignores messages from other contributors', () => {
  const other = surfaceSession([NOTICE_HEADS.plan], { contributor: 'someone-else' });
  assert.equal(deliveredCategoriesInSurface(other).size, 0);
});
check('an unreadable session reports nothing, so a notice repeats instead of vanishing', () => {
  const broken = { id: 's', surface: { nodes: [1] }, eventAt: () => { throw new Error('boom'); } };
  assert.equal(deliveredCategoriesInSurface(broken).size, 0);
  assert.equal(deliveredCategoriesInSurface(undefined).size, 0);
});
check('a restarted latch stays silent for categories the session already carries', () => {
  const latch = createProgramLatch();
  const agent = { session: surfaceSession(['[Plugin context] ' + NOTICE_HEADS.plan]) };
  assert.equal(latch.isArmed(agent, 'plan'), false, 'the plan notice already sits in history');
  assert.equal(latch.isArmed(agent, 'bypass'), true);
  assert.equal(latch.isArmed(agent, 'shape'), true);
  assert.equal(latch.observe(agent, PLAN_ONLY), undefined, 'no second plan notice');
  assert.equal(latch.observe(agent, BYPASS_ONLY)?.category, 'bypass', 'the untouched categories still speak once');
});
check('the surface is read once, not on every program', () => {
  const latch = createProgramLatch();
  const session = surfaceSession([]);
  const agent = { session };
  assert.equal(speak(latch, agent, BYPASS_ONLY)?.category, 'bypass');
  session.surface.nodes.push(2);
  session.eventAt = () => ({ data: { source: { kind: 'dsh-ops:step-tail', contributor: 'batching-guidance' }, content: [{ type: 'text', text: NOTICE_HEADS.plan }] } });
  assert.equal(latch.isArmed(agent, 'plan'), true, 'hydration is a one-time read');
});

const failed = cases.filter(([status]) => status === 'FAIL');
for (const [status, name] of cases) console.log(status + '  ' + name);
console.log('\n' + (cases.length - failed.length) + '/' + cases.length + ' passed');
process.exit(failed.length === 0 ? 0 : 1);
