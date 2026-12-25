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
/**
 * The switches this fork keeps readable but does not put on the page.
 *
 * `global.forceDefaultOpsPtc` only ever drove the retired preset; the other two are
 * upstream switches this fork does not surface. Deleting the keys would reject a
 * config an operator already saved, so they stay parsed and defaulted -- only the
 * page drops them, and their defaults stay in the client table for the same reason.
 */
export const UNEXPOSED_SWITCHES = Object.freeze([
    Object.freeze(['global', 'forceDefaultOpsPtc']),
    Object.freeze(['tui', 'enabled']),
    Object.freeze(['other', 'pwsh7Link']),
]);

/**
 * The Bash executor rungs this page offers an operator.
 *
 * What the runtime runs is not this list. On win32 `lib/shells/resolve.js` resolves the
 * bundled pinned Niubash payload first, fails closed when that payload is missing instead
 * of falling back to MSYS, and only a saved absolute `bashPath` outranks it. This list is
 * what the page lets an operator pick explicitly -- today `git` alone, for an explicit
 * MSYS executable. The gap between the two is a page decision, not a statement about the
 * runtime. Which rungs are offered is policy, so it lives here.
 */
export const EXECUTOR_OFFERED = Object.freeze(['git']);

/** The rung a row with no saved `bashPath` reads as. */
export const EXECUTOR_FALLBACK = 'git';

/**
 * Whether one switch path is on the page.
 * @param path - a `[section, key]` path.
 * @returns true when the page shows that switch.
 */
function isExposed(path) {
    return !UNEXPOSED_SWITCHES.some(pair => pair[0] === path[0] && pair[1] === path[1]);
}

/**
 * Drop every unexposed switch from a page field list.
 * @param fields - the upstream field list.
 * @returns the same list without unexposed switches.
 */
export function keepExposed(fields) {
    return fields.filter(field => isExposed(field.path));
}

/**
 * Drop every retired group, and unexposed switches inside the rest.
 * @param groups - the upstream group list.
 * @returns the same list in page order, without retired or unexposed cards.
 */
export function keepGroups(groups) {
    return groups
        .filter(group => !RETIRED_MODES.includes(group.id))
        .map(group => ({ ...group, fields: keepExposed(group.fields) }));
}

/**
 * Drop every default whose section is a retired mode.
 *
 * Unexposed switches keep their defaults on purpose: their keys are still read.
 * @param defaults - the upstream `section.key` table.
 * @returns a copy without retired-mode keys, in the original order.
 */
export function keepDefaults(defaults) {
    return Object.fromEntries(Object.entries(defaults).filter(([key]) => !RETIRED_MODES.includes(key.split('.')[0])));
}