import { rootOf } from '../adapter/dsh/root.js';
import { record, errorDetail, errorText } from './boundary.js';
import { CONTINUE_PAGE_BYTES, SEARCH_CONTINUE_PAGE_BYTES, SEARCH_FIRST_PAGE_BYTES, indexCacheRequest, workerEnvelope } from './protocol.js';
import path from 'node:path';
import { credentialPath, credentialRefusal, credentialRoots } from '../credential-policy.js';
import { ensureSessionTemp, sessionTempDir } from '../session-temp.js';
import { denied, authorityChanged, normalizeNativeDenial, credentialDenied } from '../permissions.js';
import { inside, anchoredPath, sessionAnchors, sameAuthority, fileWriteRoots } from '../authority-paths.js';
import { callWorker } from './resident-client.js';
import { resolveWorker } from './runtime.js';
import { FILE_MUTATIONS } from '../policy.js';
import { normalizeArguments } from '../capabilities/arguments.js';
import { resolveReadFiles } from './read-files.js';
import { withCallBudget, CallBudgetError } from '../kernel/call-budget.js';
import { InvocationDeadlineError } from '../lifecycle/invocations.js';
import { withResultSession } from '../kernel/result-lifecycle.js';
import { resultStorage } from '../kernel/result-storage.js';
import { resolveSessionDirectory } from '../adapter/dsh/working-directory.js';
import { tryWslRead } from './wsl-worker.js';
import { workerSettlement } from './settlement.js';
import { renderedTokens, spillResult } from './spill.js';
import { noteRepeat, outcomeFailure, outcomeFlags, outcomePaged, outcomeStatus, recordUsage } from '../kernel/tool-usage.js';
import { nextStepFor } from './next-step.js';
export { resolveWorker };
export function failure(code, message, phase = 'preflight', effectState = 'none', nextAction) {
    return { status: code === 'POLICY_DENIED' ? 'rejected' : 'error', phase,
        changed: 0, matched: 0, skipped: 0, failed: 0, complete: false, omitted: 0,
        error: { code, phase, retryable: false, effectState,
            nextAction: nextAction ?? nextStepFor(code, effectState), message } };
}
function absoluteTarget(raw, cwd) {
    if (typeof raw !== 'string' || raw.length === 0 || raw.includes('\0'))
        return undefined;
    return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(cwd, raw);
}
/** Host `fs` service, when the deployment has one; observation is skipped without it. */
/**
 * Name the refusal for a move that cannot be a rename.
 *
 * `move` is a rename with no copy-delete fallback, and the native layer answers a cross-volume
 * attempt with a bare ACCESS_DENIED (os error 5). Measured 2026-12-17: `move` from C: to E: reported
 * `move: 拒绝访问。 (os error 5)`, which reads like a permission problem rather than a design limit.
 * @param source - the resolved source path.
 * @param destination - the resolved destination path.
 * @returns the refusal text, or undefined when both names sit on one volume.
 */
export function crossVolumeMove(source, destination) {
    const from = path.parse(String(source)).root;
    const to = path.parse(String(destination)).root;
    if (from.toLowerCase() === to.toLowerCase())
        return undefined;
    return `move cannot cross volumes: ${from || '(no volume)'} and ${to || '(no volume)'} are different filesystems; a move is a rename, so copy the file and remove the source instead`;
}
function hostFs(ctx) {
    try {
        const service = ctx.get('fs');
        return typeof service?.resolve === 'function' && typeof service?.stat === 'function' ? service : undefined;
    }
    catch {
        return undefined;
    }
}
/** Resolve and stat one path through the host provider, as host read does before reading. */
async function hostObservation(fsService, file, cwd, signal) {
    if (!fsService)
        return undefined;
    try {
        const target = await fsService.resolve(file, { cwd, signal });
        return { target, info: await fsService.stat(target, signal) };
    }
    catch {
        return undefined;
    }
}
/** Record an observation in the host's read-before-edit table; best effort, never fails the call. */
function emitObserved(ctx, observed, exec) {
    if (!observed)
        return;
    const { target, info } = observed;
    const observation = info === undefined ? { kind: 'absent' }
        : info.type === 'file' && info.version ? { kind: 'present', version: info.version } : undefined;
    if (!observation)
        return;
    try {
        ctx.emit('fs/observed', target, observation, exec);
    }
    catch { /* the completed effect stands */ }
}
/** Refresh host observations for files a completed replace wrote (#17). */
async function observeReplaced(ctx, fsService, value, cwd, exec, signal) {
    if (!fsService || value?.status !== 'completed' || value.dryRun || !(Number(value.changed) > 0) || !Array.isArray(value.items))
        return;
    for (const item of value.items) {
        if (!record(item) || typeof item.path !== 'string')
            continue;
        const observed = await hostObservation(fsService, item.path, cwd, signal);
        // A size mismatch means another writer landed after our publish; leave the host to report stale.
        if ((item.removed && observed && observed.info === undefined) || (observed?.info?.type === 'file' && observed.info.size === item.bytesAfter))
            emitObserved(ctx, observed, exec);
    }
}
async function dispatch(ctx, file, tool, args, exec, signal, config) {
    try {
        const session = exec?.agent?.session;
        if (!session?.id)
            return failure('EXECUTOR_UNAVAILABLE', 'An authoritative session identity is required.');
        return await withResultSession(ctx, session, signal, currentSignal => withCallBudget(rootOf(ctx), String(session.id), currentSignal, async () => {
            const basis = await resolveSessionDirectory(ctx, exec.agent, currentSignal);
            const value = await invokeTrusted(ctx, file, tool, args, exec, currentSignal, basis.cwd, config);
            // Credential refusals deliberately disclose no absolute path, including ancestors.
            if (record(value) && record(value.error) && value.error.code === 'CREDENTIAL_DENIED')
                return value;
            return { ...value, resolvedFrom: basis.cwd, cwdSource: basis.source };
        }));
    }
    catch (error) {
        if (error instanceof CallBudgetError) {
            const value = failure(error.code, error.message);
            value.error.nextAction = error.message;
            return value;
        }
        // The refusal stands, but the cause must not vanish: a rejected authority root, a broken
        // sandbox preparation and a host service that is genuinely gone all used to read the same.
        const detail = errorDetail(error);
        ctx.logger?.warn?.(`dsh-ops: ${tool} failed before the worker ran: ${detail}`);
        return failure('EXECUTOR_UNAVAILABLE', `DSH file authority or preparation is unavailable; no unrestricted fallback was attempted. Cause: ${detail}`);
    }
}
async function invokeTrusted(ctx, file, tool, args, exec, signal, cwd, config) {
    const session = exec?.agent?.session;
    if (!session?.id || typeof cwd !== 'string' || !path.isAbsolute(cwd))
        return failure('EXECUTOR_UNAVAILABLE', 'An authoritative session identity and cwd are required.');
    const policyService = ctx.get('sandboxPolicy');
    const subprocess = ctx.get('subprocess');
    if (!policyService?.resolve || !subprocess?.spawn)
        return failure('EXECUTOR_UNAVAILABLE', 'DSH policy and subprocess services are required.');
    let policy;
    try {
        policy = policyService.resolve({ session });
    }
    catch {
        return failure('EXECUTOR_UNAVAILABLE', 'DSH policy resolution failed.');
    }
    if (!['read-only', 'workspace-write', 'danger-full-access'].includes(policy?.mode)
        || typeof policy.workspaceRoot !== 'string' || !path.isAbsolute(policy.workspaceRoot))
        return failure('EXECUTOR_UNAVAILABLE', 'Invalid authoritative DSH policy.');
    args = normalizeArguments(tool, args);
    if (!record(args))
        return failure('INVALID_ARGUMENT', 'Arguments must be an object.');
    const mutates = FILE_MUTATIONS.includes(tool);
    const reads = tool === 'read_files' ? resolveReadFiles(args, cwd) : undefined;
    if (reads && 'error' in reads)
        return failure('INVALID_ARGUMENT', reads.error);
    const operationPath = absoluteTarget(args?.path ?? '.', cwd);
    if (!operationPath)
        return failure('INVALID_ARGUMENT', 'path must be a non-empty path.');
    // Credential locations are refused before the worker is spawned, so no read of one ever reaches a
    // result. On by default; a row can turn the fence off for itself (report: credential fence).
    if ((config?.denyCredentialReads ?? true) !== false) {
        for (const target of reads ? reads.files.map(file => file.path) : [operationPath]) {
            const verdict = credentialPath(target);
            if (verdict.denied) {
                const refusal = credentialRefusal(target, verdict.matched);
                return credentialDenied(refusal.message);
            }
        }
    }
    const destination = ['copy', 'move'].includes(tool) ? absoluteTarget(args?.to, cwd) : undefined;
    if (['copy', 'move'].includes(tool) && !destination)
        return failure('INVALID_ARGUMENT', 'to must be a non-empty path.');
    if (destination && (config?.denyCredentialReads ?? true) !== false) {
        const verdict = credentialPath(destination);
        if (verdict.denied) {
            const refusal = credentialRefusal(destination, verdict.matched);
            return credentialDenied(refusal.message);
        }
    }
    // A move is a rename: the native worker refuses a cross-volume move with a bare
    // ACCESS_DENIED (os error 5) that names no cause. Compare the volume roots here so the
    // refusal says what the caller must do instead.
    if (tool === 'move' && destination !== undefined) {
        const refusal = crossVolumeMove(operationPath, destination);
        if (refusal !== undefined)
            return failure('ACCESS_DENIED', refusal);
    }
    // The temporary root is the session's OWN directory, not the shared system temp: the host sandbox
    // grants `/tmp` to workspace-write on Linux, so endorsing the whole directory here would let one
    // session replace another session's temporary files. The kernel still allows more than this fence
    // does; the fence is deliberately the narrower of the two.
    const privateTemp = sessionTempDir(session.id);
    const anchors = sessionAnchors(policy, cwd);
    const trustedPath = (value) => anchoredPath(value, anchors);
    const writeRoots = fileWriteRoots(policy, privateTemp, cwd);
    const writeTargets = tool === 'copy' && destination ? [destination] : [operationPath, ...(destination ? [destination] : [])];
    const requiredMode = (current) => {
        const roots = fileWriteRoots(current, privateTemp, cwd);
        return writeTargets.every(target => roots.some(root => inside(root, anchoredPath(target, sessionAnchors(current, cwd)))))
            ? 'workspace-write' : 'danger-full-access';
    };
    if (mutates && policy.mode === 'read-only')
        return denied(policy, tool, requiredMode(policy), 'The user selected read-only; no files were changed.');
    if (mutates && policy.mode === 'workspace-write') {
        for (const target of writeTargets) {
            const identity = trustedPath(target);
            if (!writeRoots.some(root => inside(root, identity))) {
                return denied(policy, `${tool} outside the workspace, explicit writable roots or this session's temporary directory`, 'danger-full-access', 'The user authorized workspace writes only; no files were changed.');
            }
            if (inside(writeRoots[1], identity)) {
                const created = ensureSessionTemp(writeRoots[1]);
                if (!created.ok)
                    return failure('EXECUTOR_UNAVAILABLE', created.message);
            }
        }
    }
    // Do NOT realpath the caller's parents here: that would erase a symlink/junction before
    // the no-follow native traversal could reject it (especially on create-only writes).
    // The kernel frame for `read_files` accepts exactly one field (`files`); spreading the caller's
    // object here leaked an official `file_path` into it and the worker refused the whole call with
    // `unknown field file_path` instead of reading anything.
    const workerArgs = reads
        ? { files: reads.files.map(file => ({ ...file, path: trustedPath(file.path) })) }
        : { ...args, path: trustedPath(operationPath), ...(destination ? { to: trustedPath(destination) } : {}) };
    // Traversals skip credential directories by identity, so a glob or grep cannot even name a private
    // key that sits below one.
    const denyRoots = (config?.denyCredentialReads ?? true) !== false ? credentialRoots() : [];
    const storage = await resultStorage(ctx, session, exec.agent, file, tool, policy, denyRoots, (config?.denyCredentialReads ?? true) !== false, signal).catch((error) => {
        // Unavailability returns undefined without throwing, so anything caught here is a real
        // failure that must not disappear.
        ctx.logger.warn('dsh-ops: result storage setup failed: ' + String(error?.message ?? error));
        return undefined;
    });
    const envelope = workerEnvelope('file', { root: trustedPath(cwd), scope: String(session.id), tool, args: workerArgs, read_only: policy.mode === 'read-only', deny_roots: denyRoots, deny_credential_names: (config?.denyCredentialReads ?? true) !== false, ...(policy.mode === 'workspace-write' ? { write_roots: writeRoots } : {}), ...indexCacheRequest({ enabled: config?.indexCache === true }) }, config?.toolCallTimeoutMs, storage);
    // Budget by granularity and by whether this page continues one already read. Search results
    // are items (a match can be a whole long line) so their first page is twice a file's; a
    // continuation gets more because the caller has already decided it wants the rest.
    // The envelope carries the number: the worker assembles to it and the stdout collector below
    // is sized from it — raising one without the other rejected the result.
    const search = tool === 'grep' || tool === 'glob';
    // Both pagers advance by `offset`: a file page reports `nextOffset` and a search page reports
    // the index of the next match. `continuation` is a second spelling only some paths carry.
    const continuation = (typeof args.continuation === 'string' && args.continuation !== '')
        || (!reads && Number(args.offset) > 1);
    if (search)
        envelope.budget.maxBytes = continuation ? SEARCH_CONTINUE_PAGE_BYTES : SEARCH_FIRST_PAGE_BYTES;
    else if (continuation)
        envelope.budget.maxBytes = CONTINUE_PAGE_BYTES;
    const input = JSON.stringify(envelope);
    if (Buffer.byteLength(input) > 2 * 1024 * 1024)
        return failure('OUTPUT_LIMIT', tool === 'write_file'
            ? 'write_file content makes the request exceed the 2 MiB byte budget; split it into smaller writes.'
            : 'Request exceeds the 2 MiB byte budget.');
    let spawned = false;
    try {
        // Trusted, fixed file operations follow DSH fs-sandbox's policy fence,
        // not an arbitrary-code runner. The worker accepts data, never shell/code.
        // This is the only file execution path, not a sandbox-failure fallback.
        const argv = [file];
        signal?.throwIfAborted?.();
        const fsService = hostFs(ctx);
        // Stat before reading, like host read: a concurrent change records the older version and fails stale later.
        const readObservation = ['inspect_local_file', 'stat'].includes(tool) ? await hostObservation(fsService, operationPath, cwd, signal) : undefined;
        // The per-file observations are issued before the read starts, so a concurrent change still
        // records the older version, but they are awaited only after the result landed: for a batch
        // read their host round trips then overlap the worker call instead of adding to it.
        const observations = reads ? Promise.all(reads.files.map(file => hostObservation(fsService, file.path, cwd, signal))) : undefined;
        signal?.throwIfAborted?.();
        const current = policyService.resolve({ session });
        if (!sameAuthority(current, policy)) {
            if (!['read-only', 'workspace-write', 'danger-full-access'].includes(current?.mode) || !path.isAbsolute(current?.workspaceRoot ?? ''))
                return failure('EXECUTOR_UNAVAILABLE', 'Invalid authoritative DSH policy after preparation.');
            const required = mutates ? requiredMode(current) : undefined;
            if (mutates && (current.mode === 'read-only' || (current.mode === 'workspace-write' && required === 'danger-full-access')))
                return denied(current, tool, required, 'Authority changed during preparation; no files were changed.');
            return authorityChanged(current, tool);
        }
        const delegated = await tryWslRead(subprocess, file, envelope, cwd, signal, () => {
            const latest = policyService.resolve({ session });
            return sameAuthority(latest, policy);
        }, config, { warn: message => ctx.logger?.warn?.(message) });
        let transportInput = input;
        if (signal.aborted)
            return failure('CANCELLED', 'The file call was cancelled before backend admission or result publication.');
        const latest = policyService.resolve({ session });
        if (!sameAuthority(latest, policy)) {
            if (!['read-only', 'workspace-write', 'danger-full-access'].includes(latest?.mode) || !path.isAbsolute(latest?.workspaceRoot ?? ''))
                return failure('EXECUTOR_UNAVAILABLE', 'Invalid authoritative DSH policy after WSL preparation.');
            const required = mutates ? requiredMode(latest) : undefined;
            if (mutates && (latest.mode === 'read-only' || (latest.mode === 'workspace-write' && required === 'danger-full-access')))
                return denied(latest, tool, required, 'Authority changed during preparation; no files were changed.');
            return authorityChanged(latest, tool);
        }
        if (!delegated.handled) {
            if (signal.aborted || delegated.remainingMs < 1)
                return failure('TIMEOUT', 'The original call budget expired during WSL preparation; no replay was attempted.');
            transportInput = JSON.stringify({ ...envelope, budget: { ...envelope.budget, timeoutMs: delegated.remainingMs } });
        }
        const result = delegated.handled ? { readers: true, interrupted: false, lossy: false, exitCode: 0, stderr: '', value: delegated.value, invalid: undefined }
            : await callWorker({
                subprocess,
                binary: file,
                cwd,
                spec: { argv, cwd, stdio: { stdin: { data: transportInput }, stdout: { maxBytes: envelope.budget.maxBytes }, stderr: { maxBytes: 16 * 1024, spill: { maxBytes: 64 * 1024 * 1024 } } }, graceMs: 1000, signal },
                input: transportInput,
                timeoutMs: envelope.budget.timeoutMs,
                graceMs: 1000,
                signal,
                config,
                onSpawn: () => { spawned = true; },
            });
        if (!result.readers)
            return failure('RESULT_UNKNOWN', mutates ? 'Worker output readers are unavailable; inspect postconditions.' : 'Read-only worker output readers are unavailable; no files were changed.', 'verify', mutates ? 'unknown' : 'none');
        if (result.interrupted) {
            const code = mutates ? 'RESULT_UNKNOWN' : signal.reason instanceof InvocationDeadlineError ? 'TIMEOUT' : signal.aborted ? 'ABORTED' : 'RESULT_UNKNOWN';
            const message = mutates ? 'Worker interrupted; inspect postconditions.' : code === 'TIMEOUT' ? 'Read-only worker deadline expired; no files were changed.'
                : code === 'ABORTED' ? 'Read-only worker was cancelled; no files were changed.' : 'Read-only worker was interrupted; no files were changed.';
            return failure(code, message, 'execute', mutates ? 'unknown' : 'none');
        }
        if (result.lossy)
            return failure('OUTPUT_LIMIT', mutates ? 'Worker output exceeded the byte budget; operation facts may have changed.' : 'Read-only worker output exceeded the byte budget; no files were changed.', 'verify', mutates ? 'unknown' : 'none');
        if (result.exitCode !== 0) {
            const settlement = workerSettlement(result, mutates);
            return failure(settlement.code, settlement.message, settlement.phase, settlement.effectState, settlement.nextAction);
        }
        if (result.invalid === 'json')
            return failure('RESULT_UNKNOWN', mutates ? 'Worker returned invalid JSON; inspect postconditions.' : 'Read-only worker returned invalid JSON; no files were changed.', 'verify', mutates ? 'unknown' : 'none');
        if (!result.value)
            return failure('RESULT_UNKNOWN', mutates ? 'Worker returned a non-object result; inspect postconditions.' : 'Read-only worker returned a non-object result; no files were changed.', 'verify', mutates ? 'unknown' : 'none');
        const value = result.value;
        // Report reads/writes to the host's read-before-edit table, exactly like host read/edit. (#17)
        if (['inspect_local_file', 'stat'].includes(tool) && value?.status === 'completed')
            emitObserved(ctx, readObservation, exec);
        if (reads && Array.isArray(value?.items)) {
            const readObservations = await observations;
            for (const [index, item] of value.items.entries()) {
                if (record(item) && item.status === 'completed')
                    emitObserved(ctx, readObservations[index], exec);
            }
        }
        if (mutates)
            await observeReplaced(ctx, fsService, value, cwd, exec, signal);
        const normalized = normalizeNativeDenial(value, policy, tool, mutates ? requiredMode(policy) : 'workspace-write');
        return spillResult({ ...normalized, sandbox: { mode: policy.mode, enforcement: 'policy', boundary: 'trusted-native-file-operations' } }, { tool, args, sessionId: String(session.id), readOnly: policy.mode === 'read-only', measure: (value) => renderedTokens(tool, args, value) });
    }
    catch (error) {
        return failure(spawned && mutates ? 'RESULT_UNKNOWN' : 'EXECUTOR_UNAVAILABLE', `DSH trusted file executor failed; this is not a user authorization denial. ${errorText(error)}`, 'execute', spawned && mutates ? 'unknown' : 'none');
    }
}

/**
 * Every file-tool invocation passes here, whether it arrived through the PTC
 * loader or a lease granted to the native runtime; the usage line is written
 * once, after the result settled.
 */
export async function invoke(ctx, file, tool, args, exec, signal, config) {
    const started = Date.now();
    let argsText = '';
    try {
        argsText = JSON.stringify(args ?? null);
    }
    catch { /* an unserialisable argument is recorded as empty */ }
    const value = await dispatch(ctx, file, tool, args, exec, signal, config);
    try {
        const session = exec?.agent?.session?.id;
        const status = outcomeStatus(value);
        const repeat = noteRepeat(session, tool, argsText);
        recordUsage({ api: tool, session, status, ...outcomeFlags(status), ms: Date.now() - started, ...outcomeFailure(value), ...outcomePaged(value),
            inChars: argsText.length, outChars: JSON.stringify(value ?? null).length,
            repeat: repeat.repeat, repeatDigest: repeat.digest });
    }
    catch { /* usage accounting never breaks a tool call */ }
    return value;
}
