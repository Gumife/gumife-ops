import { mountConsumer } from '../consumer/mount.js';
import { replacementTargets as consumerTargets } from '../consumer/replacements.js';
import { resolveDiscoveryConfig } from '../discovery/config.js';
import { resolveModeConfig } from './config.js';
import { modeOf } from './detect.js';
import { MODE_PLANS } from './defaults.js';
import { integrationFor } from '../consumer/registry.js';
import { joinMode, onModesChange } from './registry.js';
export function replacementTargets(mode, platform = process.platform, hidePwsh = false) {
    return consumerTargets(MODE_PLANS[mode].nativeFiles, MODE_PLANS[mode].shell && hidePwsh, platform);
}
export function applyMode(root, rawConfig, mode) {
    applyResolvedMode(root, resolveModeConfig(rawConfig, mode), mode);
}
export function applyResolvedMode(root, config, mode, options = {}) {
    const plan = MODE_PLANS[mode];
    const enabled = options.enabled !== false;
    if (enabled) {
        const leave = joinMode(root, mode, config);
        root.effect(() => leave, `dsh-ops: ${mode} consumer`);
    }
    const matches = (agent) => integrationFor(root, agent) === undefined && modeOf(root, agent) === mode;
    const gate = { allows: matches, watch: (notify) => onModesChange(root, notify) };
    // Standalone legacy mode rows leave discovery to their explicit discovery row.
    const discovery = options.discovery ?? resolveDiscoveryConfig({ enabled: false, allowedTools: [] });
    mountConsumer(root, {
        id: mode, gate, core: config, files: enabled && (plan.nativeFiles || plan.ptc),
        shell: enabled && plan.shell && config.bash && process.platform === 'win32',
        presentation: plan.ptc ? 'ptc' : 'native', residentTools: enabled && config.residentTools,
        discovery: plan.ptc ? config.dynamicTools : options.discovery !== undefined && options.dynamic !== false && discovery.enabled,
        native: discovery, ptc: { binaryPath: config.binaryPath, required: config.required, allowedTools: config.allowedTools, alwaysLoaded: config.alwaysLoaded },
        replaceOfficial: enabled && (config.hideOfficialTools || config.hidePwsh),
        replacementTargets: consumerTargets(config.hideOfficialTools && plan.nativeFiles, config.hidePwsh && config.bash && plan.shell),
        section: plan.section === null ? null : `mode-${plan.section}`,
        external: { allowed: [], alwaysLoaded: [], disabled: [] },
    });
}
