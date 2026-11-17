/** Reviewed replacement policy independent of consumer identity. */
import { OFFICIAL_REPLACEMENTS } from '../official-tool-catalog.js';
import { SHELL_OFFICIAL_NAMES } from '../capabilities/profiles.js';
import { PTC_RESIDENT_TOOLS } from '../capabilities/registry.js';
import { RAW_OFFICIAL_REPLACEMENTS } from '../capabilities/replacements.js';
import { BASH_TOOL } from '../policy.js';
export function replacementTargets(files, hidePwsh, platform = process.platform) {
    const targets = new Map();
    if (files)
        for (const [name, replacement] of Object.entries(OFFICIAL_REPLACEMENTS))
            targets.set(name, replacement);
    // PowerShell hiding is an explicit visibility choice, never a Bash publication default.
    if (hidePwsh && platform === 'win32')
        for (const name of SHELL_OFFICIAL_NAMES)
            targets.set(name, BASH_TOOL);
    return targets;
}
/**
 * Official file tools whose OPS counterpart one PTC publication really serves.
 *
 * The PTC preset publishes its file APIs through the PTC registration path and its
 * plan carries `nativeFiles: false`, so {@link replacementTargets} never yields those
 * entries. They are contributed from here instead. Hiding an official tool is only
 * justified when the counterpart the model is told to use can actually be served: a
 * resident PTC API, or a discoverable one a loader can select.
 *
 * @param allowedTools - the raw loadable API names the publication may select.
 * @param options - `resident` is the resident-tools switch, `dynamic` the loader switch.
 * @returns official name to OPS counterpart, in the reviewed catalogue's order.
 */
export function ptcFileTargets(allowedTools, options = {}) {
    const targets = new Map();
    const resident = options.resident !== false, dynamic = options.dynamic !== false;
    for (const [name, raw] of Object.entries(RAW_OFFICIAL_REPLACEMENTS))
        if ((resident && PTC_RESIDENT_TOOLS.includes(raw)) || (dynamic && allowedTools.includes(raw)))
            targets.set(name, OFFICIAL_REPLACEMENTS[name]);
    return targets;
}
