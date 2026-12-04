/**
 * A confined command must not die because the sandbox's own temp directory went missing.
 *
 * The provider builds `--temp <dir>` into the argv it returns and remembers the path; deleting that
 * directory used to wedge every later command in the session with exit 127 and a message blaming the
 * runtime. `ensureConfinedTemp` puts the directory back only when it is a direct child of the system
 * temporary root, and these checks pin both the helper and the two places that call it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureConfinedTemp } from '../../lib/shells/confined-temp.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const BASE = path.join(ROOT, '..', '.scratch');
fs.mkdirSync(BASE, { recursive: true });
const sandbox = fs.mkdtempSync(path.join(BASE, 'confined-temp-'));
const argvFor = (root, sid = "S-1-4-1234-5678-1") =>
    ['windows-acl-run', '--temp', root, '--temp-write-sid', sid, '--', 'bash', '-c', 'true'];

try {
    // 1. Nothing to do when the argv carries no cache grant at all.
    ok('1 an argv without --temp is left alone', ensureConfinedTemp(['bash', '-c', 'true']).ensured === false);
    ok('2 a missing separator is not a cache grant', ensureConfinedTemp(['windows-acl-run', '--temp', sandbox]).ensured === false);
    ok('3 a malformed write SID is not a cache grant', ensureConfinedTemp(['windows-acl-run', '--temp', path.join(sandbox, 'dsh-aaaaaa'), '--temp-write-sid', 'S-1-5-21-1', '--', 'x']).ensured === false);

    // 4. Present directory: report it, do not touch it.
    const present = path.join(sandbox, 'dsh-present');
    fs.mkdirSync(present);
    const kept = ensureConfinedTemp(argvFor(present), { tempRoot: sandbox });
    ok('4 a directory that exists is reported as present', kept.ensured === false && kept.present === true, JSON.stringify(kept));

    // 5. Missing directory under the temp root: recreate it.
    const missing = path.join(sandbox, 'dsh-missing');
    const made = ensureConfinedTemp(argvFor(missing), { tempRoot: sandbox });
    ok('5 a missing directory is recreated', made.ensured === true, JSON.stringify(made));
    ok('6 the recreated path is a real directory', fs.lstatSync(missing).isDirectory());

    // 7. Anywhere else is refused, without touching the filesystem.
    const outside = path.join(BASE, 'dsh-elsewhere-' + process.pid);
    let mkdirCalls = 0;
    const refused = ensureConfinedTemp(argvFor(outside), { tempRoot: sandbox, exists: () => false, mkdir: () => { mkdirCalls += 1; } });
    ok('7 a root outside the system temp root is refused', refused.ensured === false && /not a direct child/u.test(refused.error ?? ''), JSON.stringify(refused));
    ok('8 a refused root is never created', mkdirCalls === 0, String(mkdirCalls));

    // 9. Traversal that resolves out of the temp root is refused too.
    const traversal = path.join(sandbox, '..', 'dsh-escape');
    const escaped = ensureConfinedTemp(argvFor(traversal), { tempRoot: sandbox, exists: () => false, mkdir: () => { mkdirCalls += 1; } });
    ok('9 traversal out of the temp root is refused', escaped.ensured === false && mkdirCalls === 0, JSON.stringify(escaped));

    // 10. A failing mkdir is reported, not thrown.
    const failing = ensureConfinedTemp(argvFor(path.join(sandbox, 'dsh-failing')), { tempRoot: sandbox, exists: () => false, mkdir: () => { throw new Error('disk full'); } });
    ok('10 a failed mkdir returns the reason', failing.ensured === false && /disk full/u.test(failing.error ?? ''), JSON.stringify(failing));

    // 11. Something that is not a directory is not accepted as a cache root.
    const file = path.join(sandbox, 'dsh-file');
    fs.writeFileSync(file, 'x');
    const notDir = ensureConfinedTemp(argvFor(file), { tempRoot: sandbox, exists: () => false, mkdir: () => {} });
    ok('11 a non-directory is refused', notDir.ensured === false && /not a regular directory/u.test(notDir.error ?? ''), JSON.stringify(notDir));

    // Static gates: both launchers restore the directory after confining, never before.
    const shell = read('lib/shells/session-execution.js');
    const jobs = read('lib/execution/jobs.js');
    ok('12 the session launcher imports the helper', /import \{ ensureConfinedTemp \} from '\.\/confined-temp\.js';/u.test(shell));
    ok('13 the job launcher imports the helper', /import \{ ensureConfinedTemp \} from '\.\.\/shells\/confined-temp\.js';/u.test(jobs));
    const shellOrder = [shell.indexOf('sandbox.confine('), shell.indexOf('ensureConfinedTemp(confinement.argv)'), shell.indexOf('return confinement?.argv ?? argv;')];
    ok('14 the session launcher restores between confine and spawn', shellOrder[0] > 0 && shellOrder[0] < shellOrder[1] && shellOrder[1] < shellOrder[2], JSON.stringify(shellOrder));
    const jobsOrder = [jobs.indexOf('sandbox.confine('), jobs.indexOf('ensureConfinedTemp(confined.argv)'), jobs.indexOf('argv = confined.argv;')];
    ok('15 the job launcher restores before handing argv on', jobsOrder[0] > 0 && jobsOrder[0] < jobsOrder[1] && jobsOrder[1] < jobsOrder[2], JSON.stringify(jobsOrder));
    ok('16 a restored directory is reported once', (shell.match(/recreated the sandbox temporary directory/gu) ?? []).length === 1 && (jobs.match(/recreated the sandbox temporary directory/gu) ?? []).length === 1);
}
finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
}

console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log("FAIL " + failure); process.exitCode = 1; }
