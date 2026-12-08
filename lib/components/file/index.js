import { applyComponent } from '../../index.js';
import { retired as retiredLegacyRow } from '../../settings/legacy.js';
export { Config } from '../../settings/file-config.js';
export const name = 'dsh-ops-file';

/** What a saved `file` row actually mounts, said out loud only where it can run.
 *
 * The row predates the merged bundle: it starts the resident three and nothing else.
 * Discovery, PTC and the remaining file tools live on the merged row, so an operator
 * running the verification escape hatch should not read the smaller toolset as a bug.
 */
export function legacyFileNotice(env = process.env) {
    if (env.DSH_OPS_LEGACY_ROWS !== '1')
        return undefined;
    return 'dsh-ops: the legacy "file" row mounts inspect_local_file, glob and grep only; the merged dsh-ops row adds discovery, PTC and the remaining file tools.';
}

export function apply(ctx, config) {
    if (retiredLegacyRow(ctx, 'file'))
        return;
    const notice = legacyFileNotice();
    if (notice !== undefined)
        ctx.logger?.warn?.(notice);
    applyComponent(ctx, config, 'file');
}

