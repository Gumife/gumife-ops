/**
 * `result-cache` answers the same question in both output shapes, and honours `--dry-run`.
 *
 * Two silent differences used to sit here: the JSON branch returned 0 even when the sweep
 * reported failed removals, and `--dry-run` was dropped at the dispatcher, so
 * `reclaim --apply --dry-run` removed roots for real. These checks pin both.
 */
import fs from 'node:fs';
import path from 'node:path';
import { commandResultCache, exitCodeFor, reclaimApplied } from '../../lib/cli/result-cache.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const source = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'result-cache.js'), 'utf8');
const dispatcher = fs.readFileSync(path.join(ROOT, 'bin', 'dsh-ops.mjs'), 'utf8');
const capture = (run) => {
    const chunks = [];
    const write = process.stdout.write;
    const errWrite = process.stderr.write;
    process.stdout.write = (chunk) => { chunks.push(String(chunk)); return true; };
    process.stderr.write = (chunk) => { chunks.push(String(chunk)); return true; };
    try { return { code: run(), text: chunks.join('') }; }
    finally { process.stdout.write = write; process.stderr.write = errWrite; }
};

// --dry-run must suppress the removal, like every other reclaimer in this CLI.
ok('1 apply without dry-run may remove', reclaimApplied('reclaim', { apply: true }) === true);
ok('2 apply with dry-run only reports', reclaimApplied('reclaim', { apply: true, dryRun: true }) === false, String(reclaimApplied('reclaim', { apply: true, dryRun: true })));
ok('3 an explicit false dry-run still removes', reclaimApplied('reclaim', { apply: true, dryRun: false }) === true);
ok('4 status never removes', reclaimApplied('status', { apply: true }) === false);
ok('5 apply is required', reclaimApplied('reclaim', {}) === false && reclaimApplied('reclaim', { dryRun: false }) === false);
ok('6 a missing option bag is safe', reclaimApplied('reclaim') === false);

// The exit code is one answer, not two.
ok('7 no failures exit 0', exitCodeFor({ errors: [] }) === 0);
ok('8 one failed removal exits 1', exitCodeFor({ errors: ['EPERM'] }) === 1);
ok('9 the JSON branch and the human branch share it', (source.match(/return exitCodeFor\(report\);/gu) ?? []).length === 2, String((source.match(/return exitCodeFor\(report\);/gu) ?? []).length));
ok('10 the JSON branch no longer returns a fixed 0', !/process\.stdout\.write\([\s\S]{0,400}?return 0;/u.test(source));
ok('11 the removal decision comes from the helper', /const applied = reclaimApplied\(action, options\);|const applied = reclaimApplied\(action, options\);/u.test(source) || /const applied = reclaimApplied\(action, options\)/u.test(source));
ok('12 the dispatcher forwards --dry-run to this command', /case 'result-cache':\s*\n\s*return commandResultCache\(positionals\[1\], \{ apply: values\.apply === true, dryRun: values\['dry-run'\] === true,/u.test(dispatcher));
ok('13 the JSON report states whether anything was applied', /JSON\.stringify\(\{ action, applied, budget, \.\.\.report/u.test(source));

// Real invocations: read-only status, preview, the refusal, and dry-run.
const status = capture(() => commandResultCache('status', { json: true }));
const statusJson = JSON.parse(status.text);
ok('14 status --json exits 0', status.code === 0, String(status.code));
ok('15 status --json reports itself as not applied', statusJson.action === 'status' && statusJson.applied === false, JSON.stringify({ action: statusJson.action, applied: statusJson.applied }));
ok('16 status --json carries a budget and a record list', typeof statusJson.budget === 'object' && Array.isArray(statusJson.pendingRecords));

const preview = capture(() => commandResultCache('reclaim', { json: true }));
const previewJson = JSON.parse(preview.text);
ok('17 reclaim without --apply is a preview', preview.code === 0 && previewJson.applied === false, JSON.stringify({ code: preview.code, applied: previewJson.applied }));

const refused = capture(() => commandResultCache('reclaim', { apply: true, json: true }));
ok('18 apply without the stopping assertion exits 2', refused.code === 2, String(refused.code));
ok('19 the refusal names the missing flag', refused.text.includes('--apply --all-hosts-stopped'), refused.text.slice(0, 120));

const dry = capture(() => commandResultCache('reclaim', { apply: true, dryRun: true, allHostsStopped: true, json: true }));
const dryJson = JSON.parse(dry.text);
ok('20 apply with --dry-run reports instead of applying', dry.code === 0 && dryJson.applied === false, JSON.stringify({ code: dry.code, applied: dryJson.applied }));
ok('21 it removed nothing', dryJson.removed === 0, String(dryJson.removed));

let threw = false;
try { commandResultCache('bogus'); } catch { threw = true; }
ok('22 an unknown subcommand is refused', threw);

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }