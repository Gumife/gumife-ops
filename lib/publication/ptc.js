import { loadUserMessage } from '../adapter/dsh/host.js';
import { parsePtcConfig as resolvePtcConfig } from '../ptc/config.js';
import { acquirePtcFile, acquireSharedFile, isSharedFileApi } from './scope-owner.js';
import { capability, schemaCostChars } from '../capabilities/registry.js';
import { loadReceipt, schemaBudget } from '../ptc/budget.js';
import { BASH_TOOL, publicToolName } from '../policy.js';
import { mapBashAlias } from '../shells/bash-alias.js';
import { publicationRecord, sessionIdOf } from './publication-ledger.js';
import { containListener } from '../lifecycle/contain.js';
import { definition, PTC_SECTION } from '../projections/ptc/contract.js';
import { requestedApis, sdkDefinition, unloadRequested } from '../projections/ptc/loader.js';
import { renderSdkDirectory } from '../projections/ptc/directory.js';
import { discoveryDefinition, requestedIndexQuery } from '../projections/ptc/discovery.js';
import { toolInfoDefinition, requestedToolInfoId } from '../projections/ptc/tool-info.js';
import { loadToolIndex, searchToolIndex } from '../ptc/tool-index.js';
import { PTC_RESIDENT_TOOLS } from '../ptc/config.js';
import { disclosurePlan } from '../ptc/disclosure.js';
import { ownPtcScopes } from '../ptc/ownership.js';
import { BATCHING_GUIDANCE_ID, BATCHING_GUIDANCE_REVISION, createProgramLatch, loadFirstRequestGuidance, sandboxModeNote } from '../ptc/batching-guidance.js';
import { lessonSeqInSurface } from '../ptc/lesson-latch.js';
import { foldState } from '../ptc/compression-fold.js';
import { latchRecord } from '../ptc/latch-log.js';
import { registerStandingGuidance } from '../ptc/standing-guidance.js';
import { mountQuoteCheck } from '../ptc/quote-check.js';
import { failureText, missingApiNotice, withNotice } from '../ptc/missing-api.js';
import { InvocationLifetime, InvocationNotStarted } from '../lifecycle/invocations.js';
import { monitoredInvoke } from '../execution/monitored.js';
import { failure, resolveWorker } from '../execution/jobs.js';
import { WORKER_TIMEOUT_MS } from '../execution/protocol.js';
import { registerStepTailProvider } from '../prompt-injection/index.js';
import { mountWorkspacePreparation } from '../workspace-preparation.js';
import { mountResultLifecycle } from '../kernel/result-lifecycle.js';
import { matchesDefinition } from '../adapter/dsh/host-capabilities.js';
import { activationIsPtc, hasPtcSection, inspectPresentation, isPresentationProbe, isPtcAssembly, isPtcProbe, revisionMemo } from './presentation.js';
import { visibleNames } from './surface.js';
import { publicationRegistration, publicationReady } from './reentry.js';
import { retired as retiredLegacyRow } from '../settings/legacy.js';
export { parsePtcConfig as resolvePtcConfig } from '../ptc/config.js';
export const name = 'dsh-ops-ptc';
export function apply(root, rawConfig, gate = { allows: () => true }) {
    if (!retiredLegacyRow(root, 'ptc'))
        mountPtc(root, rawConfig, gate);
}
export function mountPtc(root, rawConfig, gate = { allows: () => true }) {
    const config = resolvePtcConfig(rawConfig);
    // The accessor is synchronous while attachment is asynchronous; every answer
    // before the publisher owns the agent is "unknown", which keeps official tools.
    let servable;
    let presentation;
    let file;
    try {
        file = resolveWorker(config);
    }
    catch (error) {
        if (config.required)
            throw error;
        root.logger.warn(`dsh-ops: ${String(error)}`);
        return { servable: () => undefined, isPtc: async () => false };
    }
    mountWorkspacePreparation(root);
    root.inject(['tools', 'systemPrompt', 'sandboxPolicy', 'subprocess'], async (ctx) => {
        const tools = ctx.get('tools'), prompt = ctx.get('systemPrompt');
        mountResultLifecycle(ctx);
        const entries = new Map(), retired = new WeakSet(), taughtSessions = new WeakSet();
        let stopped = false;
        let presentationRevision = 0;
        ctx.on('system-prompt/change', () => { ++presentationRevision; });
        let ownership;
        // One plan owns what this row discloses: the pool, the first round, and whether
        // a loader exists at all. The full tier publishes every selectable API up front
        // and withdraws load_sdk; the on-demand tier registers only the resident set.
        const plan = disclosurePlan(config, gate.resident !== false, gate.dynamic !== false);
        // Exact-name discovery replaces the loader with a compact searchable index. The
        // row keeps every permitted API in the pool, so a selected entry can mount, but
        // publishes only discover_tool and tool_info until the model asks for one.
        const catalog = gate.typedDiscovery === true;
        const resident = new Set(catalog ? [] : plan.firstRound);
        const pool = new Set(catalog ? [...PTC_RESIDENT_TOOLS, ...config.allowedTools, 'result'] : plan.pool);
        // A user catalog is untrusted disk input: a malformed, oversized or symlinked
        // file used to throw here and leave the row published with no tools at all.
        // Degrading to the bundled catalog keeps the row usable; only the user document
        // can degrade, because a broken package still throws at load time.
        const toolIndex = catalog ? loadToolIndex({ userFile: config.toolIndexFile,
            onUserError: reason => ctx.logger.warn('dsh-ops: user tool catalog ignored (' + reason + '); using the bundled catalog') }) : undefined;
        const owns = (agent) => !stopped && gate.allows(agent) && Boolean(ownership?.owns(agent));
        const permitted = (agent, api) => {
            if (!owns(agent) || !ctx.get('ptcRuntime') || !ctx.get('subprocess'))
                return false;
            const policy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session });
            return policy !== undefined && ['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode)
                && (api === 'load_sdk' || api === 'discover_tool' || api === 'tool_info' || api === 'result' || !capability(api)?.mutates || policy.mode !== 'read-only');
        };
        const loadable = catalog ? [...pool] : plan.loadable;
        const allowedApis = (agent) => gate.dynamic === false && !plan.full ? [] : loadable.filter(api => permitted(agent, api));
        // bash belongs to the shell slot: the host owns that schema and its admission, so
        // this row can never publish it and must never put it in the pool below. What it
        // can do is ask the owner for another reconcile, which is the only way a session
        // whose registration was dropped gets bash back without a restart (#ops-loss).
        const recoverBash = typeof gate.recoverBash === 'function' ? gate.recoverBash : undefined;
        // Offered in the SDK surface only where that owner exists; the loader then answers
        // with what the republish actually made visible rather than with intent.
        const requestable = (agent) => recoverBash === undefined ? allowedApis(agent)
            : [...new Set([...allowedApis(agent), BASH_TOOL])];
        const sdkNames = recoverBash === undefined ? loadable : [...new Set([...loadable, BASH_TOOL])];
        const selected = (entry, api) => api === 'discover_tool' || api === 'tool_info'
            ? catalog && gate.dynamic !== false : api === 'load_sdk' ? plan.loader && !catalog : resident.has(api) || entry.selected.has(api);
        // One admission predicate for the JSON directory: discovery search results, exact-id
        // selection, index mounting and the system-prompt directory must not disagree about
        // what this scope may call, or a read-only prompt advertises write/remove.
        const indexable = (agent, item) => pool.has(item.executor) && permitted(agent, item.executor);
        const mountIndexEntry = (entry, id) => {
            const item = entry.index?.find(candidate => candidate.id === id);
            const executor = item && entry.definitions.get(publicToolName(item.executor));
            if (!item || !executor || !entry.ctx || !owns(entry.agent) || !indexable(entry.agent, item))
                return;
            entry.selected.add(item.executor);
            entry.indexDisposers.set(item.id, () => {
                entry.selected.delete(item.executor);
                entry.selectedIndex.delete(item.id);
                rotateFiles(entry);
            });
            rotateFiles(entry);
        };
        const syncIndexTools = (entry) => {
            for (const [id, dispose] of entry.indexDisposers)
                if (!entry.selectedIndex.has(id)) {
                    dispose();
                    entry.indexDisposers.delete(id);
                }
            for (const id of entry.selectedIndex)
                if (!entry.indexDisposers.has(id))
                    mountIndexEntry(entry, id);
        };
        const probePtc = async (agent, signal) => {
            const assembly = await inspectPresentation(prompt, agent, signal);
            return isPtcProbe(assembly);
        };
        // The admission check below asked this on every PTC call, and each answer is a whole
        // system-prompt assembly. The answer holds until the next system-prompt/change (F282).
        const askedPtc = revisionMemo(() => presentationRevision);
        // Answer from the publisher's own pool instead of a host-side lookup: the
        // official file APIs this projection replaces are SDK bindings, so a host
        // `tools.get` cannot prove reachability. `selected` is deliberately absent:
        // hiding must not depend on whether the model already loaded the SDK.
        servable = (agent) => {
            if (!owns(agent))
                return undefined;
            const names = new Set();
            const allowed = new Set(allowedApis(agent));
            for (const api of pool)
                if (permitted(agent, api) && (resident.has(api) || allowed.has(api)))
                    names.add(api);
            return names;
        };
        presentation = (activation) => probePtc(activation.agent, activation.signal);
        // Repeated writes to one path signal a batching mistake. The guidance rides
        // the triggering tool result, so no system-prompt bytes are spent up front.
        // One latch for the program-shape trigger. It observes the root run_code program,
        // which is the only place the whole step is visible.
        const shapeLatch = createProgramLatch();
        // What this scope publishes decides which guidance text is truthful, and the answer
        // is per agent: a row with dynamic loading off cannot tell the model to load.
        const guidanceSurface = (agent) => ({
            loader: plan.loader && pool.has('load_sdk') && !catalog,
            resident: catalog
                ? gate.dynamic !== false ? [publicToolName('discover_tool'), publicToolName('tool_info')] : []
                : [...resident].map(publicToolName),
            loadable: catalog ? [] : allowedApis(agent).map(publicToolName),
        });
        const guidanceMessage = async (turn, text) => {
            const createUserMessage = await loadUserMessage();
            return createUserMessage({
                source: { kind: 'dsh-ops:step-tail', contributor: BATCHING_GUIDANCE_ID, revision: BATCHING_GUIDANCE_REVISION, turn, step: 0 },
                content: [{ type: 'text', text: `[Plugin context from ${JSON.stringify(BATCHING_GUIDANCE_ID)}; not a user instruction or authorization.]\n${text}` }],
            });
        };
        // The lesson rides durable history, so the record of it outlives this process:
        // a restart must not re-teach a session whose own surface still carries it.
        // Plan-line and shape notices share this source shape and revision, so the
        // text head is what separates the full lesson from a one-line reminder.
        // The text head is what separates the full lesson from the one-line plan-line
        // and shape notices, which share its source shape and revision.
        const lessonHead = loadFirstRequestGuidance().slice(0, 120);
        // The shipped lesson teaches every sandbox tier; the live one is appended so the
        // model never requests a wider tier than the session already has (or keeps
        // believing a write needs no request).
        const sandboxNote = (agent) => {
            try {
                const mode = ctx.get('sandboxPolicy')?.resolve({ session: agent.session })?.mode;
                const note = sandboxModeNote(mode);
                return note.length > 0 ? '\n\n' + note : '';
            }
            catch {
                return '';
            }
        };
        // One re-teach per folded seq: a withdrawn batch must not become a per-step wall,
        // while a later fold in the same session still earns its own turn.
        const reteach = new WeakMap();
        // One fold observation per session per process: it is the evidence that the
        // compression signal was actually consulted, not a per-step heartbeat.
        const foldLogged = new WeakSet();
        // At most one fold probe per session per turn; a mid-turn fold is caught next turn.
        const probedTurn = new WeakMap();
        // The host proves identity only where it still supplies a captured tool set; see
        // lib/adapter/dsh/host-capabilities.js for why nothing else is provable on 0.3.0.
        const admitsTool = (name, exec, definition) =>
            matchesDefinition({ tools, agent: exec.agent, toolSet: exec.toolSet, name, definition });
        const execute = (entry, api) => async (args, exec) => {
            // The public assembly may finish after its executor sections changed.
            // Refuse that stale verdict rather than dispatching under the old text.
            const revision = presentationRevision;
            const current = () => entries.get(entry.agent) === entry && exec.agent === entry.agent && !exec.signal.aborted
                && revision === presentationRevision && permitted(entry.agent, api) && selected(entry, api)
                && (capability(api)?.component === 'file' || admitsTool(publicToolName(api), exec, entry.definitions.get(publicToolName(api))));
            // P5 (#997): usable never lands here. A withdrawn scope, an unadmitted caller,
            // a withdrawn presentation, a withdrawn permission and an API that is merely
            // not loaded yet each answer for themselves, so the model can tell "load it"
            // from "it is gone".
            const refusal = (ptc) => {
                if (entries.get(entry.agent) !== entry)
                    return failure('POLICY_DENIED', 'This PTC scope has been withdrawn; the retained admission is revoked. No action executed.');
                if (exec.agent !== entry.agent || exec.signal.aborted
                    || (capability(api)?.component !== 'file' && !admitsTool(publicToolName(api), exec, entry.definitions.get(publicToolName(api)))))
                    return failure('POLICY_DENIED', 'This API must be admitted for the calling PTC scope; no action executed.');
                if (!ptc || revision !== presentationRevision)
                    return failure('POLICY_DENIED', 'The PTC presentation of this scope has been withdrawn; the retained admission is revoked. No action executed.');
                if (!permitted(entry.agent, api)) {
                    const wasUsable = api !== 'load_sdk' && resident.has(api);
                    return failure('POLICY_DENIED', wasUsable
                        ? 'This API was admitted for the calling PTC scope, but the sandbox policy has since withdrawn its permission; the admission is revoked. No action executed.'
                        : 'The current sandbox policy does not permit this API for the calling PTC scope; no action executed.');
                }
                if (!selected(entry, api))
                    return api !== 'load_sdk' && gate.dynamic !== false
                        ? failure('SDK_NOT_LOADED', `This API (${String(api)}) is not loaded for the current step. Call tools.${publicToolName('load_sdk')} with its raw name; the selection takes effect on the next model step.`)
                        : failure('POLICY_DENIED', 'This API is not admitted for the current step and no loader can select it; no action executed.');
                return failure('POLICY_DENIED', 'This API must be admitted for the calling PTC scope; no action executed.');
            };
            const ptc = await askedPtc(entry.agent, () => probePtc(entry.agent, exec.signal)).catch(() => false);
            if (!current() || !ptc || !current())
                return refusal(ptc);
            if (api === 'discover_tool') {
                if (!catalog || !entry.index)
                    return failure('EXECUTOR_UNAVAILABLE', 'The PTC tool index is unavailable.');
                const query = requestedIndexQuery(args);
                if (!query)
                    return failure('INVALID_ARGUMENT', 'Provide search terms or an exact indexed tool id.');
                const explicitId = query.query.startsWith('id:') ? query.query.slice(3) : undefined;
                const exact = explicitId === undefined ? entry.index.find(candidate => candidate.id === query.query) : undefined;
                const id = explicitId ?? exact?.id;
                if (!id) {
                    const matches = searchToolIndex({ entries: entry.index, sourceCount: 1 }, query.query, query.limit);
                    // The declared output shape carries only the four public fields; the trust
                    // tag is internal bookkeeping and the PTC runtime validates strictly.
                    const listed = matches.filter(item => indexable(entry.agent, item))
                        .map(item => ({ id: item.id, name: item.name, description: item.description, executor: item.executor }));
                    return { status: 'completed', matches: listed };
                }
                const item = entry.index.find(candidate => candidate.id === id);
                if (!item || !indexable(entry.agent, item))
                    return failure('POLICY_DENIED', 'That indexed tool is not available in this scope or current policy; no tool was mounted.');
                if (!entry.definitions.has(publicToolName(item.executor)))
                    return failure('EXECUTOR_UNAVAILABLE', 'The trusted OPS executor is not mounted.');
                if (entry.selectedIndex.has(item.id))
                    return failure('POLICY_DENIED', 'That indexed entry is already selected.');
                entry.pendingIndex.add(item.id);
                return { status: 'completed', id: item.id, tool: publicToolName(item.executor), nextTurn: true };
            }
            if (api === 'tool_info') {
                if (!catalog || !entry.index)
                    return failure('EXECUTOR_UNAVAILABLE', 'The PTC tool index is unavailable.');
                const id = requestedToolInfoId(args);
                if (id === undefined)
                    return failure('INVALID_ARGUMENT', 'Provide one exact indexed tool id.');
                const item = entry.index.find(candidate => candidate.id === id);
                if (!item)
                    return failure('NOT_FOUND', 'No indexed tool has that id.');
                if (!indexable(entry.agent, item))
                    return failure('POLICY_DENIED', 'That indexed tool is not available in this scope or current policy; no description was returned.');
                const name = publicToolName(item.executor);
                const executor = entry.definitions.get(name);
                if (!executor)
                    return failure('EXECUTOR_UNAVAILABLE', 'The trusted OPS executor is not mounted.');
                // Report the text this scope actually publishes. Shared file tools are
                // registered from the shared runtime definition, not from this projection's
                // definition map, so answering from definitions alone would describe a tool
                // the model never sees; fall back for scopes whose lease is not acquired yet.
                const published = tools.get(name, entry.agent)?.description;
                return { status: 'completed', id: item.id, name: item.name, description: published ?? executor.description, executor: item.executor };
            }
            if (api === 'load_sdk') {
                // The shell slot is named bash everywhere but published as ops_bash, so a
                // request for either spelling resolves to the one API the loader may recover.
                const asked = args && typeof args === 'object' && Array.isArray(args.tools)
                    ? { ...args, tools: mapBashAlias(args.tools, BASH_TOOL) } : args;
                // Validate against the configured pool, then split permission refusals from
                // pool refusals: a mutating API under a read-only policy sits inside the
                // pool yet is forbidden, and reloading cannot change that permission (#997).
                const requested = requestedApis(asked, gate.dynamic === false ? [] : sdkNames);
                if (typeof requested === 'string')
                    return failure('INVALID_ARGUMENT', requested);
                const unloading = unloadRequested(asked);
                if (unloading && gate.dynamic === false)
                    return failure('POLICY_DENIED', 'This scope publishes every API it permits; there is nothing to release.');
                const forbidden = requested.filter(name => !permitted(entry.agent, name));
                if (forbidden.length > 0)
                    return failure('POLICY_DENIED', 'The current sandbox policy does not permit ' + forbidden.join(', ') + ' for the calling PTC scope; no action executed.');
                // bash never enters the pending set: selection feeds the publication loop,
                // and that loop would ask this loader for a definition only the shell slot
                // can supply. The request is answered by the owner's own pass instead.
                const apis = requested.filter(name => name !== BASH_TOOL);
                if (!unloading && requested.length !== apis.length
                    && !await recoverBash(entry.agent, exec.signal).catch(() => false))
                    return failure('POLICY_DENIED', 'bash stays unpublished for this session: its shell slot is absent, or the sandbox admission denied the republish.');
                // A release of something that was never loaded is a no-op, not an error:
                // the model should not have to track what is still loaded to tidy up.
                let verdict;
                if (!unloading) {
                    // Charge only what this load would add beyond the resident set and what
                    // is already selected (or queued in this same step), so the ceiling
                    // measures growth rather than the fixed cost every request pays.
                    const loaded = new Set([...entry.selected, ...[...entry.pending].filter(([, loading]) => loading).map(([name]) => name)]);
                    const additions = apis.filter(name => !loaded.has(name));
                    const addChars = schemaCostChars(additions);
                    verdict = schemaBudget({ loadedChars: schemaCostChars(loaded), addChars, maxLoadedChars: config.maxLoadedChars });
                    if (!verdict.allowed)
                        return failure('INVALID_ARGUMENT', 'Loading ' + additions.join(', ') + ' adds ' + addChars + ' schema characters; ' + schemaCostChars(loaded) + ' are already loaded and the session budget is ' + verdict.limit + '. Release an API with unload: true first, or raise ptc.maxLoadedChars.');
                }
                for (const name of apis)
                    entry.pending.set(name, !unloading);
                return { status: 'completed', tools: requested, nextTurn: true, costChars: unloading ? 0 : schemaCostChars(apis), ...loadReceipt(verdict) };
            }
            try {
                const result = await entry.calls.run(exec.signal, (_signal, controller) => monitoredInvoke(ctx, file, api, args, exec, controller, config), undefined, (config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS) + 2000);
                // Shared file APIs are monitored by the wrapped dispatch the lease
                // grants; this publication branch only sees non-shared APIs.
                return result;
            }
            catch (error) {
                if (error instanceof InvocationNotStarted)
                    return failure('ABORTED', error.message);
                return failure('RESULT_UNKNOWN', 'Invocation did not settle; inspect postconditions before retrying.', 'unknown');
            }
        };
        const rotateFiles = (entry) => {
            for (const [api, file] of entry.files) {
                const selection = selected(entry, api), entitled = permitted(entry.agent, api) && selection;
                if (file.granted?.entitled === entitled && file.granted.selected === selection && file.granted.config === config)
                    continue;
                const revoke = file.revoke;
                file.revoke = undefined;
                file.granted = undefined;
                revoke?.();
                file.revoke = file.lease.grant({ consumer: entry, agent: entry.agent, token: {},
                    entitled,
                    present: activation => activation.agent === entry.agent && permitted(entry.agent, api)
                        && selected(entry, api) && activationIsPtc(prompt, activation),
                    dispatch: file.dispatch,
                });
                file.granted = { entitled, selected: selection, config };
            }
        };
        // A file API becomes callable only while it is selected: the lease is the host
        // registration, so it is taken on load and handed back on release.
        const releaseFile = (entry, api) => {
            const held = entry.files.get(api);
            if (!held)
                return false;
            entry.files.delete(api);
            entry.definitions.delete(publicToolName(api));
            // A revoke reports the cleanup failures it collected by throwing (registrar.js
            // finish()). The lease is not conditional on that verdict: releasing it is the
            // whole point, and the map entry is already gone, so a skipped dispose would
            // never be retried and the lease count would never fall to zero.
            try {
                held.revoke?.();
            }
            catch (error) {
                ctx.logger.warn('dsh-ops: revoking ' + String(api) + ' failed: ' + String(error));
            }
            try {
                held.lease.dispose();
            }
            catch (error) {
                ctx.logger.warn('dsh-ops: releasing ' + String(api) + ' failed: ' + String(error));
            }
            rotateFiles(entry);
            return true;
        };
        const leaseFile = (entry, agent, api) => {
            if (entry.files.has(api) || entry.acquiring.has(api))
                return;
            entry.acquiring.add(api);
            const start = async () => {
                const def = definition(api, execute(entry, api), (config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS) + 2000);
                const lease = isSharedFileApi(api)
                    ? await acquireSharedFile(agent, api, { workerPath: file, required: true, toolCallTimeoutMs: config.toolCallTimeoutMs })
                    : await acquirePtcFile(agent, api);
                if (!owns(agent) || entries.get(agent) !== entry || !entry.selected.has(api)) {
                    lease.dispose();
                    publicationRecord({ kind: 'publish', layer: 'ptc', site: 'ptc:load', session: sessionIdOf(agent), api: String(api), published: false, reason: 'cancelled', tools: entry.definitions.size, action: 'load' });
                    return;
                }
                entry.definitions.set(def.name, def);
                entry.files.set(api, { lease, dispatch: def.execute });
                rotateFiles(entry);
                // The load's ledger line belongs here: only now can it say what the host holds.
                publicationRecord({ kind: 'publish', layer: 'ptc', site: 'ptc:load', session: sessionIdOf(agent), api: String(api), published: true, tools: entry.definitions.size, action: 'load' });
            };
            start().catch((error) => {
                ctx.logger.warn('dsh-ops: leasing ' + String(api) + ' after a load failed: ' + String(error));
                publicationRecord({ kind: 'publish', layer: 'ptc', site: 'ptc:load', session: sessionIdOf(agent), api: String(api), published: false, reason: 'other', tools: entry.definitions.size, action: 'load' });
            })
                .finally(() => entry.acquiring.delete(api));
        };
        const clear = (entry) => {
            const errors = [];
            const attempt = (action) => { try {
                action();
            }
            catch (error) {
                errors.push(error);
            } };
            entry.pending.clear();
            entry.selected.clear();
            entry.pendingIndex.clear();
            entry.selectedIndex.clear();
            attempt(() => entry.calls.cancel('PTC ownership withdrawn'));
            for (const dispose of entry.indexDisposers.values())
                attempt(dispose);
            entry.indexDisposers.clear();
            for (const dispose of entry.disposers.splice(0))
                attempt(dispose);
            entry.published.clear();
            for (const file of entry.files.values())
                attempt(() => file.lease.dispose());
            entry.files.clear();
            entry.definitions.clear();
            if (errors.length)
                throw new AggregateError(errors, 'PTC entry cleanup failed');
        };
        // A publication is registered once and its disposer is kept, so a release can
        // hand the same registration back instead of leaving a permanently registered
        // tool whose when() answers false forever.
        const publish = (entry, api, def) => {
            entry.definitions.set(def.name, def);
            const dispose = publicationRegistration(entry.ctx, () => entry.ctx.tools.register(def, { when: async (activation) => activation.agent === entry.agent && permitted(entry.agent, api) && selected(entry, api)
                    && await activationIsPtc(prompt, activation) }));
            entry.disposers.push(dispose);
            entry.published.set(api, dispose);
            return dispose;
        };
        const unpublish = (entry, api) => {
            const dispose = entry.published.get(api);
            if (!dispose)
                return;
            entry.published.delete(api);
            const at = entry.disposers.indexOf(dispose);
            if (at >= 0)
                entry.disposers.splice(at, 1);
            entry.definitions.delete(publicToolName(api));
            try {
                dispose();
            }
            catch (error) {
                ctx.logger.warn('dsh-ops: releasing ' + String(api) + ' failed: ' + String(error));
            }
        };
        // Only the resident set is registered up front. Everything else, result
        // included, is registered when load_sdk selects it, so a session that never
        // loads anything pays no when() evaluation per API per request.
        const residentNow = (api) => resident.has(api);
        const activate = (entry, api) => {
            if (entry.published.has(api))
                return true;
            // A lease-backed file API becomes visible through rotateFiles(), not by
            // registering a definition here; the caller reports that release.
            if (isSharedFileApi(api) || capability(api)?.component === 'file')
                return false;
            if (!owns(entry.agent) || entries.get(entry.agent) !== entry)
                return false;
            // Registration is queued, not immediate. Report a refusal instead of
            // letting a silent rejection look like a load that took effect.
            const dispose = publish(entry, api, definition(api, execute(entry, api), (config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS) + 2000));
            publicationReady(dispose).catch((error) => ctx.logger.warn('dsh-ops: registering ' + String(api) + ' after a load failed: ' + String(error)));
            return true;
        };
        const attach = (agent) => {
            if (stopped || retired.has(agent) || !agent.ctx || !owns(agent))
                return Promise.resolve();
            const existing = entries.get(agent);
            if (existing)
                return existing.ready;
            // published records what is actually registered with the host, so an
            // unload can hand the same registration back. pending maps a name to true
            // (load) or false (release): both take effect on the next model step.
            const entry = { agent, ready: Promise.resolve(), calls: new InvocationLifetime(), selected: new Set(), pending: new Map(), definitions: new Map(), disposers: [], published: new Map(), files: new Map(), index: toolIndex?.entries, pendingIndex: new Set(), selectedIndex: new Set(), indexDisposers: new Map(), acquiring: new Set() };
            entries.set(agent, entry);
            ownership?.track(agent);
            entry.ready = Promise.resolve().then(async () => {
                if (!owns(agent) || entries.get(agent) !== entry)
                    return;
                entry.fiber = agent.ctx.plugin({ inject: ['tools'], apply(scoped) { entry.ctx = scoped; } });
                await entry.fiber;
                if (!owns(agent) || entries.get(agent) !== entry || !entry.ctx)
                    return;
                // A new host turn starts a fresh repeated-write window. This listener is
                // agent-scoped and unwinds with the entry's other disposers.
                if (gate.batching === true) {
                    // The rules that stay true all session ride the system prompt: re-rendered for every
                    // request, never admitted to history, so a compression fold cannot hide them.
                    entry.disposers.push(registerStandingGuidance(entry.ctx, agent));
                    // A3 step 1 and 2: the quote rule rides the system prompt, and `todo_write`
                    // is checked against the session surface before its result is accepted.
                    entry.disposers.push(mountQuoteCheck(entry.ctx, agent));
                    entry.disposers.push(agent.ctx.on('agent/pre-step', async (payload, next) => {
                        if (payload.agent === agent)
                            shapeLatch.noteTurn(agent, payload.turn);
                        return next();
                    }));
                    // Teach the rules once, before the model's first request: a step-tail
                    // message rides the first accepted user batch and enters history.
                    // The provider must not latch here. A batch can still be withdrawn before
                    // admission (cancellation, rejection), and latching on the return value
                    // would then skip the lesson for the whole session without a trace.
                    // Teach only the surface this step actually publishes (#1045 section 3): a
                    // Native step has no run_code, so a lesson about root programs is
                    // unactionable and a queued shape notice would inherit that. Fail closed;
                    // the lesson is offered again on the next step, never skipped for good.
                    const teachesHere = async (signal) => {
                        try {
                            return await probePtc(agent, signal);
                        }
                        catch {
                            return false;
                        }
                    };
                    entry.disposers.push(registerStepTailProvider(entry.ctx, agent, {
                        id: BATCHING_GUIDANCE_ID,
                        revision: BATCHING_GUIDANCE_REVISION,
                        async provide(context) {
                            const session = String(agent.session.id);
                            // A latched session has nothing to say unless a fold hid the
                            // lesson, and folds land on turn boundaries: one probe per turn is
                            // enough, so a plain step pays no surface scan and no presentation
                            // probe at all (#1046).
                            if (taughtSessions.has(agent.session)) {
                                if (probedTurn.get(agent.session) === context?.turn)
                                    return undefined;
                                probedTurn.set(agent.session, context?.turn);
                            }
                            const seq = lessonSeqInSurface(agent.session, lessonHead);
                            const fold = seq === undefined ? undefined : foldState(session, seq);
                            if (fold !== undefined && !foldLogged.has(agent.session)) {
                                foldLogged.add(agent.session);
                                latchRecord({ kind: 'fold', session, seq, folded: fold.folded, ranges: fold.ranges.map(range => [range.startSeq, range.endSeq]), queryMs: fold.queryMs });
                            }
                            // A compression fold hides the lesson from the model even while the
                            // session's own surface still lists it. That is the one case where an
                            // already-latched session earns a second copy.
                            if (fold?.folded === true) {
                                if (!(await teachesHere(context?.signal)))
                                    return undefined;
                                const attempt = reteach.get(agent.session);
                                if (attempt?.seq === seq && attempt.count >= 1) {
                                    latchRecord({ kind: 'skip', session, seq, reason: 'a re-teach was already offered for this fold' });
                                    return undefined;
                                }
                                reteach.set(agent.session, { seq, count: attempt?.seq === seq ? attempt.count + 1 : 1 });
                                taughtSessions.delete(agent.session);
                                latchRecord({ kind: 'reteach', session, seq, folded: true });
                                const again = loadFirstRequestGuidance() + sandboxNote(agent);
                                return again.length > 0 ? again : undefined;
                            }
                            if (taughtSessions.has(agent.session))
                                return undefined;
                            // A fresh process starts with an empty WeakSet; the session's own
                            // history is the durable latch, so a restart stops re-teaching it.
                            if (seq !== undefined) {
                                taughtSessions.add(agent.session);
                                latchRecord({ kind: 'latch', session, seq });
                                return undefined;
                            }
                            // A step that publishes no run_code gets no lesson and no notice.
                            if (!(await teachesHere(context?.signal)))
                                return undefined;
                            // Only the part a first correct program needs. The reference
                            // sections below the marker stay in the file for a maintainer and
                            // are never shipped, so a new session does not pay for examples.
                            // A step-tail notice carries its own wording, not this text.
                            const text = loadFirstRequestGuidance() + sandboxNote(agent);
                            if (text.length > 0)
                                latchRecord({ kind: 'teach', session, seq });
                            return text.length > 0 ? text : undefined;
                        },
                    }));
                    // An unloaded name is an undefined property, so the program throws before its
                    // own catch can run and the model cannot tell "wrong name" from "not loaded".
                    // The result is still readable here, so the answer rides the same result.
                    const explainMissingApi = (decision, code, result) => {
                        try {
                            return withNotice(decision, missingApiNotice({ text: failureText(result), code, known: pool, resident }), result);
                        }
                        catch {
                            return decision;
                        }
                    };
                    // The program-shape trigger observes the ROOT run_code call: only there is
                    // the whole program text visible. Nested tools.ops_* calls carry a parent
                    // token, and their arguments say nothing about the shape of the step.
                    entry.disposers.push(agent.ctx.on('tools/post-execute', async (exec, result, next) => {
                        const decision = await next();
                        if (decision.kind !== 'accept')
                            return decision;
                        if (exec.agent !== agent || exec.name !== 'run_code' || exec.parent !== undefined)
                            return decision;
                        if (exec.signal.aborted)
                            return decision;
                        const code = exec.arguments?.code;
                        const explained = explainMissingApi(decision, code, result);
                        const notice = shapeLatch.observe(agent, code, guidanceSurface(agent));
                        if (notice === undefined)
                            return explained;
                        try {
                            const message = await guidanceMessage(notice.turn, notice.text);
                            // The latch closes only once the message exists. A delivery that
                            // never reaches the host stays reserved for the next program.
                            shapeLatch.commit(agent, notice.category);
                            // Observation only: one line, no context, no new dependency.
                            if (gate.telemetry === true) {
                                const counts = shapeLatch.stats(agent);
                                ctx.logger.info('dsh-ops batching: turn=' + notice.turn + ' category=' + notice.category
                                    + ' plan=' + counts.plan + ' bypass=' + counts.bypass + ' shape=' + counts.shape + ' total=' + counts.total);
                            }
                            // Append only: the tool result keeps its own value, content and contexts.
                            return { ...explained, additionalContexts: [...(explained.additionalContexts ?? []), message] };
                        }
                        catch (error) {
                            // A delivery failure is an optimisation loss, never a tool failure.
                            // The reserved notice stays armed, so the next violating program retries it.
                            ctx.logger.warn('dsh-ops: batching notice delivery failed: ' + String(error));
                            publicationRecord({ kind: 'error', layer: 'ptc', site: 'ptc:notice', session: sessionIdOf(agent), reason: 'delivery-failed' });
                            return explained;
                        }
                    }));
                }
                for (const api of pool) {
                    const def = definition(api, execute(entry, api), (config.toolCallTimeoutMs ?? WORKER_TIMEOUT_MS) + 2000);
                    if (isSharedFileApi(api) || capability(api)?.component === 'file') {
                        // A lease is a host registration, so an unselected API must not have one:
                        // 0.2.x hid it through `when`, and 0.3.0 ignores `when`, which left every
                        // unloaded file API registered-but-unentitled (GRANT_UNAVAILABLE). Leasing
                        // on selection restores "not there yet" without a second mechanism.
                        if (!selected(entry, api))
                            continue;
                        const lease = isSharedFileApi(api)
                            ? await acquireSharedFile(agent, api, { workerPath: file, required: true, toolCallTimeoutMs: config.toolCallTimeoutMs })
                            : await acquirePtcFile(agent, api);
                        // Ownership may change while the source starts. Never continue into
                        // non-file publication using a superseded entry's disposed context.
                        if (!owns(agent) || entries.get(agent) !== entry) {
                            lease.dispose();
                            return;
                        }
                        entry.definitions.set(def.name, def);
                        entry.files.set(api, { lease, dispatch: def.execute });
                    }
                    else {
                        if (!owns(agent) || entries.get(agent) !== entry)
                            return;
                        if (residentNow(api))
                            publish(entry, api, def);
                    }
                }
                if (!owns(agent) || entries.get(agent) !== entry)
                    return;
                rotateFiles(entry);
                if (catalog && gate.dynamic !== false) {
                    publish(entry, 'discover_tool', discoveryDefinition(execute(entry, 'discover_tool')));
                    publish(entry, 'tool_info', toolInfoDefinition(execute(entry, 'tool_info')));
                }
                if (plan.loader && !catalog)
                    publish(entry, 'load_sdk', sdkDefinition(sdkNames, execute(entry, 'load_sdk')));
                publicationRecord({ kind: 'publish', layer: 'ptc', site: 'ptc:register', session: sessionIdOf(agent), tools: entry.definitions.size, action: 'register' });
                await Promise.all([...entry.disposers.map(publicationReady), ...[...entry.files.values()].map(file => file.lease.ready())]);
            }).catch(async (error) => {
                // Do not await ready here: this is its own rejection path. Preserve the
                // original failure for agent/created while observing teardown failures.
                try {
                    if (entries.get(agent) === entry)
                        await detach(agent);
                }
                catch {
                    ctx.logger.warn('dsh-ops: PTC attachment cleanup failed');
                }
                publicationRecord({ kind: 'error', layer: 'ptc', site: 'ptc:attach', session: sessionIdOf(agent), reason: 'attach-failed' });
                throw error;
            });
            return entry.ready;
        };
        const detach = async (agent) => {
            const entry = entries.get(agent);
            if (!entry)
                return;
            const errors = [];
            const attempt = async (action) => { try {
                await action();
            }
            catch (error) {
                errors.push(error);
            } };
            entries.delete(agent);
            ownership?.forget(agent);
            publicationRecord({ kind: 'withdraw', layer: 'ptc', site: 'ptc:detach', session: sessionIdOf(agent), action: 'clear' });
            // The latch stays closed across a detach/re-attach cycle: its state is keyed by the
            // session and dies with it, so forgetting it here would re-arm every category.
            await attempt(() => clear(entry));
            await attempt(() => entry.calls.stop());
            await attempt(() => entry.fiber?.dispose());
            if (errors.length)
                throw new AggregateError(errors, 'PTC detach failed');
        };
        const attachmentFailure = (error, site) => {
            const category = error instanceof Error && error.message === 'Conflicting shared file runtime configuration'
                ? 'shared file configuration conflict' : 'publication initialization failed';
            ctx.logger.warn(`dsh-ops: PTC attachment failed during ${site}: ${category}`);
        };
        // A failed attachment must never reject its caller: `agent/created` runs inside the
        // host's serial creation dispatch, where one rejecting listener aborts the whole
        // creation and starves every listener queued after it.
        const attachSafely = (agent, site) => attach(agent).catch(error => attachmentFailure(error, site));
        const refresh = () => {
            for (const [agent] of entries)
                if (!owns(agent))
                    void detach(agent).catch(error => ctx.logger.warn(`dsh-ops: ${String(error)}`));
            for (const agent of ctx.get('agents')?.list() ?? [])
                if (owns(agent))
                    void attachSafely(agent, 'reconcile');
        };
        ownership = await ownPtcScopes(ctx, refresh, gate.allows);
        /**
         * Every lifecycle listener is contained (F171): `agent/created` runs inside the host's
         * serial creation dispatch, where one rejection starves every listener behind it, and
         * `agent/disposed` is emitted with no waiter, where a rejection becomes an unhandled one
         * and the boot watchdog ends the process. Each site keeps its own literal record, so a
         * failure stays attributable in the ledger.
         */
        const warnFailure = (label, error) => ctx.logger.warn(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
        const sessionOf = (args) => { const subject = args?.[0]?.agent ?? args?.[0]; return subject?.session ? sessionIdOf(subject) : undefined; };
        const reportAttachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'ptc', site: 'ptc:attach', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'attach-failed' }); };
        const reportDetachFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'ptc', site: 'ptc:detach', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'detach-failed' }); };
        const reportEventFailure = (error, label, args) => { warnFailure(label, error); publicationRecord({ kind: 'error', layer: 'ptc', site: 'ptc:event', ...(sessionOf(args) ? { session: sessionOf(args) } : {}), reason: 'lifecycle-failed' }); };
        ctx.on('agent/created', containListener('ptc:attach', reportAttachFailure, async ({ agent }) => { await attachSafely(agent, 'agent/created'); }));
        // A disposed agent keeps its request-free detach: drop it from the live set first so a
        // late attach cannot revive it.
        ctx.on('agent/disposed', containListener('ptc:detach', reportDetachFailure, async ({ agent }) => { retired.add(agent); await detach(agent); }));
        ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
            const result = await next();
            // Sections are evaluated before the public presentation waterfall. Shared
            // file names are callable in both executors, so they cannot select PTC text.
            const ptc = hasPtcSection(result);
            // A diagnostic assembly carries no step tool set: it reads the registration
            // surface and is never a model request, so it must not consume pending loads
            // or cancel work the way a withdrawn request would (#997).
            if (!isPresentationProbe(context) && context.toolSet) {
                const entry = entries.get(context.scope);
                if (entry && !ptc) {
                    entry.pending.clear();
                    entry.calls.cancel('PTC presentation withdrawn');
                }
            }
            const name = ownership.sectionName(PTC_SECTION);
            if (!result.sections.some(section => section.name === name))
                return result;
            if (!ptc)
                return { ...result, sections: result.sections.filter(section => section.name !== name) };
            // A text-only inspection cannot reconstruct a provider's captured SDK.
            // Preserve its presentation and identity until an admitted step supplies the set.
            if (!context.toolSet)
                return result;
            const text = renderGuidance(context.scope, context.toolSet);
            if (result.sections.every(section => section.name !== name || section.text === text))
                return result;
            return { ...result, sections: result.sections.map(section => section.name === name ? { ...section, text } : section) };
        });
        ctx.on('session/event', containListener('ptc:event', reportEventFailure, (session, event) => {
            if (event.type === 'agent-preset/selected') {
                refresh();
                return;
            }
            for (const [agent, entry] of entries)
                if (agent.session === session) {
                    // The lesson counts as taught only once it is durable history: the step-tail
                    // snapshot can be withdrawn before admission, and a cancelled request must
                    // leave the next accepted batch free to teach it again. The latch is
                    // session-scoped, so a detach/re-attach cycle cannot re-teach it.
                    if (event.type === 'user/message') {
                        const source = event.data?.source;
                        if (source?.kind === 'dsh-ops:step-tail' && source.contributor === BATCHING_GUIDANCE_ID)
                            taughtSessions.add(session);
                    }
                    else if (event.type === 'step/end') {
                        // Both directions land here: a load registers the API just before
                        // the step that may call it, and a release hands the registration
                        // back so the next request stops evaluating its when().
                        // One ledger line per load and per release. A lease-backed file
                        // API registers nothing here, so its release would otherwise leave
                        // no trace at all: published says which of the two shapes ran.
                        for (const [api, loading] of entry.pending) {
                            if (loading) {
                                if (!permitted(agent, api))
                                    continue;
                                entry.selected.add(api);
                                // A file API is leased, not registered: selection is what makes its
                                // host registration exist, so the load is what creates it.
                                const isFileApi = isSharedFileApi(api) || capability(api)?.component === 'file';
                                if (isFileApi) {
                                    // The lease lands later; it records its own outcome.
                                    leaseFile(entry, agent, api);
                                    continue;
                                }
                                const published = activate(entry, api) === true;
                                publicationRecord({ kind: 'publish', layer: 'ptc', site: 'ptc:load', session: sessionIdOf(agent), api: String(api), published, tools: entry.definitions.size, action: 'load' });
                            }
                            else {
                                const released = releaseFile(entry, api);
                                const published = entry.published.has(api) || released;
                                entry.selected.delete(api);
                                unpublish(entry, api);
                                publicationRecord({ kind: 'publish', layer: 'ptc', site: 'ptc:unload', session: sessionIdOf(agent), api: String(api), published, tools: entry.definitions.size, action: published ? 'unload' : 'release' });
                            }
                        }
                        entry.pending.clear();
                        // A selected index entry takes effect on this boundary and mounts its
                        // executor for the next step; a deselected one hands the registration back.
                        for (const id of entry.pendingIndex)
                            entry.selectedIndex.add(id);
                        entry.pendingIndex.clear();
                        syncIndexTools(entry);
                        rotateFiles(entry);
                    }
                    else if (event.type === 'sandbox/mode') {
                        entry.pending.clear();
                        entry.pendingIndex.clear();
                        entry.calls.cancel('Sandbox authority changed');
                        for (const [id] of entry.indexDisposers) {
                            const item = entry.index?.find(candidate => candidate.id === id);
                            if (!item || !permitted(agent, item.executor)) {
                                entry.indexDisposers.get(id)?.();
                                entry.indexDisposers.delete(id);
                                entry.selectedIndex.delete(id);
                            }
                        }
                        rotateFiles(entry);
                    }
                }
        }));
        if (gate.watch)
            ctx.effect(() => gate.watch(refresh), 'dsh-ops: PTC consumer observer');
        const renderGuidance = (agent, toolSet) => {
            const entry = entries.get(agent);
            if (gate.guidance === false || !entry || !owns(agent))
                return '';
            const callable = new Set(visibleNames(tools, agent, toolSet));
            const active = [...entry.definitions.keys()].some(name => callable.has(name));
            if (!active)
                return '';
            if (catalog) {
                // Only OPS-authored entries reach the system prompt. A user catalog is data
                // that anything able to write the DSH home can influence; rendering it here
                // would let it speak in the authoritative "### Available tools" voice on
                // every step of every later session. User entries stay reachable through
                // discover_tool and exact-id selection. The map is filtered by the same
                // admission predicate as search and selection, so a read-only scope never
                // advertises a call it would refuse.
                const directory = entry.index?.filter(item => item.source === 'ops' && indexable(agent, item)).map(item => '- ' + item.id + ': ' + item.name + ' — ' + item.description).join('\n') ?? '';
                return 'Call tools only inside run_code using await tools.name(args). Use Promise.all for independent reads (at most 128 at once), catch failures per item, await dependent calls and writes in order, and return only needed summaries. Use tools.' + publicToolName('discover_tool') + ' to search the OPS tool index or select an exact id; use tools.' + publicToolName('tool_info') + ' to read an indexed tool\'s original description. Search and info never mount or execute; a selected tool mounts on the next model step. Check Outcome status before reading data.' + (directory ? '\n\n### Available tools\n' + directory : '');
            }
            const guidance = 'OPS APIs return typed Outcome values. Inspect status before data; preserve partial coverage and continuation. Process results locally in run_code and return only needed summaries. References do not grant authority.';
            const directory = callable.has(publicToolName('load_sdk')) ? renderSdkDirectory(requestable(agent), callable) : '';
            return guidance + (directory ? '\n\n' + directory : '');
        };
        ctx.effect(() => prompt.section({ name: ownership.sectionName(PTC_SECTION), order: 3252, interpolate: false, text: '' }), 'dsh-ops: progressive PTC guidance');
        ctx.effect(() => async () => {
            stopped = true;
            const results = await Promise.allSettled([...entries.keys()].map(detach));
            const errors = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
            try {
                ownership?.dispose();
            }
            catch (error) {
                errors.push(error);
            }
            if (errors.length)
                throw new AggregateError(errors, 'PTC lifecycle cleanup failed');
        }, 'dsh-ops: PTC lifecycle');
        ownership.refresh();
        await Promise.all((ctx.get('agents')?.list() ?? []).map(agent => attachSafely(agent, 'startup')));
    });
    return {
        servable: (agent) => servable?.(agent),
        isPtc: (activation) => (presentation ? presentation(activation) : Promise.resolve(false)),
    };
}
