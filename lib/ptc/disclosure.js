/**
 * What a PTC row discloses before the model has loaded anything.
 *
 * Two independent switches shape the first round: the row's disclosure tier and
 * whether the loader exists at all. The pool is what the row may ever publish;
 * the first round is what it publishes without a load_sdk call. On the
 * `on-demand` tier (the default, and the legacy path) that is only the resident
 * set; the explicit `full` tier puts every selectable API in the first round and
 * withdraws the loader, because nothing would be left for it to load.
 */
import { PTC_RESIDENT_TOOLS } from './config.js';
/**
 * Derive the disclosure plan of one PTC row.
 * @param config - the row's allowedTools/alwaysLoaded/disclosurePolicy.
 * @param resident - whether baseline file tools are resident in this scope.
 * @param dynamic - whether the row may load APIs on demand at all.
 * @returns the pool, the first round, and whether a loader is published.
 */
export function disclosurePlan(config, resident, dynamic) {
    const full = config.disclosurePolicy === 'full';
    const residentSet = resident ? [...PTC_RESIDENT_TOOLS, ...config.alwaysLoaded] : [];
    // The full tier answers even when dynamic loading is off: it is the explicit
    // request to have everything visible from the first step.
    const selectable = dynamic === false && !full ? [] : [...config.allowedTools, 'result'];
    const loadable = [...new Set([...config.allowedTools, 'result'])];
    return { full,
        pool: [...new Set([...residentSet, ...selectable])],
        firstRound: [...new Set([...residentSet, ...(full ? selectable : [])])],
        loader: dynamic !== false && !full, loadable };
}
