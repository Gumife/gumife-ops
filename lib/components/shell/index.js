import { applyComponent } from '../../index.js';
import { mountRuntimeSettings } from '../../settings/runtime-host.js';
import { resolveConfig } from '../../config.js';
import { editable, settingsConfig, configObject } from '../../settings/schema.js';
import { retired as retiredLegacyRow } from '../../settings/legacy.js';
export const name = 'dsh-ops-bash & host PowerShell';
/** What a saved `shell` row actually mounts, said out loud only where it can run.
 *
 * The row predates the merged bundle: it mounts the Bash tool, host spill retention and host
 * shell routing, and nothing else. Discovery, PTC and the remaining tools belong to the merged
 * row, so an operator running the verification escape hatch should not read the smaller toolset
 * as a broken mount.
 */
export function legacyShellNotice(env = process.env) {
    if (env.DSH_OPS_LEGACY_ROWS !== '1')
        return undefined;
    return 'dsh-ops: the legacy "shell" row mounts the Bash tool, host spill retention and host shell routing only; the merged dsh-ops row adds discovery, PTC and the remaining tools.';
}
// Shared core validator compatibility keys do not configure the shell row's settings form.
export const Config = settingsConfig(value => {
    const raw = configObject(value ?? {}), validated = resolveConfig(raw);
    // Keep raw ordinary keys: applyComponent owns normalization and migration.
    return { ...raw, publishBashTool: validated.publishBashTool };
}, {
    bashPath: editable('string', 'Absolute custom Bash or pinned niu.exe executor path. Remove the override to select complete managed Niubash on Windows.'),
    publishBashTool: editable('boolean', 'Publish Bash for authorized sessions.'),
    shellPolicy: editable('string', 'Use advise or deny-host-shell for host shell routing.'),
    deniedHostTools: editable('array', 'Host tool names denied by deny-host-shell policy.', { type: 'string' }),
    promptPolicy: editable('boolean', 'Publish tool routing guidance.'),
    extraGuidance: editable('string', 'Additional tool routing guidance.'),
    allowSystemShellFallback: editable('boolean', 'Legacy configuration retained; Windows never automatically falls back to ambient Bash. Set an explicit bashPath instead.'),
});
export function apply(ctx, config) {
    if (retiredLegacyRow(ctx, 'shell'))
        return;
    const notice = legacyShellNotice();
    if (notice !== undefined)
        ctx.logger?.warn?.(notice);
    applyComponent(ctx, config, 'shell');
    mountRuntimeSettings(ctx);
}
