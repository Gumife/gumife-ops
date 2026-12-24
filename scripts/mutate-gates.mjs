#!/usr/bin/env node
/** Mutation check for the gates this repository relies on.
 *
 * A gate that never fails is decoration. Each entry breaks one thing on purpose, runs the gate
 * that is supposed to catch it, and demands a non-zero result; the file is restored in a finally
 * block and its sha256 is compared with the original. The tree must be clean before and after.
 *
 * Usage: node scripts/mutate-gates.mjs [--list] [--only <id>]
 * Exit: 0 every mutation was caught, 1 at least one survived, 2 the harness could not run
 * (dirty tree, missing anchor, failed restore).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { countAnchor, replaceAnchor } from './anchor-match.mjs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BACKUP_DIR = path.join(ROOT, 'native', 'target', 'mutate-backup-' + process.pid + '-' + Date.now());
const TMP = path.join(ROOT, 'native', 'target', 'mutate-tmp');
// The runner spawns `node --test` itself, so it needs the private home the suite harness gives its
// own children: measured 2026-12-17, a mutation pass wrote 16 fake-worker records into the
// operator's spawn trace.
const TEST_HOME = mkdtempSync(path.join(tmpdir(), 'dsh-ops-mutate-home-'));

/** Each entry: one deliberate break, and the gate that has to notice it. */
export const MUTATIONS = [
    {
        id: 'error-notice-dangling-fact',
        what: 'an error notice appends an empty fact list and ends with a dangling separator',
        file: 'lib/projections/native/render.js',
        find: "retry=${advice.retry}${observed ? `; ${observed}` : ''}.",
        replace: 'retry=${advice.retry}; ${observed}.',
        command: ['--test', 'test/local/error-notice-shape.test.mjs'],
        gate: 'error notices name what they know',
    },
    {
        id: 'import-resolution',
        what: 'a module imports a path that does not exist',
        file: 'lib/execution/files.js',
        find: "from './boundary.js'",
        replace: "from './boundary-gone.js'",
        command: ['--test', 'test/local/import-resolution.test.mjs'],
        gate: 'every relative import resolves',
    },
    {
        id: 'type-drift',
        what: 'a .d.ts declares a value the module does not export',
        file: 'lib/execution/files.d.ts',
        append: 'export declare const __staleProbe: number;\n',
        command: ['bin/check-types.mjs'],
        gate: 'Types agree with the runtime',
    },
    {
        id: 'tool-contracts',
        what: 'the generated contract document drifts from the catalogue',
        file: 'docs/tool-contracts.md',
        find: '| `grep` | file | resident | 否 |',
        replace: '| `grep` | file | resident | 是 |',
        command: ['bin/gen-tool-contracts.mjs', '--check'],
        gate: 'docs/tool-contracts.md matches the catalogue',
    },
    {
        id: 'golden-worker',
        what: 'a worker frame result changes shape',
        file: 'test/fixtures/golden/stat-file.json',
        find: '"lineCount": 3',
        replace: '"lineCount": 4',
        command: ['--test', 'test/local/golden-surfaces.test.mjs'],
        gate: 'golden samples match the worker surface',
        skipOn: "process.platform !== 'win32'",
    },
    {
        id: 'resident-null-snapshot-throws',
        what: 'a resident snapshot that is not an object is read as one again',
        file: 'lib/cli/resident.js',
        find: 'const channels = snapshot?.channels;',
        replace: 'const channels = snapshot.channels;',
        command: ['--test', 'test/local/state-shape-invariants.test.mjs'],
        gate: 'a damaged snapshot renders a report instead of throwing',
    },
    {
        id: 'resident-channels-trusted',
        what: 'the resident report iterates a channels field that is not a map again',
        file: 'lib/cli/resident.js',
        find: "const mapped = channels !== null && typeof channels === 'object' && !Array.isArray(channels);",
        replace: 'const mapped = true;',
        command: ['--test', 'test/local/resident-cli.test.mjs'],
        gate: 'a damaged snapshot names no channels it does not have',
    },
    {
        id: 'resident-frames-default-zero',
        what: 'a missing counter is rendered as zero again',
        file: 'lib/cli/shape.js',
        find: "return Number.isFinite(value) ? String(value) : 'unknown';",
        replace: 'return String(value ?? 0);',
        command: ['--test', 'test/local/resident-cli.test.mjs'],
        gate: 'a measurement this snapshot does not carry is not zero',
    },
    {
        id: 'smoke-steps-not-a-list',
        what: 'the smoke renderer trusts a non-list steps field again',
        file: 'lib/cli/smoke.js',
        find: 'if (!Array.isArray(record.steps))',
        replace: 'if (false)',
        command: ['--test', 'test/local/smoke-cli.test.mjs'],
        gate: 'a shaped-but-wrong smoke record is reported, not crashed on',
    },
    {
        id: 'help-flag-rejected',
        what: 'the usage block is unreachable through --help again',
        file: 'bin/dsh-ops.mjs',
        find: "argument === '--help' || argument === '-h'",
        replace: "argument === '--help-disabled' || argument === '-h-disabled'",
        command: ['--test', 'test/local/cli-help.test.mjs'],
        gate: 'asking the CLI what it does is not an error',
    },
    {
        id: 'spill-measures-characters',
        what: 'the spill budget counts UTF-16 characters again, so a CJK receipt stays inline',
        file: 'lib/execution/spill.js',
        find: 'return tokens > SPILL_THRESHOLD_TOKENS;',
        replace: 'return JSON.stringify(value).length > SPILL_THRESHOLD_CHARS;',
        command: ['--test', 'test/local/read-spill.test.mjs'],
        gate: 'the spill budget is a token estimate',
    },
    {
        id: 'terminate-without-escalation',
        what: 'a process that ignores terminate is recorded but never killed',
        file: 'lib/execution/host-smoke.js',
        find: '            if (typeof handle.kill === \"function\") {',
        replace: '            if (false) {',
        command: ['--test', 'test/local/host-smoke.test.mjs'],
        gate: 'that is recorded',
    },
    {
        id: 'move-cross-volume-allowed',
        what: 'a cross-volume move reaches the native layer and answers with a bare errno',
        file: 'lib/execution/files.js',
        find: '    if (from.toLowerCase() === to.toLowerCase())',
        replace: '    if (true)',
        command: ['--test', 'test/local/move-cross-volume.test.mjs'],
        gate: 'two volumes name both roots',
    },
    {
        id: 'rm-empty-operand-allowed',
        what: 'an rm call with an empty operand reaches the shell',
        file: 'lib/shells/tool.js',
        find: "    if (typeof command !== 'string' || command === '')",
        replace: '    if (true)',
        command: ['--test', 'test/local/rm-empty-operand.test.mjs'],
        gate: 'empty operand is refused',
    },
    {
        id: 'resident-stale-hidden',
        what: 'a snapshot from a dead host is rendered as current',
        file: 'lib/cli/resident.js',
        find: '    if (options.stale === true)',
        replace: '    if (false)',
        command: ['--test', 'test/local/resident-stale-snapshot.test.mjs'],
        gate: 'marked stale',
    },
    {
        id: 'cargo-falls-back-silently',
        what: 'an explicit DSH_OPS_CARGO that is missing falls through to another toolchain',
        file: 'lib/rust.js',
        find: "            tried.push(`${candidate.source}: ${candidate.file} (missing)`);\n            // An explicitly chosen toolchain that is not there is the operator's error, not an\n            // invitation to build with whatever cargo happens to exist next on the list: this\n            // module exists to report the exact toolchain that produced the binary.\n            if (candidate.source === CARGO_ENV)",
        replace: "            tried.push(`${candidate.source}: ${candidate.file} (missing)`);\n            if (false)",
        command: ['--test', 'test/local/rust-discovery.test.mjs'],
        gate: 'fails instead of falling back',
    },
    {
        id: 'digest-weakmap-key',
        what: 'the digest keys its prepared answers in a WeakMap',
        file: 'lib/shells/json-digest.js',
        find: '    const prepared = new Map();',
        replace: '    const prepared = new WeakMap();',
        command: ['--test', 'test/local/json-digest.test.mjs'],
        gate: 'whatever the token is',
    },
    {
        id: 'spill-report-ignores-json',
        what: 'the spill report prints prose when --json was asked for',
        file: 'lib/cli/bash-runtime.js',
        find: '    if (options.json === true) {',
        replace: '    if (false) {',
        command: ['--test', 'test/local/spill-report-cli.test.mjs'],
        gate: 'degraded, not as an empty ledger',
    },
    {
        id: 'prepare-throws-sync',
        what: 'a missing workspace root escapes as a synchronous throw',
        file: 'lib/workspace-preparation.js',
        find: '        return Promise.reject(new Error(`the workspace root ${policy.workspaceRoot} cannot be resolved (${code}); no ACL preparation was attempted`));',
        replace: '        throw new Error(`the workspace root ${policy.workspaceRoot} cannot be resolved (${code}); no ACL preparation was attempted`);',
        command: ['--test', 'test/local/workspace-preparation.test.mjs'],
        gate: 'rejects instead of throwing',
    },
    {
        id: 'ledger-trusts-relative-path',
        what: 'the ledger records a path that is not absolute',
        file: 'lib/shells/spill-ledger.js',
        find: "if (typeof input.path !== 'string' || input.path === '' || !path.isAbsolute(input.path))",
        replace: "if (typeof input.path !== 'string' || input.path === '')",
        command: ['--test', 'test/local/spill-ledger.test.mjs'],
        gate: 'not an absolute path is ignored',
    },
    {
        id: 'spill-window-inclusive',
        what: 'the retention window includes a file exactly at the cutoff',
        file: 'lib/shells/spill-retention.js',
        find: "const expired = options.retentionMs === null ? [] : sorted.filter(item => item.mtimeMs < cutoff);",
        replace: "const expired = options.retentionMs === null ? [] : sorted.filter(item => item.mtimeMs <= cutoff);",
        command: ['--test', 'test/local/spill-retention-sweep.test.mjs'],
        gate: 'exactly the window old is kept',
    },
    {
        id: 'partial-completion-failed',
        what: 'a stored failed flag outranks a partial status',
        file: 'lib/kernel/tool-usage.js',
        find: '        const failed = !partial && (row.failed === true || (!planned && row.ok !== true));',
        replace: '        const failed = row.failed === true || (!partial && !planned && row.ok !== true);',
        command: ['--test', 'test/local/usage-partial-completion.test.mjs'],
        gate: 'read back as partial',
    },
    {
        id: 'uninstall-json-ignored',
        what: 'uninstall accepts --json and prints prose',
        file: 'bin/dsh-ops.mjs',
        find: "      if (values.json === true) {",
        replace: '      if (false) {',
        command: ['--test', 'test/local/cli-json-flag.test.mjs'],
        gate: 'uninstall refuses --json',
    },
    {
        id: 'temp-artefacts-unmeasured',
        what: 'the uninstall report counts spill directories but never their files',
        file: 'lib/cli/uninstall.js',
        find: '        for (const file of files.entries) {',
        replace: '        for (const file of []) {',
        command: ['--test', 'test/local/uninstall-temp-artefacts.test.mjs'],
        gate: 'are counted, and decoys are not',
    },
    {
        id: 'cut-splits-surrogate',
        what: 'the trace cuts the command inside a character',
        file: 'lib/shells/persistent-bash.js',
        find: '    const whole = last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;',
        replace: '    const whole = cut;',
        command: ['--test', 'test/local/bash-frame-masking.test.mjs'],
        gate: 'never inside one',
    },
    {
        id: 'mask-only-assignments',
        what: 'the frame trace masks NAME=value and nothing else',
        file: 'lib/shells/persistent-bash.js',
        find: "        .replace(URL_USERINFO, '$1<masked>@')\n        .replace(AUTH_HEADER, '$1<masked>')\n        .replace(SECRET_FLAG, '$1<masked>')\n",
        replace: '',
        command: ['--test', 'test/local/bash-frame-masking.test.mjs'],
        gate: 'every credential shape in a command is masked',
    },
    {
        id: 'frame-trace-dropped',
        what: 'a settled frame leaves no record when tracing is on',
        file: 'lib/shells/persistent-bash.js',
        find: '            traceFrame(seed, answer, Date.now() - startedAt);',
        replace: '            void seed;',
        command: ['--test', 'test/local/bash-frame-trace.test.mjs'],
        gate: 'one settled frame, one line',
    },
    {
        id: 'parent-keyed-by-path',
        what: 'the parent pool ignores which file is at the path',
        file: 'lib/shells/persistent-bash.js',
        find: 'const keyOf = () => pathKey + "|" + identityOf(binary);',
        replace: 'const keyOf = () => pathKey;',
        command: ['--test', 'test/local/persistent-bash-binary-identity.test.mjs'],
        gate: 'a rebuilt binary must be served by a new parent',
    },
    {
        id: 'spill-age-ignored',
        what: 'every spill is reclaimable, however young',
        file: 'lib/cli/cache-reclaim.js',
        find: 'const expired = age >= SPILL_RETENTION_MS;',
        replace: 'const expired = true;',
        command: ['--test', 'test/local/spill-reclaim.test.mjs'],
        gate: 'only a spill past the retention age is reclaimable',
    },
    {
        id: 'spill-back-in-the-fence',
        what: 'spills go back into the session write fence',
        file: 'lib/execution/spill.js',
        find: 'const directory = spillDir(sessionId);',
        replace: 'const directory = sessionTempDir(sessionId);',
        command: ['--test', 'test/local/read-spill.test.mjs'],
        gate: 'the spill left the write fence',
    },
    {
        id: 'orphan-export',
        what: 'an exported value nothing outside its file uses',
        file: 'lib/cli/doctor.js',
        find: "export const DOCTOR_SCHEMA = 'dsh-ops/doctor@1';",
        replace: "export const DOCTOR_SCHEMA = 'dsh-ops/doctor@1';\nexport const UNUSED_PROBE = 1;",
        command: ['--test', 'test/local/public-surface.test.mjs'],
        gate: 'every export is used outside its own file',
    },
    {
        id: 'usage-three-state',
        what: 'the usage summary stops telling paging from failure',
        file: 'lib/kernel/tool-usage.js',
        find: 'const failed = !partial && (row.failed === true || (!planned && row.ok !== true));',
        replace: 'const failed = false;',
        command: ['--test', 'test/local/usage-three-states.test.mjs'],
        gate: 'a paged call is not a failure',
    },
    {
        id: 'expected-refusal',
        what: 'the doctor counts every ledger error as expected',
        file: 'lib/cli/doctor.js',
        find: "    if (record?.site === 'kernel:result' && record?.reason === 'cleanup-failed' && record?.action === 'read-only')",
        replace: '    if (record !== undefined)',
        command: ['--test', 'test/local/doctor.test.mjs'],
        gate: 'a real error still warns',
    },
    {
        id: 'capability-three-state',
        what: 'an unprobed capability reads as unsupported',
        file: 'lib/execution/capability-cache.js',
        find: 'bash: entry.bash === true ? true : entry.bash === false ? false : undefined',
        replace: 'bash: entry.bash === true',
        command: ['--test', 'test/local/capability-cache.test.mjs'],
        gate: 'missing capability evidence is re-probed',
    },
    {
        id: 'grant-change-throws',
        what: 'a caller grant that disagrees with the remembered cache root throws instead of answering without a cache',
        file: 'lib/kernel/result-storage.js',
        find: "ctx.logger?.warn?.('dsh-ops: the session result cache grant changed; this call runs without a result cache');",
        replace: "throw new Error('Session cache grant changed');",
        command: ['--test', 'test/local/result-grant-change.test.mjs'],
        gate: 'a changed grant answers without a cache',
    },
    {
        id: 'batch-record-dropped',
        what: 'a batch still running after the bounded wait loses its host record',
        file: 'lib/execution/monitored.js',
        find: "if (!['running', 'stopping'].includes(view?.status))",
        replace: 'if (true)',
        command: ['--test', 'test/local/batch-job-retention.test.mjs'],
        gate: 'a running batch keeps its record',
    },
    {
        id: 'preset-identity-stale',
        what: 'the preset resolver never asks the recorded selection, so a lagging projection wins',
        file: 'lib/consumer/identity.js',
        find: "if (entry && entry.meta?.error !== true && typeof entry.value === 'string' && entry.value !== '')",
        replace: 'if (false)',
        command: ['--test', 'test/local/preset-identity-sources.test.mjs'],
        gate: 'the recorded selection answers before the projection',
    },
    {
        id: 'preset-source-unreported',
        what: 'the answer stops saying which source gave it',
        file: 'lib/consumer/identity.js',
        find: '    note(ctx, agent?.session, resolved.source);',
        replace: '    void resolved;',
        command: ['--test', 'test/local/preset-identity-sources.test.mjs'],
        gate: 'the answer names the source that gave it',
    },
    {
        id: 'preset-source-unrecorded',
        what: 'the answer is no longer written where it can be read back',
        file: 'lib/consumer/identity.js',
        find: '        recordPresetSource(process.env, session.id, source);',
        replace: '        void session.id;',
        command: ['--test', 'test/local/preset-identity-sources.test.mjs'],
        gate: 'the answer is recorded where doctor can read it',
    },
    {
        id: 'deferred-note-frame',
        what: 'a deferred note stops naming the line that threw',
        file: 'lib/publication/deferred.js',
        find: "    return frame === undefined ? text : frame + ' | ' + text;",
        replace: '    return text;',
        command: ['--test', 'test/local/deferred-teardown.test.mjs'],
        gate: 'a note names the frame that threw, in front of the message',
    },
    {
        id: 'usage-code-dropped',
        what: 'a failed call records no code again',
        file: 'lib/kernel/tool-usage.js',
        find: '    return { ...(code === undefined ? {} : { code }), ...(phase === undefined ? {} : { phase }) };',
        replace: '    return {};',
        command: ['--test', 'test/local/usage-three-states.test.mjs'],
        gate: 'a failed call records the code and phase it died with',
    },
    {
        id: 'doctor-preset-shape-trusted',
        what: 'a preset record with no source is reported as an answer again',
        file: 'lib/cli/doctor.js',
        find: "    if (typeof source !== 'string' || source === '' || !Number.isFinite(newest[1]?.at))",
        replace: '    if (false)',
        command: ['--test', 'test/local/doctor-state-shapes.test.mjs'],
        gate: 'a preset record with no usable source is reported as damage, not as an answer',
    },
    {
        id: 'doctor-resident-frame-trusted',
        what: 'an unreadable frame count is printed as NaN again',
        file: 'lib/cli/doctor.js',
        find: '        if (!Number.isFinite(frames) || !Number.isFinite(fallbacks)) {',
        replace: '        if (false) {',
        command: ['--test', 'test/local/doctor-state-shapes.test.mjs'],
        gate: 'a resident snapshot with no readable frame count never prints NaN',
    },
    {
        id: 'resident-health-ignores-home',
        what: 'the snapshot path ignores DSH_HOME and lands in the operator home again',
        file: 'lib/execution/resident-health.js',
        find: "    return join(dshHome(env), 'dsh-ops', 'resident-health.json');",
        replace: "    return join(dshHome({}), 'dsh-ops', 'resident-health.json');",
        command: ['--test', 'test/local/resident-health.test.mjs'],
        gate: 'a run with its own DSH_HOME never reads or writes the operator state directory',
    },
    {
        id: 'capability-cache-ignores-home',
        what: 'the capability verdict ignores DSH_HOME and lands in the operator directory again',
        file: 'lib/execution/capability-cache.js',
        find: "    return join(stateDirectory(env), 'capabilities.json');",
        replace: "    return join(stateDirectory({}), 'capabilities.json');",
        command: ['--test', 'test/local/capability-cache.test.mjs'],
        gate: 'a capability verdict from a run with its own DSH_HOME stays in that home',
    },
    {
        id: 'spawn-trace-ignores-home',
        what: 'the spawn trace ignores DSH_HOME and reads the marker from the operator directory again',
        file: 'lib/execution/spawn-trace.js',
        find: "    return env.DSH_OPS_SPAWN_TRACE_MARKER || join(stateDirectory(env), 'spawn-trace.on');",
        replace: "    return env.DSH_OPS_SPAWN_TRACE_MARKER || join(stateDirectory({}), 'spawn-trace.on');",
        command: ['--test', 'test/local/spawn-trace.test.mjs'],
        gate: 'a trace marker from a run with its own DSH_HOME is looked for in that home',
    },
    {
        id: 'description-names-native-alias',
        what: 'a shared description names a tool by the alias only native mode has',
        file: 'lib/capabilities/file.js',
        find: 'glob filters files as in the grep tool.',
        replace: 'glob filters files as in ops_grep.',
        command: ['--test', 'test/local/capability-descriptions.test.mjs'],
        gate: 'no description names another tool by a mode-specific alias',
    },
    {
        id: 'batch-partial-advises-paging',
        what: 'a batch partial tells the caller to page a job id with ops_result',
        file: 'lib/projections/ptc/outcome.js',
        find: "String(data.detailsRef ?? '').startsWith('ref://')",
        replace: 'true',
        command: ['--test', 'test/local/outcome-guidance.test.mjs'],
        gate: 'a batch partial names the job, not a paging call ops_result refuses',
    },
    {
        id: 'hoist-rewrites-envelope-path',
        what: 'hoisting rewrites an envelope that already carries the path',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (!HOISTING_TOOLS.has(tool) || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)",
        replace: "if (!HOISTING_TOOLS.has(tool) || !Array.isArray(data.items) || data.items.length < 2)",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'an existing envelope path is left alone',
    },
    {
        id: 'hoist-single-row',
        what: 'hoisting applies to a one-row page and adds an envelope key that saves nothing',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (!HOISTING_TOOLS.has(tool) || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)",
        replace: "if (!HOISTING_TOOLS.has(tool) || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 1)",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'a one-row page keeps its only path',
    },
    {
        id: 'hoist-mixed-paths',
        what: 'a page whose rows name different files is hoisted under the first path',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (!data.items.every((item) => record(item)?.path === shared))",
        replace: "if (false)",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'a page whose rows disagree keeps every per-row path',
    },
    {
        id: 'grep-groups-reverse-order',
        what: 'grouping reverses the matches inside one group',
        file: 'lib/projections/ptc/outcome.js',
        find: "groups[at].matches.push(rest);",
        replace: "groups[at].matches.unshift(rest);",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'every match rebuilds in the original order',
    },
    {
        id: 'grep-groups-keep-path',
        what: 'grouping keeps the path on each match, so nothing is saved',
        file: 'lib/projections/ptc/outcome.js',
        find: "const { path: _path, ...rest } = item;",
        replace: "const rest = item;",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'each group names its file once and the matches drop it',
    },
    {
        id: 'grep-groups-count-rows',
        what: 'count rows without an integer line are grouped like line matches',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (!rows.every((item) => record(item) && typeof item.path === 'string' && Number.isSafeInteger(item.line)))",
        replace: "if (!rows.every((item) => record(item) && typeof item.path === 'string'))",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'a count-mode grep page is left flat',
    },
    {
        id: 'hoist-no-items-throws',
        what: 'hoisting reads items without checking it is an array',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (!HOISTING_TOOLS.has(tool) || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)",
        replace: "if (!HOISTING_TOOLS.has(tool) || data.path !== undefined || data.items.length < 2)",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'a page without items streams through unchanged',
    },
    {
        id: 'grep-groups-any-tool',
        what: 'grouping applies to every tool, not only grep',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (tool !== 'grep' || data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)",
        replace: "if (data.path !== undefined || !Array.isArray(data.items) || data.items.length < 2)",
        command: ['--test', 'test/local/item-path-hoist.test.mjs'],
        gate: 'only grep groups rows: a mixed-path inspect page stays flat',
    },
    {
        id: 'read-files-hoist-mixed-path',
        what: 'read_files drops a row path that differs from the file entry',
        file: 'lib/projections/ptc/outcome.js',
        find: "if (!entry.items.every((line) => record(line)?.path === path))",
        replace: "if (false)",
        command: ['--test', 'test/local/read-files-path-hoist.test.mjs'],
        gate: 'read_files hoists a file page path and rebuilds every line',
    },
    {
        id: 'read-files-hoist-returns-entry',
        what: 'read_files leaves the row path in place instead of dropping it',
        file: 'lib/projections/ptc/outcome.js',
        find: "return { ...entry, items: entry.items.map(",
        replace: "return entry;",
        command: ['--test', 'test/local/read-files-path-hoist.test.mjs'],
        gate: 'read_files hoists a file page path and rebuilds every line',
    },
    {
        id: 'pause-mask-template-interpolation',
        what: 'a wait inside a template interpolation is masked as text',
        file: 'lib/shells/program-pause-guard.js',
        find: "if (ch === '$' && code[at + 1] === '{') {",
        replace: "if (false) {",
        command: ['--test', 'test/local/program-pause.test.mjs'],
        gate: 'a template interpolation is code, and a regex literal is not',
    },
    {
        id: 'pause-mask-regex-literal',
        what: 'a regex literal is read as code, so a timer inside it looks like a wait',
        file: 'lib/shells/program-pause-guard.js',
        find: "if (char === '/' && exprStart() && regex()) {",
        replace: "if (false) {",
        command: ['--test', 'test/local/program-pause.test.mjs'],
        gate: 'a template interpolation is code, and a regex literal is not',
    },
    {
        id: 'binary-stream-gets-notice',
        what: 'a cut binary stream gets a sentence appended to its bytes',
        file: 'lib/shells/execution.js',
        find: "    const binary = text.includes('\\u0000');",
        replace: '    const binary = false;',
        command: ['--test', 'test/local/bash-output-tail.test.mjs'],
        gate: 'a cut binary stream keeps its bytes: the flag says it was cut, the text says nothing',
    },
    {
        id: 'cut-without-spill-silent',
        what: 'a stream the host cut without a spill file reads as if it were complete',
        file: 'lib/shells/execution.js',
        find: "    const notice = read.lossy === true && tail === ''",
        replace: '    const notice = false',
        command: ['--test', 'test/local/bash-output-tail.test.mjs'],
        gate: 'a cut stream with no spill file says so instead of looking continuous',
    },
    {
        id: 'spill-nextindex-unchanged',
        what: 'a spilled file list keeps the worker nextIndex and points past the files it dropped',
        file: 'lib/execution/spill.js',
        find: "            ? { nextIndex: PREVIEW_ITEMS, pending: Math.max(0, value.total - PREVIEW_ITEMS) }",
        replace: '            ? {}',
        command: ['--test', 'test/local/read-spill.test.mjs'],
        gate: 'a spilled file list resumes from the first file the receipt did not show',
    },
    {
        id: 'usage-planned-counted-failed',
        what: 'a planned dry run is counted as a failed call again',
        file: 'lib/kernel/tool-usage.js',
        find: '        const failed = !partial && (row.failed === true || (!planned && row.ok !== true));',
        replace: '        const failed = !partial && (row.failed === true || row.ok !== true);',
        command: ['--test', 'test/local/usage-three-states.test.mjs'],
        gate: 'a planned dry run is a completed call, not a failure',
    },
    {
        id: 'write-planned-counted-failed',
        what: 'the shared verdict treats a planned dry run as failed',
        file: 'lib/kernel/tool-usage.js',
        find: '    const completed = status === \'completed\' || planned;',
        replace: '    const completed = status === \'completed\';',
        command: ['--test', 'test/local/usage-three-states.test.mjs'],
        gate: 'the verdict for one status lives in one place',
    },
    {
        id: 'truncation-cause-invented',
        what: 'an unnamed truncation is labelled output-budget again',
        file: 'lib/projections/ptc/outcome.js',
        find: "        ? cause : undefined;",
        replace: "        ? cause : data.truncated === true ? 'output-budget' : undefined;",
        command: ['--test', 'test/local/truncation-cause-honest.test.mjs'],
        gate: 'an unnamed truncation is reported without a cause',
    },
    {
        id: 'resident-parent-shown-unused',
        what: 'the resident report calls a serving parent shell an unused channel',
        file: 'lib/cli/shape.js',
        find: "path === 'resident' ? 'resident' : path === 'parent' ? 'parent'",
        replace: "path === 'resident' ? 'resident' : path === 'parent' ? 'unused'",
        command: ['--test', 'test/local/resident-cli.test.mjs'],
        gate: 'a parent shell is not reported as unused',
    },
    {
        id: 'contract-code-unlisted',
        what: 'a code the tools emit is dropped from the published contract again',
        file: 'lib/kernel/errors.js',
        find: '    TIMEOUT: settled,',
        replace: '    // TIMEOUT removed',
        command: ['--test', 'test/local/error-codes-listed.test.mjs'],
        gate: 'every code the code emits is in the published contract',
    },
    {
        id: 'fail-verdict-drops-duration',
        what: 'a steered failure is recorded without how long the acceptance ran',
        file: 'lib/components/delivery-gate/index.js',
        find: "verdict({ verdict: 'fail', code: result.code, digest: seen.digest, scope: seen.scope, rounds, steered: true, durationMs: millis(result.seconds) });",
        replace: "verdict({ verdict: 'fail', code: result.code, digest: seen.digest, scope: seen.scope, rounds, steered: true });",
        command: ['--test', 'test/local/gate-verdict-log.test.mjs'],
        gate: 'a failure that is steered and one whose budget is spent are distinguishable',
    },
    {
        id: 'disk-skips-hidden',
        what: 'the disk report keeps the skip counts in JSON and drops them from the text',
        file: 'lib/disk/status.js',
        find: '    if (skippedRows.length > 0) {',
        replace: '    if (false) {',
        command: ['--test', 'test/local/disk-status-render.test.mjs'],
        gate: 'entries the walk passed over are named with the reasons it recorded',
    },
    {
        id: 'doctor-skips-ignored',
        what: 'the doctor summary calls a row with skipped entries a total',
        file: 'lib/cli/doctor.js',
        find: 'Number(row?.skippedCount ?? 0) > 0).length',
        replace: 'false).length',
        command: ['--test', 'test/local/doctor-disk-lower-bound.test.mjs'],
        gate: 'a row that skipped entries without hitting the cap is also a lower bound',
    },
    {
        id: 'disk-truncation-hidden',
        what: 'the disk summary reports a lower bound as if it were a total',
        file: 'lib/cli/doctor.js',
        find: "    const suffix = parts.length === 0 ? '' : ' (lower bound: ' + parts.join('; ') + ')';",
        replace: "    const suffix = '';",
        command: ['--test', 'test/local/doctor-disk-lower-bound.test.mjs'],
        gate: 'a disk walk that hit its cap says the numbers are a lower bound',
    },
    {
        id: 'parent-death-cause-dropped',
        what: 'a dead parent is recorded without the exit status that explains it',
        file: 'lib/shells/persistent-bash.js',
        find: '                recordFallback("bash", "parent-died:" + cause);',
        replace: '                recordFallback("bash", "parent-died");',
        command: ['--test', 'test/local/persistent-bash-died.test.mjs', 'test/local/persistent-bash-death-live.test.mjs'],
        gate: 'a parent death names its exit code or signal in the ledger',
    },
    {
        id: 'parent-exit-status-dropped',
        what: 'the adapter throws away the exit status the host resolved done with',
        file: 'lib/shells/persistent-bash.js',
        find: 'onExit: (callback) => { Promise.resolve(handle.done).then((info) => callback(info?.exitCode, info?.signal), (error) => callback(undefined, undefined, error?.code)); },',
        replace: 'onExit: (callback) => { Promise.resolve(handle.done).then(() => callback(), () => callback()); },',
        command: ['--test', 'test/local/persistent-bash-adapter.test.mjs', 'test/local/persistent-bash-died.test.mjs'],
        gate: 'the host exit status reaches the death record instead of being dropped',
    },
    {
        id: 'parent-broken-cause-forgotten',
        what: 'the ten-minute refusal forgets the cause the death recorded',
        file: 'lib/shells/persistent-bash.js',
        find: '                recordFallback("bash", "parent-broken:" + broken.cause);',
        replace: '                recordFallback("bash", "parent-broken");',
        command: ['--test', 'test/local/persistent-bash-died.test.mjs'],
        gate: 'the refusal window repeats the cause of the death that opened it',
    },
    {
        id: 'liveness-probe-uses-get',
        what: 'the liveness probe asks with a safe lookup that never throws',
        file: 'lib/publication/deferred.js',
        find: '        ctx.tools;',
        replace: "        ctx.get('tools');",
        command: ['--test', 'test/local/deferred-teardown.test.mjs'],
        gate: 'a scope that cannot resolve a service is a teardown',
    },
    {
        id: 'usage-no-rotation',
        what: 'the usage ledger grows without bound again',
        file: 'lib/kernel/tool-usage.js',
        find: '        rotateIfNeeded(file);',
        replace: '        void file;',
        command: ['--test', 'test/local/usage-rotation.test.mjs'],
        gate: 'an oversized ledger is rotated once, and the new line lands in the fresh file',
    },
    {
        id: 'entry-liveness-unchecked',
        what: 'a retired entry ctx is asked for its registration again and throws',
        file: 'lib/session-shells.js',
        find: '            if (!liveEntry(entry))',
        replace: '            if (!entry.ctx)',
        command: ['--test', 'test/local/session-shells-liveness-guard.test.mjs'],
        gate: 'an Agent whose injected scope is retired is skipped, not thrown from',
    },
    {
        id: 'deferred-teardown-hidden',
        what: 'a deferred failure at teardown counts as an unexpected error again',
        file: 'lib/cli/doctor.js',
        find: "    return record?.reason === 'deferred-failed' && record?.action === 'teardown';",
        replace: '    return false;',
        command: ['--test', 'test/local/doctor.test.mjs'],
        gate: 'a teardown deferred failure is expected',
    },
    {
        id: 'receipt-merge-lost',
        what: 'a stage writes a receipt that forgets the hand-written provenance',
        file: 'lib/execution/provenance.js',
        find: 'return { ...existing, ...owned };',
        replace: 'return { ...owned };',
        command: ['--test', 'test/local/provenance-receipt-merge.test.mjs'],
        gate: 'a written receipt keeps its provenance',
    },
    {
        id: 'release-provenance',
        what: 'a runtime payload stops matching its receipt',
        file: 'runtime/win32-x64/provenance.json',
        find: '"version"',
        replace: '"version_probe"',
        command: ['bin/check-release.mjs'],
        gate: 'the payload matches its provenance receipt',
        skipOn: "process.platform !== 'win32'",
    },
    {
        id: 'silent-catch',
        what: 'a catch swallows a failure without saying why',
        file: 'lib/cli/doctor.js',
        append: 'function __silentProbe() { try { return 1; } catch { } }\n',
        command: ['bin/check-silent-catches.mjs'],
        gate: 'every silent catch says why',
    },
    {
        id: 'client-baseline',
        what: 'the bundle baseline pins a difference that no longer exists',
        file: 'bin/client-baseline.json',
        find: '"differences": []',
        replace: '"differences": [{ "key": "lib/ghost.js", "kind": "missing-module" }]',
        command: ['bin/check-client.mjs'],
        gate: 'the bundle baseline still describes the tree',
    },
    {
        id: 'export-budget',
        what: 'the export budget is exceeded',
        file: 'test/local/public-surface.test.mjs',
        // Anchor on the assignment, not on a number: bumping the budget used to strand this entry.
        find: 'const BUDGET = ',
        replace: 'const BUDGET = 1; // ',
        command: ['--test', 'test/local/public-surface.test.mjs'],
        gate: 'the export surface stays inside its budget',
    },    {
        id: 'call-effects',
        what: 'a plan that changed nothing is reported as possible effect',
        file: 'lib/execution/call-effects.js',
        find: "        return args?.action !== 'plan';",
        replace: "        return true;",
        command: ['--test', 'test/local/call-effects.test.mjs'],
        gate: 'a read-only call is not reported as a possible write',
    },
    {
        id: 'grace-ceiling',
        what: 'graceMs accepts any positive number again',
        file: 'lib/shells/constants.js',
        find: 'export const MAX_GRACE_MS = 60_000;',
        replace: 'export const MAX_GRACE_MS = 9007199254740991;',
        command: ['--test', 'test/local/bash-budget.test.mjs'],
        gate: 'both ops_bash deadlines have a ceiling',
    },
    {
        id: 'tool-registry-shape',
        what: 'the adapter forgets the 0.3.0 get-all shape',
        file: 'lib/adapter/dsh/tool-registry.js',
        find: "    if (tools !== undefined && tools !== null && typeof tools.getAll === 'function') {",
        replace: '    if (false) {',
        command: ['--test', 'test/local/tool-registry-adapter.test.mjs'],
        gate: 'both registry shapes answer',
    },
    {
        id: 'ledger-note',
        what: 'the diagnosis line stops carrying the message it summarized',
        file: 'lib/cli/doctor.js',
        find: "typeof last?.note === 'string' && last.note !== ''",
        replace: 'false',
        command: ['--test', 'test/local/doctor.test.mjs'],
        gate: 'a warning carries the message that explains it',
    },
    {
        id: 'no-script-skipped',
        what: 'a workspace with nothing to run is recorded as a broken gate again',
        file: 'lib/components/delivery-gate/index.js',
        find: "verdict({ verdict: 'skipped', reason: 'no-script' });",
        replace: "verdict({ verdict: 'unavailable', reason: 'no-script' });",
        command: ['--test', 'test/local/gate-verdict-log.test.mjs'],
        gate: 'nothing to run is a skip, not a broken gate',
    },
    {
        id: 'unchanged-without-tree',
        what: 'a digest that hashed only the script still excuses a rerun',
        file: 'lib/components/delivery-gate/index.js',
        find: "            && observed?.scope === 'script+git'",
        replace: '            && true',
        command: ['--test', 'test/local/delivery-gate-digest.test.mjs'],
        gate: 'a digest that only covers the script never skips a rerun',
    },
    {
        id: 'verdict-stamp',
        what: 'a verdict no longer records the commit it judged',
        file: 'lib/delivery-gate/verdict-log.js',
        find: "'digest', 'scope', 'head', 'tree',",
        replace: "'digest', 'scope',",
        command: ['--test', 'test/local/gate-tree-stamp.test.mjs'],
        gate: 'a verdict names the commit it judged',
    },
    {
        id: 'doctor-source',
        what: 'the report no longer says which code it judged',
        file: 'lib/cli/doctor.js',
        find: "    const source = report?.source ?? { state: 'none' };",
        replace: "    const source = { state: 'none' };",
        command: ['--test', 'test/local/doctor-source.test.mjs'],
        gate: 'the report names the commit it judged',
    },
    {
        id: 'gate-env-scrubbed',
        what: 'the acceptance script inherits the host environment again',
        file: 'lib/delivery-gate/gate.js',
        find: "{ cwd, env: scrubbedEnv(), windowsHide: true, detached: !win }",
        replace: "{ cwd, env: process.env, windowsHide: true, detached: !win }",
        command: ['--test', 'test/local/gate-child-env.test.mjs'],
        gate: 'the acceptance script never sees credentials',
    },
    {
        id: 'probe-failure-not-cached',
        what: 'a failed probe is written down as a permanent no',
        file: 'lib/execution/resident-client.js',
        find: 'if (entry.capabilities === undefined) {',
        replace: 'if (false) {',
        command: ['--test', 'test/local/capability-cache.test.mjs'],
        gate: 'a failed probe writes nothing, so the next process asks again',
    },
    {
        id: 'spawn-error-skipped',
        what: 'an asynchronous spawn error blocks the turn instead of skipping',
        file: 'lib/delivery-gate/gate.js',
        find: "skip('spawn error: ' + String(error instanceof Error ? error.message : error));",
        replace: "finish(null);",
        command: ['--test', 'test/local/gate-child-env.test.mjs'],
        gate: 'an instrument failure never spends the steer budget',
    },
    {
        id: 'frame-stderr-reset',
        what: 'the resident worker keeps its stderr history across frames',
        file: 'lib/execution/resident.js',
        find: "state.stderr = '';",
        replace: 'void 0;',
        command: ['--test', 'test/local/resident-worker.test.mjs'],
        gate: 'stderr belongs to one frame, not to the process history',
    },
    {
        id: 'hijack-path-vars',
        what: 'PYTHONPATH and friends reach the acceptance script again',
        file: 'lib/delivery-gate/child-env.js',
        find: '|PYTHONPATH|PYTHONHOME|',
        replace: '|',
        command: ['--test', 'test/local/gate-child-env.test.mjs'],
        gate: 'the acceptance script never sees credentials',
    },
    {
        id: 'abort-is-timeout',
        what: 'a cancelled run claims it timed out',
        file: 'lib/delivery-gate/gate.js',
        find: 'timedOut: timedOut === true,',
        replace: 'timedOut: timedOut === true || aborted === true,',
        command: ['--test', 'test/local/gate-child-env.test.mjs'],
        gate: 'an instrument failure never spends the steer budget',
    },
    {
        id: 'pool-persist-throttle',
        what: 'the pool counters write the snapshot on every served frame',
        file: 'lib/execution/resident-health.js',
        find: "    if (counters.instances === 0 || Date.now() - lastPersist >= PERSIST.frameMs)",
        replace: "    if (moved || Date.now() - lastPersist >= PERSIST.frameMs)",
        command: ['--test', 'test/local/resident-health.test.mjs'],
        gate: 'a width change inside the window is held',
    },
    {
        id: 'persistent-subshell',
        what: 'user code runs inside the parent shell instead of a clean subshell',
        file: 'lib/shells/persistent-shell.js',
        find: '"(" + envScript(env, instance.envApplied)',
        replace: '"" + envScript(env, instance.envApplied)',
        command: ['--test', 'test/local/persistent-shell.test.mjs'],
        gate: 'a call that changes cwd or exports cannot leak',
    },
    {
        id: 'verify-suite-always-skips',
        what: 'the gate skips every run, so a changed tree is never tested',
        file: 'scripts/verify-suite.mjs',
        find: 'if (!force && previous?.key === computed.key) {',
        replace: 'if (!force) {',
        command: ['--test', 'test/local/verify-suite.test.mjs'],
        gate: 'a changed tree has to run the gates',
    },
    {
        id: 'verify-suite-stamps-a-failure',
        what: 'a failed gate still records a green stamp',
        file: 'scripts/verify-suite.mjs',
        find: '    if (failed !== undefined)\n        return 1;',
        replace: '    if (failed !== undefined)\n        console.error("mutation: ignoring the failure");',
        command: ['--test', 'test/local/verify-suite.test.mjs'],
        gate: 'a failed gate keeps the previous stamp and exits 1',
    },
    {
        id: 'niubash-doc-drift',
        what: 'the bundled shell doc stops naming the TEMP dependency its own test pins',
        file: 'docs/shell-coexistence.md',
        find: 'and the payload ignores `TMPDIR`',
        replace: 'and the payload reads `TMPDIR`',
        command: ['--test', 'test/local/niubash-limits.test.mjs'],
        gate: 'the shell doc states what the payload needs from TEMP',
    },
    {
        id: 'host-smoke-ok',
        what: 'the mount proof reports success without checking its steps',
        file: 'lib/execution/host-smoke.js',
        find: '    record.ok = steps.length > 0 && steps.every((entry) => entry.ok === true);',
        replace: '    record.ok = true;',
        command: ['--test', 'test/local/host-smoke.test.mjs'],
        gate: 'the mount proof reports the step that broke',
    },
    {
        id: 'anchor-cache',
        what: 'every anchored path resolves its root again',
        file: 'lib/authority-paths.js',
        find: "    const hit = anchorCache.get(key);",
        replace: "    const hit = undefined; // the cache is skipped: every call resolves the anchor again",
        command: ['test/local/authority-anchor-cache.test.mjs'],
        gate: 'a repeated anchor must come from the cache',
    },
    {
        id: 'canonical-cache',
        what: 'the canonical form of a checked path is recomputed on every check',
        file: 'lib/credential-policy.js',
        find: "    const hit = canonicalCache.get(key);",
        replace: "    const hit = undefined; // the cache is skipped: every check resolves its path again",
        command: ['test/local/credential-path-memo.test.mjs'],
        gate: 'a repeated path must not be canonicalised again',
    },
    {
        id: 'usage-dir-retry',
        what: 'a ledger directory removed at runtime is never recreated',
        file: 'lib/kernel/tool-usage.js',
        find: "            preparedDirs.delete(path.dirname(file));",
        replace: "            // the memo is not cleared: the retry cannot create the directory",
        command: ['--test', 'test/local/tool-usage.test.mjs'],
        gate: 'a ledger directory removed underneath the process is recreated, not lost',
    },
    {
        id: 'credential-roots-memo-key',
        what: 'the memoized credential roots ignore an environment that widens them',
        file: 'lib/credential-policy.js',
        find: "const key = [resolvedHome ?? '', env?.DSH_HOME ?? '', env?.[DENY_ENV] ?? ''].join('\\u0000');",
        replace: "const key = [resolvedHome ?? ''].join('\\u0000');",
        command: ['test/local/credential-roots.test.mjs'],
        gate: 'the credential roots memo still keys on the deny environment',
    },
    {
        id: 'retire-waits-for-reap',
        what: 'a retirement waits for the process to be reaped before it reaches the snapshot',
        file: 'lib/execution/resident.js',
        find: '        // same width again, which the change check turns into a no-op.\n        announce();',
        replace: '        // same width again, which the change check turns into a no-op.',
        command: ['--test', 'test/local/resident-worker.test.mjs'],
        gate: 'a retirement reaches the snapshot without waiting for the reap',
    },
    {
        id: 'retire-not-persisted',
        what: 'a pool that loses an instance leaves the snapshot at the old width',
        file: 'lib/execution/resident.js',
        find: "            live.delete(state);\n            stats.instances = live.size;\n            announce();\n            disarmIdle(state);\n            settle(state, { kind: 'died', exitCode: state.exitCode, signal: outcome?.signal ?? null });",
        replace: "            live.delete(state)\n            stats.instances = live.size;\n            disarmIdle(state);\n            settle(state, { kind: 'died', exitCode: state.exitCode, signal: outcome?.signal ?? null });",
        command: ['--test', 'test/local/resident-worker.test.mjs'],
        gate: 'a retired instance is written to the snapshot, not left at the old width',
    },
    {
        id: 'storage-registry-unnarrowed',
        what: 'an unanswerable registry is read as "nothing is visible", narrowing the allowed set',
        file: 'lib/kernel/result-storage.js',
        find: '? tools !== undefined',
        replace: '? false',
        command: ['--test', 'test/local/result-storage-registry.test.mjs'],
        gate: 'a registry without schemas still yields storage, and claims every capability as a holder',
    },
    {
        id: 'cache-flat-root-blind',
        what: 'the Windows flat s-<nonce> cache layout is ignored, so status reports 0 roots while data sits there',
        file: 'lib/kernel/result-cache-gc.js',
        find: 'const flat = SHARD_NAME.test(name);',
        replace: 'const flat = false;',
        command: ['--test', 'test/local/result-cache-flat-root.test.mjs'],
        gate: 'a flat s-<nonce> root is counted, with its bytes and state',
    },
    {
        id: 'cache-grant-root-blind',
        what: 'the Windows grant directory is not descended into, so a root nested there reports 0 roots',
        file: 'lib/kernel/result-cache-gc.js',
        find: "    if (process.platform !== 'win32')\n        return [];\n    let entries;",
        replace: '    return [];\n    let entries;',
        command: ['--test', 'test/local/result-cache-flat-root.test.mjs'],
        gate: 'a cache root inside a sandbox grant directory is counted too',
    },
    {
        id: 'spill-receipt-skips-preview',
        what: 'a spilled receipt keeps the worker resume position, so following it skips the rows the preview dropped',
        file: 'lib/execution/spill.js',
        find: 'const nextOffset = Math.min(value.nextOffset ?? delivered, delivered);',
        replace: 'const nextOffset = value.nextOffset;',
        command: ['--test', 'test/local/read-spill.test.mjs'],
        gate: 'a spilled receipt resumes where its preview ends, not past the dropped rows',
    },
    {
        id: 'bash-tail-dropped',
        what: 'a truncated command output keeps only the head, so the lines that explain the failure are missing',
        file: 'lib/shells/execution.js',
        find: "const tail = read.lossy === true ? tailFromFile(read.spillPath, Buffer.byteLength(text)) : '';",
        replace: "const tail = '';",
        command: ['--test', 'test/local/bash-output-tail.test.mjs'],
        gate: 'a truncated stream ends with the tail of the spill file',
    },
    {
        id: 'bash-output-not-sanitized',
        what: 'colour codes and carriage returns reach the model untouched, wasting bytes it cannot use',
        file: 'lib/shells/execution.js',
        find: "const shown = sanitizeStreamText(endsAtStreamEnd",
        replace: "const shown = (endsAtStreamEnd",
        command: ['--test', 'test/local/bash-output-tail.test.mjs'],
        gate: 'colour codes and carriage returns are removed from text output',
    },

    {
        id: 'read-files-serialised',
        what: 'a batch read pays its read-before-edit round trips on top of the worker again',
        file: 'lib/execution/files.js',
        find: 'const observations = reads ? Promise.all(',
        replace: 'const observations = reads ? await Promise.all(',
        command: ['--test', 'test/local/read-files-observation-overlap.test.mjs'],
        gate: 'a batch read hides its observations behind the worker call',
    },    {
        id: 'anchor-freshness-ignored',
        what: 'a cached anchor is served without checking that its path still resolves the same',
        file: 'lib/authority-paths.js',
        find: '    if (hit !== undefined && fresh !== undefined && hit.kind === fresh.kind && hit.value === fresh.value)',
        replace: '    if (hit !== undefined)',
        command: ['--test', 'test/local/authority-anchor-cache.test.mjs'],
        gate: 'an anchor whose path now points elsewhere is re-resolved',
    },
    {
        id: 'credential-fingerprint-ignored',
        what: 'a memoised canonical path is served without re-checking its ancestor chain',
        file: 'lib/credential-policy.js',
        find: '    if (hit !== undefined && hit.fingerprint === fingerprint)',
        replace: '    if (hit !== undefined)',
        command: ['--test', 'test/local/credential-path-memo.test.mjs'],
        gate: 'a path that became a link into the fence is re-judged',
    },
];

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function runCommand(args) {
    const [first, ...rest] = args;
    const argv = first === '--test' ? ['--test', rest[0]] : [first, ...rest];
    const result = spawnSync(process.execPath, argv, {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
            ...process.env, TEMP: TMP, TMP,
            DSH_HOME: TEST_HOME,
            DSH_OPS_SPAWN_TRACE_MARKER: path.join(TEST_HOME, 'no-trace.on'),
        },
        timeout: 600000,
    });
    return { status: result.status, output: (result.stdout ?? '') + (result.stderr ?? '') };
}

function gitClean() {
    const result = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
    if (result.status !== 0)
        return undefined;
    return result.stdout.trim() === '';
}

function firstFailureLine(output) {
    const lines = output.split('\n').map((row) => row.trim()).filter((row) => row !== '');
    // A failure line, never a passing one: the passing lines of the same run say nothing about the mutation.
    return lines.find((row) => /^(✖|not ok)/u.test(row))
        ?? lines.find((row) => /STALE|drift|mismatch|Error:|cannot |failed/u.test(row) && !/^✔/u.test(row));
}

async function main() {
    const args = process.argv.slice(2);
    if (args.includes('--list')) {
        for (const item of MUTATIONS)
            console.log(item.id.padEnd(22) + ' ' + item.what);
        return 0;
    }
    const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
    const chosen = only === undefined ? MUTATIONS : MUTATIONS.filter((item) => item.id === only);
    if (chosen.length === 0) {
        console.error('mutate-gates: no mutation matches --only ' + only);
        return 2;
    }
    if (gitClean() === false) {
        console.error('mutate-gates: the working tree is dirty; commit or stash first so a failed restore is visible');
        return 2;
    }
    mkdirSync(TMP, { recursive: true });
    mkdirSync(BACKUP_DIR, { recursive: true });
    const results = [];
    for (const item of chosen) {
        if (item.skipOn !== undefined && eval(item.skipOn)) {
            results.push({ id: item.id, outcome: 'skipped', detail: item.skipOn });
            continue;
        }
        const file = path.join(ROOT, item.file);
        if (!existsSync(file)) {
            results.push({ id: item.id, outcome: 'harness-error', detail: 'missing ' + item.file });
            continue;
        }
        const original = readFileSync(file, 'utf8');
        const originalSha = sha(file);
        copyFileSync(file, path.join(BACKUP_DIR, item.id + '-' + path.basename(item.file)));
        let outcome = 'survived';
        let detail = '';
        try {
            let next = null;
            if (item.find === undefined) {
                next = original + (item.append ?? '');
            }
            else {
                const hits = countAnchor(original, item.find);
                // A missing anchor is not a caught mutation: the file it names drifted, so this
                // entry stopped testing anything. Continuing here used to skip the push below, which
                // dropped the entry from the results entirely and let the run exit 0 with a mutation
                // that never executed (export-budget, 2026-12-15). Report it as a harness error.
                if (hits !== 1) {
                    outcome = 'harness-error';
                    detail = 'anchor occurs ' + hits + ' times in ' + item.file;
                }
                else
                    next = replaceAnchor(original, item.find, item.replace).text;
            }
            if (next !== null) {
                writeFileSync(file, next);
                const gate = runCommand(item.command);
                if (gate.status === 0) {
                    detail = 'the gate passed on broken input';
                }
                else {
                    outcome = 'caught';
                    detail = firstFailureLine(gate.output) ?? 'exit ' + gate.status;
                }
            }
        }
        finally {
            writeFileSync(file, original);
            if (sha(file) !== originalSha) {
                outcome = 'harness-error';
                detail = 'restore mismatch; backup kept at ' + BACKUP_DIR;
            }
        }
        results.push({ id: item.id, outcome, detail, gate: item.gate });
    }
    const caught = results.filter((row) => row.outcome === 'caught').length;
    const survived = results.filter((row) => row.outcome === 'survived').length;
    const broken = results.filter((row) => row.outcome === 'harness-error').length;
    const skipped = results.filter((row) => row.outcome === 'skipped').length;
    console.log('');
    console.log('id                     outcome        detail');
    for (const row of results)
        console.log(String(row.id).padEnd(22) + ' ' + row.outcome.padEnd(14) + ' ' + String(row.detail ?? ''));
    console.log('');
    console.log('caught ' + caught + ', survived ' + survived + ', harness-error ' + broken + ', skipped ' + skipped);
    if (gitClean() === false) {
        console.error('mutate-gates: the tree is dirty after the run; backups are in ' + BACKUP_DIR);
        return 2;
    }
    if (broken > 0)
        return 2;
    return survived > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)))
    main().then((code) => process.exit(code), (error) => { console.error('mutate-gates: ' + (error?.stack ?? String(error))); process.exit(2); });
