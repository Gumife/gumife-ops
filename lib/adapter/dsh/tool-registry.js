/**
 * Read tool definitions across host registry generations.
 *
 * dsh 0.2.x exposes `tools.definitions(scope, toolSet)`; 0.3.0 replaced it with
 * `tools.getAll(scope)` and dropped the captured-toolSet argument. A plugin that
 * calls either shape directly throws `TypeError` on the other host, so every read
 * goes through here: the old shape keeps its exact behaviour, the new shape
 * degrades to the scope-wide view.
 */

/**
 * Definitions visible to a scope.
 * @param {object | undefined} tools - the host tools service.
 * @param {object} [scope] - the scope to read; omitted means the root view.
 * @param {object} [toolSet] - the captured admission set; ignored where the host has none.
 * @returns {Array<{ name?: string }>} the definitions, or an empty list when nothing can answer.
 */
export function toolDefinitions(tools, scope, toolSet) {
    if (tools !== undefined && tools !== null && typeof tools.definitions === 'function') {
        const value = toolSet !== undefined
            ? tools.definitions(scope, toolSet)
            : (scope === undefined ? tools.definitions() : tools.definitions(scope));
        return Array.isArray(value) ? value : [];
    }
    if (tools !== undefined && tools !== null && typeof tools.getAll === 'function') {
        const value = tools.getAll(scope);
        return Array.isArray(value) ? value : [];
    }
    return [];
}

/**
 * Capture a scope's admitted tools where the host can capture one.
 *
 * 0.2.x answers with a live tool set that must be disposed; 0.3.0 has no such
 * call, so this returns the scope-wide definitions and a no-op disposer. Callers
 * keep the same shape either way and never have to branch on the host version.
 * @param {object | undefined} tools - the host tools service.
 * @param {{ agent?: object, modelSelection?: object, signal?: object }} request - the admission request.
 * @returns {{ definitions: Array<object>, captured: boolean, dispose: () => void }}
 */
export async function resolveToolSet(tools, request = {}) {
    if (tools !== undefined && tools !== null && typeof tools.resolve === 'function') {
        const toolSet = await tools.resolve(request);
        const definitions = toolDefinitions(tools, request.agent, toolSet);
        return {
            definitions,
            captured: true,
            dispose: () => {
                if (typeof toolSet?.dispose === 'function') toolSet.dispose();
            },
        };
    }
    return {
        definitions: toolDefinitions(tools, request.agent),
        captured: false,
        dispose: () => {},
    };
}
