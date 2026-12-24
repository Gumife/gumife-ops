/**
 * Derive the `ops-ptc` preset from the installed host preset instead of trusting a
 * hand-kept copy. The host file is the single source of truth: whenever the DSH
 * upgrade changes an official row, `npm run preset:sync` picks it up and
 * `npm run preset:check` reports the drift before anyone notices it in a session.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export const PRESET_ID = 'ops-ptc';
export const PRESET_ROW_ID = 'preset-ops-ptc';
const PRESET_NAME = 'OPS (PTC)';
const PRESET_DESCRIPTION = '代码驱动的 PTC 工具面，由 dsh-ops 的 ops_* 工具扩展。';
const PRESET_ORDER = 6;
export const PRESET_SOURCE = '@deepseek-ai/dsh-web-app/presets/ptc.patch.yml';
const PRESET_SOURCE_VERSION_FILE = '@deepseek-ai/dsh-web-app/package.json';
/** The environment variable that names the host's installed packages. */
export const PRESET_HOST_ROOT_ENV = 'DSH_HOST_PACKAGES_DIR';

export const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * Where the host's own packages may sit, in probe order.
 *
 * This used to be one hardcoded absolute path, which was a claim about a single machine: on a
 * packaged install the host's sources live inside `resources/app.asar` and there is no unpacked
 * `resources/app/dsh/node_modules` at all, so the path never resolved and `npm run preset:check`
 * reported "drift check skipped" forever. The list is therefore explicit (the environment) then
 * derived (the same two layouts under the working directory and the running executable), and
 * {@link hostRoot} only answers with a directory that actually holds the source file.
 * @param {object} [options] - discovery inputs, for tests.
 * @param {NodeJS.ProcessEnv} [options.env] - the environment to read.
 * @param {string} [options.cwd] - the directory to treat as the install root.
 * @param {string} [options.execPath] - the executable to treat as living in the install.
 * @returns {string[]} absolute candidates, most specific first.
 */
export function hostRootCandidates({ env = process.env, cwd = process.cwd(), execPath = process.execPath } = {}) {
    const candidates = [];
    const push = (value) => {
        if (typeof value === 'string' && value !== '') {
            const absolute = resolve(value);
            if (!candidates.includes(absolute))
                candidates.push(absolute);
        }
    };
    push(env[PRESET_HOST_ROOT_ENV]);
    for (const anchor of [cwd, dirname(execPath)]) {
        push(join(anchor, 'resources', 'app', 'dsh', 'node_modules'));
        push(join(anchor, '..', 'resources', 'app', 'dsh', 'node_modules'));
    }
    return candidates;
}

/**
 * What to tell someone when the host sources are not where this checkout can see them.
 * @returns {string} one sentence naming both escape hatches.
 */
export const hostRootInstruction = () =>
    'the host preset source is not on this machine (a packaged DSH keeps it inside resources/app.asar): '
    + `pass --root <node_modules dir> or set ${PRESET_HOST_ROOT_ENV}`;

/**
 * The host packages directory, or `undefined` when no candidate holds the source file.
 *
 * `undefined` is reported rather than papered over: callers turn it into the instruction above.
 * @param {object} [options] - discovery inputs, for tests.
 * @returns {string|undefined} the directory that holds {@link PRESET_SOURCE}.
 */
export function hostRoot(options = {}) {
    for (const root of hostRootCandidates(options)) {
        if (existsSync(join(root, ...PRESET_SOURCE.split('/'))))
            return root;
    }
    return undefined;
}
export const hostPresetPath = (root = hostRoot()) => join(root, ...PRESET_SOURCE.split('/'));
const hostVersionPath = (root = hostRoot()) => join(root, ...PRESET_SOURCE_VERSION_FILE.split('/'));

/** Read the host preset; a missing file is reported, never thrown. */
export async function readHostPreset(root = hostRoot()) {
    if (root === undefined)
        return null;
    try {
        const text = await readFile(hostPresetPath(root), 'utf8');
        return { text, sha: sha256(text) };
    }
    catch (error) {
        return null;
    }
}

/** The upstream version recorded beside the derived preset. */
export async function readHostVersion(root = hostRoot()) {
    if (root === undefined)
        return null;
    try {
        const raw = await readFile(hostVersionPath(root), 'utf8');
        return JSON.parse(raw).version ?? null;
    }
    catch (error) {
        return null;
    }
}

/** The `# Source sha256:` line of a derived preset file, or null. */
export function recordedSourceSha(presetText) {
    const match = /^# Source sha256:[ \t]*([0-9a-f]{64})[ \t]*$/m.exec(String(presetText ?? ''));
    return match === null ? null : match[1];
}

const RECORDED_VERSION = /^# Upstream version:[ \t]*(.+?)[ \t]*$/m;
const IDENTITY = /^ {8}(id|name|description|order):/;
const NEEDS_QUOTE = /[:#\{\}\[\]&*!|>'"%@`]|^\s|\s$/;
const escapeYaml = (value) => {
    const text = String(value);
    return NEEDS_QUOTE.test(text) ? "'" + text.replaceAll("'", "''") + "'" : text;
};

/**
 * Rewrite the host preset body into the ops identity: the row id, the preset id,
 * and the name/description/order triple. Every other byte is kept verbatim, so a
 * host change flows through untouched.
 */
export function rebrandPreset(body) {
    const lines = String(body).split('\n');
    let rowSeen = false;
    let configIdAt = -1;
    for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (!rowSeen && /^ {4}- id: preset-/.test(line)) {
            lines[index] = '    - id: ' + PRESET_ROW_ID;
            rowSeen = true;
            continue;
        }
        if (rowSeen && /^ {8}id: /.test(line)) {
            lines[index] = '        id: ' + PRESET_ID;
            configIdAt = index;
            break;
        }
    }
    if (configIdAt < 0)
        throw new Error('the host preset has no config id row to rebrand');
    let cursor = configIdAt + 1;
    while (cursor < lines.length && IDENTITY.test(lines[cursor]))
        cursor += 1;
    const identity = [
        '        name: ' + escapeYaml(PRESET_NAME),
        '        description: ' + escapeYaml(PRESET_DESCRIPTION),
        '        order: ' + PRESET_ORDER,
    ];
    lines.splice(configIdAt + 1, cursor - configIdAt - 1, ...identity);
    return lines.join('\n');
}

/** Compose the whole file: the provenance header plus the rebranded body. */
export function composePresetFile(body, sourceSha, upstreamVersion) {
    const header = [
        '# Generated file: do not edit by hand. Regenerate it from the installed',
        '# host bundle with:',
        '#   node scripts/sync-preset-ops-ptc.mjs',
        '#',
        '# Source: ' + PRESET_SOURCE,
        '# Source sha256: ' + sourceSha,
        '# Upstream version: ' + (upstreamVersion ?? 'unknown'),
        '#',
        '# The patch below is the upstream preset byte for byte, except that the row',
        '# id, preset id, name, description and order are the ops-ptc identity. Local',
        '# edits made to the host file (for example by dsh-purge) are part of the',
        '# source, so they are carried over rather than reverted.',
        '',
    ];
    return header.join('\n') + '\n' + body;
}

/** Compare what the preset records against what the host currently ships. */
export function checkDrift(presetText, liveSha) {
    const recorded = recordedSourceSha(presetText);
    if (liveSha === null || liveSha === undefined)
        return { status: 'missing', recorded };
    if (recorded === null)
        return { status: 'unrecorded', recorded, live: liveSha };
    return recorded === liveSha ? { status: 'match', recorded, live: liveSha } : { status: 'drift', recorded, live: liveSha };
}
/**
 * Compare the derived preset with what the host would generate right now.
 *
 * {@link checkDrift} answers "is the recorded source still the installed source", which cannot
 * see a hand edit to the generated body: the header keeps its hash while the bytes below it
 * change, and a tampered body was reported as a match (measured 2026-12-24). Regenerating is the
 * only comparison that covers both halves of the file, so the check script asks this one.
 * @param presetText - the derived preset on disk.
 * @param hostText - the host preset it should have been derived from.
 * @param upstreamVersion - the version the header records.
 * @returns the drift verdict, adding `local-edit` when only the body disagrees.
 */
export function derivedDrift(presetText, hostText, upstreamVersion) {
    const live = sha256(hostText);
    const verdict = checkDrift(presetText, live);
    if (verdict.status !== 'match')
        return verdict;
    const body = rebrandPreset(hostText);
    if (presetText === composePresetFile(body, live, upstreamVersion))
        return verdict;
    // The body may be identical while the header still records an older upstream version; that is
    // a stale record, not a hand edit, and it needs the opposite instruction.
    const recorded = RECORDED_VERSION.exec(String(presetText))?.[1];
    const passthrough = recorded === 'unknown' ? null : recorded;
    if (passthrough !== undefined && presetText === composePresetFile(body, live, passthrough))
        return { status: 'stale-version', recorded: verdict.recorded, live, recordedVersion: recorded, upstreamVersion };
    return { status: 'local-edit', recorded: verdict.recorded, live };
}

export async function syncPreset({ root = hostRoot(), presetPath, compatibilityPath } = {}) {
    if (root === undefined)
        throw new Error(hostRootInstruction());
    const host = await readHostPreset(root);
    if (host === null)
        throw new Error('the host preset was not found at ' + hostPresetPath(root));
    const version = await readHostVersion(root);
    const body = rebrandPreset(host.text);
    const text = composePresetFile(body, host.sha, version);
    await writeFile(presetPath, text, 'utf8');
    await writeFile(compatibilityPath, JSON.stringify({
        mode: 'derived',
        source: PRESET_SOURCE,
        sourceSha256: host.sha,
        upstreamVersion: version,
        generatedBy: 'scripts/sync-preset-ops-ptc.mjs',
    }, null, 2) + '\n', 'utf8');
    return { sha: host.sha, version, presetPath, compatibilityPath };
}
