import { recordPresetSource } from '../presets/preset-source.js';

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
 * Three live sources answer, nearest fact first: the preset registry's own composition of this
 * Agent, then the selection the session-data service recorded, then the session projection. The
 * projection comes last because a failed transition leaves it holding the previously accepted id —
 * stale but never empty. The session header is deliberately
 * not a source (F306): it holds the preset the session was *created* with, while the value
 * that decides which OPS mode applies is the last `agent-preset/selected` event. Answering
 * from the header would let `modeOf` mount a mode the Agent no longer runs — a wrong tool
 * surface is worse than none, and `hasPresetRegistry` already defines the headless case.
 * @param ctx - a context on the same Cordis root as the Agent.
 * @param agent - the live Agent.
 * @returns the preset id, or undefined when no live source can name it.
 */
export function presetOf(ctx, agent) {
    const resolved = resolvePreset(ctx, agent);
    note(ctx, agent?.session, resolved.source);
    return resolved.id;
}
/**
 * The answer together with the source that gave it.
 *
 * The three sources are ordered by how close the fact is to the running Agent, so which one
 * answered is the whole question when a mode looks wrong. Nothing else exposes it: the answer is
 * a bare id, and a fallback is silent by design. Returning the name keeps the ordering in one
 * place and the observation out of it.
 * @param ctx - a context on the same Cordis root as the Agent.
 * @param agent - the live Agent.
 * @returns the preset id (or undefined) and the source that produced it.
 */
function resolvePreset(ctx, agent) {
    const registry = service(ctx, 'agentPresets');
    if (registry !== undefined) {
        try {
            const id = registry.composedPreset?.(agent.ctx);
            if (typeof id === 'string' && id !== '')
                return { id, source: 'agentPresets' };
        }
        catch { /* a collected generation is not a preset for this Agent */ }
    }
    // The service that records the selection itself answers before the projection, which can hold
    // the previously accepted id after a failed transition. No readable session view means no
    // question: a value guessed from the wrong view would be worse than falling through.
    const data = service(ctx, 'sessionData');
    const session = agent?.session;
    if (data !== undefined && typeof session?.readonlyView === 'function') {
        try {
            const entry = data.getState?.(session.readonlyView(), 'agentPreset');
            if (entry && entry.meta?.error !== true && typeof entry.value === 'string' && entry.value !== '')
                return { id: entry.value, source: 'sessionData' };
        }
        catch { /* session data unavailable */ }
    }
    const projections = service(ctx, 'sessionProjections');
    try {
        const state = projections?.stateOf?.(agent.session, 'agentPreset');
        if (typeof state === 'string' && state !== '')
            return { id: state, source: 'sessionProjections' };
    }
    catch { /* projection unavailable */ }
    return { id: undefined, source: 'none' };
}
/** The source already reported for each session, so a hot predicate speaks once. */
const reported = new WeakMap();
/**
 * Say which source answered, once per session.
 *
 * `presetOf` runs inside predicates (`allows:`), so a line per call would bury the answer it is
 * meant to give. One line per session names the source the first time it is seen and stays quiet
 * until a different source answers; `none` is reported too, because no live source is a symptom
 * worth reading, not a value. Debug level: this is diagnosis, not a verdict.
 * @param ctx - a context that may carry a logger.
 * @param session - the Agent's session, which is the deduplication key.
 * @param source - the source name `resolvePreset` returned.
 */
function note(ctx, session, source) {
    if (session === undefined || session === null || typeof session !== 'object')
        return;
    if (reported.get(session) === source)
        return;
    reported.set(session, source);
    // The logger is the natural place, but this host persists none of it, so the answer also goes
    // to the plugin's own state directory where doctor and a plain `cat` can read it.
    try {
        recordPresetSource(process.env, session.id, source);
    }
    catch { /* the record is diagnosis: it never decides the answer */ }
    try {
        ctx?.logger?.debug?.('dsh-ops: preset identity answered by ' + source);
    }
    catch { /* a logger that throws must not break the identity read */ }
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
