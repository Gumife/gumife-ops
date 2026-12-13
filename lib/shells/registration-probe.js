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
    if (typeof tools?.get !== 'function')
        return true;
    // 0.3.0 publishes into a PTC registry as a binding, and a binding is deliberately not an
    // entry: `get()` answers for entries only, so asking it about our own name always says
    // no. That host offers no way to observe the registration, which is the documented
    // "cannot answer" case — answering "missing" here republished the shell on every pass.
    if (typeof tools.executable !== 'function' && typeof tools.getAll === 'function')
        return true;
    try {
        // Loose null check on purpose: an adapter that answers with null for a name it
        // does not hold is describing the same absence as undefined.
        return tools.get(name, agent) != null;
    }
    catch {
        return true;
    }
}
