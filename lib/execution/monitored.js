import { FILE_TOOLS } from '../capabilities/registry.js';
import { publicationRecord } from '../publication/publication-ledger.js';
import { invoke as fileInvoke } from './files.js';
import { invoke } from './jobs.js';
import { record as isRecord } from './boundary.js';
const record = (value) => isRecord(value) ? value : undefined;
import { publicToolName } from '../policy.js';
import { noteRepeat, outcomeFailure, outcomePaged, outcomeFlags, outcomeStatus, recordUsage } from '../kernel/tool-usage.js';
/** File APIs retain the same authority bridge; only batch participates in host jobs. */
async function dispatch(ctx, file, tool, args, exec, controller, config) {
    const owner = exec.agent?.session.id;
    if (!owner)
        return { status: 'error', error: { code: 'POLICY_DENIED', message: 'An owning agent is required.', effectState: 'none' } };
    if (FILE_TOOLS.includes(tool))
        return fileInvoke(ctx, file, tool, args, exec, controller.signal, config);
    const jobs = ctx.get('jobs');
    if (tool !== 'batch' || typeof jobs?.start !== 'function')
        return invoke(ctx, file, tool, args, exec, controller.signal, config);
    let work, id;
    const input = record(args);
    try {
        id = jobs.start({ kind: 'ops', label: publicToolName('batch') + ' ' + String(input?.action ?? ''), owner: owner, outputLimitBytes: 4096,
            run(job) {
                job.updateProgress('preflight 0/' + (Array.isArray(input?.operations) ? input.operations.length : '?') + ' errors=0');
                work = invoke(ctx, file, tool, args, exec, controller.signal, config).then((raw) => {
                    const value = record(raw);
                    job.updateProgress(String(value?.phase ?? 'settled') + ' ' + (value?.done ?? 0) + '/' + (value?.total ?? '?') + ' errors=' + (value?.failed ?? 0) + ' unknown=' + (value?.unknown ?? 0));
                    return raw;
                });
                return { cancel: reason => controller.abort(new Error(reason ?? 'Host job cancelled')),
                    done: work.then(raw => ({ status: controller.signal.aborted ? 'killed' : ['completed', 'planned'].includes(String(record(raw)?.status)) ? 'completed' : 'failed', result: JSON.stringify(raw) }), error => ({ status: 'failed', detail: String(error) })) };
            },
        });
    }
    catch (error) {
        ctx.logger.warn('dsh-ops: host job admission unavailable; using bounded foreground execution: ' + String(error));
        publicationRecord({ kind: 'error', layer: 'execution', site: 'execution:job', reason: 'job-admission', action: 'foreground-fallback' });
        return work ?? invoke(ctx, file, tool, args, exec, controller.signal, config);
    }
    const value = await work;
    try {
        const view = await jobs.wait(id, 1000, owner);
        // A batch that is still running after the bounded wait is exactly the case where the host
        // record matters: it is the only way to follow the job. Removing it hid a live job from the
        // host's job list. `lib/shells/jobs.js` already holds this line for bash jobs; a host that
        // answers `wait` with no view (the legacy shape) keeps the old behaviour of removing it.
        if (!['running', 'stopping'].includes(view?.status))
            jobs.remove(id, owner);
    }
    catch { /* Host teardown may already have collected the owned record. */ }
    return value;
}

/**
 * Dispatch one PTC tool call and append its usage line.
 *
 * The ledger records counts and characters, never a token or money saving: this
 * plugin has no token meter, and the repeat flag only says the same call arrived
 * twice with the same arguments.
 */
export async function monitoredInvoke(ctx, file, tool, args, exec, controller, config) {
    const started = Date.now();
    let argsText = '';
    try {
        argsText = JSON.stringify(args ?? null);
    }
    catch { /* an unserialisable argument is recorded as empty */ }
    const value = await dispatch(ctx, file, tool, args, exec, controller, config);
    try {
        // File tools record themselves in files.js, on the path a lease may take
        // without ever reaching this wrapper.
        if (FILE_TOOLS.includes(tool))
            return value;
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
