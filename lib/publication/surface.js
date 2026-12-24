import { toolDefinitions } from '../adapter/dsh/tool-registry.js';

const identities = new WeakMap();
let sequence = 0;
const identityOf = (definition) => {
    const known = identities.get(definition);
    if (known !== undefined)
        return known;
    const next = ++sequence;
    identities.set(definition, next);
    return next;
};
const flatten = (text) => text.replaceAll('\\', '\\\\').replaceAll('\u0000', '\\0').replaceAll('\u0001', '\\1');
/** Read one public definition list without schema cloning or per-name lookups. */
export const surfaceOf = (tools, scope, toolSet) => toolDefinitions(tools, scope, toolSet).map(definition => `${flatten(definition.name)}\u0001${identityOf(definition)}`).join('\u0000');
/** Omit toolSet only when inspecting registrations rather than a prepared model step. */
export const visibleNames = (tools, scope, toolSet) => toolDefinitions(tools, scope, toolSet).map(definition => definition.name);
