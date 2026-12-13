/**
 * What the running host actually offers, read once per question.
 *
 * 0.2.x handed a plugin a captured tool set and `tools.executable()` to prove a registration.
 * 0.3.0 removed both and made a PTC publication a *binding*, which is deliberately not an
 * entry: `get()`/`getAll()` answer for entries only. Reading either shape directly inside a
 * feature module is how three separate failures landed in one upgrade — a presentation probe
 * that read an empty section text, a shell probe that read "binding missing", and an identity
 * check that read "no captured set" as "stale definition". Every such read goes through here
 * now, so the next host change has one place to answer for and one test that notices.
 * @module adapter/host-capabilities
 */

/**
 * The three capabilities this fork branches on.
 * @param {object | undefined} tools - the host tools service.
 * @returns {{ captured: boolean, entries: boolean, enumerable: boolean }}
 */
export function hostShape(tools) {
    const value = tools ?? {};
    return {
        captured: typeof value.executable === 'function',
        entries: typeof value.get === 'function',
        enumerable: typeof value.getAll === 'function',
    };
}

/**
 * Whether the host can prove the definition a call runs is the one this publication made.
 *
 * With a captured tool set and `executable()` the comparison is exact. Without them nothing
 * more is provable: the host dispatches only names a step declared, and the surrounding scope,
 * selection and retirement checks already decide the call.
 * @param {{ tools?: object, agent?: object, toolSet?: object, name: string, definition: object }} input
 * @returns {boolean} false only when the host proves a mismatch or cannot answer at all.
 */
export function matchesDefinition(input) {
    const { tools, agent, toolSet, name, definition } = input;
    if (toolSet === undefined || !hostShape(tools).captured)
        return true;
    try {
        return tools.executable(name, agent, toolSet) === definition;
    }
    catch {
        return false;
    }
}

/**
 * The definition a scope currently resolves for a name, or undefined when nothing resolves.
 *
 * With a captured tool set the host answers through `executable()`; otherwise `get()` is the
 * only reading left, and it speaks for entries (official and host-registered tools), not for
 * the bindings a PTC publication creates.
 * @param {object | undefined} tools - the host tools service.
 * @param {unknown} agent - the scope to read.
 * @param {string} name - the tool name.
 * @param {object} [toolSet] - the captured set, when the host supplied one.
 * @returns {object | undefined} the resolved definition.
 */
export function resolvedEntry(tools, agent, name, toolSet) {
    if (toolSet !== undefined && hostShape(tools).captured) {
        try {
            return tools.executable(name, agent, toolSet) ?? undefined;
        }
        catch {
            return undefined;
        }
    }
    if (typeof tools?.get !== 'function')
        return undefined;
    try {
        return tools.get(name, agent) ?? undefined;
    }
    catch {
        return undefined;
    }
}

/**
 * Whether the host lists an *entry* under this name for a scope — an official tool, a host
 * registration. Publications this plugin makes through a PTC registry are bindings, which
 * entries intentionally exclude, so this answers for the host's own catalogue only.
 * @param {object | undefined} tools - the host tools service.
 * @param {unknown} agent - the scope to read.
 * @param {string} name - the tool name.
 * @returns {boolean | undefined} listed, absent, or unanswerable.
 */
export function entryListed(tools, agent, name) {
    if (typeof tools?.get !== 'function')
        return undefined;
    try {
        return tools.get(name, agent) != null;
    }
    catch {
        return undefined;
    }
}

/**
 * Whether one of this module's registrations is still observable for a session.
 *
 * `undefined` means the host cannot answer: either it exposes no `get()` at all, or it keeps
 * publications as bindings (`getAll` but no `executable`) that `get()` never lists. Callers
 * treat an unanswerable probe as visible — a wrong "missing" republishes or re-registers on
 * every pass, which is louder than one stale skip.
 * @param {object | undefined} tools - the host tools service.
 * @param {unknown} agent - the Agent whose own layer is being checked.
 * @param {string} name - the raw tool name this module registered.
 * @returns {boolean | undefined} visible, missing, or unanswerable.
 */
export function definitionVisible(tools, agent, name) {
    const shape = hostShape(tools);
    if (!shape.captured && shape.enumerable)
        return undefined;
    return entryListed(tools, agent, name);
}

/**
 * The names a scope currently projects, or undefined when the host cannot enumerate them.
 *
 * `schemas()` was the 0.2.x view; 0.3.0 dropped it. `getAll()` answers for entries, which is a
 * different question, so it is not used as a substitute: a caller that needs "every possible
 * holder" has to read an unanswerable host as unanswerable, not as "nothing is visible".
 * @param {object | undefined} tools - the host tools service.
 * @param {unknown} scope - the scope to enumerate.
 * @returns {Set<string> | undefined} the projected public names, or undefined when unanswerable.
 */
export function projectedNames(tools, scope) {
    if (typeof tools?.schemas !== 'function')
        return undefined;
    try {
        const items = tools.schemas(scope);
        if (!Array.isArray(items))
            return undefined;
        return new Set(items.map(item => item?.name).filter(name => typeof name === 'string'));
    }
    catch {
        return undefined;
    }
}
