import { IDENTITY, REGISTER_RETIRED_PRESETS } from './local/profile.js';
import { closeResidents } from './execution/resident-client.js';
import { mountHostSmoke } from './execution/host-smoke.js';
import { mountParentSmoke } from './execution/parent-smoke.js';
import { resolveShells } from './shells/resolve.js';
import { applyResolvedMode } from './presets/builtin.js';
import { resolveModeConfig } from './presets/config.js';
import { hostConfig, resolveMergedConfig, effectiveMode, dynamicForMode, linkedPwsh } from './settings/merged.js';
import { MODE_IDS } from './presets/types.js';
import { beginMergedRow, endMergedRow } from './settings/legacy.js';
import { mountIntegration, mountModeDiagnostics } from './integration/index.js';
import { gateConsumer } from './consumer/gates.js';
import { resolveIntegrationConfig } from './consumer/options.js';
import { mountRuntimeSettings } from './settings/runtime-host.js';
import * as panelModule from './components/panel/index.js';
import * as tuiModule from './components/tui/index.js';
import * as downloadGuardModule from './components/download-guard/index.js';
import * as deliveryGateModule from './components/delivery-gate/index.js';
import { configureResultCacheGc } from './kernel/result-cache-gc.js';
import { assertHostFloor } from './adapter/dsh/host-floor.js';
import { ConfigError } from './config-error.js';
import { mountConfigFailureNotice, recordConfigFailure } from './settings/config-guard.js';
import { mountRetiredSectionCleanup } from './config-updates.js';
import { adoptLiveGate, hotGateChange } from './delivery-gate/live.js';
import { createHotRowHook } from './settings/hot-row.js';
export { Config } from './settings/merged.js';
export { applyComponent } from './legacy/host.js';
export const name = IDENTITY.pluginName;
/**
 * Package-root entry: the single row the bundle inserts.
 *
 * Every feature the row enables is mounted from this one fiber with its own
 * validated slice. Disabling a feature and saving the row remounts the fiber, so
 * its effects are torn down exactly like the old per-row switches did. The TUI
 * link keeps its optional host service: an absent `tuiPanels` leaves that
 * desktop feature pending instead of blocking the tools.
 */
export async function apply(root, rawConfig) {
    let config;
    let effectiveModes;
    let linked = false;
    try {
        config = resolveMergedConfig(rawConfig);
        // A section saved as its resolved slice re-enters `resolveMergedConfig` without a
        // validator, so a mode row's effective configuration is proven nowhere but here.
        // Resolving every mode before anything mounts keeps a rejected row from half-loading:
        // the branch below assumes nothing was mounted, and a configuration error must not
        // leave a running row whose tools were already withdrawn.
        linked = linkedPwsh(config);
        effectiveModes = MODE_IDS.map(mode => [mode, resolveModeConfig(effectiveMode(config[mode], config.global, linked), mode)]);
    }
    catch (error) {
        // A rejected row used to be unloaded quietly: the label went, every ops tool with it, and
        // the session kept running with an agent that had simply stopped using them. Only a
        // configuration rejection is handled here; anything else fails the way it always did.
        if (!(error instanceof ConfigError))
            throw error;
        recordConfigFailure(error);
        try {
            root.logger?.error?.('dsh-ops: configuration rejected, no ops tool is published: ' + String(error instanceof Error ? error.message : error));
        }
        catch {
            // A missing logger must not replace the error with a second one.
        }
        mountConfigFailureNotice(root, error);
        return;
    }
    // Activation-time host support boundary (#701): a host below this package's engines.dsh floor
    // hears one named diagnosis here instead of loading halfway and failing with TypeError scope
    // errors backstage and EXECUTOR_UNAVAILABLE in front. An unknown host version cannot be proven
    // below the floor, so it loads as before.
    await assertHostFloor(root);
    // A retired preset's section is tolerated by the resolver so the row keeps its tools; this
    // removes it from the saved row, which is the only way a key nothing reads ever goes away.
    // Deferred and non-blocking: it degrades to an in-memory notice exactly like the version
    // migration, and it never touches the apply path's outcome.
    mountRetiredSectionCleanup(root, rawConfig);
    const host = root;
    const mount = async (module, state, slice) => {
        if (!state.enabled)
            return;
        const payload = slice ?? state.raw ?? state.config;
        if (state.raw === undefined && slice === undefined) {
            await host.plugin({ name: `dsh-ops/${moduleName(module)}`, apply: (ctx) => { module.apply(ctx, state.config); } });
            return;
        }
        await host.plugin(module, payload);
    };
    // The retention sweep is process-wide (it scans the temp directory once per start-up and once
    // per shutdown), so its validated budget is installed here instead of inside each consumer.
    const retention = config.resultCache;
    configureResultCacheGc(retention.enabled ? retention.config : undefined);
    root.effect(() => () => configureResultCacheGc(undefined), 'dsh-ops: result cache retention');
    // A resident worker outlives individual calls by design, so the row owns its lifetime.
    root.effect(() => () => closeResidents(), 'dsh-ops: resident worker pool');
    // A fast path that quietly stops being used is invisible in every tool result: the calls stay
    // correct and only get slower. One real frame per mount proves the pipes, the payload and the
    // service binding together, and leaves a record the doctor reads. It never blocks the mount,
    // and a failed proof is a record rather than a boot error.
    mountHostSmoke(root, { workerConfig: { binaryPath: config.global?.binaryPath } });
    // The same argument, for the other fast path: a parent shell that dies before its first frame
    // leaves every call correct and merely slow, and nothing in the result says why. One probe per
    // mount records whether it lived, and if it did not, its exit code and last words.
    mountParentSmoke(root, {
        // The merged section is already resolved here, so the flag lives on the resolved mode
        // rather than on `config[mode]` - reading the raw section said "off" while four modes
        // had it on (seen on the first mount that tried this probe).
        enabled: effectiveModes.some(([, resolved]) => resolved?.persistentShell === true),
        binaryPath: (() => { try { return resolveShells(config.global ?? {}).bash.file; } catch { return undefined; } })(),
    });
    // The ops-ptc preset is a runtime contribution, not a bundle row: registering it
    // through the host registry means disabling this row can never leave a profile's
    // selected preset dangling. It never blocks the rest of apply. This fork retires
    // the preset, so the module is only loaded when the profile asks for it.
    if (REGISTER_RETIRED_PRESETS) {
        const { registerOpsPtcPreset } = await import('./presets/ops-ptc/register.js');
        registerOpsPtcPreset(root, { forceDefault: config.global.forceDefaultOpsPtc });
    }
    beginMergedRow();
    try {
        // The browser half mounts its `opsSettings` remote; the legacy shell row used
        // to provide that seam, so the merged row owns it now.
        await host.plugin({ name: 'dsh-ops/runtime-settings', apply: (ctx) => mountRuntimeSettings(ctx, { config: () => rawConfig }) });
        for (const [mode, effective] of effectiveModes) {
            const state = config[mode];
            await host.plugin({ name: `dsh-ops/consumer-${mode}`, async apply(ctx) {
                    applyResolvedMode(ctx, effective, mode, { enabled: state.enabled,
                        discovery: { ...config.discovery.config, enabled: config.discovery.enabled },
                        dynamic: dynamicForMode(state, config.global) });
                    // Built-in modes answer ops_status too (#753): the named diagnosis used
                    // to exist only behind an external preset row.
                    await mountModeDiagnostics(ctx, mode);
                } });
        }
        for (const row of Object.values(config.presets)) {
            const options = row.options;
            const resolved = resolveIntegrationConfig(options);
            const effective = gateConsumer(resolved, config.global, linked);
            await host.plugin({ name: `dsh-ops/custom-${resolved.preset}`, apply(ctx) { return mountIntegration(ctx, effective); } });
        }
        await mount(downloadGuardModule, config['download-guard'], { downloadGuard: config['download-guard'].config });
        await mount(deliveryGateModule, config['delivery-gate'], config['delivery-gate'].config);
        await mount(panelModule, config.panel);
        await mount(tuiModule, config.tui);
    }
    finally {
        endMergedRow();
    }
    // A settings save normally remounts this row: cordis restarts the plugin and
    // every feature is torn down and rebuilt. A save that only moves
    // delivery-gate's own values does not need that, so those are adopted in place
    // and the hook returns a settled promise to stop the Loader's reload. Any
    // other key — including delivery-gate.enabled, which is a mount — falls
    // through to the reload, exactly as before.
    let row = hostConfig(rawConfig);
    root.on('internal/update', createHotRowHook({
        isHot: (next) => hotGateChange(row, next),
        adopt: (next) => adoptLiveGate(next?.['delivery-gate']),
        accept: (next) => {
            row = next;
            rawConfig = next;
        },
        log: (message) => {
            try {
                root.logger?.debug?.('dsh-ops: ' + message);
            }
            catch {
                // Diagnostics must not decide whether the row reloads.
            }
        },
    }));
}
/** The module's declared name, for the child plugin label. */
function moduleName(module) {
    const value = module.name;
    return typeof value === 'string' ? value : 'feature';
}
