import { keepModes, withoutRetiredModes } from '../local/profile.js';
/**
 * The built-in DSH agent presets OPS can enhance.
 *
 * One mode row exists per preset: enabling it makes OPS publish its surface for
 * sessions composed from that preset and, unless Compatibility mode is on, hide
 * the official tools that surface replaces.
 */
/** The upstream mode list; the local profile decides which entries this fork publishes. */
export const MODE_IDS = Object.freeze(keepModes(['minimal', 'standard', 'ptc', 'ops-ptc', 'cordis']));
/** The agent-preset id each mode enhances; the preset ids are the built-in ids. */
export const MODE_PRESET = Object.freeze(withoutRetiredModes({
    minimal: 'minimal', standard: 'standard', ptc: 'ptc', 'ops-ptc': 'ops-ptc', cordis: 'cordis',
}));
/** The preset a minimal-mode session uses even when the Minimal row is off. */
export const MINIMAL_PRESET = MODE_PRESET.minimal;
