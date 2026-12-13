import { loadScopes } from '../adapter/dsh/host.js';
import { rootOf } from '../adapter/dsh/root.js';
import { toolDefinitions } from '../adapter/dsh/tool-registry.js';
import { admitsAmong } from './admission.js';
import { publicationReady, publicationRegistration } from './reentry.js';
import { publicationRecord, sessionIdOf } from './publication-ledger.js';
import { createChangeBatch } from './change-batch.js';
/**
 * One refusal record per (reason, session) per process. The admission predicate runs for every
 * activation the host scans, so an unguarded record would write a line per step for a profile
 * whose grants are already wrong; the first line is the whole answer, and repetition adds none.
 */
const notedRefusals = new Set();
const noteRefusal = (reason, activation, tools) => {
    const session = sessionIdOf(activation?.agent);
    const key = reason + ':' + String(session ?? 'unknown');
    if (notedRefusals.has(key))
        return;
    notedRefusals.add(key);
    // `no-match` is the ordinary first answer while a lease holds no grants yet: the official tool
    // stays in place and a later dispatch fills the table. That is a verdict, not a failure, so it is
    // filed as a skip — otherwise every session's mount looks like a fault and buries the real ones.
    const kind = reason === 'no-match' ? 'skip' : 'error';
    publicationRecord({ kind, layer: 'replace', site: 'registrar:admission', session, reason, action: 'keep-official', tools });
};
/**
 * Existence checks rebuild the host's whole visible tool table once per scope layer,
 * so a burst of registrations used to cost (publications x layers x full rebuild).
 * Memoise one rebuild per (tools service, scope) for the span of a single dispatch:
 * cordis emits `internal/dispatch` before it resolves any listener, so the memo is
 * dropped exactly when the tool table may have changed and never spans one dispatch.
 * The key is the underlying service: `ctx.get('tools')` hands each context its own
 * tracking proxy, so proxy identity would defeat the sharing.
 */
const viewMemo = new WeakMap();
let viewMemoEpoch = 0;
const originalTools = (tools) => {
    try {
        return tools?.[Symbol.for('cordis.original')] ?? tools;
    }
    catch {
        return tools;
    }
};
export function resetViewMemo() {
    ++viewMemoEpoch;
}
export function definitionsOf(tools, scope) {
    const key = originalTools(tools);
    let record = viewMemo.get(key);
    if (record === undefined || record.epoch !== viewMemoEpoch) {
        record = { epoch: viewMemoEpoch, byScope: new WeakMap(), root: undefined };
        viewMemo.set(key, record);
    }
    if (scope === undefined) {
        record.root ??= toolDefinitions(tools);
        return record.root;
    }
    let value = record.byScope.get(scope);
    if (value === undefined) {
        value = toolDefinitions(tools, scope);
        record.byScope.set(scope, value);
    }
    return value;
}
/**
 * Whether the tool about to run is still the definition this publication registered.
 *
 * 0.2.x proves it through the captured tool set (`tools.executable`), which 0.3.0 does
 * not have: there `exec.toolSet` is undefined and the registry resolves by name. The
 * fallback therefore requires the name to still resolve in this Agent's scope, which is
 * the strongest statement that host can make about a registration.
 * @param {object} tools - the host tools service.
 * @param {{ agent?: object, toolSet?: object }} exec - the execution context.
 * @param {string} name - the registered tool name.
 * @param {object} definition - the registration this publication made.
 * @returns {boolean} whether the call may proceed.
 */
function admittedTo(tools, exec, name, definition) {
    if (exec.toolSet !== undefined && typeof tools.executable === 'function') {
        try {
            return tools.executable(name, exec.agent, exec.toolSet) === definition;
        }
        catch {
            return false;
        }
    }
    return definitionsOf(tools, exec.agent).some(candidate => candidate === definition || candidate.name === name);
}
const wiredRoots = new WeakSet();
function wireViewMemo(ctx) {
    const root = rootOf(ctx);
    if (wiredRoots.has(root))
        return;
    wiredRoots.add(root);
    const off = root.on('internal/dispatch', () => resetViewMemo(), { global: true, prepend: true });
    root.effect(() => off);
}
const denied = (code) => ({
    status: 'rejected', error: { code, effectState: 'none', retry: 'never',
        message: code === 'PUBLICATION_IDENTITY_MISMATCH'
            ? 'Publication definition is stale or is not admitted for this agent and tool set.'
            : code === 'PUBLICATION_GRANT_REVOKED'
                ? 'Publication grants for this agent have been revoked and cannot serve this call; reassembly cannot reinstate them.'
                : 'Publication has no eligible grant or has conflicting dispatch grants for this agent.' },
});
const cancelled = (started) => ({ status: started ? 'unknown' : 'rejected', error: {
        code: started ? 'RESULT_UNKNOWN' : 'ABORTED', effectState: started ? 'unknown' : 'none', retry: 'never',
        message: started ? 'Invocation cancelled after dispatch; background work may continue.' : 'Invocation cancelled before dispatch.',
        nextAction: started ? 'Inspect effects before taking further action; do not automatically replay.' : 'Do not retry this cancelled invocation.',
    } });
const roots = new WeakMap();
const published = new WeakMap();
const admissions = new WeakMap();
/** Reuse the source registration's exact decision for a conditional official fallback. */
export function publicationAdmission(tool) {
    return admissions.get(tool);
}
/** Exact live source identity; a matching name or output contract grants nothing. */
export function ownsPublication(ctx, tool) {
    const owner = published.get(tool);
    return owner?.root === (rootOf(ctx)) && owner.current();
}
/**
 * Acquire under a stable plugin-owned scoped context, whose lifetime must cover
 * every consumer. All acquires for a scope/name must share that owner context
 * and canonical object. Only explicit grant membership changes rotate identity.
 *
 * Entitlement and dispatch are snapshotted on grant insertion. There are no live
 * positive predicates: narrowing or transferring authority requires explicit
 * revocation and regrant, rotating the definition outside step preparation.
 * A source discovered in this lifecycle permanently suppresses fallback.
 * Descendant leases share the ancestor source owner and its single definition.
 * Same-layer foreign insertion still fails at the host's duplicate check before
 * tools/change; transparent takeover of that case is deliberately unsupported.
 */
export async function acquire(ctx, scope, name, canonical) {
    const { scopeOf, scopeChainOf } = await loadScopes();
    ctx.fiber.assertActive();
    wireViewMemo(ctx);
    if (scopeOf(ctx) !== scope)
        throw new Error('Publication scope must match its registration context');
    const root = rootOf(ctx);
    let scopes = roots.get(root);
    if (!scopes) {
        scopes = new Map();
        roots.set(root, scopes);
    }
    let names = scopes.get(scope);
    if (!names) {
        names = new Map();
        scopes.set(scope, names);
    }
    const existing = names.get(name);
    if (existing) {
        if (existing.canonical !== canonical)
            throw new Error('Conflicting canonical publication definition');
        return existing.lease(ctx);
    }
    // Route before creating a child definition: host inheritance must retain all
    // restrictions between the source owner and the consuming agent.
    for (const ancestor of [...scopeChainOf(scope).slice(1), undefined]) {
        if (ancestor === scope)
            continue;
        const source = scopes.get(ancestor)?.get(name);
        if (!source)
            continue;
        if (source.canonical !== canonical)
            throw new Error('Conflicting canonical publication definition');
        const lease = source.lease(source.owner);
        ctx.effect(() => () => lease.dispose());
        return lease;
    }
    const availableTools = ctx.get('tools');
    if (!availableTools)
        throw new Error('Publication requires the tools service');
    const tools = availableTools;
    const grants = new Set();
    const owned = new Set();
    // P5 (#997): an agent that ever held an eligible grant and now matches none has had its
    // grants pulled -- revoked, not never-available. The two verdicts stay distinct so a
    // withdrawn admission cannot read as a loadable one.
    const everEntitled = new WeakSet();
    // Public toolSet exposes the admitted definition, not which `when` contribution
    // admitted it. Conservatively bind every eligible same-agent grant as a veto:
    // losing any captured grant cancels; no hidden or later grant can sustain work.
    const active = new Map();
    const cancelGrant = (grant) => {
        for (const [controller, captured] of active)
            if (captured.has(grant)) {
                controller.abort(new Error('Publication authorization withdrawn'));
            }
    };
    let unregister;
    let definition;
    let retired = false, busy = false, closed = false, leases = 0;
    const eligible = (agent) => [...grants].filter(grant => grant.agent === agent && grant.entitled);
    const attempt = (errors, action) => {
        try {
            action();
        }
        catch (error) {
            errors.push(error);
        }
    };
    const finish = (errors) => {
        if (errors.length) {
            publicationRecord({ kind: 'error', layer: 'replace', site: 'registrar:cleanup', reason: 'cleanup-failed', tools: errors.length });
            throw new AggregateError(errors, 'Publication lifecycle cleanup failed');
        }
    };
    const withdraw = () => {
        const undo = unregister;
        unregister = undefined;
        definition = undefined;
        undo?.();
    };
    const sourceExists = () => {
        // Scan each ancestor independently: a child restriction cannot hide its source.
        for (const ancestor of [...scopeChainOf(scope), undefined]) {
            if (definitionsOf(tools, ancestor).some(candidate => candidate.name === name && !owned.has(candidate)))
                return true;
        }
        return false;
    };
    /** A pass only earns a line when it was slow enough to explain later slowness. */
    const TIMED_REFRESH_MS = 50;
    const refresh = (rotate = false) => {
        if (busy || closed)
            return;
        const started = Date.now();
        busy = true;
        try {
            if (sourceExists())
                retired = true;
            if (rotate || retired || grants.size === 0)
                withdraw();
            if (retired || grants.size === 0 || unregister)
                return;
            const next = { ...canonical, name, execute: async (args, exec) => {
                    if (definition !== next || !exec.agent || !admittedTo(tools, exec, name, next)) {
                        return denied('PUBLICATION_IDENTITY_MISMATCH');
                    }
                    const matching = eligible(exec.agent);
                    if (!matching.length) {
                        // Same-agent grants with no entitled member can still explain themselves: a pool
                        // publication points its caller at the loader instead of a retry-never denial (#968).
                        // Consult every same-agent advisor in grant order: one that cannot help -- by
                        // answering undefined or by throwing -- must not mask later grants that can.
                        for (const advisor of grants) {
                            if (advisor.agent !== exec.agent || typeof advisor.deferred !== 'function')
                                continue;
                            try {
                                const outcome = advisor.deferred();
                                if (outcome !== undefined && 'error' in outcome)
                                    return outcome;
                            }
                            catch { /* an unavailable advisor falls through to the next one */ }
                        }
                        return denied(everEntitled.has(exec.agent) ? 'PUBLICATION_GRANT_REVOKED' : 'PUBLICATION_GRANT_UNAVAILABLE');
                    }
                    if (matching.some(grant => grant.dispatch !== matching[0].dispatch))
                        return denied('PUBLICATION_GRANT_UNAVAILABLE');
                    const controller = new AbortController();
                    const caller = exec.signal;
                    const abort = () => controller.abort(caller?.reason);
                    let onCancel = () => { };
                    const cancellation = new Promise(resolve => {
                        onCancel = () => resolve(cancelled(true));
                        controller.signal.addEventListener('abort', onCancel, { once: true });
                    });
                    active.set(controller, new Set(matching));
                    if (caller?.aborted)
                        abort();
                    else
                        caller?.addEventListener('abort', abort, { once: true });
                    try {
                        if (controller.signal.aborted)
                            return cancelled(false);
                        // Race observes late success/rejection without retaining the active grant or
                        // caller listener. Cancellation cannot prove arbitrary provider effects stopped.
                        // InvocationLifetime.run awaits foreign work, so it cannot bound this handoff.
                        const work = Promise.resolve(matching[0].dispatch(args, { ...exec, signal: controller.signal }));
                        return await Promise.race([work, cancellation]);
                    }
                    finally {
                        active.delete(controller);
                        caller?.removeEventListener('abort', abort);
                        controller.signal.removeEventListener('abort', onCancel);
                    }
                } };
            owned.add(next);
            definition = next;
            published.set(next, { root, current: () => definition === next && !closed && !retired });
            const decisions = new WeakMap();
            const admission = (activation) => {
                let decision = decisions.get(activation);
                if (!decision) {
                    decision = (async () => {
                        const matching = eligible(activation.agent);
                        if (!matching.length) {
                            noteRefusal('no-match', activation, 0);
                            return false;
                        }
                        if (matching.some(grant => grant.dispatch !== matching[0].dispatch)) {
                            noteRefusal('dispatch-mismatch', activation, matching.length);
                            return false;
                        }
                        const verdict = await admitsAmong(matching, activation);
                        if (verdict.admitted)
                            return true;
                        // A predicate that threw says nothing about the activation, so it is filed apart
                        // from an ordinary absent grant: one is a policy that cannot be read, the other is
                        // a row that is simply not there.
                        if (verdict.failed)
                            noteRefusal('predicate-failed', activation, matching.length);
                        else
                            noteRefusal('grant-absent', activation, matching.length);
                        return false;
                    })();
                    decisions.set(activation, decision);
                }
                return decision;
            };
            admissions.set(next, admission);
            unregister = publicationRegistration(ctx, () => tools.register(next, { when: admission }));
            // Registration emits synchronously; recheck after its guarded notification.
            if (sourceExists()) {
                retired = true;
                withdraw();
            }
        }
        catch (error) {
            const errors = [error];
            attempt(errors, withdraw);
            finish(errors);
        }
        finally {
            busy = false;
            const took = Date.now() - started;
            if (took >= TIMED_REFRESH_MS)
                publicationRecord({ kind: 'timing', layer: 'replace', site: 'registrar:refresh', action: rotate ? 'rotate' : 'pass', durationMs: took, tools: grants.size, session: sessionIdOf([...grants][0]?.agent) });
        }
    };
    // One pass per tick, not one per registration: the host emits this event for every
    // registration it accepts, and this registrar is what accepts them.
    const changes = createChangeBatch((rotate) => {
        try {
            refresh(rotate);
        }
        catch (error) {
            // A deferred pass has no caller left to throw to. Recording it keeps the
            // failure visible without turning a host notification into an uncaught crash.
            publicationRecord({ kind: 'error', layer: 'replace', site: 'registrar:refresh', reason: 'deferred-failed', tools: grants.size });
            ctx.logger?.warn?.('dsh-ops: deferred replacement refresh failed: ' + String(error));
        }
    });
    const unwatch = ctx.on('tools/change', () => changes.request(), { global: true, prepend: true });
    const entry = { canonical, owner: ctx, lease(owner) {
            if (owner !== ctx)
                throw new Error('Publication consumers must share a stable owner context');
            ++leases;
            let disposed = false;
            const local = new Set();
            return {
                grant(grant) {
                    if (disposed || closed)
                        throw new Error('Publication lease is disposed');
                    if ([...grants].some(candidate => candidate.consumer === grant.consumer && candidate.agent === grant.agent)) {
                        throw new Error('Duplicate publication consumer grant');
                    }
                    // Do not retain the caller's mutable object or callback properties.
                    const captured = Object.freeze({ ...grant });
                    grants.add(captured);
                    if (captured.entitled)
                        everEntitled.add(captured.agent);
                    try {
                        refresh(true);
                    }
                    catch (error) {
                        grants.delete(captured);
                        const errors = [error];
                        attempt(errors, withdraw);
                        attempt(errors, () => captured.cancel?.());
                        finish(errors);
                    }
                    let active = true;
                    const revoke = () => {
                        if (!active)
                            return;
                        active = false;
                        local.delete(revoke);
                        if (!grants.delete(captured))
                            return;
                        const errors = [];
                        attempt(errors, () => cancelGrant(captured));
                        attempt(errors, () => refresh(true));
                        attempt(errors, () => captured.cancel?.());
                        finish(errors);
                    };
                    local.add(revoke);
                    return revoke;
                },
                async ready() {
                    for (;;) {
                        if (disposed || closed)
                            throw new Error('Publication lease is disposed');
                        const pending = unregister;
                        if (!pending)
                            return;
                        try {
                            await publicationReady(pending);
                        }
                        catch (error) {
                            if (pending === unregister)
                                throw error;
                        }
                        // Another consumer can rotate this shared source while it is queued.
                        // Its replacement, rather than the cancelled generation, owns readiness.
                        if (pending === unregister)
                            return;
                    }
                },
                dispose() {
                    if (disposed)
                        return;
                    disposed = true;
                    const errors = [];
                    for (const revoke of [...local])
                        attempt(errors, revoke);
                    if (--leases === 0)
                        attempt(errors, close);
                    finish(errors);
                },
            };
        } };
    const close = () => {
        if (closed)
            return;
        closed = true;
        const remaining = [...grants];
        grants.clear();
        for (const grant of remaining)
            cancelGrant(grant);
        if (names.get(name) === entry)
            names.delete(name);
        const errors = [];
        attempt(errors, unwatch);
        attempt(errors, () => changes.dispose());
        attempt(errors, withdraw);
        for (const grant of remaining)
            attempt(errors, () => grant.cancel?.());
        finish(errors);
    };
    names.set(name, entry);
    ctx.effect(() => close);
    refresh();
    return entry.lease(ctx);
}
