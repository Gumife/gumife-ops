export const SDK_PARAMETERS = { type: 'object', properties: {
        tools: { type: 'array', items: { type: 'string' },
            description: '1-5 exact raw OPS API names from the catalogue in this description. With unload: true, the names to release.' },
        unload: { type: 'boolean',
            description: 'Release the named APIs instead of loading them. Takes effect on the next model step.' },
    }, required: ['tools'], additionalProperties: false };
export const SDK_OUTPUT = { type: 'object', properties: {
        status: { type: 'string', const: 'completed' }, tools: { type: 'array', items: { type: 'string' } }, nextTurn: { type: 'boolean', const: true },
        costChars: { type: 'number', description: 'Serialized schema characters this load adds to the session context; unload: true gives them back.' },
    }, required: ['status', 'tools', 'nextTurn'], additionalProperties: false };
export const SDK_CAPABILITIES = Object.freeze([Object.freeze({
        rawName: 'load_sdk', component: 'ptc', presentations: Object.freeze(['ptc']), availability: 'resident', ptcAvailability: 'resident',
        mutates: false, concurrencySafe: false, parameters: SDK_PARAMETERS, output: SDK_OUTPUT,
        description: 'Load 1-5 named OPS APIs into this agent’s typed SDK on the next model step, or release them with unload: true. The current run_code snapshot cannot call newly requested APIs. No file operation runs here. Native presentations do not expose this loader. A load stays in context until released: a five-name load can add more characters than this loader itself, so load only what the program calls. inspect_local_file is resident and cannot be selected or released.',
    })]);
