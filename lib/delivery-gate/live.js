import { deliveryGateOff, resolveDeliveryGateConfig } from './config.js';
import { resolveBashShell } from './gate.js';
/**
 * Section keys a save may move without remounting the row.
 *
 * `enabled` is deliberately absent: arming the gate is a mount, so it keeps the
 * Loader's reload. Every key here is only read while a turn is stopping, which is
 * what makes an in-place replacement safe.
 */
export const HOT_KEYS = ['maxRounds', 'shell', 'timeoutMs', 'minGapMs', 'tailChars', 'scripts'];
/**
 * Live section of the one armed gate.
 *
 * The row is a singleton per profile, so the module holds the one armed gate
 * instead of threading a channel through the component payload. A gate that never
 * armed is not installed, and `adoptLiveGate` then refuses: claiming a hot save
 * for a listener that does not exist would silently drop the new values.
 */
let armed = null;
/** Text of a thrown value, without inventing a message for non-errors. */
function text(error) {
    return error instanceof Error ? error.message : String(error);
}
/**
 * A gate whose values can be replaced in place.
 *
 * `adopt` computes both the section and its shell before assigning, so a rejected
 * section leaves the armed gate exactly as it was. The shell must stay usable:
 * keeping the old one and reporting success would run every later acceptance with
 * a shell the user just replaced.
 *
 * @param rawConfig - the `delivery-gate` section body.
 * @param probe - shell resolver; injectable so tests never depend on the host.
 * @returns the gate.
 */
export function createLiveGate(rawConfig, probe = resolveBashShell) {
    let config = resolveDeliveryGateConfig(rawConfig);
    let shell = probe({ shell: config.shell });
    return {
        /** The values a turn reads now. */
        current() {
            return { config, shell };
        },
        /**
         * Replace the section in place.
         *
         * @param nextRaw - the section body from the row that was just saved.
         * @returns `{ ok: true }`, or `{ ok: false, reason }` with nothing changed.
         */
        adopt(nextRaw) {
            let nextConfig;
            try {
                nextConfig = resolveDeliveryGateConfig(nextRaw);
            }
            catch (error) {
                return { ok: false, reason: text(error) };
            }
            if (deliveryGateOff(nextConfig))
                return { ok: false, reason: 'the section is off, which is a remount' };
            let nextShell;
            try {
                nextShell = probe({ shell: nextConfig.shell });
            }
            catch (error) {
                return { ok: false, reason: 'shell probe failed: ' + text(error) };
            }
            if (!nextShell.usable)
                return { ok: false, reason: 'disabled: ' + nextShell.reason };
            config = nextConfig;
            shell = nextShell;
            return { ok: true };
        },
    };
}
/**
 * Arm the row's live gate.
 *
 * @param rawConfig - the `delivery-gate` section body.
 * @param probe - shell resolver for tests.
 * @returns the installed gate.
 */
export function installLiveGate(rawConfig, probe = resolveBashShell) {
    const gate = createLiveGate(rawConfig, probe);
    armed = gate;
    return gate;
}
/**
 * Forget an installed gate.
 *
 * @param gate - the gate being disposed; another gate is left alone.
 */
export function clearLiveGate(gate) {
    if (armed === gate)
        armed = null;
}
/**
 * Adopt a saved section into the armed gate.
 *
 * @param section - the section body from the saved row.
 * @returns `{ ok: true }`, or why the save has to go through a reload.
 */
export function adoptLiveGate(section) {
    if (armed === null)
        return { ok: false, reason: 'the gate is not armed' };
    return armed.adopt(section);
}
/** The armed gate, or null. Exported for the local suite. */
export function liveGate() {
    return armed;
}
/** Canonical text of a value, so two hosts' key order cannot fake a difference. */
function canonical(value) {
    if (value === undefined || value === null)
        return 'null';
    if (typeof value !== 'object')
        return JSON.stringify(value);
    if (Array.isArray(value))
        return '[' + value.map(canonical).join(',') + ']';
    const keys = Object.keys(value).sort();
    return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}
/** A row view with the hot keys removed from the section. */
function withoutHotKeys(row) {
    if (row === undefined || row === null || typeof row !== 'object' || Array.isArray(row))
        return row ?? null;
    const section = row['delivery-gate'];
    if (section === undefined || section === null || typeof section !== 'object' || Array.isArray(section))
        return row;
    const copy = { ...row, 'delivery-gate': { ...section } };
    for (const key of HOT_KEYS)
        delete copy['delivery-gate'][key];
    return copy;
}
/**
 * Whether a saved row differs from the one that is running only inside the hot
 * keys. Both arguments are row configs in the shape the settings descriptor
 * produces (`{ enabled, ...raw }` per section), so a difference elsewhere keeps
 * the Loader's reload.
 *
 * @param before - the row that is running.
 * @param after - the row that was just saved.
 * @returns true when an in-place adoption can represent the change.
 */
export function hotGateChange(before, after) {
    if (after === undefined || after === null || typeof after !== 'object')
        return false;
    return canonical(withoutHotKeys(before)) === canonical(withoutHotKeys(after));
}
