/** Resolve and confine every invocation using the current session authority. */
import path from 'node:path';
import { sameAuthority } from '../authority-paths.js';
import { bashToolDefinition, withBashStatus } from './tool.js';
import { confinedBash } from '../bash-ipc.js';
import { executorUnavailableMessage } from '../bash-runtime-failure.js';
import { prepareWorkspace } from '../workspace-preparation.js';
import { executionRestriction } from '../permissions.js';
import { isNiubashExecutable, prepareNiubash } from '../niubash/runtime.js';
import { createResidentBash } from './resident-bash.js';
import { createPersistentBash } from './persistent-bash.js';
import { chainRuns } from './run-chain.js';
import { recordFallback } from '../execution/resident-health.js';
/**
 * Stamp one settled bash result with the sandbox verdict it deserves.
 *
 * The signatures below describe the confinement wrapper failing *before* the
 * command runs. They were matched against stderr alone, with no exit code or
 * output precondition, so a command that failed on its own and happened to print
 * "fatal error ... win32 error" was reported as "the sandbox runtime failed;
 * changing the selector is not a repair; do not bypass confinement" - a lie that
 * sends the next step at the wrong subsystem. A wrapper that dies before the
 * command runs leaves no stdout, which is the discriminator used here.
 *
 * Exported for the local suite: the rules are the whole point and they are
 * cheaper to pin than the process that feeds them.
 *
 * @param {object} input - projection inputs.
 * @param {object} input.value - the settled result, before this verdict.
 * @param {object} [input.confinement] - what prepareArgv confined with, if anything.
 * @param {string} input.mode - the policy mode in force.
 * @returns {object} the same value with `error` / `restriction` / `sandbox` / `status`.
 */
export function projectSessionResult({ value, confinement, mode }) {
    const stderr = `${value.stderr?.text ?? ''}\n${value.error ?? ''}`;
    const runnerFailed = value.exitCode !== 0 && confinement?.runnerFailureRules?.some(rule => (!rule.allowedExitCodes || (value.exitCode != null && rule.allowedExitCodes.includes(value.exitCode))) &&
        stderr.split(/\r?\n/).filter(line => !rule.informationalLines?.some(info => info.toLowerCase() === line.toLowerCase()))
            .some(line => rule.fatalSignatures?.some(signature => line.toLowerCase().includes(signature.toLowerCase()))));
    // A wrapper that never reached the command prints nothing to stdout; a command
    // that failed on its own usually has. Without this, the runner signatures rob
    // every failing build that mentions them of an honest "your command failed".
    // msys-2.0.dll reports a shared-section conflict as "CreateFileMapping %W, %E." with no
    // "fatal error" prefix: an unrestricted MSYS process created the per-user section first
    // without a restricted-logon ACE, so the restricted token cannot reopen it (#409).
    const silentCommand = (value.stdout?.text ?? '').trim() === '';
    const unavailable = runnerFailed
        || (value.exitCode !== 0 && silentCommand && /couldn't create signal pipe|createfilemapping\b.*win32 error|fatal error.*win32 error|sandbox_unavailable/i.test(stderr));
    const denied = !unavailable && value.exitCode !== 0 && confinement?.denialSignatures?.some(signature => stderr.toLowerCase().includes(signature.toLowerCase()));
    return withBashStatus({ ...value,
        ...(unavailable ? { error: 'EXECUTOR_UNAVAILABLE: the sandbox runtime failed before the command ran; this is not a user authorization denial. Restore the runtime or confinement provider; changing the DSH selector is not a repair. Do not bypass confinement.' } : {}),
        ...(denied ? { restriction: executionRestriction('command file effects') } : {}),
        sandbox: { mode, denied: denied === true,
            ...(confinement ? { enforcement: confinement.enforcement } : {}), ...(unavailable ? { runnerFailed: true } : {}) },
    });
}
export function startSessionBash({ ctx, bash, active }, args, exec, standing, policy, dshEnv, options, worker, persistent = false) {
    if (!exec.agent?.session)
        throw new Error('EXECUTOR_UNAVAILABLE: an authoritative session is required.');
    const session = exec.agent.session;
    const assertAuthority = () => {
        const current = ctx.get('sandboxPolicy')?.resolve({ session });
        if (!active() || !current || !sameAuthority(current, standing)) {
            throw new Error('AUTHORITY_CHANGED: session authority changed before execution; no command executed. Read the current policy before another call.');
        }
    };
    assertAuthority();
    if (!path.isAbsolute(bash.file))
        throw new Error('EXECUTOR_UNAVAILABLE: Bash requires a resolved absolute executable path; configure an absolute bashPath. No command executed.');
    const native = process.platform === 'win32' && isNiubashExecutable(bash.file);
    // A confined command is wrapped by the host sandbox, so only the unrestricted mode hands
    // its argv to the worker untouched. Everywhere else the host keeps spawning, unchanged.
    // Two ways to avoid a host spawn per call: a persistent parent bash (opt-in) and the
    // resident worker. They are tried in that order and each hands over on "not mine", so an
    // opt-in parent that cannot start in this host still leaves the worker to answer - the
    // worst case stays the speed the option was meant to improve on, not the host spawn.
    const residentRun = policy.mode !== 'danger-full-access'
        ? undefined
        : chainRuns(
            // `seed.argv[0]` rather than `bash.file`: with the bundled payload the executable is the
            // prepared runtime, whose path only exists once preparation ran. Keying the pool on the
            // argv the tool actually spawns keeps the parent on the same binary as the one-shot path.
            persistent
                ? (seed) => createPersistentBash({ subprocess: ctx.get('subprocess'), binary: typeof seed.argv?.[0] === 'string' ? seed.argv[0] : bash.file }).run(seed)
                : undefined,
            worker === undefined
                ? undefined
                : (seed) => createResidentBash({ subprocess: ctx.get('subprocess'), binary: worker, workdir: seed.cwd ?? process.cwd() }).run(seed),
        );
    if (residentRun === undefined) {
        // No fast path installed at all is the one degradation the snapshot could not show: it
        // still said "the worker is fine" while every call paid a host spawn. The reason names
        // the two facts that decide it, so the next reader does not have to guess.
        recordFallback('bash', 'no-fast-path:' + String(policy.mode ?? 'unknown') + (worker === undefined ? '+no-worker' : ''));
    }
    const env = { ...dshEnv };
    let confinement;
    const definition = bashToolDefinition({ file: bash.file, source: bash.source,
        env, subprocess: ctx.get('subprocess'),
        prepareArgv: async (argv, signal) => {
            signal.throwIfAborted();
            assertAuthority();
            try {
                const runtime = native ? await prepareNiubash(bash.file, dshEnv.PATH ?? dshEnv.Path ?? process.env.PATH, signal, { workspaceRoot: typeof policy.workspaceRoot === 'string' ? policy.workspaceRoot : undefined, mode: policy.mode })
                    : policy.mode === 'danger-full-access' ? { file: bash.file } : confinedBash(bash.file, { source: bash.source });
                if (native)
                    for (const key of Object.keys(env))
                        if (['PATH', 'NIU_ROOT', 'WINUXCMD_PATH', 'NIU_SKIP_WINUXCMD_ACTIVATION'].includes(key.toUpperCase()))
                            delete env[key];
                Object.assign(env, native ? runtime.env : { ...runtime.env, ...dshEnv });
                argv[0] = runtime.file;
            }
            catch (error) {
                throw new Error(executorUnavailableMessage(error));
            }
            signal.throwIfAborted();
            await prepareWorkspace(policy);
            signal.throwIfAborted();
            if (policy.mode !== 'danger-full-access') {
                const sandbox = ctx.get('sandbox');
                if (!sandbox?.confine)
                    throw new Error('SANDBOX_UNAVAILABLE: confinement is unavailable; no command executed.');
                confinement = await sandbox.confine(argv, { ...policy, mode: policy.mode }, signal);
                if (!['full', 'partial'].includes(confinement?.enforcement) || !confinement.argv?.length)
                    throw new Error('SANDBOX_UNAVAILABLE: invalid confinement result; no command executed.');
            }
            signal.throwIfAborted();
            assertAuthority();
            return confinement?.argv ?? argv;
        },
        residentRun,
        projectResult: (value) => projectSessionResult({ value, confinement, mode: policy.mode }),
    });
    return definition.start(args, exec, options);
}
