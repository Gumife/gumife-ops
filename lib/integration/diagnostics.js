import { inspectPresentation, isPtcAssembly } from '../publication/presentation.js';
import { resolveWorker } from '../execution/files.js';
import { resolveShells } from '../shells.js';
import { pendingSelection } from '../discovery/observations.js';
import { providers } from '../discovery/providers.js';
import { resolveToolSet } from '../adapter/dsh/tool-registry.js';
import { integrationFor } from '../consumer/registry.js';
import { publicToolName } from '../policy.js';
import { disclosurePlan } from '../ptc/disclosure.js';
import { ownScopes } from '../publication/ownership.js';
import { declaredPreset, presetOf } from '../consumer/identity.js';
import { modeOf } from '../presets/detect.js';
import { enabledModes } from '../presets/registry.js';
import { publicationRegistration } from '../publication/reentry.js';
import { runtimeVersion } from '../adapter/dsh/runtime-version.js';
import { containListener } from '../lifecycle/contain.js';
import { NOT_CHECKED, RECEIPT_VERSION, receiptFor } from './receipts.js';
export { observeSelection } from '../discovery/observations.js';
export async function diagnose(ctx, agent) {
    const config = integrationFor(ctx, agent), mode = modeOf(ctx, agent);
    const selected = Boolean(config || mode && enabledModes(ctx).has(mode));
    const issues = [];
    let names = [];
    let admitted = new Map();
    const issue = (code, message, extra = {}) => { if (!issues.some(row => row.code === code))
        issues.push(receiptFor(code, message, extra)); };
    try {
        const tools = ctx.get('tools');
        // A service that is absent is a finding; a service that simply has no capture call
        // (dsh 0.3.0 dropped `resolve`) is not, and the adapter answers for both.
        if (tools === undefined) throw new Error('the host tools service is unavailable');
        const signal = new AbortController().signal;
        const modelSelection = agent.model?.current() ?? { provider: 'diagnostic', model: 'diagnostic' };
        const resolved = await resolveToolSet(tools, { agent, modelSelection, signal });
        try {
            admitted = new Map(resolved.definitions.map(definition => [definition.name, definition]));
            names = [...admitted.keys()];
        }
        finally {
            resolved.dispose();
        }
    }
    catch (error) {
        issue('ADMISSION_UNAVAILABLE', `Tool admission failed: ${String(error)}`, {
            locator: 'host:tools.resolve', current: String(error), verified: true,
            suggested: 'Enable the host tools service, then reload this component.',
        });
    }
    // The header is shown only when nothing live answered, and never promoted to an answer:
    // it is the creation-time default (F306). Saying so beats returning a stale mode.
    const livePreset = presetOf(ctx, agent);
    const declared = livePreset === undefined ? declaredPreset(agent) : undefined;
    if (declared !== undefined)
        issue('PRESET_DECLARED_ONLY', 'No live preset composition is available for this Agent. The session header records the preset the session was created with, and a later selection change would not be visible here.', {
            locator: 'session.header.agentPreset', current: `declared=${declared}, live=unknown`, verified: true,
            suggested: 'Confirm the running preset in the host picker. OPS picks a mode only from a live composition or an agentPreset projection.',
        });
    if (selected && config?.enabled !== false) {
        for (const service of ['tools', 'systemPrompt'])
            if (!ctx.get(service))
                issue('HOST_SERVICE_UNAVAILABLE', `Required host service ${service} is unavailable; enable it and reload the component.`, {
                    locator: `service:${service}`, current: 'absent', verified: true,
                    suggested: `Enable the ${service} service, then reload this component.`,
                });
        const builtins = Boolean(config ? config.files || config.presentation === 'native' && (config.native.allowedTools.length || config.native.alwaysLoaded.length)
            : mode && enabledModes(ctx).has(mode) && mode !== 'minimal');
        if (builtins) {
            try {
                resolveWorker(config?.core ?? enabledModes(ctx).get(mode));
            }
            catch (error) {
                issue('RUNTIME_UNAVAILABLE', 'Native worker resolution failed. Check binaryPath and the packaged runtime; official alternatives remain available.', {
                    locator: 'runtime:packaged', current: String(error), verified: true,
                    suggested: 'Check binaryPath and the packaged runtime; the official alternatives remain available.',
                });
            }
        }
        if (builtins || config?.shell)
            for (const service of ['sandboxPolicy', 'subprocess'])
                if (!ctx.get(service))
                    issue('HOST_SERVICE_UNAVAILABLE', `Execution service ${service} is unavailable; enable it and reload.`, {
                        locator: `service:${service}`, current: 'absent', verified: true,
                        suggested: `Enable the ${service} execution service, then reload this component.`,
                    });
        if (config?.shell) {
            const shell = resolveShells(config.core);
            if (!shell.bash.available)
                issue('SHELL_UNAVAILABLE', 'Bash is unavailable. Check bashPath or provision the managed Bash payload.', {
                    locator: 'config:bashPath', current: `${shell.bash.source ?? 'unresolved'}${shell.bash.detail ? ` (${shell.bash.detail})` : ''}`, verified: true,
                    suggested: 'Set an absolute bashPath, or run dsh-ops provision-shells --bash to restore the pinned payload.',
                });
        }
        if (config)
            try {
                const assembly = await inspectPresentation(ctx.get('systemPrompt'), agent);
                const ptc = isPtcAssembly(assembly);
                if (config.presentation === 'ptc' && (!ptc || !ctx.get('ptcRuntime')))
                    issue('PRESENTATION_MISMATCH', 'PTC requires an available runtime and authoritative run_code-only presentation; a preset name or recommendation is insufficient.', {
                        locator: 'config.presentation', current: `presentation=${config.presentation}, ptcOnly=${ptc}, runtime=${Boolean(ctx.get('ptcRuntime'))}`, verified: true,
                        suggested: 'Choose the typed PTC integration, or restore Native presentation.',
                    });
                if (config.presentation === 'native' && ptc)
                    issue('PRESENTATION_MISMATCH', 'Native tools are withdrawn in PTC-only presentation. Choose the typed PTC integration or restore Native presentation.', {
                        locator: 'config.presentation', current: `presentation=${config.presentation}, ptcOnly=${ptc}`, verified: true,
                        suggested: 'Choose the typed PTC integration, or restore Native presentation.',
                    });
            }
            catch {
                issue('PRESENTATION_UNAVAILABLE', 'The host could not assemble this scope. Check the host presentation/runtime configuration.', {
                    locator: 'host:systemPrompt.assemble', current: 'assembly failed', verified: true,
                    suggested: 'Check the host presentation and runtime configuration, then reload this component.',
                });
            }
        if (config) {
            // Expectations come from the same plan the publication derives (mountConsumer
            // passes residentTools/discovery as its gates): a selectable-but-unselected API
            // is never a gap, while a genuinely missing first-round name still is.
            const ptcPlan = config.presentation === 'ptc' && config.files
                ? disclosurePlan(config.ptc, config.residentTools, config.discovery) : undefined;
            const expected = [
                ...(config.files && config.residentTools && !ptcPlan ? config.residentNames : []),
                ...(ptcPlan ? [...ptcPlan.firstRound, ...(ptcPlan.loader ? ['load_sdk'] : [])] : []),
                ...(config.shell ? ['bash'] : []),
                ...(config.presentation === 'native' && config.native.enabled ? ['discover_tools'] : []),
                ...(config.presentation === 'native' ? config.native.alwaysLoaded : []),
            ].map(publicToolName);
            const missing = expected.filter(name => !names.includes(name));
            if (missing.length)
                issue('PUBLICATION_UNAVAILABLE', `Configured tools are not visible in this scope: ${missing.join(', ')}. Check component lifecycle and host registration errors; this is not proof of permission denial.`, {
                    locator: 'tools:visible', current: missing.join(', '), verified: true,
                    suggested: 'Check component lifecycle and host registration errors; a missing name is not proof of permission denial.',
                });
        }
    }
    // Readiness is evaluated from the current visible surface, never binary presence alone.
    const pending = pendingSelection(ctx, agent);
    const pool = providers(ctx, agent);
    const external = (config?.externalTools ?? []).map(name => {
        const provider = pool.find(row => row.capability.definition.name === name);
        let available = false;
        try {
            available = Boolean(provider?.active && provider.capability.available?.(agent) !== false);
        }
        catch { /* unavailable */ }
        return { name, state: config.externalDisabled.includes(name) ? 'disabled' : !provider || !available ? 'unavailable'
                : admitted.get(name)?.output === provider.capability.definition.output ? 'active' : pending?.has(provider.token) ? 'pending' : 'available' };
    });
    return { preset: presetOf(ctx, agent), state: !selected ? 'not-selected' : config?.enabled === false ? 'disabled' : issues.length ? 'degraded' : 'ready',
        tools: [...names].sort(), issues, external,
        receipt: { version: RECEIPT_VERSION, checkedAt: new Date().toISOString(), notChecked: NOT_CHECKED },
        ...await runtimeVersion(ctx) };
}
/** A real Desktop-accessible tool, not an offline binary-presence probe. */
export function mountDiagnostics(root, gate) {
    root.inject(['tools'], async (ctx) => {
        const entries = new Map();
        let stopped = false;
        const ownership = await ownScopes(ctx, 'diagnostics', () => { void reconcile(); }, gate.allows);
        const reconcile = async () => {
            if (stopped)
                return;
            for (const [agent, entry] of entries)
                if (!gate.allows(agent) || !ownership.owns(agent)) {
                    entries.delete(agent);
                    entry.dispose?.();
                    await entry.fiber.dispose();
                }
            for (const agent of ctx.get('agents')?.list?.() ?? [])
                await attach(agent);
        };
        const attach = async (agent) => {
            if (stopped || entries.has(agent) || !gate.allows(agent) || !ownership.owns(agent))
                return;
            const fiber = agent.ctx.plugin({ inject: ['tools'], apply(scoped) {
                    const dispose = publicationRegistration(scoped, () => scoped.tools.register({ name: publicToolName('status'), description: 'Read current OPS scope publication diagnostics; performs no tool action or activation.',
                        parameters: { type: 'object', properties: {}, additionalProperties: false },
                        output: { schema: { type: 'object' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
                        execute: async (_args, exec) => {
                            if (stopped || exec.agent !== agent || !entries.has(agent) || !gate.allows(agent) || !ownership.owns(agent))
                                return { status: 'rejected', error: { code: 'POLICY_DENIED' } };
                            return diagnose(ctx, agent);
                        } }));
                    const entry = entries.get(agent);
                    if (entry)
                        entry.dispose = dispose;
                } });
            entries.set(agent, { fiber });
            await fiber;
        };
        const reportListenerFailure = (error, label) => {
            ctx.logger?.warn?.(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
        };
        ctx.on('agent/created', containListener('diagnostics:attach', reportListenerFailure, async ({ agent }) => { await attach(agent); }));
        ctx.on('agent/disposed', containListener('diagnostics:detach', reportListenerFailure, async ({ agent }) => { const entry = entries.get(agent); entries.delete(agent); entry?.dispose?.(); await entry?.fiber.dispose(); }));
        ctx.on('session/event', containListener('diagnostics:event', reportListenerFailure, (_session, event) => { if (event.type === 'agent-preset/selected')
            void reconcile(); }));
        if (gate.watch)
            ctx.effect(() => gate.watch(() => { void reconcile(); }), 'dsh-ops: diagnostics observer');
        ctx.effect(() => async () => { stopped = true; for (const entry of entries.values()) {
            entry.dispose?.();
            await entry.fiber.dispose();
        } ; entries.clear(); ownership.dispose(); }, 'dsh-ops: diagnostics lifecycle');
        await reconcile();
    });
}
