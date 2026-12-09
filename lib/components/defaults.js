import { IDENTITY, keepComponents } from '../local/profile.js';
/** Package defaults only. Saved Loader overrides take precedence over this layer. */
export const COMPONENTS = keepComponents(['mode-minimal', 'mode-standard', 'mode-ptc', 'mode-ops-ptc', 'mode-cordis', 'discovery', 'download-guard', 'delivery-gate', 'panel', 'tui']);
/**
 * The package specifier a host resolves to load one component.
 *
 * Built from IDENTITY rather than a literal: this fork publishes under its own
 * row id, and a specifier naming upstream's package resolves to nothing on a
 * machine that only links the local row.
 *
 * @param component - the component id.
 * @returns the row id and the component id joined by a slash.
 */
export function componentEntry(component) { return `${IDENTITY.packageName}/${component}`; }
