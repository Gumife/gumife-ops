import { rootOf } from '../adapter/dsh/root.js';
import { record, errorDetail, errorText } from './boundary.js';
import { callWorker } from './resident-client.js';
import { indexCacheRequest, workerEnvelope } from './protocol.js';
import { withCallBudget, CallBudgetError } from '../kernel/call-budget.js';
import { InvocationDeadlineError } from '../lifecycle/invocations.js';
import { withResultSession } from '../kernel/result-lifecycle.js';
import { exposePosixCache, resultStorage } from '../kernel/result-storage.js';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { credentialPath, credentialRefusal, credentialRoots } from '../credential-policy.js';
import { sessionTempDir } from '../session-temp.js';
import { denied, authorityChanged, executionRestriction, normalizeNativeDenial, credentialDenied } from '../permissions.js';
import { inside, canonicalAnchor, sameAuthority } from '../authority-paths.js';
import { prepareWorkspace } from '../workspace-preparation.js';
import { nextStepFor } from './next-step.js';
import { withBatchOverlapAdvice } from './batch-advice.js';
import { callMutates } from './call-effects.js';
export { resolveWorker } from './runtime.js';
export function failure(code, message, effectState = 'none') {
    return { status: 'error', error: { code, phase: effectState === 'none' ? 'preflight' : 'execute', retryable: false, effectState,
            nextAction: effectState === 'none' ? nextStepFor(code, effectState) : 'Inspect the persistent job manifest; never blindly rerun an interrupted batch.', message } };
}
// For fresh batches these validation failures precede Store::save in ops-batch::run.
// Later path/credential checks become per-item errors in an existing job summary.
// Store::save serializes a typed Job with the already-validated host-generated id.
const BEFORE_AUDIT_ERRORS = new Set(['INVALID_ARGUMENT', 'PATH_RESTRICTED', 'CREDENTIAL_DENIED', 'REFERENCE_EXPIRED']);
function rejectedBeforeAudit(value) {
    const error = value.error;
    // phase/effectState alone do not establish whether an audit exists: persistence
    // IO/quota/conflict failures can report preflight/none after a plan was saved.
    return record(error) && error.phase === 'preflight' && error.effectState === 'none'
        && typeof error.code === 'string' && BEFORE_AUDIT_ERRORS.has(error.code);
}
const publicationDenied = () => failure('PUBLICATION_DENIED', 'PTC admission changed during preparation; no worker was started.');
export async function invoke(ctx, file, tool, args, exec, signal, config, admission) {
    try {
        if (admission && !admission())
            return publicationDenied();
        const session = exec?.agent?.session;
        if (!session?.id)
            return failure('EXECUTOR_UNAVAILABLE', 'An authoritative session identity is required.');
        return await withResultSession(ctx, session, signal, currentSignal => withCallBudget(rootOf(ctx), String(session.id), currentSignal, () => invokeTrusted(ctx, file, tool, args, exec, currentSignal, config, admission)));
    }
    catch (error) {
        if (admission && !admission())
            return publicationDenied();
        if (error instanceof CallBudgetError) {
            const value = failure(error.code, error.message);
            value.error.nextAction = error.message;
            return value;
        }
        // Same rule as the file path: refuse without a fallback, but name the cause instead of
        // reporting every unexpected throw as an unavailable service.
        const detail = errorDetail(error);
        ctx.logger?.warn?.(`dsh-ops: ${tool} failed before the worker ran: ${detail}`);
        return failure('EXECUTOR_UNAVAILABLE', `DSH authority or execution services are unavailable; no unrestricted fallback was attempted. Cause: ${detail}`);
    }
}
async function invokeTrusted(ctx, file, tool, args, exec, signal, config, admission) {
    if (admission && !admission())
        return publicationDenied();
    const session = exec?.agent?.session;
    if (!session?.id)
        return failure('EXECUTOR_UNAVAILABLE', 'An authoritative session identity is required.');
    const policyService = ctx.get('sandboxPolicy');
    const subprocess = ctx.get('subprocess');
    if (!policyService?.resolve || !subprocess?.spawn)
        return failure('EXECUTOR_UNAVAILABLE', 'DSH policy and subprocess services are required.');
    if (!record(args))
        return failure('INVALID_ARGUMENT', 'Arguments must be an object.');
    const newJob = tool === 'batch' && (args.action === 'run' || args.action === 'plan');
    const mutates = callMutates(tool, args);
    const jobId = tool === 'batch' ? (newJob ? `j-${randomUUID()}` : args.id) : undefined;
    let confined, spawned = false;
    const errorResult = (code, message, effect = 'none') => {
        const value = failure(code, message, effect);
        return { ...value, error: { ...value.error, ...(spawned ? { phase: 'execute' } : {}) },
            ...(jobId && (!newJob || spawned) ? { detailsRef: jobId } : {}) };
    };
    try {
        const policy = policyService.resolve({ session });
        if (!['read-only', 'workspace-write', 'danger-full-access'].includes(policy?.mode)
            || !path.isAbsolute(policy?.workspaceRoot ?? ''))
            return failure('EXECUTOR_UNAVAILABLE', 'Invalid authoritative DSH policy; no worker was started.');
        // Model root is a selection, never an authority override. The DSH sandbox
        // retains the original workspaceRoot even when operations select another root.
        if (args?.root !== undefined && (typeof args.root !== 'string' || !path.isAbsolute(args.root)))
            return failure('INVALID_ARGUMENT', 'root must be an absolute path.');
        const operationRoot = args?.root ?? policy.workspaceRoot;
        const { root: _selectedRoot, ...workerArgs } = args ?? {};
        if (tool === 'result' && args?.action === 'purge')
            return failure('INVALID_ARGUMENT', 'purge is reserved for trusted session cleanup.');
        const readOnly = policy.mode === 'read-only';
        if (readOnly && !(tool === 'result' && args?.action === 'page'))
            return denied(policy, `${tool} ${args?.action ?? ''}`, 'workspace-write', 'The user selected read-only. Only existing result pages are permitted; no audit or business data was written.');
        // A batch root can reach a credential file through a copy, a move or a result snapshot, so the
        // credential fence covers the root as well as a read path (report: credential fence).
        if ((config?.denyCredentialReads ?? true) !== false) {
            const verdict = credentialPath(operationRoot);
            if (verdict.denied)
                return credentialDenied(credentialRefusal(operationRoot, verdict.matched).message);
        }
        // Comparison only: never rewrite the selected root passed to the native worker.
        const requiredMode = (current) => requiredModeFor(operationRoot, current, sessionTempDir(session.id));
        if (policy.mode === 'workspace-write' && requiredMode(policy) === 'danger-full-access') {
            return denied(policy, `${tool} outside the workspace and session temporary directory`, 'danger-full-access', 'The selected root is outside the user-authorized workspace.');
        }
        const denyRoots = (config?.denyCredentialReads ?? true) !== false ? credentialRoots() : [];
        if (Buffer.byteLength(JSON.stringify(workerArgs)) > 2 * 1024 * 1024)
            return failure('OUTPUT_LIMIT', 'Request exceeds the 2 MiB byte budget.');
        let argv = [file];
        if (policy.mode !== 'danger-full-access') {
            const sandbox = ctx.get('sandbox');
            if (!sandbox?.confine)
                return failure('EXECUTOR_UNAVAILABLE', 'No DSH process confinement provider; refusing unconfined execution.');
            if (admission && !admission())
                return publicationDenied();
            await prepareWorkspace(policy);
            if (admission && !admission())
                return publicationDenied();
            confined = await sandbox.confine(argv, { ...policy, mode: policy.mode }, signal);
            if (admission && !admission())
                return publicationDenied();
            if (!['full', 'partial'].includes(confined?.enforcement) || !Array.isArray(confined.argv) || !confined.argv.length) {
                return failure('EXECUTOR_UNAVAILABLE', 'Invalid DSH confinement result; refusing unconfined execution.');
            }
            argv = confined.argv;
        }
        const storage = await resultStorage(ctx, session, exec.agent, file, tool, policy, denyRoots, (config?.denyCredentialReads ?? true) !== false, signal, confined, admission).catch((error) => {
            // Unavailability returns undefined without throwing, so anything caught here is a real
            // failure. Swallowing it used to degrade every non-result tool with no trace at all.
            ctx.logger.warn('dsh-ops: result storage setup failed: ' + String(error?.message ?? error));
            return undefined;
        });
        if (admission && !admission())
            return publicationDenied();
        if (tool === 'result' && (args?.action === 'put' || String(args?.id ?? '').startsWith('ref://')) && !storage) {
            return failure('EXECUTOR_UNAVAILABLE', 'Session result storage is unavailable under current host authority.');
        }
        if (confined)
            argv = exposePosixCache(argv, storage);
        const envelope = workerEnvelope('ptc', { root: operationRoot, scope: String(session.id), tool, args: workerArgs, read_only: readOnly, deny_roots: denyRoots, deny_credential_names: (config?.denyCredentialReads ?? true) !== false, ...(jobId ? { job_id: jobId } : {}), ...indexCacheRequest({ enabled: config?.indexCache === true }) }, config?.toolCallTimeoutMs, storage);
        const input = JSON.stringify(envelope);
        if (Buffer.byteLength(input) > 2 * 1024 * 1024)
            return failure('OUTPUT_LIMIT', 'Request exceeds the 2 MiB byte budget.');
        signal?.throwIfAborted?.();
        // Authority may change during asynchronous sandbox preparation.
        const current = policyService.resolve({ session });
        if (!sameAuthority(current, policy)) {
            if (!['read-only', 'workspace-write', 'danger-full-access'].includes(current?.mode) || !path.isAbsolute(current?.workspaceRoot ?? ''))
                return failure('EXECUTOR_UNAVAILABLE', 'Invalid authoritative DSH policy after preparation.');
            const operation = `${tool} ${args?.action ?? ''}`.trim();
            const required = requiredMode(current);
            if ((current.mode === 'read-only' && !(tool === 'result' && args?.action === 'page')) || (current.mode === 'workspace-write' && required === 'danger-full-access'))
                return denied(current, operation, required);
            return authorityChanged(current, operation);
        }
        if (admission && !admission())
            return publicationDenied();
        // A confined launch carries a per-call wrapper, so only an unconfined worker
        // can be kept alive and reused across frames.
        const result = await callWorker({
            subprocess,
            binary: file,
            cwd: policy.workspaceRoot,
            spec: { argv, cwd: policy.workspaceRoot,
                stdio: { stdin: { data: input }, stdout: { maxBytes: envelope.budget.maxBytes }, stderr: { maxBytes: 16 * 1024, spill: { maxBytes: 64 * 1024 * 1024 } } },
                graceMs: 1000, signal },
            input,
            timeoutMs: envelope.budget.timeoutMs,
            graceMs: 1000,
            signal,
            config,
            enabled: confined === undefined,
            onSpawn: () => { spawned = true; },
        });
        if (!result.readers)
            return errorResult('RESULT_UNKNOWN', mutates ? 'Worker output readers are unavailable; inspect audit records.' : 'Read-only worker output readers are unavailable; no data was changed.', mutates ? 'unknown' : 'none');
        if (result.interrupted) {
            const code = mutates ? 'RESULT_UNKNOWN' : signal.reason instanceof InvocationDeadlineError ? 'TIMEOUT' : signal.aborted ? 'ABORTED' : 'RESULT_UNKNOWN';
            const message = mutates ? 'Worker interrupted; durable write-ahead records preserve possible effects.'
                : code === 'TIMEOUT' ? 'Read-only worker deadline expired; no data was changed.'
                    : code === 'ABORTED' ? 'Read-only worker was cancelled; no data was changed.' : 'Read-only worker was interrupted; no data was changed.';
            return errorResult(code, message, mutates ? 'unknown' : 'none');
        }
        if (confined && runnerFailure(result.exitCode, result.stderr, confined.runnerFailureRules ?? [])) {
            return failure('EXECUTOR_UNAVAILABLE', 'DSH confinement runner failed before executing the worker.');
        }
        if (result.lossy)
            return errorResult('OUTPUT_LIMIT', mutates ? 'Worker output exceeded the byte budget; operation facts remain in the audit store.' : 'Read-only worker output exceeded the byte budget; no data was changed.', mutates ? 'unknown' : 'none');
        if (result.exitCode !== 0) {
            // Named apart from the imported `denied()`: this is the confinement runner's own
            // signature match on stderr, while `denied()` builds the policy refusal above.
            const deniedBySignature = confined?.denialSignatures?.some(s => result.stderr.toLowerCase().includes(s.toLowerCase()));
            if (deniedBySignature) {
                const value = { status: 'error', error: executionRestriction(`${tool} ${args?.action ?? ''} file effects`) };
                return { ...value, ...(jobId ? { detailsRef: jobId } : {}) };
            }
            return errorResult(mutates ? 'RESULT_UNKNOWN' : 'EXECUTOR_UNAVAILABLE', mutates ? 'Worker did not return a settled result; inspect audit records.' : 'Read-only worker did not return a settled result; no data was changed.', mutates ? 'unknown' : 'none');
        }
        if (result.invalid === 'json')
            return errorResult('RESULT_UNKNOWN', mutates ? 'Worker returned invalid JSON; inspect audit records.' : 'Read-only worker returned invalid JSON; no data was changed.', mutates ? 'unknown' : 'none');
        if (!result.value)
            return errorResult('RESULT_UNKNOWN', mutates ? 'Worker returned a non-object result; inspect audit records.' : 'Read-only worker returned a non-object result; no data was changed.', mutates ? 'unknown' : 'none');
        const value = result.value;
        const normalized = normalizeNativeDenial(value, policy, `${tool} ${args?.action ?? ''}`.trim(), 'workspace-write');
        // The batch worker reports one fixed sentence for every overlap refusal; the request is
        // already here, so name the operand it refused instead of echoing the generic line.
        const advised = tool === 'batch' ? withBatchOverlapAdvice(normalized, workerArgs) : normalized;
        const recoverableId = advised.status === 'error' && jobId && advised.detailsRef === undefined
            && (!newJob || !rejectedBeforeAudit(advised));
        return { ...advised, ...(tool === 'batch' ? { root: operationRoot } : {}), ...(recoverableId ? { detailsRef: jobId } : {}), sandbox: { mode: policy.mode, ...(confined ? { enforcement: confined.enforcement } : {}) } };
    }
    catch (error) {
        if (!spawned && admission && !admission())
            return publicationDenied();
        return errorResult(spawned && mutates ? 'RESULT_UNKNOWN' : 'EXECUTOR_UNAVAILABLE', `DSH execution infrastructure failed, not a user authorization denial: ${errorText(error)}`, spawned && mutates ? 'unknown' : 'none');
    }
}
/**
 * The mode a selected root needs, compared against the roots the session already holds.
 *
 * A root that does not exist is not an infrastructure failure: `realpathSync.native` threw on it,
 * the worker's catch-all reported EXECUTOR_UNAVAILABLE ("not a user authorization denial") and the
 * model was told the executor was broken. `canonicalAnchor` falls back to the lexical path, which
 * is all a comparison needs — the root itself is still passed to the worker untouched (M6).
 *
 * @param operationRoot - the model-selected root, in the shape the worker receives.
 * @param policy - the authoritative policy to compare against.
 * @param temp - the session's private temporary directory.
 * @returns 'workspace-write' when the root is one the session already holds.
 */
export function requiredModeFor(operationRoot, policy, temp) {
    const selected = canonicalAnchor(operationRoot);
    return [policy.workspaceRoot, ...(policy.additionalWritableRoots ?? []), temp]
        .some(root => inside(canonicalAnchor(root), selected)) ? 'workspace-write' : 'danger-full-access';
}
function runnerFailure(exitCode, stderr, rules) {
    if (exitCode === 0 || exitCode == null)
        return false;
    return rules.some(rule => (!rule.allowedExitCodes || rule.allowedExitCodes.includes(exitCode))
        && stderr.split(/\r?\n/).some(line => !(rule.informationalLines ?? []).some(s => s.toLowerCase() === line.toLowerCase())
            && (rule.fatalSignatures ?? []).some(s => line.toLowerCase().includes(s.toLowerCase()))));
}
