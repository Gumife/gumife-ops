import { SDK_CAPABILITIES } from '../../capabilities/sdk.js';
import { capabilitySchemaChars, schemaCostChars } from '../../capabilities/registry.js';
import { publicToolName } from '../../policy.js';
import { migrateRawNames } from '../../compat/alias.js';
import { toOutcome } from './outcome.js';
import { outcomeSchema } from './schema.js';
export function sdkDefinition(allowed, execute) {
    const entry = SDK_CAPABILITIES[0];
    // Numbers come from the registry, never from a literal: a version bump that
    // changes a schema must move these figures with it.
    const ranked = (allowed ?? []).map(rawName => [rawName, capabilitySchemaChars(rawName)])
        .sort((left, right) => right[1] - left[1]).slice(0, 4)
        .map(([rawName, chars]) => rawName + ' ' + chars).join(', ');
    const costNote = ranked
        ? ' Schema cost (serialized characters, resident for the session): ' + ranked
            + (allowed.length > 4 ? ', and more' : '') + '; all ' + allowed.length + ' names together ' + schemaCostChars(allowed) + '.'
        : '';
    return { name: publicToolName(entry.rawName), description: entry.description + costNote + ' Configured raw names (current authority may narrow this pool): ' + (allowed.join(', ') || '(none)') + '. Pass unload: true with the same names to release them.',
        parameters: entry.parameters, output: { schema: outcomeSchema(entry.output), render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        execute: async (args, exec) => {
            let value;
            try {
                value = await execute(args, exec);
            }
            catch {
                value = { status: 'error', error: { code: 'EXECUTOR_UNAVAILABLE', effectState: 'none', message: 'SDK selection is unavailable; no file operation ran.' } };
            }
            const outcome = toOutcome('load_sdk', args, value);
            // Loader rejections have no execution data: keep its successful receipt schema exact.
            return 'error' in outcome ? { status: outcome.status, error: outcome.error } : outcome;
        } };
}
export function unloadRequested(args) {
    return Boolean(args && typeof args === 'object' && !Array.isArray(args) && args.unload === true);
}
export function requestedApis(args, allowed) {
    if (!args || typeof args !== 'object' || Array.isArray(args))
        return 'SDK arguments must be an object.';
    const input = args;
    for (const key of Object.keys(input))
        if (key !== 'tools' && key !== 'unload')
            return 'Unknown SDK argument: ' + key;
    if (input.unload !== undefined && typeof input.unload !== 'boolean')
        return 'unload must be a boolean.';
    if (!Array.isArray(input.tools) || input.tools.length < 1 || input.tools.length > 5)
        return 'tools must contain 1-5 exact raw API names.';
    // A model that learnt the pre-rename vocabulary still names a real API; migrate before
    // validating so the request loads the renamed tool instead of failing on spelling.
    const requested = migrateRawNames(input.tools);
    for (const name of requested)
        if (typeof name !== 'string' || !allowed.includes(name))
            return 'API is not in this scope’s allowed pool: ' + String(name);
    return [...new Set(requested)];
}
