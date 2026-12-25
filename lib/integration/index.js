import { mountConsumer } from '../consumer/mount.js';
import { replacementTargets } from '../consumer/replacements.js';
import { resolveIntegrationConfig } from '../consumer/options.js';
import { mountDiagnostics } from './diagnostics.js';
import { integrationFor, joinIntegration } from '../consumer/registry.js';
import { modeOf } from '../presets/detect.js';
import { onModesChange } from '../presets/registry.js';
export { diagnose } from './diagnostics.js';
export { registerNativeCapability } from '../discovery/providers.js';
export { resolveIntegrationConfig } from '../consumer/options.js';
export const name = 'dsh-ops-integration';
export async function apply(ctx, raw) {
    return mountIntegration(ctx, resolveIntegrationConfig(raw));
}
/** Internal resolved-plan entry: global gates suppress capabilities without revalidating saved intent. */
export async function mountIntegration(ctx, config) {
    const binding = await joinIntegration(ctx, config);
    ctx.effect(() => binding.dispose, 'dsh-ops: preset integration binding');
    let active = true;
    ctx.effect(() => () => { active = false; }, 'dsh-ops: consumer lifetime');
    // The version lets a consumer that missed a notification notice staleness on its next use.
    const gate = { allows: (agent) => active && binding.allows(agent), watch: binding.watch, version: binding.version };
    mountDiagnostics(ctx, gate);
    if (config.enabled)
        mountConsumer(ctx, {
            id: config.preset, gate, core: config.core, files: config.files, shell: config.shell,
            presentation: config.presentation, residentTools: config.residentTools, residentNames: config.residentNames,
            discovery: config.discovery, native: config.native, ptc: config.ptc,
            replaceOfficial: config.replaceOfficial || config.hidePwsh,
            // A PTC presentation replaces the official file tools too (#29db05c5); whether any
            // given name may actually be hidden is the publisher's runtime answer, not a
            // property of the presentation, so the static list stays a candidate list.
            replacementTargets: replacementTargets(config.replaceOfficial && config.files, config.hidePwsh && config.shell),
            section: `preset-${config.preset}`,
            external: { allowed: config.externalTools, alwaysLoaded: config.externalAlwaysLoaded, disabled: config.externalDisabled },
        });
}
/**
 * One built-in mode publishes the same read-only diagnosis (#753): the status tool
 * used to exist only behind an external preset row, so a session the host ran on a
 * built-in preset had no named answer about its own publication at all. The gate
 * admits exactly the sessions of this mode without an external preset - the same row
 * the mode's consumer is admitted by - so the two publications never overlap.
 *
 * The mount settles asynchronously on purpose: the listener this registers inside
 * the tools injection has to sit on a fiber that resolves after the synchronous
 * apply returns, or the later `agent/created` dispatch never reaches it. The
 * external preset row reaches the same point by awaiting its binding join, which
 * is why only the built-in loop needs this step.
 */
export function admitsMode(mode, integration, agentMode) {
    return integration === undefined && agentMode === mode;
}
export async function mountModeDiagnostics(ctx, mode) {
    await Promise.resolve();
    mountDiagnostics(ctx, {
        allows: (agent) => admitsMode(mode, integrationFor(ctx, agent), modeOf(ctx, agent)),
        watch: (notify) => onModesChange(ctx, notify),
    });
}
/** Mount inside a preset composition or with an explicit preset id at the host root. */
export function integration(options) {
    const captured = structuredClone(options);
    resolveIntegrationConfig(captured);
    return { name, apply(ctx) { return apply(ctx, structuredClone(captured)); } };
}
