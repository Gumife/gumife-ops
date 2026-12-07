/** Read an optional service by name without requiring its type package at load time. */
function service(ctx, name) {
    try {
        const getter = ctx.get;
        const value = typeof getter === 'function' ? Reflect.apply(getter, ctx, [name]) : undefined;
        return value === undefined || value === null ? undefined : value;
    }
    catch {
        return undefined;
    }
}
/**
 * The preset id an Agent is currently composed from.
 *
 * Two live sources answer, in this order: the preset registry's own composition of this
 * Agent, then the session projection of the selection. The session header is deliberately
 * not a source (F306): it holds the preset the session was *created* with, while the value
 * that decides which OPS mode applies is the last `agent-preset/selected` event. Answering
 * from the header would let `modeOf` mount a mode the Agent no longer runs — a wrong tool
 * surface is worse than none, and `hasPresetRegistry` already defines the headless case.
 * @param ctx - a context on the same Cordis root as the Agent.
 * @param agent - the live Agent.
 * @returns the preset id, or undefined when no live source can name it.
 */
export function presetOf(ctx, agent) {
    const registry = service(ctx, 'agentPresets');
    if (registry !== undefined) {
        try {
            const id = registry.composedPreset?.(agent.ctx);
            if (typeof id === 'string' && id !== '')
                return id;
        }
        catch { /* a collected generation is not a preset for this Agent */ }
    }
    const projections = service(ctx, 'sessionProjections');
    try {
        const state = projections?.stateOf?.(agent.session, 'agentPreset');
        if (typeof state === 'string' && state !== '')
            return state;
    }
    catch { /* projection unavailable */ }
    return undefined;
}
/**
 * The preset id recorded in the session header, for diagnosis only.
 *
 * This is the value the session was created with. A session whose preset was changed later
 * still carries the original id here, so it must never decide a mode (F306); the caller shows
 * it to explain why nothing live answered.
 * @param agent - the live Agent.
 * @returns the header's preset id, or undefined when the header carries none.
 */
export function declaredPreset(agent) {
    const declared = agent.session?.header?.agentPreset;
    return typeof declared === 'string' && declared !== '' ? declared : undefined;
}
/** Whether the host has explicit preset compositions; headless fallback is consumer policy. */
export function hasPresetRegistry(ctx) { return service(ctx, 'agentPresets') !== undefined; }
