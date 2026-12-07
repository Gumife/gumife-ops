/**
 * Resolution of the plugin's Bash runtime; PowerShell stays owned by the host.
 *
 * Together with the probes in `lib/shells/paths.js`, this module is the ONLY
 * place that answers "can this deployment run the plugin's bash / pwsh right
 * now, and where is the executable". A rung that
 * cannot be resolved reports `available: false` with the reason; it never
 * throws, so a missing shell degrades the prompt ladder instead of failing the
 * plugin.
 *
 * Contract: {@link resolveShells} is called synchronously during mount and its
 * result feeds the prompt ladder (`lib/policy.js` renders only the available
 * rungs). The other half — `mountSessionBash` in `lib/session-shells.js` —
 * publishes `ops_bash` per agent from that same resolution.
 *
 * The bash question has two platform answers, and they are not rungs of one
 * ladder:
 *
 * - Windows: explicit `bashPath` when it names a spawnable file, otherwise the
 *   pinned Niubash payload. Ambient Git Bash / MSYS / `PATH` is never
 *   consulted, and `bashPath` stays authoritative — an unusable value fails
 *   closed rather than falling through.
 * - POSIX: explicit config, the provisioned copy, the plugin's own copy, then
 *   the host's own bash — `PATH` first, then the well-known locations. There
 *   is no pinned POSIX payload (see `lib/shells/pins.js`), so the host bash IS
 *   the rung rather than a fallback to something else.
 *
 * `allowSystemShellFallback` gates nothing on either platform and is not read
 * here; the key is still accepted so rows written before config update 1 keep
 * loading.
 *
 * @module dsh-ops/shells/resolve
 */
import type { ResolvedConfig } from '../config.js';
import type { ShellResolution } from './paths.js';
export interface ShellResolutionOptions {
    bundleRoot?: string;
    env?: NodeJS.ProcessEnv;
    platform?: string;
    arch?: string;
}
type ShellConfig = Partial<Pick<ResolvedConfig, 'bashPath' | 'publishBashTool'>>;
/**
 * Resolve both shell rungs for this configuration.
 *
 * Synchronous, side-effect free, and total: every failure mode becomes a
 * resolution with `available: false`, never a throw, because this runs during
 * mount where an exception would take the whole plugin down.
 * @param {import('../config.js').ResolvedConfig} config - the plugin configuration.
 * @param {object} [options] - resolution overrides, for tests and for a host
 *   resolving against a different root. Production callers pass none.
 * @param {string} [options.bundleRoot] - the plugin package root.
 * @param {NodeJS.ProcessEnv} [options.env] - the environment to probe.
 * @param {string} [options.platform] - `process.platform`.
 * @param {string} [options.arch] - `process.arch`.
 * @returns {{bash: import('./paths.js').ShellResolution, pwsh: import('./paths.js').ShellResolution}} one resolution per rung.
 */
export declare function resolveShells(config: ShellConfig | undefined, options?: ShellResolutionOptions): {
    bash: ShellResolution;
    pwsh: ShellResolution;
};
export {};
