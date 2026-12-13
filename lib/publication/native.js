import { NativeFileTools } from '../projections/native/runtime.js';
import { publicationRecord, sessionIdOf } from './publication-ledger.js';
import { registerNativeProviderAtScope, nativeProviderReady } from './providers.js';
import { resolveWorker } from '../execution/files.js';
import { mountResultLifecycle } from '../kernel/result-lifecycle.js';
import { publicToolName, modeSectionName, MODE_SECTION_ORDERS, renderToolingPolicy } from '../policy.js';
import { visibleNames } from './surface.js';
import { matchesDefinition } from '../adapter/dsh/host-capabilities.js';
import { activationIsPtc, hasPtcSection, isNativePresentation, isPresentationProbe } from './presentation.js';
import { ownScopes } from './ownership.js';
import { containListener } from '../lifecycle/contain.js';
import { failure } from '../execution/files.js';
import { acquireSharedFile, cancelOwnedSharedFile, isSharedFileApi } from './scope-owner.js';
import { publicationError, publicationReady, publicationRegistration } from './reentry.js';
export function mountNative(root, config, publication) {
    const { id: mode, tools: names, section, gate } = publication;
    let ownsGuidance = () => false;
    let worker;
    try {
        worker = resolveWorker({ binaryPath: config.binaryPath });
    }
    catch (error) {
        if (config.required)
            throw error;
        root.logger.warn(`dsh-ops: ${mode} mode cannot resolve its native worker; native file tools stay unpublished. ${String(error?.message ?? error)}`);
        return () => false;
    }
    root.inject(['tools', 'systemPrompt', 'sandboxPolicy', 'subprocess'], async (ctx) => {
        const tools = ctx.get('tools');
        const prompt = ctx.get('systemPrompt');
        if (!tools || !prompt)
            return;
        mountResultLifecycle(ctx);
        const entries = new Map();
        let stopped = false, mutating = false;
        const ownership = await ownScopes(ctx, 'native-files', () => reconcile(), gate.allows);
        const clear = (entry) => {
            entry.owned.clear();
            for (const dispose of entry.disposers.splice(0)) {
                try {
                    dispose();
                }
                catch (error) {
                    ctx.logger.warn(`dsh-ops: ${mode} native publication cleanup failed: ${String(error)}`);
                }
            }
            entry.runtime.cancel('Mode row ownership changed');
            void entry.runtime.stop().catch(error => ctx.logger.warn(`dsh-ops: ${mode} native runtime stop failed: ${String(error)}`));
        };
        const publish = async (agent, entry) => {
            if (!entry.ctx)
                return;
            const scope = agent;
            const leases = [], registrations = [];
            // One refused shared source must not take the whole native publication down: the
            // refusal is reported per reason, the remaining APIs are still attempted, and the
            // entry keeps whatever it could publish.
            let reported = '';
            for (const api of names.filter(isSharedFileApi)) {
                let lease;
                try {
                    lease = await acquireSharedFile(agent, api, { workerPath: worker, required: true, denyCredentialReads: config.denyCredentialReads,
                        toolCallTimeoutMs: config.toolCallTimeoutMs });
                }
                catch (error) {
                    const reason = error instanceof Error ? error.message : String(error);
                    if (reason !== reported) {
                        reported = reason;
                        ctx.logger.warn(`dsh-ops: ${mode} shared file source refused ${publicToolName(api)}: ${reason}`);
                    }
                    continue;
                }
                if (stopped || entries.get(agent) !== entry || !cover(agent)) {
                    lease.dispose();
                    return;
                }
                entry.disposers.push(() => lease.dispose());
                lease.grant({ consumer: entry, agent, token: {}, entitled: true,
                    dispatch: async () => undefined,
                    present: async (activation) => activation.agent === agent && cover(agent) && !await activationIsPtc(prompt, activation) });
                leases.push(lease);
                entry.owned.add(publicToolName(api));
            }
            const definitions = names.filter(name => !isSharedFileApi(name)).map(name => {
                const definition = entry.runtime.definition(name);
                return { ...definition, execute: async (args, exec) => {
                        if (stopped || entries.get(agent) !== entry || !cover(agent) || exec.agent !== agent
                            || !await isNativePresentation(prompt, agent, exec.signal).catch(() => false) || stopped || !cover(agent)
                            || !matchesDefinition({ tools, agent, toolSet: exec.toolSet, name: definition.name, definition: registration(definition.name) })) {
                            return failure('POLICY_DENIED', 'Native capability belongs to a different or inactive scope.');
                        }
                        return definition.execute(args, exec);
                    } };
            });
            const registration = (name) => definitions.find(definition => definition.name === name);
            if (definitions.length) {
                const dispose = registerNativeProviderAtScope(entry.ctx, scope, definitions, tool => {
                    const remove = publicationRegistration(entry.ctx, () => entry.ctx.tools.register(tool, { when: async (activation) => activation.agent === agent && cover(agent)
                            && !await activationIsPtc(prompt, activation) }));
                    registrations.push(remove);
                    return remove;
                }, { inheritable: false, priority: 10 });
                entry.disposers.push(dispose);
                publicationRecord({ kind: 'publish', layer: 'native', site: 'native:register', session: sessionIdOf(agent), tools: definitions.length, action: 'register' });
            }
            for (const definition of definitions)
                entry.owned.add(definition.name);
            await Promise.all([...leases.map(lease => lease.ready()), ...registrations.map(publicationReady), ...entry.disposers.map(nativeProviderReady)]);
        };
        const cover = (agent) => gate.allows(agent) && ownership.owns(agent);
        const attach = (agent) => {
            if (stopped || entries.has(agent) || !agent?.ctx)
                return;
            const entry = { agent, runtime: new NativeFileTools({ ctx, config: { workerPath: worker, required: config.required, denyCredentialReads: config.denyCredentialReads } }),
                owned: new Set(), disposers: [], ready: Promise.resolve() };
            entries.set(agent, entry);
            entry.ready = Promise.resolve().then(async () => {
                if (stopped || entries.get(agent) !== entry || !cover(agent))
                    return;
                entry.fiber = agent.ctx.plugin({ inject: ['tools'], apply(scoped) { entry.ctx = scoped; } });
                await entry.fiber;
                if (stopped || entries.get(agent) !== entry || !entry.ctx)
                    return;
                await entry.runtime.start([]);
                if (stopped || entries.get(agent) !== entry || !cover(agent))
                    return;
                await publish(agent, entry);
            }).catch(async (error) => {
                try {
                    if (entries.get(agent) === entry) {
                        detach(agent);
                        await entry.fiber?.dispose();
                    }
                }
                catch {
                    ctx.logger.warn(`dsh-ops: ${mode} native attachment cleanup failed`);
                }
                ctx.logger.warn(`dsh-ops: ${mode} mode publication failed: ${publicationError(error)}`);
                publicationRecord({ kind: 'error', layer: 'native', site: 'native:attach', session: sessionIdOf(agent), reason: 'attach-failed' });
                throw error;
            });
            // ready already logged, recorded and rethrew for lifecycle callers; this only
            // stops the rejection from surfacing as unhandled.
            void entry.ready.catch(() => { /* reported inside ready */ });
        };
        const detach = (agent) => {
            const entry = entries.get(agent);
            if (!entry)
                return;
            entries.delete(agent);
            clear(entry);
            void Promise.resolve().then(() => entry.fiber?.dispose()).catch(error => {
                ctx.logger.warn(`dsh-ops: ${mode} native scope disposal failed: ${String(error)}`);
            });
        };
        const reconcile = () => {
            if (stopped || mutating)
                return;
            mutating = true;
            try {
                for (const [agent, entry] of entries)
                    if (!cover(agent))
                        detach(agent);
                for (const agent of ctx.get('agents')?.list?.() ?? [])
                    if (cover(agent))
                        attach(agent);
            }
            finally {
                mutating = false;
            }
        };
        ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
            const result = await next();
            if (!isPresentationProbe(context) && hasPtcSection(result)) {
                // The per-agent runtime never serves a published name (every file API is shared),
                // so the cancellation that matters is on the shared source. It is only cancelled
                // while this agent is its sole holder.
                entries.get(context.scope)?.runtime.cancel('Native presentation withdrawn');
                void cancelOwnedSharedFile(context.scope, 'Native presentation withdrawn').catch(() => false);
            }
            return result;
        });
        /** One contained reporter for every lifecycle listener in this layer (F171). */
        /** One contained recorder per site (F171): the ledger keeps a literal site, so every record stays attributable. */
        const warnFailure = (label, error) => ctx.logger.warn(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
        const sessionOf = (args) => { const subject = args?.[0]?.agent ?? args?.[0]; return subject?.session ? sessionIdOf(subject) : undefined; };
        const reportAttachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'native', site: 'native:attach', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'attach-failed' }); };
        const reportDetachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'native', site: 'native:detach', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'detach-failed' }); };
        const reportEventFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'native', site: 'native:event', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'lifecycle-failed' }); };
        ctx.on('agent/created', containListener('native:attach', reportAttachFailure, async ({ agent }) => {
            if (cover(agent)) {
                attach(agent);
                // The host dispatches this event serially: a rejected listener aborts the
                // creation of this agent and every listener queued after it.
                await entries.get(agent)?.ready.catch(() => { /* reported in ready's own catch */ });
            }
        }));
        ctx.on('agent/disposed', containListener('native:detach', reportDetachFailure, ({ agent }) => detach(agent)));
        ctx.on('session/event', containListener('native:event', reportEventFailure, (_session, event) => {
            // A blank session may select another preset before its first turn; the mode
            // that no longer matches must withdraw its surface.
            if (event.type === 'agent-preset/selected')
                reconcile();
        }));
        if (gate.watch)
            ctx.effect(() => gate.watch(reconcile), `dsh-ops: ${mode} publication observer`);
        for (const agent of ctx.get('agents')?.list?.() ?? [])
            if (cover(agent))
                attach(agent);
        const renderGuidance = (agent, toolSet) => {
            if (!agent || stopped || section === null || !config.promptPolicy || !cover(agent))
                return '';
            const entry = entries.get(agent);
            if (!entry || entry.owned.size === 0)
                return '';
            const visible = new Set(visibleNames(tools, agent, toolSet));
            const published = [...entry.owned].filter(name => visible.has(name));
            // The same consumer's live Bash section owns deployment guidance first.
            return renderToolingPolicy({ published, shellComponent: false,
                extraGuidance: publication.extraGuidanceOwner?.(agent) ? '' : config.extraGuidance });
        };
        ownsGuidance = agent => Boolean(config.extraGuidance.trim()) && !publication.extraGuidanceOwner?.(agent) && Boolean(renderGuidance(agent));
        if (section !== null) {
            const suffix = section;
            ctx.effect(() => prompt.section({
                name: modeSectionName(suffix), order: MODE_SECTION_ORDERS[suffix] ?? 3250, interpolate: false,
                text: context => renderGuidance(context.agent ?? context.scope, context.toolSet),
            }), `dsh-ops: ${mode} tooling guidance`);
        }
        ctx.effect(() => () => {
            stopped = true;
            for (const agent of [...entries.keys()])
                detach(agent);
            ownership.dispose();
        }, `dsh-ops: ${mode} native lifecycle`);
        await Promise.all([...entries.values()].map(entry => entry.ready.catch(() => { /* every ready reported its own failure */ })));
        ownership.refresh();
    });
    return agent => ownsGuidance(agent);
}
