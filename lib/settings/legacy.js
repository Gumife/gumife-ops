/**
 * Retired-row guard for saved overrides of the pre-merge component rows.
 *
 * A profile written for the eight-row bundle keeps patch entries whose ids the
 * merged bundle no longer inserts. The Loader composes such an entry as its own
 * row (it carries a `name`), which would mount a second copy of a feature the
 * single row already manages. Each legacy component therefore checks the shipped
 * bundle once and, when the bundle is the merged one-row layout, states this and
 * does nothing.
 */
import { readFileSync } from 'node:fs';
import { IDENTITY } from '../local/profile.js';
let merged;
let mounting = false;
/**
 * Whether a patch body inserts the merged row: an entry whose id and name are
 * both this package's specifier.
 *
 * Both halves are required. The Loader mounts by `name`, so a bare `- id:` line
 * mounts nothing; and the specifier is this fork's own, not the upstream one the
 * retired rows were written against — taking it from the wrong package makes
 * every legacy row look live again.
 * @param patch - the patch text.
 * @param packageName - the specifier to look for; defaults to this package.
 * @returns whether the merged row is declared.
 */
export function mergedRowIn(patch, packageName = IDENTITY.packageName) {
    if (typeof patch !== 'string' || typeof packageName !== 'string' || packageName === '')
        return false;
    const specifier = packageName.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return new RegExp(`- id: ${specifier}\\s*\\n\\s+name: ${specifier}`, 'u').test(patch);
}
/** Whether this package ships the merged single-row bundle. */
export function mergedBundle() {
    if (merged !== undefined)
        return merged;
    try {
        merged = mergedRowIn(readFileSync(new URL('../../cordis.patch.yml', import.meta.url), 'utf8'));
    }
    catch {
        merged = false;
    }
    return merged;
}
/** Mark the window in which the merged row mounts its own features. */
export function beginMergedRow() { mounting = true; }
/** Close that window. */
export function endMergedRow() { mounting = false; }
/**
 * Refuse a retired legacy row, once per activation.
 * @param ctx - the legacy row's context.
 * @param name - the component the saved row names.
 * @returns true when this row must stay inert.
 */
export function retired(ctx, name) {
    // `DSH_OPS_LEGACY_ROWS=1` keeps a retired module usable for verification of the
    // pre-merge behaviour; nothing in a normal profile sets it.
    if (ctx === null || ctx === undefined || mounting || !mergedBundle() || process.env.DSH_OPS_LEGACY_ROWS === '1')
        return false;
    ctx.logger?.warn?.(`dsh-ops: the saved "${name}" row is retired; the single dsh-ops row configures it. Remove that patch entry.`);
    return true;
}
