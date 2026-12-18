/** Live Bash command over the host subprocess service; no service registration. */
import { Buffer } from 'node:buffer';
import path from 'node:path';
import { errorMessage } from './types.js';
import { DEFAULT_MAX_OUTPUT_BYTES, DEFAULT_MAX_SPILL_BYTES, shellEnvOverrides } from './constants.js';
import { OMISSION, sanitizeStreamText, tailFromFile } from './output-tail.js';
import { recordSettledSpill } from './spill-ledger.js';
import { noteSpillSettled } from './spill-retention-runtime.js';
import { formatBashSpawnError } from './spawn-error.js';
const emptyRead = () => ({ text: '', nextOffset: 0, lossy: false });
const ELECTRON_NODE_MODE = 'ELECTRON_RUN_AS_NODE';
/** A confined Windows sandbox runs the Desktop executable itself as the runner; give it Node mode (#574). */
function adaptElectronRunner(argv, env) {
    if (!globalThis.process.versions.electron || !argv[0])
        return env;
    const normalize = (file) => globalThis.process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
    if (normalize(argv[0]) !== normalize(globalThis.process.execPath))
        return env;
    const keyOf = (key) => globalThis.process.platform === 'win32' ? key.toUpperCase() : key;
    const existing = Object.entries(env).filter(([key]) => keyOf(key) === ELECTRON_NODE_MODE);
    // Windows compares environment names case-insensitively: never leave two spellings behind.
    if (existing.length === 1 && existing[0][1] === '1')
        return env;
    const cleaned = Object.fromEntries(Object.entries(env).filter(([key]) => keyOf(key) !== ELECTRON_NODE_MODE));
    return { ...cleaned, [ELECTRON_NODE_MODE]: '1' };
}
export function collectStream(reader, includeMetadata) {
    const read = reader?.readFrom?.(0) ?? emptyRead();
    const text = typeof read.text === 'string' ? read.text : '';
    const bytesTotal = Number.isFinite(read.nextOffset) ? read.nextOffset : Buffer.byteLength(text);
    // A cut stream keeps one edge, and which edge differs by host: the build measured on 2026-12-18
    // kept the tail. Appending the tail when the text already ends at the stream end duplicates it
    // and hides the fact that the beginning is gone, so the two shapes are told apart and explained
    // separately instead of assuming the head survived.
    const tail = read.lossy === true ? tailFromFile(read.spillPath, Buffer.byteLength(text)) : '';
    const endsAtStreamEnd = tail !== '' && text.endsWith(tail);
    // A host can cut a stream without leaving a spill file (its spill is capped). The text then keeps
    // the head and a later chunk with no seam, and a reader would take the jump for content: the
    // counts are known here even though the missing middle is not.
    // A stream carrying a NUL is data, not text: `sanitizeStreamText` passes it through byte for
    // byte, so appending a sentence would corrupt the bytes the caller asked for. It keeps the
    // flag and loses the sentence, which is the trade the sanitizer already documents.
    const binary = text.includes('\u0000');
    const headNotice = read.lossy === true && endsAtStreamEnd && !binary
        ? '\n…[output cut by the host: the first ' + String(bytesTotal - Buffer.byteLength(text)) + ' of ' + String(bytesTotal) + ' bytes are missing; what follows is the end of the output]…\n'
        : '';
    const notice = read.lossy === true && tail === '' && !binary
        ? '\n…[output cut by the host: ' + String(Buffer.byteLength(text)) + ' of ' + String(bytesTotal) + ' bytes shown; the middle is missing and no spill file was written]…\n'
        : '';
    const shown = sanitizeStreamText(endsAtStreamEnd
        ? headNotice + text
        : tail === '' ? text + notice : `${text}${OMISSION}${tail}`);
    return {
        stream: {
            text: shown,
            truncated: read.lossy === true,
            ...(read.spillPath !== undefined ? { spillPath: read.spillPath } : {}),
            ...(includeMetadata ? {
                bytes: Buffer.byteLength(shown),
                bytesTotal,
                lines: text === '' ? 0 : text.split(/\n/).length - (text.endsWith('\n') ? 1 : 0),
            } : {}),
        },
        bytesTotal,
    };
}
/**
 * Record the host's settled spill files in the ownership ledger and tell the
 * retention runtime a settlement happened. Settlement belongs to the command:
 * neither step may change its result or throw.
 */
function recordSettledStreams(streams, exec) {
    for (const { stream, bytesTotal } of streams) {
        if (typeof stream.spillPath !== 'string')
            continue;
        recordSettledSpill({ path: stream.spillPath, bytes: bytesTotal,
            ...(typeof exec.agent?.session?.id === 'string' ? { sessionId: exec.agent.session.id } : {}) });
    }
    noteSpillSettled();
}
/**
 * Start preparation and execution once. The caller owns the returned handle; the host owns
 * process containment, collection and disposal. A job can observe output without consuming it.
 * `onExpiry: none` disables only this executor's deadline, never caller cancellation.
 */
export function startBashExecution({ file, source, subprocess, prepareArgv, env = {}, projectResult, residentRun }, spec, exec = {}) {
    const controller = new AbortController();
    const callerSignal = exec.signal;
    const startedAt = performance.now();
    let cause;
    let handle;
    let timer;
    const stop = (kind, reason) => {
        if (controller.signal.aborted)
            return;
        cause = kind;
        controller.abort(reason);
    };
    const onCallerAbort = () => stop('cancelled', callerSignal?.reason);
    if (callerSignal?.aborted)
        onCallerAbort();
    else
        callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    if (spec.onExpiry !== 'none' && !controller.signal.aborted) {
        timer = setTimeout(() => stop('timeout', new Error(`command timed out after ${spec.timeoutMs}ms`)), spec.timeoutMs);
        timer.unref?.();
    }
    const reader = (stream) => ({ readFrom: offset => handle?.collected?.[stream]?.readFrom(offset) ?? { ...emptyRead(), nextOffset: offset } });
    const process = {
        status: 'running',
        get started() { return handle !== undefined; },
        observed: { stdout: reader('stdout'), stderr: reader('stderr') },
        kill: reason => stop('cancelled', new Error(reason ?? 'bash execution cancelled')),
        result: () => result,
        done: Promise.resolve(),
    };
    const flags = () => ({
        timedOut: cause === 'timeout',
        timeoutMs: spec.timeoutMs,
        ...(cause === 'cancelled' ? { cancelled: true } : {}),
        ...(spec.includeDiagnostics ? { diagnostics: {
                durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
                executor: { kind: 'subprocess', source },
            } } : {}),
    });
    const deadline = spec.onExpiry === 'none' ? Infinity : startedAt + spec.timeoutMs;
    const expire = () => {
        // Synchronous runtime preparation can block the timer; never spawn after its budget expired.
        if (performance.now() >= deadline)
            stop('timeout', new Error(`command timed out after ${spec.timeoutMs}ms`));
    };
    const assertRunning = () => { expire(); controller.signal.throwIfAborted(); };
    const run = async () => {
        let value;
        let streams = [];
        let phase = 'preparation';
        try {
            assertRunning();
            const argv = spec.command === undefined ? [file, spec.scriptPath] : [file, '-c', spec.command];
            // Race preparation so an unavailable provider cannot strand a cancelled job.
            let preparedArgv = argv;
            if (prepareArgv) {
                let abort;
                const cancelled = new Promise((_, reject) => {
                    abort = () => reject(controller.signal.reason);
                    controller.signal.addEventListener('abort', abort, { once: true });
                });
                try {
                    preparedArgv = await Promise.race([prepareArgv(argv, controller.signal), cancelled]);
                }
                finally {
                    controller.signal.removeEventListener('abort', abort);
                }
            }
            assertRunning();
            phase = 'spawn';
            if (!subprocess && !residentRun)
                throw new Error('Host subprocess service is unavailable');
            const childEnv = shellEnvOverrides(globalThis.process.env, env);
            assertRunning();
            let ranResident = false;
            if (residentRun) {
                // Same command, same environment, same deadline: only the process that
                // spawns it changes. The runner answers in the host's value shape.
                const answer = await residentRun({
                    argv: preparedArgv,
                    env: prepareArgv ? adaptElectronRunner(preparedArgv, childEnv) : childEnv,
                    cwd: spec.workdir,
                    timeoutMs: spec.onExpiry === 'none' ? 0 : spec.timeoutMs,
                    signal: controller.signal,
                });
                // A worker that cannot start the interpreter says so instead of
                // pretending the command failed: fall through to the host spawn below,
                // which runs the command exactly as it did before this path existed.
                // The reason is recorded in the resident health snapshot, not on the tool value:
                // the host output schema is closed, and one extra key made the host reject the
                // whole tool result (measured 2026-12-12, "must match exactly one oneOf branch").
                if (!answer?.unsupported) {
                    ranResident = true;
                    streams = [
                        { stream: answer.stdout, bytesTotal: answer.stdout.bytesTotal },
                        { stream: answer.stderr, bytesTotal: answer.stderr.bytesTotal },
                    ];
                    value = {
                        ...(answer.exitCode != null ? { exitCode: answer.exitCode } : {}),
                        ...flags(),
                        ...(answer.timedOut ? { timedOut: true } : {}),
                        ...(answer.cancelled ? { cancelled: true } : {}),
                        ...(answer.error ? { error: answer.error } : {}),
                        stdout: answer.stdout,
                        stderr: answer.stderr,
                    };
                }
            }
            if (!ranResident) {
                handle = subprocess.spawn({
                argv: preparedArgv,
                // Legacy direct executor callers can omit cwd; scoped host calls resolve it before this seam.
                cwd: spec.workdir,
                stdio: {
                    // A closed pipe supplies EOF without exposing Windows NUL to MSYS as a device.
                    stdin: { data: '' },
                    stdout: { maxBytes: DEFAULT_MAX_OUTPUT_BYTES, spill: { maxBytes: DEFAULT_MAX_SPILL_BYTES } },
                    stderr: { maxBytes: DEFAULT_MAX_OUTPUT_BYTES, spill: { maxBytes: DEFAULT_MAX_SPILL_BYTES } },
                },
                graceMs: spec.graceMs,
                signal: controller.signal,
                env: prepareArgv ? adaptElectronRunner(preparedArgv, childEnv) : childEnv,
            });
            const outcome = await handle.done;
            streams = [collectStream(handle.collected?.stdout, spec.includeDiagnostics), collectStream(handle.collected?.stderr, spec.includeDiagnostics)];
            value = {
                ...(outcome?.exitCode != null ? { exitCode: outcome.exitCode } : {}),
                ...(outcome?.signal != null ? { signal: outcome.signal } : {}),
                    ...flags(),
                    stdout: streams[0].stream,
                    stderr: streams[1].stream,
                };
            }
        }
        catch (error) {
            expire();
            streams = [collectStream(handle?.collected?.stdout, spec.includeDiagnostics), collectStream(handle?.collected?.stderr, spec.includeDiagnostics)];
            value = {
                // Preparation owns authority/runtime diagnostics; spawn errors need routing.
                error: phase === 'preparation' ? errorMessage(error) : formatBashSpawnError(error, file, source, spec.workdir),
                ...flags(),
                stdout: streams[0].stream,
                stderr: streams[1].stream,
            };
        }
        finally {
            // Settlement is the one place the plugin learns a spill path exists, so the
            // ownership ledger and the bounded retention counter are updated here.
            try {
                recordSettledStreams(streams, exec);
            }
            catch { /* retention must never fail a command */ }
            clearTimeout(timer);
            callerSignal?.removeEventListener('abort', onCallerAbort);
        }
        const projected = projectResult ? await projectResult(value) : value;
        process.status = projected.error || projected.timedOut || projected.cancelled || projected.signal ? 'killed' : 'completed';
        process.exitCode = projected.exitCode ?? null;
        process.signal = projected.signal ?? null;
        process.sandbox = projected.sandbox;
        return projected;
    };
    const result = run();
    process.done = result.then(() => undefined, () => undefined);
    return process;
}
