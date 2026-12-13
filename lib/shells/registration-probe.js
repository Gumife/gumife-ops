import { definitionVisible } from '../adapter/dsh/host-capabilities.js';

/** Whether a registration this module made is still the tool an Agent's view resolves. */

/**
 * Whether this module's own registration is still observable for a session.
 *
 * What a publisher records about itself (`published: true`) is its own bookkeeping,
 * never host state. When a presentation rebuild or a layer teardown drops the
 * Agent's registered tool, that flag keeps claiming the tool is there, and a
 * reconcile pass that trusts it skips the one session that needs republishing: the
 * gap then lasts until the process restarts.
 *
 * Presence in the Agent's own view is the authority. An adapter that cannot answer
 * — no `get` at all, or a probe that throws — must not be read as "missing": a
 * wrong "missing" republishes on every pass, which is louder than one stale skip.
 *
 * @param {object} tools - the injected tools service (never the root context's).
 * @param {object} agent - the Agent whose own layer is being checked.
 * @param {string} name - the raw tool name this module registered.
 * @returns {boolean} whether that name still resolves for the Agent.
 */
export function registrationVisible(tools, agent, name) {
    const seen = definitionVisible(tools, agent, name);
    // An unanswerable probe is not a missing registration: a wrong "missing" republishes
    // on every pass, which is louder than one stale skip.
    return seen === undefined ? true : seen;
}
