/**
 * A fold store that appears later is still noticed.
 *
 * compression-fold answers "was this step folded away?" from bili's index.db. The probe used to
 * be remembered on the first call, including the call that found no file at all — so a process
 * that started before bili created the store answered "not folded" forever, the lesson stayed
 * folded away and never came back. Only a probe whose answer cannot change is worth remembering.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');

const scratch = (() => {
    try {
        return mkdtempSync(join(tmpdir(), 'ops-fold-'));
    }
    catch {
        const fallback = join(root, '.fold-retry-' + process.pid);
        mkdirSync(fallback, { recursive: true });
        return fallback;
    }
})();
process.env.BILI_SESSIONS_DIR = scratch;

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};

const { activeRanges, coversSeq, forgetFoldStore, lessonFoldedAway } = await import('../../lib/ptc/compression-fold.js');
const source = (await import('node:fs')).readFileSync(join(root, 'lib', 'ptc', 'compression-fold.js'), 'utf8');
const t0 = Date.now();

ok('1 a store that does not exist yet reports not folded', lessonFoldedAway('s1', 5, t0) === false);
ok('2 nothing is on disk yet', !existsSync(join(scratch, 'index.db')));

const db = new DatabaseSync(join(scratch, 'index.db'));
db.exec('create table blocks (session_id text, ord integer, start_seq integer, end_seq integer, active integer)');
db.exec("insert into blocks values ('s1', 0, 1, 9, 1)");
db.close();

ok('3 the first fold after the store appears is not seen through the minute cache', lessonFoldedAway('s1', 5, t0 + 30000) === false);
ok('4 once the cache expires the same call finds the fold', lessonFoldedAway('s1', 5, t0 + 61000) === true);
ok('5 a session with no rows is still not folded', lessonFoldedAway('s2', 5, t0 + 61000) === false);
const ranges = activeRanges('s1', t0 + 61000);
ok('6 the range the fold recorded is readable', ranges.length === 1 && ranges[0].startSeq === 1 && ranges[0].endSeq === 9, JSON.stringify(ranges));
ok('7 a step outside the range is not folded', coversSeq(ranges, 10) === false);
ok('8 a step inside the range is folded', coversSeq(ranges, 5) === true);

// Static gates: the probe may only be remembered after the file was actually opened, and the
// absence case has to return before that point.
const absent = source.indexOf('if (!existsSync(file))');
const remember = source.indexOf('    opened = true;\n    return handle;');
const caught = source.indexOf('    catch (error) {');
ok('9 the absence check comes before the probe is remembered', absent !== -1 && remember > absent, absent + ' / ' + remember);
ok('10 the probe is remembered after the failure path, not inside the try', caught !== -1 && remember > caught, String(caught));
ok('11 the reason is written down', /not there yet is not a verdict/u.test(source));
ok('12 the first call no longer remembers before it looks', !/    opened = true;\n    try \{/u.test(source));

forgetFoldStore();
try {
    rmSync(scratch, { recursive: true, force: true });
}
catch (error) {
    console.log('note: the scratch store stayed at ' + scratch + ' (' + error.code + ')');
}
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
