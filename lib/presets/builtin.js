import { mountConsumer } from '../consumer/mount.js';
import { ptcFileTargets, replacementTargets as consumerTargets } from '../consumer/replacements.js';
import { resolveDiscoveryConfig } from '../discovery/config.js';
import { resolveModeConfig } from './config.js';
import { modeOf } from './detect.js';
import { MODE_PLANS } from './defaults.js';
import { integrationFor } from '../consumer/registry.js';
import { joinMode, onModesChange } from './registry.js';
export function replacementTargets(mode, platform = process.platform, hidePwsh = false) {
    return consumerTargets(MODE_PLANS[mode].nativeFiles, MODE_PLANS[mode].shell && hidePwsh, platform);
}
/**
 * The replacement targets one resolved mode row publishes.
 *
 * Native presets take their file targets from the reviewed catalogue. The PTC preset
 * publishes no native file providers, so its entries come from the publication's own
 * servability instead; both land in one map because one controller consumes it.
 *
 * @param config - the resolved mode configuration.
 * @param mode - the mode whose plan decides the native contribution.
 * @param platform - the platform whose hidden shell names apply.
 * @returns official name to OPS counterpart.
 */
export function modeReplacementTargets(config, mode, platform = process.platform) {
    const plan = MODE_PLANS[mode];
    const targets = new Map(consumerTargets(config.hideOfficialTools && plan.nativeFiles, config.hidePwsh && config.bash && plan.shell, platform));
    // The PTC plan hides official files too, but its counterparts arrive here.
    if (config.hideOfficialTools && plan.ptc)
        for (const [official, counterpart] of ptcFileTargets(config.allowedTools, { resident: config.residentTools, dynamic: config.dynamicTools }))
            targets.set(official, counterpart);
    return targets;
}
export function applyMode(root, rawConfig, mode) {
    applyResolvedMode(root, resolveModeConfig(rawConfig, mode), mode);
}
/**
 * The gate one built-in mode hands its consumer.
 *
 * The consumer forwards its gate keys to the PTC publication, so the batching
 * switch rides here instead of changing the PTC configuration contract.
 * @param root - the row context the gate observes mode changes on.
 * @param mode - the mode the gate admits.
 * @param batching - whether the PTC publication delivers batching guidance.
 * @returns a consumer gate that also carries the batching switch.
 */
export function modeGate(root, mode, batching, telemetry = false, typedDiscovery = false) {
    return {
        allows: (agent) => integrationFor(root, agent) === undefined && modeOf(root, agent) === mode,
        watch: (notify) => onModesChange(root, notify),
        batching,
        telemetry,
        typedDiscovery,
    };
}
/**
 * Whether one mode row publishes the discovery entry.
 *
 * A disabled row publishes nothing. `files`, `shell` and `residentTools` are already gated
 * on `enabled`; discovery is the same kind of publication — a tool the preset's sessions
 * would otherwise see and a prompt section that advertises it. The PTC plan reads its own
 * switch; a native plan additionally needs the discovery row itself to be on.
 *
 * @param enabled - whether this mode row is enabled.
 * @param plan - the mode plan (`ptc` decides which switch applies).
 * @param config - the resolved mode configuration.
 * @param native - the resolved discovery configuration.
 * @param provided - whether the caller supplied a discovery row at all.
 * @param dynamic - the caller's `dynamic` override for this row.
 * @returns whether the discovery entry is published for this mode.
 */
export function modeDiscovery({ enabled, plan, config, native, provided, dynamic }) {
    if (enabled !== true)
        return false;
    if (plan.ptc)
        return config.dynamicTools === true;
    return provided === true && dynamic !== false && native?.enabled === true;
}
export function applyResolvedMode(root, config, mode, options = {}) {
    const plan = MODE_PLANS[mode];
    const enabled = options.enabled !== false;
    if (enabled) {
        const leave = joinMode(root, mode, config);
        root.effect(() => leave, `dsh-ops: ${mode} consumer`);
    }
    const gate = modeGate(root, mode, config.batchingGuidance, config.batchingTelemetry, plan.typedDiscovery === true);
    // Standalone legacy mode rows leave discovery to their explicit discovery row.
    const discovery = options.discovery ?? resolveDiscoveryConfig({ enabled: false, allowedTools: [] });
    mountConsumer(root, {
        id: mode, gate, core: config, files: enabled && (plan.nativeFiles || plan.ptc),
        shell: enabled && plan.shell && config.bash && process.platform === 'win32',
        presentation: plan.ptc ? 'ptc' : 'native', residentTools: enabled && config.residentTools,
        discovery: modeDiscovery({ enabled, plan, config, native: discovery, provided: options.discovery !== undefined, dynamic: options.dynamic }),
        native: discovery, ptc: { binaryPath: config.binaryPath, required: config.required, allowedTools: config.allowedTools, alwaysLoaded: config.alwaysLoaded, disclosurePolicy: config.disclosurePolicy, toolIndexFile: config.toolIndexFile, maxLoadedChars: config.maxLoadedChars,
            toolCallTimeoutMs: config.toolCallTimeoutMs },
        replaceOfficial: enabled && (config.hideOfficialTools || config.hidePwsh),
        replacementTargets: modeReplacementTargets(config, mode),
        section: plan.section === null ? null : `mode-${plan.section}`,
        external: { allowed: [], alwaysLoaded: [], disabled: [] },
    });
}
