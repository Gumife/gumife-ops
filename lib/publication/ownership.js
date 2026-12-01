import { loadScopes } from '../adapter/dsh/host.js';
import { rootOf } from '../adapter/dsh/root.js';
const roots = new WeakMap();
/** Remove one row. A repeat removal must not delete the last survivor (splice(-1, 1) would). */
export function removeRow(rows, row) {
    const index = rows.indexOf(row);
    if (index < 0)
        return false;
    rows.splice(index, 1);
    return true;
}
/** The nearest plugin row owns the SDK; overlapping rows never double-register one layer. */
export async function ownScopes(ctx, family, changed, allows = () => true) {
    const { scopeOf, scopeChainOf } = await loadScopes();
    const key = rootOf(ctx);
    let families = roots.get(key);
    if (!families) {
        families = new Map();
        roots.set(key, families);
    }
    let state = families.get(family);
    if (!state) {
        state = { rows: [], agents: new Set(), publishing: 0, sequence: 0 };
        families.set(family, state);
    }
    const shared = state, row = { scope: scopeOf(ctx), changed, allows };
    shared.rows.push(row);
    const ordinal = ++shared.sequence;
    const notify = () => {
        ++shared.publishing;
        try {
            for (const owner of shared.rows)
                owner.changed();
        }
        finally {
            --shared.publishing;
        }
    };
    const owns = (agent) => {
        for (const scope of [...scopeChainOf(agent), undefined]) {
            const matching = shared.rows.filter(candidate => candidate.scope === scope && candidate.allows(agent));
            // Last mounted row wins only within the same explicit scope; unload restores the previous row.
            if (matching.length)
                return matching.at(-1) === row;
        }
        return false;
    };
    // Call refresh after the caller has installed its ownership handle.
    return { owns, sectionName: (base) => ordinal === 1 ? base : base + ':' + ordinal, refresh: notify, publishing: () => shared.publishing > 0,
        begin: () => { ++shared.publishing; }, end: () => { --shared.publishing; },
        changedBelow: () => {
            for (const owner of shared.rows)
                if (owner !== row && owner.scope && owner.scope !== row.scope
                    && (!row.scope || scopeChainOf(owner.scope).includes(row.scope)))
                    owner.changed();
        }, agents: () => [...shared.agents],
        track: (agent) => { shared.agents.add(agent); },
        forget: (agent) => { shared.agents.delete(agent); },
        dispose: () => {
            removeRow(shared.rows, row);
            notify();
            if (!shared.rows.length)
                families.delete(family);
        }, };
}
