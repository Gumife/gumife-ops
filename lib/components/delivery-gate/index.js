import { existsSync } from 'node:fs';
import { deliveryGateOff } from '../../delivery-gate/config.js';
import { clearLiveGate, installLiveGate } from '../../delivery-gate/live.js';
import { buildSteerText, findAcceptanceScript, runAcceptance, workspaceDigest } from '../../delivery-gate/gate.js';
import { gateVerdict } from '../../delivery-gate/verdict-log.js';
export const name = 'dsh-ops-delivery-gate';
/** Seconds from the runner to whole milliseconds; anything else is left out rather than guessed. */
const millis = (seconds) => typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : undefined;
/** Bound on tracked sessions; the oldest entry is dropped first. */
const SESSION_CAP = 200;
/**
 * What the model is told while the gate is armed. Kept to two lines: the rule
 * lives in the mechanism, not in prose the prompt has to carry every turn.
 */
const GUIDANCE = [
    'DELIVERY GATE: this workspace has an acceptance script; the harness runs it when a turn stops and sends you pass/fail plus the tail of its output.',
    'While acceptance is reported as failed, do not deliver: fix the failure first.',
].join(' ');
/**
 * Mount the row section.
 *
 * Registers nothing while the section is off or the environment turns it off,
 * so a profile that never opts in pays no prompt section and no listener. The
 * gate is an addition to the turn, never a replacement for it: any failure here
 * leaves the turn to finish normally.
 *
 * @param ctx - the row's cordis context.
 * @param rawConfig - the `delivery-gate` section body.
 */
export function apply(ctx, rawConfig, deps = {}) {
    // The values live behind `gate.current()`: a settings save that only moves
    // delivery-gate's own keys replaces them in place, without remounting this
    // row (see lib/settings/hot-row.js). Everything read below is a mount-time
    // decision and keeps the Loader's reload.
    const gate = installLiveGate(rawConfig, deps.probe);
    /** Apply-level decisions go through the same sink the hook uses, injectable for the suite. */
    const recordVerdict = typeof deps.record === 'function' ? deps.record : gateVerdict;
    const initial = gate.current();
    if (deliveryGateOff(initial.config)) {
        clearLiveGate(gate);
        return;
    }
    // No usable bash means every run would fail without executing anything: the
    // WSL launcher exits 1 on a host with no distribution. Say so once and stay
    // silent instead of blocking every turn on a script that never ran.
    if (!initial.shell.usable) {
        clearLiveGate(gate);
        recordVerdict({ verdict: 'disabled', reason: 'shell-unusable' });
        report(ctx, 'disabled: ' + initial.shell.reason);
        return;
    }
    /** Per-session re-steer budget and the last diagnostic result. */
    const state = new Map();
    const remember = (key, value) => {
        if (state.size > SESSION_CAP)
            state.delete(state.keys().next().value);
        state.set(key, value);
    };
    // The prompt service arrives through inject: at mount the row context does not carry
    // it, so calling the service straight off the row context threw and the paragraph never
    // reached the model. The gate itself kept working, which is why this stayed invisible
    // until verdicts were written to disk. A host without inject still gets the direct
    // call, and a throw is recorded so the miss cannot go quiet again.
    const mountSection = (scope) => {
        try {
            scope.effect(() => scope.systemPrompt.section({ name: 'delivery-gate', order: 42, text: () => GUIDANCE }));
        }
        catch (error) {
            recordVerdict({ verdict: 'unavailable', reason: 'prompt-section' });
            report(ctx, 'prompt section unavailable: ' + String(error instanceof Error ? error.message : error));
        }
    };
    try {
        if (typeof ctx.inject === 'function')
            ctx.inject(['systemPrompt'], mountSection);
        else
            mountSection(ctx);
    }
    catch (error) {
        mountSection(ctx);
    }
    ctx.effect(() => () => clearLiveGate(gate), 'dsh-ops: delivery-gate live config');
    ctx.effect(() => ctx.on('agent/turn-stopping', async (payload) => {
        try {
            const { config, shell } = gate.current();
            await onTurnStopping(ctx, config, state, remember, payload, runAcceptance, shell.command);
        }
        catch (error) {
            // A gate bug must never fail the turn it was watching.
            report(ctx, 'skipped: ' + String(error instanceof Error ? error.message : error));
        }
    }));
}
/**
 * One turn-stopping observation.
 *
 * Exported for the local suite, which drives the budget and cancel rules with an
 * injected `run` instead of spawning a real interpreter.
 *
 * @param ctx - row context, for the working-directory service.
 * @param config - resolved section.
 * @param state - per-session map.
 * @param remember - map writer with the size cap.
 * @param payload - the host hook payload (`agent`, `signal`, `turn`).
 * @param run - the acceptance runner; injectable so tests stay deterministic.
 * @param shell - the bash resolved for this row, or undefined for the default.
 * @param digest - the tree digest; injectable so tests never touch git.
 * @param record - the verdict sink; injectable so tests observe decisions without a file.
 */
/** The commit stamp a digest observation carries, or nothing when git did not answer. */
function stampOf(observed) {
    return typeof observed?.head === 'string' && typeof observed?.tree === 'string'
        ? { head: observed.head, tree: observed.tree }
        : {};
}
export async function onTurnStopping(ctx, config, state, remember, payload, run = runAcceptance, shell = undefined, digest = workspaceDigest, record = gateVerdict) {
    const agent = payload?.agent;
    if (agent === undefined || agent === null)
        return;
    if (payload.signal !== undefined && payload.signal.aborted === true)
        return;
    // A subagent runs inside this workspace but delivers nothing of its own: the
    // acceptance belongs to the session that will answer, and steering a nested
    // turn would spend its budget on the parent's script.
    const depth = agent.session?.delegationDepth;
    if (typeof depth === 'number' && depth > 0)
        return;
    const key = sessionKey(agent);
    const prev = state.get(key) ?? { rounds: 0, turn: undefined, last: null, at: 0, inflight: false };
    /** The turn this observation belongs to; a stop without one keeps the last. */
    const turn = payload.turn ?? prev.turn;
    /** One record per decision; session and turn are filled here so the call sites stay short. */
    const verdict = (fields) => record({ session: key, turn, ...fields });
    // The lock is taken before the first await. `workspaceOf` resolves a service,
    // and two turn-stopping hooks can overlap inside that window; checking the
    // flag after the await let the suite run twice for one stop.
    if (prev.inflight === true)
        return;
    remember(key, { ...prev, turn, inflight: true });
    let settled = false;
    /** Write the final state for this observation and mark the lock released. */
    const settle = (next) => {
        settled = true;
        remember(key, { ...next, inflight: false });
    };
    try {
        const cwd = await workspaceOf(ctx, agent, payload.signal);
        // No workspace means no place to run the script: never fall back to the
        // process directory, which belongs to the host, not to this session.
        if (cwd === null) {
            // Recorded once per session. `skipped` is the verdict for "there was nothing to
            // run": `unavailable` has to stay reserved for a gate that could not run at all,
            // or every workspace without an acceptance script looks broken to any reader.
            if (prev.last === null)
                verdict({ verdict: 'skipped', reason: 'no-workspace' });
            settle({ ...prev, turn, last: prev.last ?? { skipped: 'no-workspace' } });
            return;
        }
        const script = findAcceptanceScript(cwd, config.scripts);
        if (script === null) {
            if (prev.last === null)
                verdict({ verdict: 'skipped', reason: 'no-script' });
            settle({ ...prev, turn, last: prev.last ?? { skipped: 'no-script' } });
            return;
        }
        // A new turn starts with a fresh steer budget and no throttling window: a
        // budget spent on yesterday's failure must not silence today's. The last
        // verdict is kept, because an unchanged tree still answers the same.
        const freshTurn = payload.turn !== undefined && prev.turn !== undefined && payload.turn !== prev.turn;
        const roundsSoFar = freshTurn ? 0 : prev.rounds;
        const lastRunAt = freshTurn ? 0 : prev.at;
        // A pass is bound to the script bytes and (in a git worktree) HEAD plus its
        // porcelain status. Re-running the same instrument against an unchanged tree
        // would answer the question the last pass already answered.
        let observed;
        if (prev.last !== null && prev.last.script === script)
            observed = digest({ script, cwd });
        // A digest that hashed only the script cannot say whether the tree moved; skipping on it would
        // report a pass for a tree nobody checked. This workspace is not a git work tree, so its digest
        // has exactly that shape ('script') and every turn runs the acceptance again.
        const unchanged = prev.last?.ok === true
            && observed?.scope === 'script+git'
            && typeof observed?.digest === 'string' && observed.digest === prev.last.digest;
        if (unchanged) {
            const at = Date.now();
            settle({ ...prev, rounds: roundsSoFar, at, last: { ...prev.last, checkedAt: at, unchanged: true } });
            verdict({ verdict: 'unchanged', scope: observed.scope, digest: observed.digest, ...stampOf(observed) });
            report(ctx, 'turn ' + payload.turn + ' acceptance UNCHANGED since the last pass (' + observed.scope + '); not re-run');
            return;
        }
        // turn-stopping fires between steps as well; one step must not run the suite
        // twice back to back. The exception is a failure whose tree has changed since
        // the verdict: the model was told to fix it and did, so the gate owes a
        // verdict now instead of after the gap.
        const failureMoved = prev.last?.ok === false && typeof observed?.digest === 'string'
            && observed.digest !== prev.last.digest;
        if (!failureMoved && Date.now() - lastRunAt < config.minGapMs) {
            verdict({ verdict: 'throttled', rounds: roundsSoFar });
            settle({ ...prev, rounds: roundsSoFar, at: lastRunAt });
            return;
        }
        let result;
        try {
            result = await run({ script, cwd, timeoutMs: config.timeoutMs, signal: payload.signal, shell });
        }
        catch (error) {
            // A runner that throws must still release the lock; the branches below
            // only ever see a run that produced a result.
            settle({ ...prev, rounds: roundsSoFar, at: Date.now() });
            throw error;
        }
        const at = Date.now();
        if (result.skipped === true) {
            settle({ ...prev, rounds: roundsSoFar, at, last: { skipped: true, at, script } });
            verdict({ verdict: 'skipped', code: result.code });
            report(ctx, 'turn ' + payload.turn + ' acceptance SKIPPED: ' + result.out.slice(0, 120));
            return;
        }
        if (result.ok === true) {
            const seen = observed ?? digest({ script, cwd });
            settle({ rounds: 0, turn, at, last: { ok: true, code: 0, at, script, digest: seen.digest, scope: seen.scope } });
            verdict({ verdict: 'pass', scope: seen.scope, digest: seen.digest, ...stampOf(seen), durationMs: millis(result.seconds) });
            report(ctx, 'turn ' + payload.turn + ' acceptance PASS');
            return;
        }
        // A cancelled turn is not a failed delivery: the model was interrupted, so a
        // steer would queue behind a turn nobody is watching any more. It must not
        // spend the re-steer budget either: the interruption is not the model's
        // failure, and two of them (the default maxRounds) used to silence the gate
        // for the rest of the session.
        if (payload.signal !== undefined && payload.signal.aborted === true) {
            settle({ ...prev, rounds: roundsSoFar, at, last: { ok: false, cancelled: true, code: result.code, at, script } });
            verdict({ verdict: 'cancelled', code: result.code });
            report(ctx, 'turn ' + payload.turn + ' acceptance ended with the cancelled turn; not steered');
            return;
        }
        const seen = observed ?? digest({ script, cwd });
        if (result.broken === true) {
            // The instrument failed, not the workspace: a missing interpreter (127) or a
            // timeout is not something a steer can repair, and charging it to the budget
            // would silence the gate for a delivery problem that has not happened yet.
            settle({ ...prev, rounds: roundsSoFar, at, last: { broken: true, code: result.code, at, script, digest: seen.digest, scope: seen.scope } });
            verdict({
                verdict: 'broken',
                code: result.code,
                digest: seen.digest,
                scope: seen.scope,
                // The exit code names "no interpreter"; a timeout has no code of its own
                // (the killed shell reports whatever it was doing), so the flag names it.
                reason: result.code === 127 ? 'interpreter-missing' : result.timedOut === true ? 'timeout' : 'other',
                steered: false,
            });
            report(ctx, 'turn ' + payload.turn + ' acceptance BROKEN (exit ' + result.code + '): the instrument failed, not the workspace; steer budget unchanged: ' + result.out.slice(-200));
            return;
        }
        const rounds = roundsSoFar + 1;
        // The digest is recorded with the failure too: it is what tells a repeated
        // stop whether the tree moved since this verdict.
        settle({ rounds, turn, at, last: { ok: false, code: result.code, at, script, digest: seen.digest, scope: seen.scope } });
        if (rounds > config.maxRounds) {
            verdict({ verdict: 'fail', code: result.code, digest: seen.digest, scope: seen.scope, rounds, steered: false, reason: 'budget-spent', durationMs: millis(result.seconds) });
            report(ctx, 'turn ' + payload.turn + ' acceptance FAIL (exit ' + result.code + '); steer budget ' + config.maxRounds
                + ' spent, diagnostic only: ' + result.out.slice(-200));
            return;
        }
        const text = buildSteerText({ cwd, script, code: result.code, seconds: result.seconds, tail: result.out.slice(-config.tailChars) });
        try {
            agent.steer(await userMessage(text));
            verdict({ verdict: 'fail', code: result.code, digest: seen.digest, scope: seen.scope, rounds, steered: true, durationMs: millis(result.seconds) });
            report(ctx, 'turn ' + payload.turn + ' acceptance FAIL -> steered (round ' + rounds + '/' + config.maxRounds + ')');
        }
        catch (error) {
            verdict({ verdict: 'fail', code: result.code, digest: seen.digest, scope: seen.scope, rounds, steered: false, reason: 'steer-failed', durationMs: millis(result.seconds) });
            report(ctx, 'steer failed: ' + String(error instanceof Error ? error.message : error));
        }
    }
    finally {
        if (!settled)
            remember(key, { ...prev, turn, inflight: false, at: Date.now() });
    }
}
/**
 * Build the message handed back to the model.
 *
 * The host's own factory is preferred because it stamps the message the way the
 * runtime expects; when the module is not resolvable the plain shape is still
 * enough for a steer.
 *
 * @param {string} text - the message body.
 * @returns {Promise<object>} a user-role message.
 */
async function userMessage(text) {
    try {
        const llm = await import('@deepseek-ai/dsh-llm');
        if (typeof llm.createUserMessage === 'function')
            return llm.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } });
    }
    catch {
        // Fallback below keeps the gate usable on a host without the module.
    }
    return { role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } };
}
/**
 * The session workspace, or null when it cannot be determined.
 *
 * @param ctx - row context.
 * @param agent - the stopping agent.
 * @param {AbortSignal|undefined} signal - turn cancellation.
 * @returns {Promise<string|null>} an existing directory.
 */
async function workspaceOf(ctx, agent, signal) {
    try {
        const service = ctx.get?.('workingDirectory');
        if (service !== undefined && typeof service.ensure === 'function') {
            const dir = await service.ensure(agent, signal);
            if (typeof dir === 'string' && dir.length > 0)
                return dir;
        }
    }
    catch {
        // Fall through to the session record.
    }
    return boxCwd(agent?.session) ?? boxCwd(agent);
}
/**
 * Read a working directory out of a session-like record.
 *
 * @param {unknown} box - a session or agent record.
 * @returns {string|null} the first existing directory found, or null.
 */
function boxCwd(box) {
    if (box === undefined || box === null || typeof box !== 'object')
        return null;
    for (const field of ['cwd', 'dir', 'workspace', 'workdir']) {
        const value = box[field];
        if (typeof value === 'string' && value.length > 0 && existsSync(value))
            return value;
    }
    for (const field of ['meta', 'metadata', 'header', 'info']) {
        const nested = box[field];
        if (nested !== undefined && nested !== null && typeof nested === 'object') {
            const value = nested.cwd;
            if (typeof value === 'string' && value.length > 0 && existsSync(value))
                return value;
        }
    }
    return null;
}
/**
 * A stable per-session key for the budget map.
 *
 * @param {object} agent - the stopping agent.
 * @returns {string} the key.
 */
function sessionKey(agent) {
    const direct = agent.session?.id ?? agent.session?.sessionId;
    if (typeof direct === 'string' && direct.length > 0)
        return direct;
    const fallback = agent.id ?? agent.agentId;
    return typeof fallback === 'string' && fallback.length > 0 ? fallback : 'default';
}
/**
 * Best-effort diagnosis line; a missing logger is not an error.
 *
 * @param ctx - row context.
 * @param {string} message - what happened.
 */
function report(ctx, message) {
    try {
        const level = ctx.logger?.debug ?? ctx.logger?.info;
        if (typeof level === 'function')
            level.call(ctx.logger, 'dsh-ops delivery-gate: ' + message);
    }
    catch {
        // Diagnostics must never break the hook.
    }
}
