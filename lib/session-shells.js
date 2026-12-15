/** Plugin-owned bash layers; permission changes never mutate the shared registry. */
import path from 'node:path';
import { errorMessage } from './shells/types.js';
import { BASH_TOOL } from './policy.js';
import { bashToolDefinition, DEFAULT_BASH_TIMEOUT_MS } from './shells.js';
import { BashArgumentError } from './shells/argument-error.js';
import { MODES } from './permissions.js';
import { hostBashDefinition } from './shells/host-tool.js';
import { registrationVisible } from './shells/registration-probe.js';
import { publicationRecord } from './publication/publication-ledger.js';
import { deferredNote, teardownDeferred } from './publication/deferred.js';
import { withToolChange } from './publication/changes.js';
import { publicationLeaseError, publicationLeaseState, publicationReady, publicationRegistration } from './publication/reentry.js';
import { startSessionBash } from './shells/session-execution.js';
import { resolveSessionDirectory } from './adapter/dsh/working-directory.js';
import { resolveWorker } from './execution/runtime.js';
import { containListener } from './lifecycle/contain.js';
/**
 * Whether a session workspace is written in a Windows form.
 *
 * The flavour comes from the workspace itself, not from `process.platform`: a
 * Windows session must be resolved with Windows rules even when this helper runs
 * on another host (the same reason `lib/shells/paths.js` probes foreign layouts
 * with `path.win32`), and a POSIX workspace must never borrow a drive's ambient
 * current directory. A drive-absolute (`C:\ws`) or UNC (`\\server\share`) root
 * is unambiguous; everything else is POSIX.
 * @param {unknown} cwd - the session workspace.
 * @returns {boolean} whether Windows path rules apply.
 */
function windowsFlavoured(cwd) {
    return typeof cwd === 'string' && (/^[A-Za-z]:[\\/]/.test(cwd) || (cwd[0] === '\\' && cwd[1] === '\\'));
}
/**
 * The workdir one session bash call runs in. Adapter placeholders for an unset
 * optional string are "" or whitespace, not a directory to run in: they fall
 * back to the session directory like an omitted value instead of failing the
 * spawn (the executor rejects paths that do not exist).
 *
 * A relative workdir is anchored at the supplied session cwd, never at the helper
 * process's own cwd: that process belongs to the plugin host, and a caller's `.`
 * means the calling session's workspace (#180, #204 P3). Absolute paths are
 * returned unchanged, and a non-string still reaches the executor's own
 * validation rather than being coerced to the default. On Windows a
 * drive-relative path (`C:child`) is anchored at the session's drive when the
 * drives match and refused when they do not, because resolving it would consult
 * that drive's process-wide current directory — state a session does not own.
 *
 * A POSIX-style absolute workdir on a Windows session (#318) follows bash's own
 * spelling, which writes `/d/…` for `D:\…`: the drive-letter form is mapped
 * onto the Windows form and then anchored and validated like any other
 * absolute path, while a drive-less POSIX absolute (`/`, `/tmp/x`) is refused
 * outright — Windows would read it against the helper process's current drive,
 * the exact ambient base the anchoring here exists to remove, and where a decoy
 * directory made the command run in the wrong tree with exit 0.
 * @param {object} args - the tool call arguments.
 * @param {object} session - the authoritative DSH session.
 * @returns {string|undefined} the absolute workdir, or the session directory.
 * @throws {BashArgumentError} when a relative path has no absolute session workspace to anchor at,
 *   names a drive other than the session's, or is a drive-less POSIX absolute path on Windows.
 */
function sessionWorkdir(args, session) {
    const raw = args?.workdir;
    const explicit = typeof raw === 'string' && raw.trim() === '' ? undefined : raw;
    const cwd = session?.header?.cwd;
    if (explicit === undefined || explicit === null)
        return cwd;
    if (typeof explicit !== 'string')
        return explicit;
    const win = windowsFlavoured(cwd);
    const p = win ? path.win32 : path.posix;
    let candidate = explicit;
    // A `/`-rooted path's `parse().root` is `'/'`, not `'\\'`, so the
    // `driveRooted` escape below lets `/d/…` through untouched and Node's `fs`
    // later reads it against the helper process's current drive (#318).
    // `//server/share` keeps its existing forward-slash UNC passthrough. The
    // flavour comes from the session workspace's own spelling: a POSIX-spelled
    // workspace on a Windows host keeps POSIX rules by design — pinned by the
    // POSIX-session test, not guessed at from `process.platform`.
    if (win && candidate.startsWith('/') && !candidate.startsWith('//')) {
        const driveForm = /^\/([A-Za-z])(?:\/(.*))?$/.exec(candidate);
        if (driveForm === null) {
            throw new BashArgumentError('invalid workdir: '
                + `${JSON.stringify(candidate)} starts with "/" but carries no usable drive letter; `
                + 'Windows would read it against the host process\'s current drive. '
                + 'Write it as "D:/path" or "/d/path", or cd to it inside the command.', 'workdir');
        }
        candidate = `${driveForm[1].toUpperCase()}:\\${(driveForm[2] ?? '').replaceAll('/', '\\')}`;
    }
    // On Windows, `\child` is rooted but still needs the session's drive.
    const driveRooted = win && path.win32.parse(candidate).root === '\\';
    if (p.isAbsolute(candidate) && !driveRooted)
        return candidate;
    if (typeof cwd !== 'string' || !p.isAbsolute(cwd) || (win && path.win32.parse(cwd).root === '\\')) {
        throw new BashArgumentError('invalid workdir: resolving the relative path '
            + `${JSON.stringify(candidate)} needs an absolute session workspace, but the session reported `
            + `${JSON.stringify(cwd ?? null)}; pass an absolute workdir instead.`, 'workdir');
    }
    const drive = win ? /^([A-Za-z]):/.exec(candidate) : null;
    if (drive !== null) {
        const sessionDrive = /^([A-Za-z]):/.exec(cwd);
        if (sessionDrive === null || sessionDrive[1].toLowerCase() !== drive[1].toLowerCase()) {
            throw new BashArgumentError('invalid workdir: the drive-relative path '
                + `${JSON.stringify(candidate)} names drive ${drive[1].toUpperCase()}:, but the session workspace is on `
                + `${sessionDrive === null ? 'no drive' : `${sessionDrive[1].toUpperCase()}:`}; `
                + 'write it as an absolute path instead of relying on another drive\'s current directory.', 'workdir');
        }
        // The drive matches: resolve against the session workspace, never `C:`'s own cwd.
        return p.resolve(cwd, candidate.slice(2));
    }
    return p.resolve(cwd, candidate);
}
// Preset consumers share an Agent's own registry layer. A newly eligible
// consumer can run before the previous consumer's deferred cleanup (#489).
// Track only this module's exact registrations, never foreign Bash providers.
const bashOwners = new WeakMap();
export function mountSessionBash(ctx, config, shells, gate = { allows: () => true }) {
    if (!config.publishBashTool)
        return;
    const bash = shells.bash;
    if (!bash.available) {
        ctx.logger?.warn?.(`dsh-ops: bash unavailable: ${bash.detail}`);
        return;
    }
    // Resolved once: the worker binary cannot change mid-session, and a missing one means
    // bash keeps using the host's own spawn path instead of failing here.
    const worker = config.residentWorker === 'off'
        ? undefined
        : (() => { try { return resolveWorker(config); } catch { return undefined; } })();
    const entries = new Map();
    let ready = false;
    let stopped = false;
    let generation = 0;
    let scheduled;
    let pending;
    let settle;
    const retiring = new Set();
    let refreshPending = false;
    // Bound once by the jobs injection below; the host's registry is a tracked service, so every
    // `ctx.get('jobs')` hands out a fresh traceable proxy and cannot be compared by identity.
    let jobs;
    // A gate that throws is host state this row does not own, and letting it escape costs every
    // session in the pass: the permission map is built before any publish, so one Agent that
    // cannot answer aborts the whole reconcile and the deferred caller records it as an opaque
    // failure (measured: a throwing Agent lost both sessions' publishes). The predicate's answer
    // for that Agent is "not allowed"; the reason is recorded once per pass, deduplicated by
    // message, so a shutdown-window refusal stays readable without flooding the ledger.
    let gateReported;
    const reportGateFailure = (error) => {
        const note = errorMessage(error);
        if (gateReported === note)
            return;
        gateReported = note;
        publicationRecord({ kind: 'skip', layer: 'shell', site: 'shell:reconcile', reason: 'predicate-failed', note });
    };
    const allowed = (agent) => {
        if (!ready || stopped || !agent?.session)
            return false;
        let verdict;
        try {
            verdict = gate.allows(agent);
        }
        catch (error) {
            reportGateFailure(error);
            return false;
        }
        if (!verdict)
            return false;
        try {
            const policy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session });
            return policy !== undefined && MODES.includes(policy.mode) && (policy.mode === 'danger-full-access' || !!ctx.get('sandbox')?.confine);
        }
        catch {
            return false;
        }
    };
    // A withdrawn registration leaves no trace in the session log: only dispatch attempts are
    // recorded there, and those never happen once the function is gone (#ops-loss). Every verdict
    // this module reaches about publishing therefore leaves one line in the local sink, keyed by
    // the session it belongs to.
    const sessionId = (agent) => {
        try {
            const id = agent?.session?.id;
            return typeof id === 'string' && id !== '' ? id : undefined;
        }
        catch {
            return undefined;
        }
    };
    const record = (kind, agent, fields) => {
        publicationRecord({ kind, layer: 'shell', site: 'shell:reconcile', session: sessionId(agent), ...fields });
    };
    const clear = (entry) => {
        // Keep cleanup isolated: one failed layer must not strand other sessions.
        try {
            withToolChange([entry.agent], () => entry.dispose?.());
        }
        catch (error) {
            ctx.logger?.warn?.(`dsh-ops: bash tool teardown failed; continuing with the remaining sessions: ${errorMessage(error)}`);
        }
        finally {
            if (bashOwners.get(entry.agent)?.entry === entry)
                bashOwners.delete(entry.agent);
            entry.dispose = undefined;
            entry.published = undefined;
            entry.generation = undefined;
            // A cancelled attempt's settle callback no longer speaks for this entry.
            entry.pending = false;
        }
    };
    /** Whether the host refused this very tool name in this very registry layer. */
    const nameConflict = (error) => /is already registered/i.test(errorMessage(error));
    /**
     * Publish one bash layer for an entry.
     *
     * An owned layer that is still allowed stays authoritative when two of this plugin's rows
     * briefly both serve one agent (a mode or preset transition overlaps): re-registering the
     * same name in the same layer can only fail (#842), so the later row stands by until the
     * owner withdraws or unloads.
     */
    const publish = (entry, definition, attemptGeneration, action = 'register') => {
        if (!entry.ctx)
            return;
        const previous = bashOwners.get(entry.agent);
        if (previous && previous.entry !== entry && previous.allowed())
            return;
        if (previous && previous.entry !== entry)
            previous.clear();
        let dispose;
        try {
            dispose = publicationRegistration(entry.ctx, () => withToolChange([entry.agent], () => entry.ctx.tools.register(definition)));
        }
        catch (error) {
            reportRejected(entry, attemptGeneration, definition, error);
            return;
        }
        entry.dispose = dispose;
        bashOwners.set(entry.agent, { entry, allowed: () => allowed(entry.agent), clear: () => clear(entry) });
        admit(entry, dispose, definition, attemptGeneration, action);
    };
    /** Only the current attempt can publish this entry or latch a failure for its generation. */
    const admit = (entry, dispose, definition, attemptGeneration, action) => {
        const live = () => {
            if (entry.dispose !== dispose)
                return;
            entry.pending = false;
            entry.definition = definition;
            entry.published = true;
            entry.generation = attemptGeneration;
            entry.failed = undefined;
            record('publish', entry.agent, { generation: attemptGeneration, published: true, probe: true, action });
        };
        const reject = (error) => {
            if (entry.dispose !== dispose)
                return;
            const failed = publicationLeaseState(dispose) === 'failed';
            clear(entry);
            if (failed)
                reportRejected(entry, attemptGeneration, definition, error);
            else
                ctx.logger?.warn?.(`dsh-ops: bash publication cancelled for agent ${entry.agent.id}: ${errorMessage(error)}`);
        };
        const state = publicationLeaseState(dispose);
        if (state === 'settled') {
            live();
            return;
        }
        if (state === 'pending') {
            entry.pending = true;
            void publicationReady(dispose).then(live, reject);
            return;
        }
        reject(publicationLeaseError(dispose));
    };
    /**
     * Report one failed registration, then restore the definition that last worked once — but
     * never the identical name the layer just refused.
     *
     * The attempt is latched to its generation: later passes at the same generation skip the
     * entry instead of storming the registry (#579); a turn boundary or an authority change
     * clears the latch before any retry.
     */
    const reportRejected = (entry, attemptGeneration, attempted, error) => {
        entry.failed = attemptGeneration;
        ctx.logger?.warn?.(`dsh-ops: bash publication failed: ${errorMessage(error)}`);
        record('error', entry.agent, { generation: attemptGeneration, published: false, probe: false, reason: 'other', action: 'publish-failed' });
        // Re-registering keeps the session on the definition that last worked (#30) — unless the
        // registry refused this very name in this layer: the identical retry used to pair a second
        // failure with the first (#842).
        if (entry.definition === undefined || entry.definition === attempted || nameConflict(error))
            return;
        let restore;
        try {
            restore = publicationRegistration(entry.ctx, () => withToolChange([entry.agent], () => entry.ctx.tools.register(entry.definition)));
        }
        catch (restoreError) {
            ctx.logger?.warn?.(`dsh-ops: bash restoration failed: ${errorMessage(restoreError)}`);
            return;
        }
        entry.dispose = restore;
        admit(entry, restore, entry.definition, attemptGeneration, 'restore');
    };
    /** Only slow passes earn a line: the common pass is sub-millisecond and would bury the log. */
    const TIMED_RECONCILE_MS = 50;
    const reconcile = (refreshDefinitions = false) => {
        if (refreshDefinitions)
            ++generation;
        const started = Date.now();
        gateReported = undefined;
        try {
            reconcilePass(refreshDefinitions);
        }
        finally {
            const took = Date.now() - started;
            if (took >= TIMED_RECONCILE_MS)
                publicationRecord({ kind: 'timing', layer: 'shell', site: 'shell:reconcile', action: refreshDefinitions ? 'refresh' : 'pass', durationMs: took, generation, tools: entries.size });
        }
    };
    // An entry's injected scope dies with its Agent fiber, and a retired scope throws on the first
    // service read: the publish loop reads `entry.ctx.tools` before it can decide anything, so one
    // dead Agent took the whole pass with it and the deferred caller recorded an opaque failure.
    // The ledger named the line (`at reconcilePass (session-shells.js:336)`), which is how the guard
    // found its place. A dead entry has nothing to reconcile, publish or mask.
    const liveEntry = (entry) => entry.ctx !== undefined && teardownDeferred(entry.ctx) === undefined;
    const reconcilePass = (refreshDefinitions = false) => {
        // Resolve live authority cheaply, but never withdraw an unrelated, unchanged layer.
        // Publish ancestors before adding masks, so a newly available parent is also hidden
        // from already tracked restricted children. Existing masks remain authoritative.
        const permitted = new Map([...entries].map(([agent]) => [agent, allowed(agent)]));
        for (const [agent, entry] of entries) {
            if (!liveEntry(entry))
                continue;
            const publishable = permitted.get(agent) === true;
            if (!publishable)
                entry.failed = undefined;
            // The refusal queue owns a pending attempt, and a failure this generation already
            // reported itself; only a real change retries (#579).
            if (publishable && (entry.pending || entry.failed === generation))
                continue;
            // The recorded flag is this module's own bookkeeping: a host rebuild can drop the
            // registration while it still reads true, and a publishable entry that trusts it
            // is never republished (#ops-loss). A mask below (published false) is not re-probed.
            const visible = publishable ? registrationVisible(entry.ctx?.tools, agent, BASH_TOOL) : true;
            if (entry.dispose && entry.published === publishable
                && (!publishable || (entry.generation === generation && visible))) {
                if (publishable && entry.generation === generation && refreshDefinitions)
                    record('skip', agent, { generation: entry.generation, published: true, probe: true, action: 'kept' });
                continue;
            }
            const stale = publishable && entry.published === true && entry.generation === generation && !visible;
            const wasPublished = entry.published === true;
            const previousGeneration = entry.generation;
            clear(entry);
            if (!publishable) {
                if (wasPublished)
                    record('withdraw', agent, { generation: previousGeneration, published: true, probe: true, action: 'clear' });
                continue;
            }
            if (stale)
                record('probe-miss', agent, { generation: previousGeneration, published: true, probe: false, action: 'republish' });
            const base = bashToolDefinition({ file: bash.file, source: bash.source, subprocess: ctx.get('subprocess') });
            const definition = hostBashDefinition(ctx, base, (args, exec, standing, policy, dshEnv, options) => startSessionBash({ ctx, bash, active: () => entry.published === true && entry.definition === definition
                    && exec.agent !== undefined && entries.has(exec.agent) && allowed(exec.agent) }, args, exec, standing, policy, dshEnv, options, worker, config.persistentShell === true), async (args, session, exec) => {
                const basis = await resolveSessionDirectory(ctx, exec.agent, exec.signal);
                return { workdir: sessionWorkdir(args, { header: { cwd: basis.cwd } }), basis };
            }, jobs);
            publish(entry, definition, generation, wasPublished ? 'restore' : 'register');
        }
        for (const [agent, entry] of entries) {
            if (!liveEntry(entry) || permitted.get(agent) || stopped || entry.dispose)
                continue;
            const tools = ctx.get('tools');
            // `ops_bash` lands in the Agent's own layer, and `restrict()` masks inherited global
            // names only, so masking it can never succeed: the attempt was retried and reported
            // on every pass instead of being left as the boundary it is (#652). An inherited
            // Bash a host does expose in `restrictableNames` keeps the mask below.
            if (!tools?.view?.(agent)?.restrictableNames?.has?.(BASH_TOOL))
                continue;
            if (tools.get?.(BASH_TOOL, agent)) {
                try {
                    entry.dispose = publicationRegistration(entry.ctx, () => withToolChange([agent], () => entry.ctx.tools.restrict({ deny: [BASH_TOOL] })));
                    entry.published = false;
                    record('withdraw', agent, { generation: entry.generation, published: true, probe: true, action: 'mask' });
                }
                catch (error) {
                    ctx.logger?.warn?.(`dsh-ops: inherited bash restriction failed: ${errorMessage(error)}`);
                }
            }
        }
    };
    // Session events are delivered while the host is publishing an append. Both
    // register and dispose may append their own events, so leave that window first.
    // Coalesce a burst and read current authority when the pass actually runs.
    const scheduleReconcile = (refreshDefinitions = false) => {
        if (stopped)
            return Promise.resolve();
        refreshPending ||= refreshDefinitions;
        if (scheduled)
            return pending;
        pending = new Promise(resolve => { settle = resolve; });
        scheduled = setImmediate(() => {
            scheduled = undefined;
            const pass = pending, done = settle;
            settle = undefined;
            const refresh = refreshPending;
            refreshPending = false;
            try {
                if (!stopped) {
                    try {
                        reconcile(refresh);
                    }
                    catch (error) {
                        // A deferred pass has no caller left to catch it: without this the failure
                        // surfaces as an uncaught exception, and the awaiters below see success.
                        ctx.logger?.warn?.(`dsh-ops: deferred bash reconcile failed: ${errorMessage(error)}`);
                        // The class alone says only that a pass threw: the clipped message is what
                        // names the call that threw it, and `note` is the one field the ledger keeps
                        // free text in.
                        publicationRecord({ kind: 'error', layer: 'shell', site: 'shell:reconcile', reason: 'deferred-failed', action: teardownDeferred(ctx), note: deferredNote(error, errorMessage(error)) });
                    }
                }
            }
            finally {
                if (pending === pass)
                    pending = undefined;
                done?.();
            }
        });
        return pending;
    };
    /**
     * Force one pass for a session's bash layer and report what became visible.
     *
     * The PTC loader cannot publish bash itself — the host owns that schema and this
     * module owns the layer — so a session whose bash registration was dropped has no
     * way back from inside a program. This is that way: the owner of the layer runs its
     * own reconcile, and the answer is the view's state afterwards, never an assumption
     * that the pass worked. Nothing is disposed here on the caller's behalf: with the
     * liveness probe above, a missing registration republishes on the same pass, and a
     * present one needs no work.
     * @param {object} agent - the Agent asking for its bash layer back.
     * @returns {Promise<boolean>} whether bash resolves for that Agent now.
     */
    const reload = async (agent) => {
        const entry = entries.get(agent);
        if (!entry || stopped || !allowed(agent) || !liveEntry(entry))
            return false;
        await scheduleReconcile();
        return registrationVisible(entry.ctx?.tools, agent, BASH_TOOL);
    };
    const attach = (agent) => {
        if (stopped || !agent?.ctx || entries.has(agent))
            return;
        const entry = { agent, ctx: undefined, fiber: undefined, dispose: undefined, definition: undefined };
        entries.set(agent, entry);
        try {
            entry.fiber = agent.ctx.plugin(child => {
                child.inject(['tools'], toolsCtx => {
                    // Cordis withdraws the previous injection's layer even when the preset and policy stay the same.
                    if (entry.ctx)
                        clear(entry);
                    entry.ctx = toolsCtx;
                    scheduleReconcile();
                });
            });
        }
        catch (error) {
            // A failed attach must not leave the half-built entry behind: `entries` is what
            // makes a later attempt skip this Agent, so the session would never get a bash
            // layer again, and reconcilePass skips an entry with no ctx without a word.
            entries.delete(agent);
            ctx.logger?.warn?.(`dsh-ops: bash layer for agent ${sessionId(agent) ?? '<unknown>'} could not be attached: ${errorMessage(error)}`);
            publicationRecord({ kind: 'error', layer: 'shell', site: 'shell:agent', ...(sessionId(agent) ? { session: sessionId(agent) } : {}), reason: 'attach-failed' });
        }
        return entry;
    };
    const detach = (agent) => {
        const entry = entries.get(agent);
        if (!entry)
            return;
        entries.delete(agent);
        // Removal revokes retained callbacks immediately. Dispose can emit a tool
        // change too, including when another observer disposes during an append.
        const retired = new Promise(resolve => setImmediate(resolve)).then(async () => {
            clear(entry);
            await entry.fiber?.dispose();
        });
        retiring.add(retired);
        void retired.finally(() => { retiring.delete(retired); }).catch(() => { /* the disposer reports its own failure */ });
        scheduleReconcile();
        return retired;
    };
    ctx.effect(() => async () => {
        stopped = true;
        if (scheduled)
            clearImmediate(scheduled);
        scheduled = undefined;
        settle?.();
        settle = undefined;
        pending = undefined;
        // allSettled: one failing detach must not leave the remaining sessions' bash layers published.
        await Promise.allSettled([...entries.keys()].map(detach));
        await Promise.allSettled(retiring);
    }, 'dsh-ops: session bash layers');
    /**
     * A failed bash layer belongs to one agent (F171): the serial creation dispatch must not see
     * it, and a disposed agent has no waiter at all. The label is the site, so attach, detach and
     * session events stay distinguishable in the ledger.
     */
    /** One contained recorder per site (F171): the ledger keeps a literal site, so every record stays attributable. */
    const warnFailure = (label, error) => ctx.logger?.warn?.(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    const sessionOf = (args) => { const subject = args?.[0]?.agent ?? args?.[0]; return subject?.session ? sessionIdOf(subject) : undefined; };
    const reportAttachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'shell', site: 'shell:agent', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'attach-failed' }); };
    const reportDetachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'shell', site: 'shell:detach', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'detach-failed' }); };
    const reportEventFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'shell', site: 'shell:event', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'lifecycle-failed' }); };
    ctx.on('agent/created', containListener('shell:agent', reportAttachFailure, async ({ agent }) => {
        const entry = attach(agent);
        if (!entry)
            return;
        await entry.fiber;
        await scheduleReconcile();
    }));
    ctx.on('agent/disposed', containListener('shell:detach', reportDetachFailure, ({ agent }) => detach(agent)));
    ctx.on('session/event', containListener('shell:event', reportEventFailure, (_session, event) => {
        const type = event.type;
        // A sandbox-mode change only re-resolves authority; republishing every sibling
        // definition would break the stable-definition contract. A preset selection can
        // change which Agent this row serves, so it must rebuild definitions.
        if (type === 'sandbox/mode')
            scheduleReconcile();
        else if (type === 'agent-preset/selected')
            scheduleReconcile(true);
        // A turn boundary re-asserts authority: an interrupted turn can leave state no other
        // event has reconciled, and the first request of the new turn must not run on it (#873).
        // Whatever blocked the previous attempt may also be gone by now, so the per-generation
        // failure latch resets with it.
        else if (type === 'turn/start') {
            for (const entry of entries.values())
                entry.failed = undefined;
            scheduleReconcile();
        }
    }));
    if (gate.watch)
        ctx.effect(() => gate.watch(() => { void scheduleReconcile(true); }), 'dsh-ops: bash mode observer');
    ctx.inject(['sandbox'], () => { scheduleReconcile(); });
    ctx.inject(['jobs'], jobsCtx => {
        jobs = jobsCtx.get('jobs');
        scheduleReconcile(true);
        jobsCtx.effect(() => () => { jobs = undefined; scheduleReconcile(true); });
    });
    ctx.inject(['sandboxPolicy', 'subprocess'], authorityCtx => {
        ready = true;
        scheduleReconcile(true);
        authorityCtx.effect(() => () => { ready = false; scheduleReconcile(); }, 'dsh-ops: bash authority and executor');
    });
    for (const agent of ctx.get('agents')?.list?.() ?? [])
        attach(agent);
    return { reloadBash: reload };
}
