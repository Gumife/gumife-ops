import { loadScopes } from '../adapter/dsh/host.js';
import { rootOf } from '../adapter/dsh/root.js';
import { presetOf } from './identity.js';
const states = new WeakMap();
export function integrationFor(ctx, agent) {
    const state = states.get(rootOf(ctx));
    if (!state)
        return undefined;
    const preset = presetOf(ctx, agent);
    for (const scope of [...state.chain(agent), undefined]) {
        const binding = state.bindings.filter(row => row.active && row.scope === scope && row.config.preset === preset).at(-1);
        if (binding)
            return binding.config;
    }
    return undefined;
}
function onIntegrationsChange(ctx, listener) {
    const state = states.get(rootOf(ctx));
    if (!state)
        return () => { };
    state.listeners.add(listener);
    return () => { state.listeners.delete(listener); };
}
/** An applied change must not be reported as a failed operation when an observer throws. */
function reportObserverFailure(ctx, error) {
    try {
        ctx.logger?.warn?.('dsh-ops: an integration observer failed; the change is recorded and the next use reconciles: '
            + (error instanceof Error ? error.message : String(error)));
    }
    catch { /* the change is already visible through the version counter */ }
}
export async function joinIntegration(ctx, config, resolvedScopes = undefined) {
    // The scope resolver needs a live host; the parameter is the seam a test drives instead.
    const { scopeOf, scopeChainOf } = resolvedScopes ?? await loadScopes();
    const key = rootOf(ctx);
    let state = states.get(key);
    if (!state) {
        state = { bindings: [], listeners: new Set(), version: 0, chain: scopeChainOf };
        states.set(key, state);
    }
    const owner = state, row = { config, scope: scopeOf(ctx), active: true };
    if (owner.bindings.some(other => other.active && other.scope === row.scope && other.config.preset === config.preset)) {
        throw new Error(`OPS integration already owns preset ${config.preset} in this scope; dispose the previous instance before reconfiguration`);
    }
    owner.bindings.push(row);
    /**
     * The version moves before any observer runs: a listener that throws cannot leave the change
     * invisible, because a consumer that missed the notification compares this counter on its next
     * use instead of waiting for another one.
     */
    const notify = () => {
        owner.version += 1;
        /**
         * One observer's failure is its own: the loop keeps going, so an observer registered after a
         * broken one still learns about the change and the mode emit still reaches the host.
         */
        for (const listener of [...owner.listeners]) {
            try {
                listener();
            }
            catch (error) {
                reportObserverFailure(ctx, error);
            }
        }
        ctx.emit('dsh-ops/modes');
    };
    const settle = () => {
        try {
            notify();
        }
        catch (error) {
            reportObserverFailure(ctx, error);
        }
    };
    settle();
    return { allows: (agent) => row.active && integrationFor(ctx, agent) === config,
        watch: (listener) => onIntegrationsChange(ctx, listener),
        version: () => owner.version,
        dispose: () => { if (!row.active)
            return; row.active = false; owner.bindings.splice(owner.bindings.indexOf(row), 1); settle(); } };
}
