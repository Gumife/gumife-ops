/**
 * `uninstall` reports what it can and says what it could not read.
 *
 * The module documented "an unreadable entry reports zero rather than failing the
 * report", but only `lstatSync` was guarded: a directory listing that returned
 * EACCES aborted the whole report. These checks pin the documented behaviour, and
 * the honesty of the wording: unreadable is never printed as empty.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commandUninstall, contentsOf, formatBytes, listDirectory, measure, presenceOf, reportDirectory } from '../../lib/cli/uninstall.js';

let passed = 0;
const failures = [];
const ok = (name, condition, detail = '') => {
    if (condition) { passed += 1; return; }
    failures.push(name + (detail ? ': ' + detail : ''));
};

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const source = fs.readFileSync(path.join(ROOT, 'lib', 'cli', 'uninstall.js'), 'utf8');

const capture = (run) => {
    const lines = [];
    const log = console.log, error = console.error;
    console.log = (...args) => { lines.push(args.join(' ')); };
    console.error = (...args) => { lines.push(args.join(' ')); };
    try { return { value: run(), text: lines.join('\n') }; }
    finally { console.log = log; console.error = error; }
};

/** Refuse to list one exact path, leaving every other call alone. */
const denyListing = (target, run) => {
    const original = fs.readdirSync;
    fs.readdirSync = function denying(dir, ...rest) {
        if (path.resolve(String(dir)) === path.resolve(target)) {
            throw Object.assign(new Error('EACCES: permission denied, scandir ' + String(dir)), { code: 'EACCES' });
        }
        return original.call(fs, dir, ...rest);
    };
    try { return run(); }
    finally { fs.readdirSync = original; }
};

const tree = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uninstall-report-'));
    fs.mkdirSync(path.join(root, 'shells'));
    fs.writeFileSync(path.join(root, 'shells', 'bash.bin'), Buffer.alloc(2048, 1));
    fs.writeFileSync(path.join(root, 'receipt.json'), Buffer.alloc(100, 1));
    return root;
};

// --- a readable tree is still reported exactly as before ----------------------
const readable = tree();
{
    const { rows, error } = contentsOf(readable);
    ok('1 a readable listing has no error', error === undefined);
    ok('2 directories sort before files', rows.map(row => row.name).join(',') === 'shells' + path.sep + ',receipt.json', rows.map(row => row.name).join(','));
    ok('3 directory bytes include their children', rows[0].bytes === 2048, String(rows[0].bytes));
    ok('4 measure sums a tree', measure(readable) === 2148, String(measure(readable)));
    const report = capture(() => reportDirectory('probe', readable));
    ok('5 a readable report lists the entries', report.text.includes('receipt.json (100 B)'), report.text);
    ok('6 a readable report says nothing about unreadable', !report.text.includes('not readable'), report.text);
    ok('7 a readable report is not flagged', report.value.unreadable === undefined);
}

// --- an unreadable directory no longer aborts the report ---------------------
{
    let threw = '';
    let result;
    try { result = denyListing(readable, () => contentsOf(readable)); }
    catch (error) { threw = String(error && error.message); }
    ok('8 contentsOf does not throw on EACCES', threw === '', threw);
    ok('9 contentsOf reports the reason', result?.error?.code === 'EACCES', String(result?.error?.code));
    ok('10 contentsOf returns no rows instead of inventing them', Array.isArray(result?.rows) && result.rows.length === 0);

    let measured = -1;
    threw = '';
    try { measured = denyListing(readable, () => measure(readable)); }
    catch (error) { threw = String(error && error.message); }
    ok('11 measure does not throw on EACCES', threw === '', threw);
    ok('12 measure reports zero for what it could not read', measured === 0, String(measured));

    const report = capture(() => denyListing(readable, () => reportDirectory('probe', readable)));
    ok('13 the report names the failure', /contents:\s+\(not readable: EACCES/u.test(report.text), report.text);
    ok('14 the report never calls an unreadable directory empty', !report.text.includes('(empty)'), report.text);
    ok('15 the report does not print a total it cannot know', report.text.includes('at least 0 B'), report.text);
    ok('16 the report is flagged unreadable', report.value.unreadable === true);
}

// --- one unreadable child does not hide its siblings -------------------------
{
    const mixed = tree();
    fs.mkdirSync(path.join(mixed, 'locked'));
    fs.writeFileSync(path.join(mixed, 'locked', 'hidden.bin'), Buffer.alloc(4096, 1));
    const denied = path.join(mixed, 'locked');
    const bytes = denyListing(denied, () => measure(mixed));
    ok('17 a locked child is counted as zero, not as an error', bytes === 2148, String(bytes));
    const { rows, error } = denyListing(denied, () => contentsOf(mixed));
    ok('18 the parent listing still succeeds', error === undefined);
    ok('19 the locked child appears with zero bytes', rows.some(row => row.name.startsWith('locked') && row.bytes === 0), JSON.stringify(rows));
    fs.rmSync(mixed, { recursive: true, force: true });
}

// --- listDirectory is the single place that reads a directory ----------------
{
    ok('20 listDirectory reports entries and no error', (() => { const listed = listDirectory(readable); return listed.error === undefined && listed.entries.length === 2; })());
    ok('21 exactly one listing call exists in the module', (source.match(/fs\.readdirSync\(/gu) ?? []).length === 1, String((source.match(/fs\.readdirSync\(/gu) ?? []).length));
    ok('22 that call sits inside a guard', /export function listDirectory\(dir\) \{\n\s+try \{\n\s+return \{ entries: fs\.readdirSync\(dir, \{ withFileTypes: true \}\) \};\n\s+\}\n\s+catch \(error\) \{\n\s+return \{ entries: \[\], error \};/u.test(source));
}

// --- the command itself survives the same condition -------------------------
{
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'uninstall-home-'));
    const managed = path.join(home, 'dsh-ops');
    fs.mkdirSync(managed, { recursive: true });
    fs.writeFileSync(path.join(managed, 'receipt.json'), Buffer.alloc(64, 1));
    const previous = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    try {
        const locked = capture(() => denyListing(managed, () => commandUninstall({ yes: false, purgeFastctx: false, dryRun: false })));
        ok('23 the command exits 0 when it cannot list the managed directory', locked.value === 0, String(locked.value));
        ok('24 the command still prints its report', locked.text.includes('dsh-ops uninstall'), locked.text);
        ok('25 the command says the size is unknown', locked.text.includes('its full size is unknown'), locked.text);
        ok('26 the command does not claim the directory is empty', !locked.text.includes('(empty)'), locked.text);
        const open = capture(() => commandUninstall({ yes: false, purgeFastctx: false, dryRun: false }));
        ok('27 the same command reports bytes when it can read', open.text.includes('would remove this directory and its'), open.text);
    }
    finally {
        if (previous === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = previous;
        fs.rmSync(home, { recursive: true, force: true });
    }
}

// --- a missing directory is still reported as missing ----------------------
{
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'uninstall-missing-'));
    const report = capture(() => reportDirectory('probe', path.join(empty, 'absent')));
    ok('28 a missing directory is still named as missing', report.value.missing === true && report.text.includes('does not exist'), report.text);
    fs.rmSync(empty, { recursive: true, force: true });
}

ok('29 formatBytes keeps its shape', formatBytes(2048) === '2.0 kB' && formatBytes(512) === '512 B', formatBytes(2048) + '/' + formatBytes(512));

// --- present but unreadable is not the same as absent ----------------------
{
    const present = fs.mkdtempSync(path.join(os.tmpdir(), 'uninstall-unreadable-'));
    const readableKind = presenceOf(present).kind;
    const original = fs.statSync;
    fs.statSync = function throwing(target, ...rest) {
        if (path.resolve(String(target)) === path.resolve(present))
            throw Object.assign(new Error('EACCES: permission denied, stat ' + String(present)), { code: 'EACCES' });
        return original.call(fs, target, ...rest);
    };
    try {
        ok('30 a readable path is a directory', readableKind === 'directory', String(readableKind));
        const report = capture(() => reportDirectory('probe', present));
        ok('31 an unreadable directory is named as unreadable', report.text.includes('(not readable: EACCES'), report.text);
        ok('32 it is not claimed absent', !report.text.includes('does not exist'), report.text);
        ok('33 it still counts as present, so a removal is attempted', report.value.missing === false && report.value.unreadable === true, JSON.stringify(report.value));
        ok('34 presenceOf names the unreadable case', presenceOf(present).kind === 'unreadable');
    }
    finally {
        fs.statSync = original;
        fs.rmSync(present, { recursive: true, force: true });
    }
}
ok('35 a file is not a directory', presenceOf(path.join(ROOT, 'package.json')).kind === 'other');
ok('36 an absent path is missing', presenceOf(path.join(ROOT, 'no-such-entry-for-this-check')).kind === 'missing');
ok('37 the report asks whether it is present, not whether it "exists"', !source.includes('if (!fs.existsSync(dir))') && source.includes('const presence = presenceOf(dir);'));

fs.rmSync(readable, { recursive: true, force: true });
console.log('=== ' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) { for (const failure of failures) console.log('FAIL ' + failure); process.exitCode = 1; }
