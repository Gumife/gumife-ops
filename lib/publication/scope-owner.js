import { definition } from '../projections/ptc/contract.js';
import { publicToolName } from '../policy.js';
import { acquire } from './registrar.js';
import { loadScopes } from '../adapter/dsh/host.js';
// PTC metadata is cached from the static API contract, not runtime closures.
// Legacy acquisition is retained for isolated contract tests; production uses the shared source.
const contracts = new Map();
export function acquirePtcFile(agent, api) {
    if (!agent.ctx)
        throw new Error('Publication requires an agent scope');
    let canonical = contracts.get(api);
    if (!canonical) {
        const { name: _name, execute: _execute, ...metadata } = definition(api, async () => undefined);
        canonical = metadata;
        contracts.set(api, canonical);
    }
    return acquire(agent.ctx, agent, publicToolName(api), canonical);
}
/** File parameters and execution/files.invoke are identical for Native and PTC.
 * monitoredInvoke routes FILE_TOOLS before jobs. One runtime preserves authoritative
 * cwd, credentials, CAS, permissions, timeouts and result-session lifecycle. Result
 * uses the shared jobs bridge with its explicit PTC put admission fence.
 */
import { NativeFileTools } from '../projections/native/runtime.js';
import { WORKER_TIMEOUT_MS } from '../execution/protocol.js';
export const SHARED_FILE_APIS = ['inspect_local_file', 'replace', 'write_file', 'edit_file', 'copy', 'move', 'remove', 'stat', 'grep', 'glob', 'read_files', 'diff', 'read_table', 'read_docx', 'read_pdf', 'result'];
export function isSharedFileApi(api) {
    return SHARED_FILE_APIS.includes(api);
}
const runtimes = new WeakMap();
/**
 * Acquire one shared Native/PTC file publication lease.
 * @param agent - the agent scope the lease belongs to.
 * @param api - the shared file API to publish.
 * @param config - the worker/runtime configuration of the shared source.
 * @returns the publication lease.
 */
export async function acquireSharedFile(agent, api, config) {
    if (!agent.ctx)
        throw new Error('Shared file source requires an agent scope');
    const { scopeChainOf } = await loadScopes();
    agent.ctx.fiber.assertActive();
    const owner = scopeChainOf(agent).find(scope => runtimes.has(scope));
    const runtimeOwner = owner ?? agent;
    // Startup policy is not execution identity once a worker has been selected.
    const normalized = { workerPath: config.workerPath, required: config.required ?? true,
        denyCredentialReads: config.denyCredentialReads ?? true,
        toolCallTimeoutMs: config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS };
    const { required: _required, ...executionConfig } = normalized;
    const identity = JSON.stringify(executionConfig);
    const stop = (owned) => {
        if (owned.closed)
            return;
        owned.closed = true;
        if (runtimes.get(runtimeOwner) === owned)
            runtimes.delete(runtimeOwner);
        owned.runtime.cancel('Shared file source disposed');
        // dispose() is synchronous; explicitly handle asynchronous teardown rejection.
        void owned.runtime.stop().catch(error => agent.ctx.logger.warn(`dsh-ops: shared file stop failed: ${String(error)}`));
    };
    const create = () => {
        const runtime = new NativeFileTools({ ctx: agent.ctx, config: normalized });
        const source = { runtime, refs: 0, closed: false, identity, definitions: new Map(),
            holders: new Map(), ready: runtime.start([]) };
        runtimes.set(runtimeOwner, source);
        agent.ctx.effect(() => () => stop(source));
        return source;
    };
    // The row that created the source can unload while a descendant is still waiting on it.
    // Its runtime is already stopped by then, so one retry builds a replacement instead of
    // failing the descendant's whole publication with a disposed-source error.
    for (let attempt = 0; ; ++attempt) {
        const source = runtimes.get(runtimeOwner);
        if (source && source.identity !== identity)
            throw new Error('Conflicting shared file runtime configuration');
        const owned = source ?? create();
        ++owned.refs;
        let held = false;
        const release = () => {
            if (held) {
                held = false;
                const left = (owned.holders.get(agent) ?? 1) - 1;
                if (left > 0)
                    owned.holders.set(agent, left);
                else
                    owned.holders.delete(agent);
            }
            if (--owned.refs === 0)
                stop(owned);
        };
        let lease;
        let shared;
        try {
            await owned.ready;
            if (owned.closed) {
                if (attempt === 0) {
                    release();
                    continue;
                }
                throw new Error('Shared file source is disposed');
            }
            let cached = owned.definitions.get(api);
            if (!cached) {
                // runtime.definition retains Native render, metadata and dedup hooks and wraps raw call once.
                const { name: _name, execute, ...canonical } = owned.runtime.definition(api);
                cached = { canonical, dispatch: execute };
                owned.definitions.set(api, cached);
            }
            shared = cached;
            lease = await acquire(agent.ctx, agent, publicToolName(api), shared.canonical);
            owned.holders.set(agent, (owned.holders.get(agent) ?? 0) + 1);
            held = true;
        }
        catch (error) {
            release();
            throw error;
        }
        let disposed = false;
        return {
            grant: grant => lease.grant({ ...grant, dispatch: shared.dispatch }),
            ready: () => lease.ready(),
            dispose() {
                if (disposed)
                    return;
                disposed = true;
                try {
                    lease.dispose();
                }
                finally {
                    release();
                }
            },
        };
    }
}
/** Whether one agent is the only holder of a shared source (counts per agent are irrelevant). */
export function soleHolder(holders, agent) {
    return holders.size === 1 && holders.has(agent);
}
/**
 * Interrupt in-flight shared file work for one agent, when no other agent holds the source.
 * The shared source belongs to a scope owner, so cancelling it while a sibling holds it would
 * cut a call that agent is still waiting on; a shared holder simply finishes its own work.
 * @param agent - the agent whose native presentation is being withdrawn.
 * @param reason - the cancellation reason recorded by the runtime.
 * @returns whether a shared runtime was actually cancelled.
 */
export async function cancelOwnedSharedFile(agent, reason) {
    const { scopeChainOf } = await loadScopes();
    const owner = scopeChainOf(agent).find(scope => runtimes.has(scope));
    const source = runtimes.get(owner ?? agent);
    if (!source || source.closed)
        return false;
    if (!soleHolder(source.holders, agent))
        return false;
    source.runtime.cancel(reason);
    return true;
}
