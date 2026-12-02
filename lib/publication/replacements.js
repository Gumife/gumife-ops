/** Scoped replacement controller. Missing counterparts always leave official tools available. */
import { onToolChange, withToolChange } from './changes.js';
import { publicationError, publicationLeaseState, publicationOwnerLive, publicationRegistration } from './reentry.js';
import { publicationAdmission } from './registrar.js';
import { openAdmissionLedger, surfaceCost } from '../integration/admission-ledger.js';
import { loadScopes } from '../adapter/dsh/host.js';
/** Bash preparation stages that no retry of the same call can repair; each lifts the official fallback (#962). */
const UNRECOVERABLE_BASH_STAGES = new Set(['bash-runtime-missing', 'bash-ipc-mismatch', 'bash-runtime-incompatible', 'bash-lifecycle-lock-busy', 'bash-cache-unusable']);
/**
 * Whether one settled replacement-counterpart value reports a runtime failure that retrying the
 * same call cannot repair (#962). Only Bash preparation stages without a retry remedy qualify: a
 * staging interruption is repaired by the next call, and lifting the shadow for it would flap
 * between two tool sets. The stage is the stable second segment of the model-facing
 * EXECUTOR_UNAVAILABLE text; bash-runtime-incompatible passes its own complete message through,
 * and that message still opens with `EXECUTOR_UNAVAILABLE: bash-runtime-incompatible:`, so the
 * stage segment identifies it there too. PTC Outcome failures
 * carry a structured error object, never this text, so they never classify.
 */
export function unrecoverableCounterpartRuntime(value) {
    if (value === null || typeof value !== 'object')
        return false;
    const error = value.error;
    if (typeof error !== 'string')
        return false;
    const stage = /^EXECUTOR_UNAVAILABLE:\s*([a-z-]+):/.exec(error);
    if (stage !== null)
        return UNRECOVERABLE_BASH_STAGES.has(stage[1]);
    return error.includes('bash-runtime-incompatible');
}
/** Select the official fallback and its counterpart in the same host resolve. */
export function mountReplacements(root, publication) {
    const { id: mode, targets, gate, keepOfficial } = publication;
    if (targets.size === 0)
        return;
    root.inject(['tools'], async (ctx) => {
        const tools = ctx.get('tools');
        if (!tools)
            return;
        // Off unless `DSH_OPS_ADMISSION_LEDGER` names a sink; an experiment never gates a step.
        const ledger = openAdmissionLedger();
        // Agents whose counterpart reported an unrecoverable runtime failure keep their official tools (#962).
        const broken = new WeakSet();
        const counterparts = new Set(targets.values());
        // One activation's replacement decision. `keep` true means the official tool stays in this
        // step's surface; `admitted` says whether the counterpart could actually serve it.
        const decide = async (activation, counterpart) => {
            if (keepOfficial())
                return { keep: true, admitted: undefined, reason: 'keep-official' };
            if (!gate.allows(activation.agent) || broken.has(activation.agent))
                return { keep: true, admitted: undefined, reason: broken.has(activation.agent) ? 'counterpart-broken' : 'gate-closed' };
            const replacement = tools.get(counterpart, activation.agent);
            if (!replacement)
                return { keep: true, admitted: false, reason: 'counterpart-absent' };
            const admission = publicationAdmission(replacement);
            const admitted = admission ? await admission(activation) : tools.executable(counterpart, activation.agent) !== undefined;
            return { keep: !admitted, admitted, reason: admitted ? 'counterpart-admitted' : 'counterpart-unavailable' };
        };
        const { scopeChainOf, bindScopeParent } = await loadScopes();
        const sources = new WeakSet();
        const entries = new Map();
        // Disposed agents and agents with unlinked host scopes must not receive shadows.
        const inactive = new WeakSet();
        let stopped = false, mutating = false;
        let scheduled;
        const defer = () => {
            if (stopped || scheduled !== undefined)
                return;
            scheduled = setImmediate(() => { scheduled = undefined; reconcile(); });
            scheduled.unref?.();
        };
        const lift = (agent, entry) => {
            withToolChange([agent], () => {
                for (const shadow of entry.shadows.values())
                    shadow.dispose();
                entry.shadows.clear();
            });
        };
        const warn = (agent, error) => {
            ctx.logger.warn(`dsh-ops: ${mode} replacement publication failed for agent ${agent.id}: ${publicationError(error)}`);
        };
        const retire = (agent) => {
            inactive.add(agent);
            const entry = entries.get(agent);
            entries.delete(agent);
            try {
                if (entry)
                    lift(agent, entry);
            }
            catch (error) {
                warn(agent, error);
            }
        };
        const isCurrent = (agent, entry) => !stopped && !inactive.has(agent)
            && entries.get(agent) === entry && publicationOwnerLive(agent.ctx);
        /** Run one scoped action only while its owner can still apply effects (#1044). */
        const refresh = (agent, action) => {
            try {
                if (publicationOwnerLive(agent.ctx))
                    action();
            }
            catch (error) {
                if (publicationOwnerLive(agent.ctx))
                    warn(agent, error);
            }
            // A scoped registry write can synchronously dispose its owner.
            if (agent.ctx.fiber.uid === null)
                retire(agent);
        };
        /** Skip this controller's ancestor shadows and inspect the actual inherited official source. */
        const sourceFor = (agent, name) => {
            for (const scope of [...scopeChainOf(agent).slice(1), undefined]) {
                const source = tools.get(name, scope);
                if (!source || sources.has(source))
                    continue;
                // The host has no public predicate reader for foreign conditional tools.
                // Leave an official tool with its own unknown condition untouched.
                return tools.executable(name, scope) === source ? source : undefined;
            }
            return undefined;
        };
        const apply = (agent, entry) => {
            withToolChange([agent], () => {
                for (const [official, counterpart] of targets) {
                    if (!isCurrent(agent, entry))
                        return;
                    const source = sourceFor(agent, official);
                    const old = entry.shadows.get(official);
                    const current = tools.get(official, agent);
                    // A same-scope foreign registration cannot be shadowed; never replace its policy.
                    const canShadow = current !== undefined && tools.get(official, entry.probe) !== undefined
                        && (sources.has(current) || current === source);
                    // A shadow whose registration is still owed must not be re-registered: the host
                    // would see the same name twice in one layer while the first write lands (#1044).
                    if (old && old.source === source && canShadow
                        && (current === old.definition || publicationLeaseState(old.dispose) === 'pending'))
                        continue;
                    if (old) {
                        old.dispose();
                        entry.shadows.delete(official);
                    }
                    if (!source || !canShadow)
                        continue;
                    const definition = { ...source };
                    sources.add(definition);
                    const dispose = publicationRegistration(agent.ctx, () => {
                        if (!isCurrent(agent, entry))
                            return () => { };
                        const unregister = agent.ctx.get('tools').register(definition, { when: async (activation) => {
                                // Own registrations bypass restrictions in the host view. The empty descendant
                                // probe makes our shadow inherited, so even agent-local restrictions still apply.
                                if (tools.get(official, entry.probe) !== definition || sourceFor(activation.agent, official) !== source)
                                    return false;
                                const decision = await decide(activation, counterpart);
                                let cost;
                                if (ledger !== undefined) {
                                    try {
                                        cost = surfaceCost(tools.definitions(activation.agent, activation.toolSet));
                                    }
                                    catch { cost = undefined; }
                                }
                                ledger?.record({ kind: 'activation', mode, official, counterpart, advertised: decision.keep, admitted: decision.admitted, reason: decision.reason, scope: activation.agent, ...cost });
                                return decision.keep;
                            } });
                        const probe = tools.get(official, entry.probe);
                        if (probe !== undefined && probe !== definition) {
                            inactive.add(agent);
                            unregister();
                            lift(agent, entry);
                            entries.delete(agent);
                            ctx.logger.warn(`dsh-ops: ${mode} replacement scope linkage unavailable; keeping official tools for this agent`);
                        }
                        return unregister;
                    });
                    const lease = publicationLeaseState(dispose);
                    // Never cache a lease the host never admitted: a cancelled registration
                    // (owner unloading) or a failed one would shadow nothing while the
                    // controller believed the official tool was replaced.
                    if (!isCurrent(agent, entry) || lease === 'cancelled' || lease === 'failed') {
                        dispose();
                        return;
                    }
                    entry.shadows.set(official, { source, definition, dispose });
                }
            });
        };
        const reconcileAgent = (agent, scopes) => {
            if (stopped || mutating || inactive.has(agent))
                return;
            mutating = true;
            try {
                refresh(agent, () => {
                    if (scopes?.length && !scopes.some(scope => scopeChainOf(agent).includes(scope)))
                        return;
                    if (!gate.allows(agent))
                        return;
                    let entry = entries.get(agent);
                    if (!entry) {
                        const probe = {};
                        bindScopeParent(probe, agent);
                        entry = { shadows: new Map(), probe };
                        entries.set(agent, entry);
                    }
                    apply(agent, entry);
                });
            }
            finally {
                mutating = false;
            }
        };
        const reconcile = (scopes) => {
            if (stopped)
                return;
            if (mutating) {
                defer();
                return;
            }
            for (const agent of ctx.get('agents')?.list?.() ?? [])
                reconcileAgent(agent, scopes);
            for (const [agent, entry] of entries) {
                mutating = true;
                try {
                    refresh(agent, () => {
                        if (!gate.allows(agent)) {
                            entries.delete(agent);
                            lift(agent, entry);
                        }
                    });
                }
                finally {
                    mutating = false;
                }
            }
        };
        ctx.on('agent/created', ({ agent }) => { inactive.delete(agent); reconcileAgent(agent); });
        ctx.on('agent/disposed', ({ agent }) => retire(agent));
        // Fail open (#962): a counterpart that settled with an unrecoverable runtime failure stops
        // hiding the official tool from the agent's next model step. The latch is per agent: the
        // payload is shared, but each agent's own accepted call is the evidence that its shadow is a
        // dead end, and one agent's repair never guesses for another.
        ctx.on('tools/post-execute', async (exec, result, next) => {
            const decision = await next();
            if (decision.kind !== 'accept' || !exec.agent || !counterparts.has(exec.name))
                return decision;
            const value = result?.value;
            if (!unrecoverableCounterpartRuntime(value) || broken.has(exec.agent))
                return decision;
            broken.add(exec.agent);
            ctx.logger.warn(`dsh-ops: ${mode} replacement counterpart ${exec.name} reported an unrecoverable runtime failure; the official tools stay available for this agent`);
            return decision;
        });
        ctx.on('session/event', (_session, event) => { if (event.type === 'agent-preset/selected')
            reconcile(); });
        if (gate.watch)
            ctx.effect(() => gate.watch(() => reconcile()), `dsh-ops: ${mode} replacement observer`);
        // A held step must lose a newly restricted fallback just as it loses an inherited official.
        // The host emits tools/change synchronously after changing its restriction layer.
        onToolChange(ctx, scopes => {
            if (stopped)
                return;
            if (mutating) {
                defer();
                return;
            }
            mutating = true;
            try {
                for (const [agent, entry] of entries) {
                    refresh(agent, () => {
                        if (scopes?.length && !scopes.some(scope => scopeChainOf(agent).includes(scope)))
                            return;
                        let changed = false;
                        withToolChange([agent], () => {
                            for (const name of targets.keys()) {
                                const shadow = entry.shadows.get(name);
                                const lease = shadow === undefined ? undefined : publicationLeaseState(shadow.dispose);
                                // A deferred registration is not visible yet: wait for its own notification.
                                if (lease === 'pending')
                                    continue;
                                // A cancelled or failed lease never became live: drop the cached ghost
                                // so the apply below registers again instead of trusting it.
                                if (shadow && lease !== 'settled') {
                                    shadow.dispose();
                                    entry.shadows.delete(name);
                                    changed = true;
                                    continue;
                                }
                                const source = sourceFor(agent, name);
                                if (!shadow) {
                                    if (source && tools.get(name, agent) === source)
                                        changed = true;
                                    continue;
                                }
                                if (tools.get(name, entry.probe) !== shadow.definition || source !== shadow.source) {
                                    shadow.dispose();
                                    entry.shadows.delete(name);
                                    changed = true;
                                }
                            }
                            if (changed)
                                apply(agent, entry);
                        });
                    });
                }
            }
            finally {
                mutating = false;
            }
            // Other global layer bursts coalesce; scoped changes only visit their own chains.
            if (scopes?.length)
                reconcile(scopes);
            else
                defer();
        });
        ctx.effect(() => () => {
            stopped = true;
            if (scheduled !== undefined)
                clearImmediate(scheduled);
            for (const agent of entries.keys())
                retire(agent);
        }, `dsh-ops: ${mode} replacements`);
        reconcile();
    });
}
