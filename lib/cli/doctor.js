/**
 * `dsh-ops doctor`: one read-only pass over everything this plugin writes at run time.
 *
 * Each subsystem reports where it is instead of staying silent when it is wrong: the resident
 * worker's counters, the capability cache, the payload receipt, the cache and disk inventories,
 * the publication ledger and the delivery gate's verdicts. The point is not a green light; it is
 * that a red one names the check and the command that fixes it.
 *
 * Nothing here writes, deletes or spawns a worker. A check that cannot read its input says so
 * with state "skip" rather than passing quietly.
 *
 * @module dsh-ops/cli/doctor
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT, dshHome } from '../paths.js';
import { cacheFile } from '../execution/capability-cache.js';
import { gateLogTarget } from '../delivery-gate/verdict-log.js';
import { healthFile } from '../execution/resident-health.js';
import { readSmoke, smokeFile } from '../execution/host-smoke.js';
import { presetSourceFile, readPresetSource } from '../presets/preset-source.js';
import { publicationTarget } from '../publication/publication-ledger.js';
import { diskStatus } from '../disk/status.js';
import { cacheInventory } from './cache-reclaim.js';
import { counted, kindOf } from './shape.js';

export const DOCTOR_SCHEMA = 'dsh-ops/doctor@1';
/** Cache bytes that are worth reclaiming before an operator should hear about it. */
const CACHE_WARN_BYTES = 512 * 1024 * 1024;
/** Disk bytes that are worth reclaiming before an operator should hear about it. */
const DISK_WARN_BYTES = 1024 * 1024 * 1024;
/** Ledger and gate records older than this do not count as a current problem. */
const RECENT_MS = 24 * 60 * 60 * 1000;
/** A resident snapshot older than this was probably written by a host that has since stopped. */
const STALE_MS = 30 * 60 * 1000;
const LEDGER_TAIL = 200;
const GATE_TAIL = 50;
const VERDICTS_OK = Object.freeze(['pass', 'skipped', 'throttled', 'unchanged']);

const humanBytes = (bytes) => {
    if (!Number.isFinite(bytes) || bytes < 0)
        return 'unknown';
    if (bytes < 1024)
        return String(bytes) + ' B';
    const units = ['kB', 'MB', 'GB', 'TB'];
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit += 1;
    }
    return (value < 10 ? value.toFixed(1) : String(Math.round(value))) + ' ' + units[unit];
};

const oneLine = (text) => String(text).replace(/\s+/gu, ' ').trim();

/** One check: a stable id, a state, what was read, and what to do next when it is not ok. */
function verdict(id, state, detail, action) {
    return { id, state, detail: oneLine(detail), ...(action === undefined ? {} : { action }) };
}

function readText(file) {
    try {
        return { text: readFileSync(file, 'utf8') };
    }
    catch (error) {
        return { error: error?.code === 'ENOENT' ? 'missing' : String(error?.message ?? error) };
    }
}

function readJson(file) {
    const read = readText(file);
    if (read.error !== undefined)
        return { error: read.error };
    try {
        return { value: JSON.parse(read.text) };
    }
    catch (error) {
        return { error: 'unparsable JSON: ' + String(error?.message ?? error) };
    }
}

function sha256File(file) {
    try {
        return createHash('sha256').update(readFileSync(file)).digest('hex');
    }
    catch (error) {
        return { error: error?.code === 'ENOENT' ? 'missing' : String(error?.message ?? error) };
    }
}

/** The last records of an append-only file, parsed where possible. */
function tailRecords(file, limit) {
    const read = readText(file);
    if (read.error !== undefined)
        return { error: read.error };
    const lines = read.text.split('\n').filter((line) => line.trim() !== '');
    const tail = lines.slice(-limit);
    const records = [];
    let broken = 0;
    for (const line of tail) {
        try {
            records.push(JSON.parse(line));
        }
        catch {
            broken += 1;
        }
    }
    return { records, broken, total: lines.length };
}

/** Does the payload on disk match the receipt that shipped beside it? */
function payloadCheck({ packageRoot, platform, arch }) {
    const target = platform + '-' + arch;
    const receiptFile = path.join(packageRoot, 'runtime', target, 'provenance.json');
    const receipt = readJson(receiptFile);
    if (receipt.error === 'missing')
        return verdict('payload', 'warn', 'no receipt for ' + target, 'This build shipped no provenance for this target; see docs/PROVENANCE.md.');
    if (receipt.error !== undefined)
        return verdict('payload', 'fail', receiptFile + ': ' + receipt.error, 'The receipt is damaged; reinstall this version.');
    const value = receipt.value ?? {};
    const executable = typeof value.executable === 'string' && value.executable !== '' ? value.executable : 'dsh-ops-worker.exe';
    const binary = path.join(packageRoot, 'runtime', target, executable);
    const expected = typeof value.sha256 === 'string' ? value.sha256.toLowerCase() : undefined;
    if (expected === undefined)
        return verdict('payload', 'fail', 'the receipt records no sha256', 'Reinstall this version: the receipt is incomplete.');
    const actual = sha256File(binary);
    if (typeof actual !== 'string')
        return verdict('payload', 'fail', executable + ' ' + actual.error + ' but the receipt expects ' + expected.slice(0, 12), 'Reinstall this version or rebuild with scripts/build-native-worker.sh.');
    if (actual.toLowerCase() !== expected)
        return verdict('payload', 'fail', executable + ' is ' + actual.slice(0, 12) + ', the receipt says ' + expected.slice(0, 12), 'Rebuild with scripts/build-native-worker.sh and update the receipt.');
    const pkg = readJson(path.join(packageRoot, 'package.json'));
    const version = pkg.value?.version;
    if (typeof value.version === 'string' && typeof version === 'string' && value.version !== version)
        return verdict('payload', 'fail', 'the receipt says version ' + value.version + ', package.json says ' + version, 'The payload belongs to another release: rebuild or reinstall.');
    return verdict('payload', 'ok', target + ' ' + String(value.version ?? version ?? 'unknown') + ', sha256 ' + expected.slice(0, 12) + ' matches the receipt');
}

/** Is the capability cache current, stale, or quietly switching a channel off? */
function capabilitiesCheck({ env }) {
    const file = cacheFile(env);
    if (file === undefined)
        return verdict('capabilities', 'skip', 'no capability cache in this process (test or unset home)', undefined);
    const read = readJson(file);
    if (read.error === 'missing')
        return verdict('capabilities', 'skip', 'no cache yet: the first call probes the payload', undefined);
    if (read.error !== undefined)
        return verdict('capabilities', 'fail', file + ': ' + read.error, 'Delete it: the next call re-probes and rewrites it.');
    // The file is one flat map: binary sha256 -> { serve, bash, at }. A wrapper key would
    // make every cache look empty, which is why the shape is read from what the writer stores.
    const entries = read.value !== null && typeof read.value === 'object' ? read.value : {};
    const keys = Object.keys(entries);
    if (keys.length === 0)
        return verdict('capabilities', 'warn', 'the cache file holds no entries', 'Delete it: the next call re-probes and rewrites it.');
    let withoutBash = 0;
    let bashOff = 0;
    let serveOff = 0;
    for (const key of keys) {
        const entry = entries[key] ?? {};
        // A missing value and a value that is not a boolean are both "this entry cannot say
        // whether bash is on". The old guard used `&&`, so a corrupted `bash: "many"` matched
        // neither branch and the check called it healthy.
        if (entry.bash !== true && entry.bash !== false)
            withoutBash += 1;
        else if (entry.bash === false)
            bashOff += 1;
        if (entry.serve === false)
            serveOff += 1;
    }
    if (bashOff > 0)
        return verdict('capabilities', 'warn', bashOff + ' of ' + keys.length + ' cached binaries have the bash channel off', 'Run one shell command: a stale "false" is re-probed, or delete ' + file + ' to force a fresh probe.');
    if (withoutBash > 0)
        return verdict('capabilities', 'warn', withoutBash + ' of ' + keys.length + ' entries predate the bash channel', 'Run one shell command: the entry is re-probed and rewritten.');
    if (serveOff > 0)
        return verdict('capabilities', 'warn'

, serveOff + ' of ' + keys.length + ' cached binaries do not serve frames', 'Expected on non-win32 payloads; on win32 rebuild the worker with scripts/build-native-worker.sh.');
    return verdict('capabilities', 'ok', keys.length + ' binaries cached, frames and bash enabled');
}

/** A fallback older than the reporting window is history, not a current problem. */
function recentFallback(state, now) {
    const at = Date.parse(String(state?.lastAt ?? ''));
    return Number.isFinite(at) ? now - at <= RECENT_MS : true;
}

/** Is the resident path in use, and was anything left behind by the last host? */
function residentCheck({ env, now }) {
    const file = healthFile(env);
    if (file === undefined)
        return verdict('resident', 'skip', 'no health file in this process (test or unset home)', undefined);
    const read = readJson(file);
    if (read.error === 'missing')
        return verdict('resident', 'skip', 'no snapshot yet: no host has used the resident path', undefined);
    if (read.error !== undefined)
        return verdict('resident', 'fail', file + ': ' + read.error, 'Delete it: the host rewrites the snapshot on the next frame.');
    const snapshot = read.value ?? {};
    const channels = snapshot.channels ?? {};
    const names = Object.keys(channels);
    if (names.length === 0)
        return verdict('resident', 'warn', 'the snapshot records no channel', 'Run one read and one shell command, then check again.');
    const parts = [];
    const problems = [];
    for (const name of names) {
        const state = channels[name] ?? {};
        const frames = Number(state.frames ?? 0);
        const fallbacks = Number(state.fallbacks ?? 0);
        // `Number('many')` is NaN, and printing `NaN frames` told the operator a fact about a
        // snapshot that carries none: an unreadable count is a damaged record, said out loud.
        if (!Number.isFinite(frames) || !Number.isFinite(fallbacks)) {
            problems.push(name + ' records no frame count (' + JSON.stringify(state.frames ?? null) + ')');
            continue;
        }
        // "unused" is a channel nothing has asked for yet - a fresh host, not a host that fell
        // back. Printing ONE-SHOT for it made every restart warn about a path that had not run.
        // 'parent' is the other fast path: a shell kept alive between calls. It shares the channel
        // with the resident worker, so before it reported, a host using it was called one-shot.
        const label = state.path === 'resident' ? 'resident'
            : state.path === 'parent' ? 'parent shell'
                : state.path === 'unused' ? 'unused' : 'ONE-SHOT';
        parts.push(name + ' ' + label + ' (' + frames + ' frames, ' + fallbacks + ' fallbacks)');
        if (state.path !== 'resident' && state.path !== 'parent' && state.path !== 'unused')
            problems.push(name + ' is on the host one-shot path' + (state.lastReason === undefined ? '' : ' (last: ' + String(state.lastReason) + ')'));
        else if (fallbacks > 0 && state.lastReason !== undefined && recentFallback(state, now))
            problems.push(name + ' fell back ' + fallbacks + ' time(s), last: ' + String(state.lastReason));
    }
    const at = Date.parse(String(snapshot.at ?? ''));
    const age = Number.isFinite(at) ? now - at : undefined;
    if (age !== undefined && age > STALE_MS)
        problems.push('the snapshot is ' + Math.round(age / 60000) + ' min old: the host that wrote it may have stopped');
    const detail = parts.join(', ') + (snapshot.pid === undefined ? '' : ' from pid ' + String(snapshot.pid));
    if (problems.length > 0)
        return verdict('resident', 'warn', detail + '; ' + problems.join('; '), 'Read the reason with: dsh-ops resident');
    return verdict('resident', 'ok', detail);
}

/**
 * Did the mount prove the frame path, and if not, which step failed?
 *
 * The resident snapshot answers "was the fast path used", never "could it have been": a client
 * that fails its probe records fallbacks and looks like a busy host. This record is the mount
 * saying yes or no, with the step that broke.
 */
function smokeCheck({ env, home }) {
    const file = smokeFile({ ...env, DSH_HOME: home });
    if (file === undefined)
        return verdict("smoke", "skip", "recording is off for this process (DSH_OPS_SMOKE_FILE=off)", undefined);
    const result = readSmoke(file);
    if (result.record === undefined) {
        if (result.error === "missing")
            return verdict("smoke", "skip", "no mount record yet: no host has mounted this build", "Restart the host: the proof runs once per mount.");
        return verdict("smoke", "warn", "the mount record cannot be read: " + result.error, "Run: dsh-ops smoke; delete the file to have the next mount rewrite it.");
    }
    const record = result.record;
    if (typeof record.skipped === "string")
        return verdict("smoke", "skip", record.skipped, undefined);
    if (record.ok === true)
        return verdict("smoke", "ok", "the mount proved the frame path in " + String(record.totalMs ?? 0) + " ms (" + String(record.steps?.length ?? 0) + " steps, written " + String(record.at) + ")");
    const bad = (record.steps ?? []).find((entry) => entry?.ok !== true);
    const why = bad === undefined ? String(record.error ?? "not ok") : String(bad.step) + ": " + String(bad.error ?? "no reason recorded");
    return verdict("smoke", "warn", "the mount proof failed - " + why, "Run: dsh-ops smoke. A spawn failure means the host service is not callable from here; a frame failure means the payload predates --serve.");
}

/** Anything worth reclaiming? */
function cacheCheck({ home, now, tmpRoot }) {
    const inventory = cacheInventory({ home, now, ...(tmpRoot === undefined ? {} : { tmpRoot }) });
    const reclaimable = Number(inventory?.totals?.reclaimableBytes ?? 0);
    const files = Number(inventory?.totals?.files ?? 0);
    if (reclaimable >= CACHE_WARN_BYTES)
        return verdict('cache', 'warn', humanBytes(reclaimable) + ' reclaimable in ' + files + ' files', 'dsh-ops cache reclaim --all --all-hosts-stopped');
    return verdict('cache', 'ok', humanBytes(reclaimable) + ' reclaimable in ' + files + ' files');
}

/** Did anything fail to publish in the last day? */
function ledgerCheck({ env, now }) {
    const file = publicationTarget(env);
    if (file === undefined)
        return verdict('ledger', 'skip', 'the ledger is switched off for this process', undefined);
    const read = tailRecords(file, LEDGER_TAIL);
    if (read.error === 'missing')
        return verdict('ledger', 'skip', 'no ledger yet: no host has written one', undefined);
    if (read.error !== undefined)
        return verdict('ledger', 'fail', file + ': ' + read.error, 'Check the file permissions; the ledger is append-only.');
    const recent = read.records.filter((record) => {
        const at = Date.parse(String(record?.at ?? ''));
        return Number.isFinite(at) ? now - at <= RECENT_MS : true;
    });
    const errors = recent.filter((record) => record?.kind === 'error');
    const unexpected = errors.filter((record) => !expectedRefusal(record));
    const expected = errors.length - unexpected.length;
    if (unexpected.length > 0) {
        const last = unexpected[unexpected.length - 1];
        return verdict('ledger', 'warn', unexpected.length + ' of ' + recent.length + ' recent records are errors'
            + (expected > 0 ? ' (' + expected + ' expected teardown or read-only cleanup refusals not counted)' : '')
            + '; last ' + String(last?.layer ?? '?') + ':' + String(last?.site ?? '?') + ' ' + String(last?.reason ?? '?')
            + (typeof last?.note === 'string' && last.note !== '' ? ': ' + last.note : ''), 'Tail the ledger: ' + file);
    }
    if (expected > 0)
        return verdict('ledger', 'ok', recent.length + ' recent records, ' + expected + ' expected teardown or cleanup refusals in ' + Math.round(RECENT_MS / 3600000) + 'h');
    if (read.broken > 0)
        return verdict('ledger', 'warn', read.broken + ' of the last ' + LEDGER_TAIL + ' lines are not JSON', 'Tail the ledger: ' + file);
    return verdict('ledger', 'ok', recent.length + ' recent records, no errors in ' + Math.round(RECENT_MS / 3600000) + 'h');
}

/** Records that are by design, not failures.
 *
 * A read-only session still closes its result cache; the purge refuses and the refusal is recorded
 * (lib/kernel/result-lifecycle.js). Counting it as an error buries the errors that matter, so the
 * ledger check names it separately and keeps it visible in the detail line.
 */
function expectedRefusal(record) {
    if (record?.site === 'kernel:result' && record?.reason === 'cleanup-failed' && record?.action === 'read-only')
        return true;
    // A deferred pass that failed because its scope could no longer resolve services is the shutdown
    // signature, not a defect: every restart produces one. Only the producer can say so, and it
    // writes action: 'teardown' (lib/publication/deferred.js). A row without that field is counted
    // as an error: reading the meaning out of a message is a guess, and rows written before the
    // field existed age out of the window on their own.
    return record?.reason === 'deferred-failed' && record?.action === 'teardown';
}

/** What did the delivery gate say last? */
/** Which source answered for a preset, and when: this is why a mode mounted the way it did. */
function presetCheck({ env }) {
    const record = readPresetSource(env);
    if (record === undefined)
        return verdict('preset', 'skip', 'no preset-source record yet: no preset was resolved in a host that writes this file', undefined);
    const entries = Object.entries(record.sessions);
    if (entries.length === 0)
        return verdict('preset', 'skip', 'the preset-source record names no session', undefined);
    const newest = entries.sort((left, right) => (right[1]?.at ?? 0) - (left[1]?.at ?? 0))[0];
    const source = newest[1]?.source;
    // A record can be truncated, hand-edited or left over from another version. Reporting `ok`
    // with `?` in place of the source is worse than reporting damage: it answers a question the
    // file no longer contains.
    if (typeof source !== 'string' || source === '' || !Number.isFinite(newest[1]?.at))
        return verdict('preset', 'warn', presetSourceFile(env) + ' names no source for ' + String(newest[0]), 'Delete it: the next host that resolves a preset rewrites the record.');
    return verdict('preset', 'ok', source + ' answered for ' + newest[0] + ' at ' + new Date(newest[1].at).toISOString());
}
function gateCheck({ env }) {
    const file = gateLogTarget(env);
    const read = tailRecords(file, GATE_TAIL);
    if (read.error === 'missing')
        return verdict('gate', 'skip', 'no verdict yet: the gate has not run in a host that writes this file', undefined);
    if (read.error !== undefined)
        return verdict('gate', 'fail', file + ': ' + read.error, 'Check the file permissions; verdicts are append-only.');
    const last = read.records[read.records.length - 1];
    if (last === undefined)
        return verdict('gate', 'skip', 'the verdict file is empty', undefined);
    // A verdict that names the commit it judged answers "which code was this?" without recomputing
    // anything; verdicts written before the stamp existed simply carry no `head`.
    const head = typeof last.head === 'string' && last.head.length >= 7 ? ' on ' + last.head.slice(0, 7) : '';
    const text = 'last verdict ' + String(last.verdict ?? '?') + (last.reason === undefined ? '' : ' (' + String(last.reason) + ')') + (last.at === undefined ? '' : ' at ' + String(last.at)) + head;
    if (VERDICTS_OK.includes(last.verdict))
        return verdict('gate', 'ok', text);
    return verdict('gate', 'warn', text, 'Read docs/delivery-gate.md for the reason codes; a pass on the next turn clears it.');
}

/**
 * The disk line's text, including whatever caveat the walk itself reported.
 *
 * A walk that hits its entry cap reports lower bounds, and `disk status` prints that. A
 * summary that drops it turns a lower bound into a total, which is how 315 MB of 467 MB
 * read as "the footprint".
 * @param {object} report - a `diskStatus()` value.
 * @returns {string} bytes, files and reclaimable space, with a lower-bound note when needed
 */
export function diskSummary(report) {
    const bytes = Number(report?.totals?.bytes ?? 0);
    const files = Number(report?.totals?.files ?? 0);
    const reclaimable = Number(report?.totals?.reclaimableBytes ?? 0);
    const truncated = Array.isArray(report?.resources)
        ? report.resources.filter((row) => row?.truncated === true && Number(row?.count ?? 0) > 0).length
        : 0;
    // A row can understate without hitting the entry cap: the depth budget and an unreadable
    // directory both leave entries out and neither sets `truncated`.
    const skippedOnly = Array.isArray(report?.resources)
        ? report.resources.filter((row) => row?.truncated !== true && Number(row?.count ?? 0) > 0 && Number(row?.skippedCount ?? 0) > 0).length
        : 0;
    const parts = [];
    if (truncated > 0) parts.push(String(truncated) + (truncated === 1 ? ' walk' : ' walks') + ' hit the entry cap');
    if (skippedOnly > 0) parts.push(String(skippedOnly) + (skippedOnly === 1 ? ' walk' : ' walks') + ' skipped some entries');
    const suffix = parts.length === 0 ? '' : ' (lower bound: ' + parts.join('; ') + ')';
    return humanBytes(bytes) + ' in ' + files + ' files, ' + humanBytes(reclaimable) + ' reclaimable' + suffix;
}

/** How much does this plugin's disk footprint add up to? */
function diskCheck({ home, now, workspace }) {
    const report = diskStatus({ home, now: () => now, ...(workspace === undefined ? {} : { workspace }) });
    const reclaimable = Number(report?.totals?.reclaimableBytes ?? 0);
    if (reclaimable >= DISK_WARN_BYTES)
        return verdict('disk', 'warn', diskSummary(report), 'dsh-ops disk status');
    return verdict('disk', 'ok', diskSummary(report));
}

/**
 * Run every check and return the report.
 * @param options - env, home, packageRoot, platform, arch, now, tmpRoot and workspace, all
 * injectable for tests. With `quick: true` the two inventory walks (cache and disk) are skipped:
 * they are the only expensive checks, and a delivery gate that runs every turn should not walk
 * the disk to answer a question about a receipt.
 * @returns the report value.
 */
/**
 * The commit the report is about, and how many paths were modified in it.
 *
 * The plugin is what every check inspects, so "which code was this?" is a question the report
 * has to answer: two runs a week apart look identical while the answer moved underneath them.
 * A directory without git, or one whose HEAD is not a real oid, reports `none` rather than a guess.
 *
 * @param options - `root` (defaults to this package) and `git`, injectable for tests.
 * @returns {{ state: 'git', head: string, dirty: number } | { state: 'none' }} the stamp.
 */
export function sourceStamp({ root = PACKAGE_ROOT, git = gitPorcelain } = {}) {
    let text;
    try {
        text = git(root);
    }
    catch {
        return { state: 'none' };
    }
    if (typeof text !== 'string')
        return { state: 'none' };
    const oid = /^# branch\.oid (\S+)$/m.exec(text);
    if (oid === null || !/^[0-9a-f]{40}$/i.test(oid[1]))
        return { state: 'none' };
    const dirty = text.split('\n').filter(line => line !== '' && !line.startsWith('#')).length;
    return { state: 'git', head: oid[1], dirty };
}
/** `git status` text for a worktree, or null when the directory is not one. */
function gitPorcelain(root) {
    const result = spawnSync('git', ['status', '--porcelain=v2', '--branch', '--untracked-files=no'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 5000 });
    return result.status === 0 && typeof result.stdout === 'string' ? result.stdout : null;
}
export function doctorReport(options = {}) {
    const env = options.env ?? process.env;
    const home = path.resolve(options.home ?? dshHome(env));
    const now = options.now ?? Date.now();
    const shared = { env, home, now, packageRoot: path.resolve(options.packageRoot ?? PACKAGE_ROOT), platform: options.platform ?? process.platform, arch: options.arch ?? process.arch, tmpRoot: options.tmpRoot, workspace: options.workspace };
    const checks = [];
    const guard = (id, run) => {
        try {
            checks.push(run());
        }
        catch (error) {
            checks.push(verdict(id, 'fail', 'the check itself failed: ' + String(error?.message ?? error), 'This is a doctor bug; report it with the message above.'));
        }
    };
    guard('payload', () => payloadCheck(shared));
    guard('capabilities', () => capabilitiesCheck(shared));
    guard('resident', () => residentCheck(shared));
    guard('smoke', () => smokeCheck(shared));
    if (options.quick !== true)
        guard('cache', () => cacheCheck(shared));
    guard('ledger', () => ledgerCheck(shared));
    guard('gate', () => gateCheck(shared));
    if (options.quick !== true)
        guard('disk', () => diskCheck(shared));
    // Diagnosis, not a verdict: last, and out of `--quick`, so the per-turn gate does not grow a line
    // that can never warn.
    if (options.quick !== true)
        guard('preset', () => presetCheck(shared));
    const counts = { ok: 0, warn: 0, fail: 0, skip: 0 };
    for (const item of checks)
        counts[item.state] = (counts[item.state] ?? 0) + 1;
    const source = options.source !== undefined ? options.source : sourceStamp({ root: shared.packageRoot });
    return { schema: DOCTOR_SCHEMA, at: new Date(now).toISOString(), home, source, quick: options.quick === true, checks, summary: counts };
}

/**
 * Render one report for a terminal.
 * @param report - the report value.
 * @returns the text to print.
 */
export function renderDoctor(report) {
    const source = report?.source ?? { state: 'none' };
    const sourceLine = source.state === 'git'
        ? String(source.head).slice(0, 7) + (source.dirty === 0 ? ' clean' : ' ' + String(source.dirty) + ' changed')
        : 'none (not a git worktree)';
    const lines = ['dsh-ops doctor (' + String(report?.schema ?? DOCTOR_SCHEMA) + ')' + (report?.quick === true ? ' quick' : ''), '  home       ' + String(report?.home ?? '?'), '  source     ' + sourceLine];
    // The report is JSON a person can edit: a string here used to be iterated as its characters,
    // so the check line printed `undefined  undefined`, a row that was not in the file at all.
    const checks = report?.checks;
    if (checks !== undefined && !Array.isArray(checks))
        lines.push('  checks     the report keeps no check list (' + kindOf(checks) + '), so no state is claimed');
    else for (const item of checks ?? []) {
        if (item === null || typeof item !== 'object') {
            lines.push('  ' + 'unreadable'.padEnd(14) + ''.padEnd(6) + 'the entry is not a check (' + kindOf(item) + ')');
            continue;
        }
        lines.push('  ' + String(item.id ?? '?').padEnd(14) + String(item.state ?? '?').padEnd(6) + String(item.detail ?? ''));
        if (item.action !== undefined)
            lines.push('  ' + ''.padEnd(14) + ''.padEnd(6) + '-> ' + String(item.action));
    }
    const summary = report?.summary ?? {};
    const counts = ['ok', 'warn', 'fail', 'skip'].map((name) => (Number.isFinite(summary[name]) ? String(summary[name]) : '?') + ' ' + name).join(', ');
    lines.push('  ' + 'summary'.padEnd(14) + (Number(summary.fail ?? 0) > 0 ? 'FAIL' : 'ok').padEnd(6) + counts);
    return lines.join('\n');
}

/** 1 when any check failed; warnings are worth printing but not worth failing a script. */
export function doctorExitCode(report) {
    return Number(report?.summary?.fail ?? 0) > 0 ? 1 : 0;
}

/**
 * Run doctorReport and print it.
 * @param options - json, plus the same injection points as doctorReport.
 * @returns the process exit code.
 */
export function commandDoctor({ json = false, quick = false, ...options } = {}) {
    const scope = { ...options, quick };
    const report = doctorReport(scope);
    console.log(json ? JSON.stringify(report, null, 2) : renderDoctor(report));
    // The report is the output; the exit code is the verdict. A script that asks for JSON
    // must be able to gate on it exactly like a script that reads the text.
    return doctorExitCode(report);
}
