import { DISCOVERY_PARAMETERS, DISCOVERY_DESCRIPTION, DISCOVERY_OUTPUT } from './discovery.js';
/** One catalogue for owned tools. This module never registers tools or imports host values. */
import { PARAMETERS as fileParameters, DESCRIPTIONS as fileDescriptions, fileOutput } from './file.js';
import { PARAMETERS as ptcParameters, DESCRIPTIONS as ptcDescriptions, OUTPUT as ptcOutput } from './ptc.js';
import { SDK_CAPABILITIES } from './sdk.js';
export { SDK_CAPABILITIES, SDK_OUTPUT } from './sdk.js';
import { NATIVE_RESULT_PARAMETERS, NATIVE_RESULT_DESCRIPTION } from './result.js';
import { NATIVE_RESIDENT_RAW } from './profiles.js';
/** The published resident set, so `availability` cannot drift from the set a mount actually loads. */
const residentFileNames = new Set(NATIVE_RESIDENT_RAW);
// Preserve the published registration order independently of schema object key order.
const fileOrder = ['inspect_local_file', 'grep', 'glob', 'replace', 'write_file', 'edit_file', 'diff', 'stat', 'copy', 'move', 'remove', 'read_files', 'read_table', 'read_docx', 'read_pdf'];
const fileMutations = new Set(['replace', 'write_file', 'edit_file', 'copy', 'move', 'remove']);
const continuationReaders = new Set(['inspect_local_file', 'read_files', 'glob', 'grep', 'diff', 'read_table', 'read_docx', 'read_pdf']);
const observedReaders = new Set(['inspect_local_file', 'read_files']);
const allPresentations = Object.freeze(['native', 'ptc']);
export const FILE_CAPABILITIES = Object.freeze(fileOrder.map(rawName => Object.freeze({
    rawName, component: 'file', presentations: allPresentations,
    availability: residentFileNames.has(rawName) ? 'resident' : 'discoverable', mutates: fileMutations.has(rawName),
    concurrencySafe: !fileMutations.has(rawName),
    ptcAvailability: rawName === 'inspect_local_file' ? 'resident' : 'discoverable',
    supportsContinuation: continuationReaders.has(rawName), observesRead: observedReaders.has(rawName),
    parameters: fileParameters[rawName], description: fileDescriptions[rawName], output: fileOutput(rawName),
})));
export const PTC_CAPABILITIES = Object.freeze(Object.keys(ptcParameters).map(rawName => Object.freeze({
    rawName, component: 'ptc', presentations: rawName === 'result' ? allPresentations : Object.freeze(['ptc']),
    ...(rawName === 'result' ? { nativeProjection: { component: 'file', availability: 'discoverable', parameters: NATIVE_RESULT_PARAMETERS, description: NATIVE_RESULT_DESCRIPTION } } : {}),
    availability: 'resident', mutates: true, concurrencySafe: false,
    ptcAvailability: 'discoverable',
    supportsContinuation: rawName === 'result',
    parameters: ptcParameters[rawName], description: ptcDescriptions[rawName], output: ptcOutput,
})));
// The shell owns its host-dependent schema. Its name and ownership still come from this catalogue.
export const SHELL_CAPABILITIES = Object.freeze([Object.freeze({
        rawName: 'bash', component: 'shell', presentations: allPresentations,
        availability: 'resident', mutates: true, concurrencySafe: false,
    })]);
export const DISCOVERY_CAPABILITIES = Object.freeze([Object.freeze({
        rawName: 'discover_tools', component: 'discovery', presentations: Object.freeze(['native']),
        availability: 'resident', mutates: false, concurrencySafe: false,
        parameters: DISCOVERY_PARAMETERS, description: DISCOVERY_DESCRIPTION, output: DISCOVERY_OUTPUT,
    })]);
export const CAPABILITIES = Object.freeze([...FILE_CAPABILITIES, ...PTC_CAPABILITIES, ...SDK_CAPABILITIES, ...SHELL_CAPABILITIES, ...DISCOVERY_CAPABILITIES]);
const byName = new Map(CAPABILITIES.map(capability => [capability.rawName, capability]));
export function capability(rawName) { return byName.get(rawName); }
// Serialized schema cost of one owned name, in characters — the same formula the
// offline schema-cost probe uses ({ n, d, p, o }), so the two can be compared at +-0.
// Public names carry a four-character prefix on top of the raw name reported here.
// This is not surfaceCost(): that one measures a whole tool definition as UTF-8 bytes for
// the dev admission ledger. Here the question is how many characters of schema the model
// will carry after a load, so the measure is characters of the catalogue entry.
const schemaCharsCache = new Map();
export function capabilitySchemaChars(rawName) {
    const cached = schemaCharsCache.get(rawName);
    if (cached !== undefined)
        return cached;
    const entry = byName.get(rawName);
    if (!entry)
        return 0;
    const chars = JSON.stringify({ n: entry.rawName, d: entry.description, p: entry.parameters, o: entry.output }).length;
    schemaCharsCache.set(rawName, chars);
    return chars;
}
export function schemaCostChars(names) {
    // One schema enters the context once, however many times a program names it.
    let total = 0;
    for (const rawName of new Set(names ?? []))
        total += capabilitySchemaChars(rawName);
    return total;
}
export function capabilitiesFor(component) {
    return CAPABILITIES.filter(capability => capability.component === component);
}
export const FILE_TOOLS = Object.freeze(FILE_CAPABILITIES.map(capability => capability.rawName));
export const NATIVE_FILE_TOOLS = Object.freeze([...FILE_TOOLS, ...PTC_CAPABILITIES.filter(entry => entry.nativeProjection?.component === 'file').map(entry => entry.rawName)]);
// Derived, never listed twice: the legacy component host mounts this, the consumer mount reads
// NATIVE_RESIDENT_RAW, and both must name the same tools in the same order (F106). The filter keeps
// only published capabilities, so a typo in the authority list fails the invariant test instead of
// mounting a name that does not exist.
const publishedFileNames = new Set(FILE_CAPABILITIES.map(capability => capability.rawName));
export const NATIVE_RESIDENT_FILE_TOOLS = Object.freeze(NATIVE_RESIDENT_RAW.filter(rawName => publishedFileNames.has(rawName)));
export const FILE_MUTATIONS = Object.freeze(FILE_CAPABILITIES.filter(capability => capability.mutates).map(capability => capability.rawName));
export const PTC_TOOLS = PTC_CAPABILITIES.map(capability => capability.rawName);
export const IN_PROCESS_TOOLS = Object.freeze(SHELL_CAPABILITIES.map(capability => capability.rawName));
export const DISCOVERY_TOOL_NAME = DISCOVERY_CAPABILITIES[0].rawName;
export const CONTINUATION_TOOLS = Object.freeze([...FILE_CAPABILITIES, ...PTC_CAPABILITIES].filter(entry => entry.supportsContinuation).map(entry => entry.rawName));
export const OBSERVED_READ_TOOLS = Object.freeze(FILE_CAPABILITIES.filter(entry => entry.observesRead).map(entry => entry.rawName));
export const PTC_RESIDENT_TOOLS = Object.freeze([...FILE_CAPABILITIES, ...PTC_CAPABILITIES].filter(entry => entry.ptcAvailability === 'resident').map(entry => entry.rawName));
