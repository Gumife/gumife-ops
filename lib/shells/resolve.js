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
 *   closed rather than falling through to a shell the operator did not select.
 * - POSIX: explicit config, the provisioned copy, the plugin's own copy, then
 *   the host's own bash — `PATH` first, then the well-known locations. There
 *   is no pinned POSIX payload (see `lib/shells/pins.js`), so the host bash IS
 *   the rung rather than a fallback to something else.
 *
 * `allowSystemShellFallback` therefore gates nothing on either platform: it was
 * written to gate reaching past a bundled copy, which only Windows does, and
 * Windows never walks that ladder. The key is still accepted (and
 * `lib/config-updates.js` forces it to `false` for rows written before update
 * 1) so an old row keeps loading; nothing reads its value.
 *
 * @module dsh-ops/shells/resolve
 */
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT } from '../paths.js';
import { isNiubashExecutable, niubashCandidates, selectNiubash } from '../niubash/runtime.js';
import { POSIX_BASH_REMEDY, bashRemedy, bundledShell, executableNames, fromPath, isSpawnableFile, isWslBashLauncher, provisionedShell, wellKnownCandidates, } from './paths.js';
/** The directory this module was loaded from; the resolution root of a checkout. */
const MODULE_ROOT = PACKAGE_ROOT;
/**
 * Resolve the bash rung on a POSIX host: explicit config, the provisioned copy,
 * the plugin's own copy, then the host's own bash (PATH, then well-known).
 *
 * A configured path is authoritative here too: when it is unusable the rung
 * reports `available: false` instead of quietly running a different shell.
 * @param {object} options - resolution inputs.
 * @param {string|undefined} options.configured - the configured executable.
 * @param {{file: string, version: string}|undefined} options.provisioned - the
 *   copy `provision-shells` installed, when the store has one.
 * @param {string|undefined} options.bundled - the plugin's own executable, when it has one.
 * @param {string|undefined} options.bundledDetail - why the plugin's own copy is unusable, when it has none.
 * @param {NodeJS.ProcessEnv} options.env - the environment to read.
 * @param {string} options.platform - `process.platform`, a POSIX target.
 * @returns {import('./paths.js').ShellResolution} the resolution.
 */
function resolvePosixBash({ configured, provisioned, bundled, bundledDetail, env, platform }) {
    if (configured !== undefined) {
        return isSpawnableFile(configured)
            ? { available: true, file: configured, source: 'config', detail: 'configured bash executable' }
            : {
                available: false,
                file: undefined,
                source: 'config',
                detail: `the configured bash executable does not exist: ${configured}`,
            };
    }
    if (provisioned !== undefined) {
        return {
            available: true,
            file: provisioned.file,
            source: 'provisioned',
            detail: `the bash this deployment provisioned from upstream (version ${provisioned.version})`,
        };
    }
    if (bundled !== undefined) {
        return {
            available: true,
            file: bundled,
            source: 'bundled',
            detail: "the plugin's own bash",
        };
    }
    const onPath = fromPath({
        names: executableNames('bash', platform),
        pathValue: env.PATH ?? env.Path,
        reject: file => isWslBashLauncher(file, env, platform),
    });
    if (onPath !== undefined) {
        return {
            available: true,
            file: onPath,
            source: 'path',
            detail: "the host distribution's own bash, found on PATH",
        };
    }
    for (const candidate of wellKnownCandidates({ kind: 'bash', env, platform })) {
        if (isSpawnableFile(candidate)) {
            return {
                available: true,
                file: candidate,
                source: 'well-known',
                detail: "the host distribution's own bash, at a well-known location",
            };
        }
    }
    return {
        available: false,
        file: undefined,
        source: 'missing',
        detail: 'no bash found by config, a provisioned copy, a bundled copy, PATH, or a well-known '
            + 'install location'
            + (bundledDetail === undefined ? '' : ` (${bundledDetail})`)
            + `; ${POSIX_BASH_REMEDY}`,
    };
}
/** The host owns PowerShell selection. Legacy OPS copies are never automatically activated. */
function resolvePwsh() {
    return { available: false, file: undefined, source: 'host',
        detail: 'PowerShell is managed by the host; OPS does not supply or override its executable. Use dsh-ops upgrade-host-pwsh on Windows, then restart DSH. An explicit host pwshPath remains authoritative.' };
}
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
export function resolveShells(config, options = {}) {
    const bundleRoot = options.bundleRoot ?? MODULE_ROOT;
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    const arch = options.arch ?? process.arch;
    const probe = { bundleRoot, env, platform, arch };
    const pwsh = resolvePwsh();
    if (config?.publishBashTool === false) {
        return {
            bash: {
                available: false,
                file: undefined,
                source: 'disabled',
                detail: 'publishBashTool is false',
            },
            pwsh,
        };
    }
    // Windows: explicit custom Bash stays authoritative, and an invalid selected Niubash tree never
    // falls through to MSYS or PATH. Presence of an incomplete distribution is also fail-closed.
    if (platform === 'win32') {
        const candidates = config?.bashPath !== undefined
            ? (isNiubashExecutable(config.bashPath) ? [{ file: config.bashPath, source: 'config' }] : [])
            : arch === 'x64' ? niubashCandidates(bundleRoot, env).filter(candidate => {
                try {
                    fs.lstatSync(path.dirname(candidate.file));
                    return true;
                }
                catch (error) {
                    return error.code !== 'ENOENT';
                }
            }) : [];
        const candidate = candidates[0];
        if (candidate) {
            try {
                if (arch !== 'x64')
                    throw new Error('Niubash requires Windows x64');
                return { bash: { available: true, file: selectNiubash(candidate.file), source: candidate.source,
                        detail: 'complete pinned Niubash v1.5.0 portable payload' }, pwsh };
            }
            catch (error) {
                return { bash: { available: false, source: candidate.source,
                        detail: error instanceof Error ? error.message : String(error) }, pwsh };
            }
        }
        if (config?.bashPath === undefined) {
            // The pinned payload is the only thing this platform would run, so its own miss reason
            // belongs in the sentence: `bashRemedy` was written to be chosen by that reason, and the
            // rung that would have quoted it is gone (see the module comment).
            const pinned = bundledShell({ kind: 'bash', ...probe });
            return { bash: { available: false, source: 'missing',
                    detail: 'Pinned complete Niubash v1.5.0 is missing or unsupported'
                        + (pinned.detail === undefined ? '' : ` (${pinned.detail})`)
                        + `. No automatic Git Bash or system shell fallback; ${bashRemedy(pinned.cause)}. An explicit absolute bashPath is always honoured.` }, pwsh };
        }
    }
    const bashBundled = bundledShell({ kind: 'bash', ...probe });
    return {
        bash: resolvePosixBash({
            configured: config?.bashPath,
            provisioned: provisionedShell({ kind: 'bash', env, platform, arch }),
            bundled: bashBundled.file,
            bundledDetail: bashBundled.detail,
            env,
            platform,
        }),
        pwsh,
    };
}
