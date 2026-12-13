/** Scoped replacement controller. Missing counterparts always leave official tools available. */
import { onToolChange, withToolChange } from './changes.js';
import { publicationError, publicationLeaseState, publicationOwnerLive, publicationRegistration } from './reentry.js';
import { publicationAdmission } from './registrar.js';
import { openAdmissionLedger, surfaceCost } from '../integration/admission-ledger.js';
import { RAW_OFFICIAL_REPLACEMENTS } from '../capabilities/replacements.js';
import { hostShape, resolvedEntry } from '../adapter/dsh/host-capabilities.js';
import { loadScopes } from '../adapter/dsh/host.js';
import { toolDefinitions } from '../adapter/dsh/tool-registry.js';
import { isPresentationProbe } from './presentation.js';
import { publicationRecord, sessionIdOf } from './publication-ledger.js';
import { containListener } from '../lifecycle/contain.js';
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
/**
 * The per-agent fail-open latch (#962). A counterpart that settled with an unrecoverable runtime
 * stage keeps the official tool available for that agent. Membership is per Agent object: one
 * agent's dead shadow never speaks for another.
 *
 * A latch with no release point turns one bad stage into a permanent downgrade for the rest of a
 * long session — the environment can be repaired (a missing runtime installed, a stale lock
 * cleared) while the agent never gets its replacement back. So the latch is readable, releasable
 * on disposal, and resettable at a turn boundary, the same point where the shell layer drops its
 * per-generation failure latch (lib/session-shells.js, #873): whatever blocked the previous
 * attempt may already be gone.
 */
export function counterpartLatch() {
    const latched = new WeakSet();
    return {
        has: (agent) => latched.has(agent),
        /** Latch one agent; true only for the first unrecoverable stage, so its warning prints once. */
        latch: (agent) => {
            if (latched.has(agent))
                return false;
            latched.add(agent);
            return true;
        },
        release: (agent) => latched.delete(agent),
        /** Drop the latch for every listed agent; true when one was latched, so a quiet turn stays quiet. */
        reset: (agents) => {
            let cleared = false;
            for (const agent of agents)
                if (latched.delete(agent))
                    cleared = true;
            return cleared;
        },
    };
}
/**
 * One replaced official name's visibility under a PTC presentation (#29db05c5).
 *
 * `undefined` means "not a PTC decision": the caller keeps its native path, which
 * proves reachability by looking up the counterpart itself. Otherwise `keep` true
 * leaves the official tool available and `state` names why, for the ledger and log.
 *
 * The conditions mirror the upstream contract: only a reviewed replacement whose raw
 * API the publisher would admit for this agent, with a registered counterpart under a
 * live admission, may hide the official name. A failed probe keeps it: a rejected
 * `when` fails the whole step resolve on this host, so fail-open is enforced here.
 */
export function ptcVisibility({ probeFailed, isPtc, served, raw, published, admitted }) {
    if (probeFailed)
        return { keep: true, state: 'probe-failed' };
    if (!isPtc)
        return undefined;
    const candidate = served !== undefined && served.has(raw);
    const hidden = candidate && published !== undefined && admitted === true;
    const state = served === undefined ? 'unattached'
        : !candidate ? 'not-servable'
            : hidden ? 'hidden'
                : 'counterpart-missing';
    return { keep: !hidden, state };
}
/**
 * Guidance written for a hidden official name is a dead pointer: the host renders its
 * `tool:<name>` section from registry visibility, and our shadow keeps the name resolvable,
 * so the text survives the replacement and the model calls a tool that is not there
 * (#1102, #1101). This retires those sections for one assembly and puts the note in the
 * place of the first one, so the surrounding order stays exactly where the host put it.
 */
export function retireToolSections(sections, hidden, note, name) {
    const drop = new Set(hidden.map(entry => 'tool:' + entry));
    let placed = false;
    const kept = [];
    for (const section of sections) {
        if (!drop.has(section.name)) {
            kept.push(section);
            continue;
        }
        if (placed)
            continue;
        placed = true;
        kept.push({ ...section, name, text: note, interpolate: false });
    }
    return { sections: kept, placed };
}
/**
 * The one line that replaces retired guidance. It names the executable counterpart, because a
 * model that lost `read` has to be told which tool now reads files; it also covers the two
 * survivors the host keeps on purpose: write/edit guidance that still says "Read …" (#1101),
 * and read_image, whose name reads like a text reader but accepts images only (#1085).
 */
export function replacementNote({ hidden, counterparts, readImageVisible = false }) {
    if (hidden.length === 0)
        return '';
    const lines = [
        `Official ${hidden.join(', ')} ${hidden.length === 1 ? 'is' : 'are'} hidden in this scope; call ${counterparts.join(', ')} instead.`,
        'Guidance elsewhere in this prompt that says read, glob or grep means the replacement named here, not a tool of that name.',
    ];
    const readCounterpart = counterparts[hidden.indexOf('read')];
    if (readImageVisible && readCounterpart !== undefined)
        lines.push(`read_image reads images only (PNG / JPEG / WebP / GIF); read text files with ${readCounterpart}.`);
    return lines.join(' ');
}
/**
 * The official names one agent's scope restricts once its replacements are live.
 *
 * 0.3.0 has no `when`: a registration cannot say "active only for this call", so a shadow
 * copy would always be active and would hide nothing. Hiding therefore moves to
 * `tools.restrict({ deny })` on the agent's own scope, and the per-activation decision
 * collapses to what one scope can answer: a kept-official mode, a closed gate, the
 * fail-open latch, and a counterpart that resolves with a live admission.
 * @param {{ targets: Map<string, string>, keep: boolean, allowed: boolean, broken: boolean, live: (name: string) => boolean }} input
 * @returns {string[]} official names to deny, in target order.
 */
export function restrictionTargets({ targets, keep, allowed, broken, live }) {
    if (keep || !allowed || broken)
        return [];
    const hidden = [];
    for (const [official, replacement] of targets)
        if (live(replacement))
            hidden.push(official);
    return hidden;
}
/** Select the official fallback and its counterpart in the same host resolve. */
export function mountReplacements(root, publication) {
    const { id: mode, targets, gate, keepOfficial, ptc } = publication;
    if (targets.size === 0)
        return;
    root.inject(['tools'], async (ctx) => {
        const tools = ctx.get('tools');
        if (!tools)
            return;
        // Off unless `DSH_OPS_ADMISSION_LEDGER` names a sink; an experiment never gates a step.
        const ledger = openAdmissionLedger();
        // 0.3.0 restricts inherited names per scope instead of evaluating a registration's
        // `when`; a host that still captures the tool set keeps the shadow registration.
        const restrictSupported = typeof tools.restrict === 'function' && !hostShape(tools).captured;
        // Agents whose counterpart reported an unrecoverable runtime failure keep their official tools (#962).
        const broken = counterpartLatch();
        // One line per agent, name and state: mixed states on one agent are normal (a
        // resident read is hidden while glob/grep stay official), and a per-activation
        // warning would flood the log.
        const ptcState = new WeakMap();
        const probeFailures = new WeakSet();
        const notePtc = (agent, name, state) => {
            let states = ptcState.get(agent);
            if (!states) {
                states = new Map();
                ptcState.set(agent, states);
            }
            if (states.get(name) === state)
                return;
            states.set(name, state);
            ctx.logger.info(`dsh-ops: ${mode} PTC official-tool hiding for ${name}: ${state}`);
        };
        // One presentation probe per activation: the predicate runs once per target name
        // inside the same resolve, and every call assembles the prompt.
        const ptcPresentation = new WeakMap();
        const ptcNow = (activation) => {
            let pending = ptcPresentation.get(activation);
            if (!pending) {
                pending = ptc.isPtc(activation);
                ptcPresentation.set(activation, pending);
            }
            return pending;
        };
        const counterparts = new Set(targets.values());
        // One activation's replacement decision. `keep` true means the official tool stays in this
        // step's surface; `admitted` says whether the counterpart could actually serve it.
        const decide = async (activation, official, counterpart) => {
            if (keepOfficial())
                return { keep: true, admitted: undefined, reason: 'keep-official' };
            if (!gate.allows(activation.agent) || broken.has(activation.agent))
                return { keep: true, admitted: undefined, reason: broken.has(activation.agent) ? 'counterpart-broken' : 'gate-closed' };
            // A replaced official file name under a PTC presentation is decided by the
            // publisher's own pool: the name is an SDK binding the host resolves elsewhere,
            // so the counterpart lookup below cannot prove reachability.
            if (ptc !== undefined && Object.hasOwn(RAW_OFFICIAL_REPLACEMENTS, official)) {
                const raw = RAW_OFFICIAL_REPLACEMENTS[official];
                let probeFailed = false;
                let isPtcNow = false;
                try {
                    isPtcNow = await ptcNow(activation);
                }
                catch (error) {
                    probeFailed = true;
                    if (!probeFailures.has(activation.agent)) {
                        probeFailures.add(activation.agent);
                        ctx.logger.warn(`dsh-ops: ${mode} PTC presentation probe failed for ${official}: ${String(error)}`);
                    }
                }
                const served = probeFailed ? undefined : ptc.servable(activation.agent);
                const published = tools.get(counterpart, activation.agent);
                const liveAdmission = published !== undefined && publicationAdmission(published) !== undefined;
                const verdict = ptcVisibility({ probeFailed, isPtc: isPtcNow, served, raw, published, admitted: liveAdmission });
                if (verdict !== undefined) {
                    notePtc(activation.agent, official, verdict.state);
                    return { keep: verdict.keep, admitted: verdict.keep ? undefined : false, reason: `ptc-${verdict.state}` };
                }
            }
            const replacement = tools.get(counterpart, activation.agent);
            if (!replacement)
                return { keep: true, admitted: false, reason: 'counterpart-absent' };
            const admission = publicationAdmission(replacement);
            const admitted = admission
                ? await admission(activation)
                : resolvedEntry(tools, activation.agent, counterpart) !== undefined;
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
            // A restriction outlives the change notification, so it is lifted on its own.
            entry.restriction?.();
            entry.restriction = undefined;
            entry.restrictionKey = undefined;
            entry.restricted = undefined;
        };
        const warn = (agent, error) => {
            ctx.logger.warn(`dsh-ops: ${mode} replacement publication failed for agent ${agent.id}: ${publicationError(error)}`);
        };
        const retire = (agent) => {
            inactive.add(agent);
            // A disposed agent's latch means nothing; leaving it is only a stale entry in a weak set.
            broken.release(agent);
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
                // `source` came from this same get(), so its identity already is the scope's answer.
                return source;
            }
            return undefined;
        };
        const apply = (agent, entry) => {
            withToolChange([agent], () => {
                // Without `when` a shadow copy is always active, which keeps the official tool
                // visible: the exact opposite of a replacement. Hiding happens in
                // syncRestrictions() instead.
                if (restrictSupported)
                    return;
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
                                const decision = await decide(activation, official, counterpart);
                                let cost;
                                if (ledger !== undefined) {
                                    try {
                                        cost = surfaceCost(toolDefinitions(tools, activation.agent, activation.toolSet));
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
                    syncRestrictions(agent, entry);
                });
            }
            finally {
                mutating = false;
            }
        };
        /**
         * Hold one scope restriction that names the official tools this agent replaces.
         *
         * The whole deny list is replaced on every change instead of maintained name by name:
         * one `restrict()` call per change keeps the list a single authority, and the host
         * hands back the exact disposer for it. A scope whose root lists only the program
         * entry is a PTC root: its official names are bindings the publisher already governs,
         * so nothing is denied there.
         */
        const syncRestrictions = (agent, entry) => {
            if (!restrictSupported || !isCurrent(agent, entry))
                return;
            let scoped;
            try {
                scoped = agent.ctx?.get?.('tools');
            }
            catch {
                return;
            }
            if (typeof scoped?.restrict !== 'function')
                return;
            let listed;
            try {
                listed = scoped.getAll(agent);
            }
            catch {
                return;
            }
            const ptcScope = Array.isArray(listed) && listed.length === 1 && listed[0]?.name === 'run_code';
            const kept = keepOfficial() || !gate.allows(agent) || broken.has(agent);
            // Under a PTC root the official names are entries in an ancestor layer while the
            // counterparts are this publisher's bindings, so `tools.get()` cannot see one: the
            // publisher's own servable set answers "would this scope be served", and it already
            // folds in permission and residency. Selection is deliberately absent there, so
            // hiding does not wait for the model to load the SDK.
            let names = [];
            if (kept) {
                names = [];
            }
            else if (ptcScope) {
                let served;
                try {
                    served = ptc?.servable?.(agent) ?? undefined;
                }
                catch {
                    served = undefined;
                }
                if (served?.has)
                    names = [...targets.keys()].filter(official => served.has(RAW_OFFICIAL_REPLACEMENTS[official] ?? official));
            }
            else {
                names = restrictionTargets({
                    targets,
                    keep: keepOfficial(),
                    allowed: gate.allows(agent),
                    broken: broken.has(agent),
                    live: (name) => {
                        const published = resolvedEntry(tools, agent, name);
                        return published !== undefined && publicationAdmission(published) !== undefined;
                    },
                });
            }
            const key = names.join(String.fromCharCode(0));
            if (entry.restrictionKey === key)
                return;
            entry.restriction?.();
            entry.restriction = undefined;
            entry.restrictionKey = key;
            entry.restricted = new Set(names);
            if (names.length === 0)
                return;
            try {
                entry.restriction = scoped.restrict({ deny: names });
                publicationRecord({ kind: 'publish', layer: 'replace', site: 'replace:restrict', session: sessionIdOf(agent), action: 'hide', tools: names.length });
            }
            catch (error) {
                // A host that does not know these names must not fail the reconcile: nothing is
                // hidden and every official tool stays available.
                warnFailure('replacement restriction', error);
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
        /** One contained reporter for every lifecycle listener in this layer (F171). */
        /** One contained recorder per site (F171): the ledger keeps a literal site, so every record stays attributable. */
        const warnFailure = (label, error) => ctx.logger.warn(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
        const sessionOf = (args) => { const subject = args?.[0]?.agent ?? args?.[0]; return subject?.session ? sessionIdOf(subject) : undefined; };
        const reportAttachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'replace', site: 'replace:agent', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'attach-failed' }); };
        const reportDetachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'replace', site: 'replace:detach', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'detach-failed' }); };
        const reportEventFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'replace', site: 'replace:event', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'lifecycle-failed' }); };
        ctx.on('agent/created', containListener('replace:agent', reportAttachFailure, ({ agent }) => { inactive.delete(agent); reconcileAgent(agent); }));
        ctx.on('agent/disposed', containListener('replace:detach', reportDetachFailure, ({ agent }) => retire(agent)));
        // Fail open (#962): a counterpart that settled with an unrecoverable runtime failure stops
        // hiding the official tool from the agent's next model step. The latch is per agent: the
        // payload is shared, but each agent's own accepted call is the evidence that its shadow is a
        // dead end, and one agent's repair never guesses for another.
        ctx.on('tools/post-execute', async (exec, result, next) => {
            const decision = await next();
            if (decision.kind !== 'accept' || !exec.agent || !counterparts.has(exec.name))
                return decision;
            const value = result?.value;
            if (!unrecoverableCounterpartRuntime(value) || !broken.latch(exec.agent))
                return decision;
            ctx.logger.warn(`dsh-ops: ${mode} replacement counterpart ${exec.name} reported an unrecoverable runtime failure; the official tools stay available for this agent`);
            return decision;
        });
        // The model is told to use read/glob/grep by text the host renders from registry
        // visibility. Our shadow keeps those names resolvable, so the text outlives the
        // replacement and the first read of every new session spends a call on a tool that
        // is not there (#1102). Retire the sections for this assembly and name the
        // counterpart in their place; the note also covers the write/edit sentence the host
        // keeps on purpose (#1101) and read_image, which reads images only (#1085).
        ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
            const result = await next();
            if (stopped || keepOfficial() || isPresentationProbe(context))
                return result;
            const agent = context.scope;
            if (!agent || !gate.allows(agent) || broken.has(agent))
                return result;
            const entry = entries.get(agent);
            if (!entry)
                return result;
            const callable = (name) => {
                try {
                    return resolvedEntry(tools, agent, name, context.toolSet) !== undefined;
                }
                catch {
                    return true;
                }
            };
            const hidden = [];
            for (const official of targets.keys()) {
                if (!Object.hasOwn(RAW_OFFICIAL_REPLACEMENTS, official))
                    continue;
                const shadow = entry.shadows.get(official);
                // A 0.3.0 host hides the name with a scope restriction instead of a shadow, and
                // the guidance has to follow the same fact or the prompt tells the model about a
                // tool it cannot call.
                const restricted = entry.restricted?.has(official) === true;
                if (!shadow && !restricted)
                    continue;
                if (shadow) {
                    const lease = publicationLeaseState(shadow.dispose);
                    if (lease === 'cancelled' || lease === 'failed')
                        continue;
                }
                // A counterpart that cannot serve this step keeps the official in the step's
                // surface; its guidance is then accurate and stays.
                if (callable(official))
                    continue;
                hidden.push(official);
            }
            if (hidden.length === 0)
                return result;
            const retired = retireToolSections(result.sections, hidden, replacementNote({
                hidden,
                counterparts: hidden.map(name => targets.get(name)),
                readImageVisible: callable('read_image'),
            }), `dsh-ops:replaced-official:${mode}`);
            return retired.placed ? { ...result, sections: retired.sections } : result;
        });
        ctx.on('session/event', containListener('replace:event', reportEventFailure, (_session, event) => { if (event.type === 'agent-preset/selected')
            reconcile();
        // A turn boundary is where a broken counterpart may be healthy again (#962): the latch has
        // to be able to lift, or one unrecoverable stage keeps the official tools for the rest of
        // the session even after the runtime was repaired. Reverting costs one failed call per
        // turn in an environment that stays broken — the same trade the shell layer makes.
        else if (event.type === 'turn/start' && broken.reset(entries.keys()))
            defer(); }));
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
