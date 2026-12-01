import { IDENTITY, keepComponents } from '../local/profile.js';
/** Package defaults only. Saved Loader overrides take precedence over this layer. */
export const COMPONENTS = keepComponents(['mode-minimal', 'mode-standard', 'mode-ptc', 'mode-ops-ptc', 'mode-cordis', 'discovery', 'download-guard', 'delivery-gate', 'panel', 'tui']);
export function componentEnabled(component, _platform) {
    // Enhanced presets and progressive discovery start enabled. The download
    // guard is opt-in: it only acts once an operator names a downloader, so
    // enabling it by default would add a listener to installs that gain nothing.
    // Data capture and the TUI integration are opt-in for their own reasons.
    return !['download-guard', 'delivery-gate', 'panel', 'tui'].includes(component);
}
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
