import { withoutRetiredModes } from '../local/profile.js';
import { publicToolName } from '../policy.js';
import { NATIVE_RESIDENT_RAW } from '../capabilities/profiles.js';
export { NATIVE_RESIDENT_RAW, SHELL_OFFICIAL_NAMES } from '../capabilities/profiles.js';
const NATIVE_REPLACEMENTS = Object.freeze(['read', 'glob', 'grep']);
/** The upstream table, keyed by every built-in preset. */
const UPSTREAM_MODE_PLANS = Object.freeze({
    // Minimal keeps its terse prompts: OPS Bash is published independently, and
    // advanced tools arrive through the discovery entry when that row is on.
    minimal: Object.freeze({ nativeFiles: false, replacements: [], shell: true, ptc: false, discovery: 'all', section: null }),
    standard: Object.freeze({ nativeFiles: true, replacements: NATIVE_REPLACEMENTS, shell: true, ptc: false, discovery: 'advanced', section: 'standard' }),
    ptc: Object.freeze({ nativeFiles: false, replacements: [], shell: true, ptc: true, discovery: 'none', section: 'ptc' }),
    // OPS PTC publishes only the JSON directory first; selections mount next step.
    // It keeps batching guidance and publishes no native routing text.
    'ops-ptc': Object.freeze({ nativeFiles: false, replacements: [], shell: false, ptc: true, discovery: 'none', typedDiscovery: true, section: 'ops-ptc' }),
    cordis: Object.freeze({ nativeFiles: true, replacements: NATIVE_REPLACEMENTS, shell: true, ptc: false, discovery: 'advanced', section: 'cordis' }),
});
/** Everything one mode publishes; consumers read this instead of branching on ids. */
export const MODE_PLANS = Object.freeze(withoutRetiredModes(UPSTREAM_MODE_PLANS));
/**
 * The resident native capability names of one mode.
 * @param mode - the mode to read.
 * @returns public OPS names, or an empty list when the mode publishes no native file tools.
 */
export function residentTools(mode) {
    return MODE_PLANS[mode].nativeFiles ? NATIVE_RESIDENT_RAW.map(raw => publicToolName(raw)) : [];
}
