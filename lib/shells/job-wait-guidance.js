import { BASH_TOOL } from '../policy.js';
import { registerSystemSection } from '../prompt-injection/index.js';
const SHELLS = new Set([BASH_TOOL, 'bash', 'pwsh', 'pwsh_persistent', 'shell']);
export const JOB_WAIT_GUIDANCE = 'If you are waiting for an existing host job, use job_output({ wait: true }) with its jobId instead of a separate sleep and later poll. A delay for an external service can still be appropriate when there is no host job to wait for. This hint does not mean a job is running.';
/**
 * The delay a complete standalone sleep command asks for, in seconds, or `null` when
 * the command is anything else. Only one bounded command qualifies: loops, compounds
 * and pipelines stay opaque, so a parser miss can only make the plugin quieter, never
 * wrong about a command it cannot read.
 */
export function standaloneSleepSeconds(command) {
    if (typeof command !== 'string')
        return null;
    const text = command.trim();
    const posix = /^(?:sudo(?:\s+-n)?\s+)?(?:\/(?:usr\/)?bin\/)?sleep(?:\.exe)?\s+(\d+(?:\.\d+)?)([smhd]?)$/.exec(text);
    if (posix) {
        const factor = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[posix[2]];
        const seconds = Number(posix[1]) * factor;
        return Number.isFinite(seconds) ? seconds : null;
    }
    const powershell = /^Start-Sleep\s+-(Seconds|Milliseconds)\s+(\d+(?:\.\d+)?)$/i.exec(text);
    if (!powershell)
        return null;
    const seconds = Number(powershell[2]) / (powershell[1].toLowerCase() === 'milliseconds' ? 1000 : 1);
    return Number.isFinite(seconds) ? seconds : null;
}
/** The shortest standalone sleep that earns the post-execute hint, in seconds. */
export const LONG_SLEEP_HINT_SECONDS = 20;
/** Only complete standalone bounded commands qualify; loops and compounds remain opaque. */
export function isLongStandaloneSleep(command) {
    const seconds = standaloneSleepSeconds(command);
    return seconds !== null && seconds >= LONG_SLEEP_HINT_SECONDS;
}
/** The shortest standalone sleep that is denied before it ever runs, in seconds. */
export const LONG_SLEEP_DENY_SECONDS = 5;
/** Why a standalone sleep is denied, and what replaces it. */
export const LONG_SLEEP_DENIAL = 'A standalone sleep of ' + LONG_SLEEP_DENY_SECONDS + ' seconds or more is denied: it spends a whole round trip, keeps the user waiting on a timer, and tells you nothing new when it ends. Waiting for a host job is job_output({ jobId, wait: true, timeoutMs }). Waiting for an external service: start the command that needs it, or say in one line what you are waiting for and stop sleeping.';
/**
 * The pre-execute decision for one shell command, or `null` when the command is
 * allowed to run. The delay itself is never the reason: a long command that does work
 * still runs. Only a bare timer is refused.
 */
export function longSleepDenial(command) {
    const seconds = standaloneSleepSeconds(command);
    if (seconds === null || seconds < LONG_SLEEP_DENY_SECONDS)
        return null;
    return {
        kind: 'deny',
        reason: LONG_SLEEP_DENIAL,
        info: { sleepSeconds: seconds, alternatives: ['job_output({ jobId, wait: true, timeoutMs })', 'run the work itself instead of sleeping on it'] },
    };
}
/**
 * Mount the pre-execute refusal. The post-execute hint in `mountJobWaitGuidance`
 * stays registered for shapes this parser cannot read; the two never describe the
 * same command because a denied command produces no result to hint about.
 */
export function mountLongSleepDenial(ctx, id, gate) {
    let active = true;
    ctx.effect(() => () => { active = false; });
    ctx.on('tools/pre-execute', async (exec, next) => {
        if (!active || exec?.signal?.aborted || !exec || !SHELLS.has(exec.name))
            return next();
        const agent = exec.agent;
        if (agent && !gate.allows(agent))
            return next();
        const args = exec.arguments;
        if (!args || args.script_path || args.run_in_background)
            return next();
        let decision;
        try {
            decision = longSleepDenial(args.command);
        }
        catch {
            // A parser bug must never block a command it failed to read.
            return next();
        }
        if (!decision)
            return next();
        ctx.logger?.debug?.('dsh-ops: denied a standalone sleep (' + decision.info.sleepSeconds + 's)');
        return decision;
    });
}
export function mountJobWaitGuidance(ctx, id, gate) {
    const seen = new WeakSet();
    let active = true;
    ctx.effect(() => () => { active = false; });
    const eligible = (agent) => active && gate.allows(agent) && Boolean(ctx.get('tools')?.get('job_output', agent));
    ctx.on('tools/post-execute', async (exec, result, next) => {
        const decision = await next();
        const agent = exec.agent;
        if (decision.kind !== 'accept' || result.isError || exec.signal?.aborted || !agent || seen.has(agent) || !SHELLS.has(exec.name))
            return decision;
        const args = exec.arguments;
        if (!args || args.script_path || args.run_in_background || !isLongStandaloneSleep(args.command))
            return decision;
        const value = result.value;
        if (value && typeof value === 'object' && (value.status === 'failed' || value.error || value.timedOut || value.cancelled || value.signal
            || value.kind === 'background' || value.kind === 'promoted' || typeof value.exitCode === 'number' && value.exitCode !== 0))
            return decision;
        try {
            if (!eligible(agent))
                return decision;
            seen.add(agent);
            registerSystemSection(ctx, agent, { id: `${id}:job-wait-guidance`, revision: '1', priority: 3300,
                text: () => eligible(agent) ? JOB_WAIT_GUIDANCE : '' });
        }
        catch (error) {
            // Optional guidance cannot turn a successful command into a failed tool result.
            ctx.logger?.warn?.('dsh-ops: job wait guidance unavailable:', error);
        }
        return decision;
    });
}
