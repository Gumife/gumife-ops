/**
 * The self-use layer of this fork.
 *
 * Everything this fork decides differently from upstream is data here, and the
 * published modules derive from it. Upstream files keep their own structure, so a
 * later upstream merge meets one visible seam per file instead of a scattered
 * deletion it cannot tell apart from a bug fix.
 *
 * @module dsh-ops-local/local/profile
 */

/**
 * Names this fork publishes under. They must stay in step with `package.json`,
 * `dsh-plugin.json`, and the client bundle's module loader id.
 */
export const IDENTITY = Object.freeze({
    /** The bundle row id, and the prefix of every typert symbol this fork publishes. */
    packageName: 'dsh-ops-local',
    /** The declared name of the bundle row. */
    pluginName: 'dsh-ops-local',
});

/**
 * The built-in presets this fork retires.
 *
 * `ops-ptc` is upstream's batching-guidance preset. Its files stay in the tree so
 * merges keep their shape, but no mode table lists it and no registry receives it.
 */
export const RETIRED_MODES = Object.freeze(['ops-ptc']);

/** The components that exist only for a retired mode. */
export const RETIRED_COMPONENTS = Object.freeze(['mode-ops-ptc']);

/**
 * Whether this fork registers a retired preset with the host registry at start-up.
 * The preset module is only loaded when this is true.
 */
export const REGISTER_RETIRED_PRESETS = false;

/** Behaviour this fork chooses on purpose where upstream ships no switch. */
export const POLICIES = Object.freeze({
    /**
     * The fallback of one mode's `batchingGuidance` switch. Upstream defaults it on
     * for the ops-ptc preset alone; this fork keeps it on for every mode but
     * `minimal`, whose terse prompt is the point.
     * @param mode - the mode being resolved.
     * @returns the fallback for that mode's switch.
     */
    batchingGuidance: mode => mode !== 'minimal',
});

/**
 * Drop every retired mode id from an ordered list.
 * @param ids - the upstream list, in publication order.
 * @returns the same list without retired modes.
 */
export function keepModes(ids) {
    return ids.filter(id => !RETIRED_MODES.includes(id));
}

/**
 * Drop every retired component from an ordered list.
 * @param ids - the upstream list, in mount order.
 * @returns the same list without retired components.
 */
export function keepComponents(ids) {
    return ids.filter(id => !RETIRED_COMPONENTS.includes(id));
}

/**
 * Drop every retired mode key from a table keyed by mode id.
 * @param record - the upstream table.
 * @returns a copy without retired keys, in the original order.
 */
export function withoutRetiredModes(record) {
    return Object.fromEntries(Object.entries(record).filter(([id]) => !RETIRED_MODES.includes(id)));
}