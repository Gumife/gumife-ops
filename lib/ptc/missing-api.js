/**
 * The load instruction a program actually needed, recovered from the failure it died on.
 *
 * A PTC step publishes only the APIs the model has loaded (plus the resident ones), so a
 * call to an unloaded name is an undefined property read: the program throws
 * `TypeError: tools.ops_glob is not a function` before its own try/catch can run, and the
 * model is left guessing whether the name is wrong or merely unloaded. The host hands the
 * full result to `tools/post-execute` (`dsh-tools/lib/pipeline.js:668`), so the answer can
 * be appended to the very result the model reads next.
 *
 * Every decision here is made from text: the program the model wrote and the result it got.
 * No host context, no registration, no schema cost, and anything unrecognised passes through.
 */

/**
 * Official host file tools and the OPS raw name that replaces them.
 *
 * Only names whose OPS replacement differs qualify. `glob`, `grep`, `stat`,
 * `read_files` and the rest keep their own spelling and differ only by the `ops_`
 * prefix, so they need no entry here.
 */
export const REPLACED_HOST_TOOLS = Object.freeze({
    read: 'inspect_local_file',
    read_file: 'inspect_local_file',
    write: 'write_file',
    edit: 'edit_file',
    ls: 'glob',
    list: 'glob',
});

/** The tool the loader is published as. Kept here so the text needs no host lookup. */
export const LOADER_NAME = 'load_sdk';

const MISSING = /TypeError: tools[.]([A-Za-z_$][A-Za-z0-9_$]*) is not a function/u;

/**
 * The tool name a failed program died on.
 * @param text - the result text the model will read.
 * @returns the name, or undefined when the text carries no such failure.
 */
export function missingApiName(text) {
    if (typeof text !== 'string' || text.length === 0)
        return undefined;
    const match = MISSING.exec(text);
    return match === null ? undefined : match[1];
}

/**
 * The raw names one program asked the loader for.
 *
 * Reads the tool list out of `ops_load_sdk({ tools: ["glob", "stat"] })` without
 * evaluating anything: the object may be built over several lines, quoted either way, and
 * appear more than once in one program.
 * @param code - the program text.
 * @returns the raw names it mentions, empty when the program never loads anything.
 */
export function loadedInProgram(code) {
    if (typeof code !== 'string' || code.length === 0)
        return [];
    const names = new Set();
    const calls = /ops_load_sdk\s*\(/gu;
    let call;
    while ((call = calls.exec(code)) !== null) {
        const open = code.indexOf('tools', call.index);
        if (open === -1)
            continue;
        const bracket = code.indexOf('[', open);
        if (bracket === -1 || bracket - open > 40)
            continue;
        const close = code.indexOf(']', bracket);
        if (close === -1)
            continue;
        for (const quoted of code.slice(bracket + 1, close).matchAll(/["'`]([^"'`]+)["'`]/gu))
            names.add(quoted[1].trim());
    }
    return [...names];
}

/**
 * The text a result would carry to the model: every text block, plus the error message.
 * @param result - a tool result.
 * @returns the readable text, empty when the result carries none.
 */
export function resultText(result) {
    const parts = [];
    if (Array.isArray(result?.content))
        for (const part of result.content)
            if (typeof part?.text === 'string' && part.text.length > 0)
                parts.push(part.text);
    if (typeof result?.error?.message === 'string' && result.error.message.length > 0)
        parts.push(result.error.message);
    return parts.join('\n');
}

/**
 * The text to match a failure against, and nothing when the call succeeded.
 *
 * A successful result also carries every text block the program printed, so a program that
 * reads a file quoting `TypeError: tools.ops_glob is not a function` — this module's own source,
 * its documentation, a test fixture — would otherwise be told it died on an unloaded name. Only
 * a failed call can have failed on one.
 * @param result - a tool result.
 * @returns the readable text of a failed result, empty for a successful one.
 */
export function failureText(result) {
    return result?.isError === true ? resultText(result) : '';
}

/** Quote one name for the text, so an empty or odd name cannot break the sentence. */
const shown = (name) => JSON.stringify(String(name));

/**
 * What to tell the model about the name its program failed on.
 * @param options - the program text, the result text, and what this step publishes.
 * @returns a notice to append, or undefined when this failure is not ours to explain.
 */
export function missingApiNotice(options) {
    const { text, code, known, resident } = options ?? {};
    const raw = missingApiName(text);
    if (raw === undefined)
        return undefined;
    const prefixed = raw.startsWith('ops_');
    const api = prefixed ? raw.slice(4) : raw;
    const publishable = known instanceof Set ? known : new Set(Array.isArray(known) ? known : []);
    const always = resident instanceof Set ? resident : new Set(Array.isArray(resident) ? resident : []);
    if (!prefixed) {
        const replaced = REPLACED_HOST_TOOLS[api];
        if (replaced === undefined)
            return undefined;
        return replacedNotice(raw, replaced, always.has(replaced));
    }
    if (!publishable.has(api))
        return undefined;
    const loaded = loadedInProgram(code);
    if (loaded.includes(api))
        return lateLoadNotice(raw, api);
    if (always.has(api))
        return undefined;
    return unloadedNotice(raw, api);
}

function replacedNotice(called, api, always) {
    const target = 'tools.ops_' + api;
    const text = always
        ? 'There is no tools.' + called + ' in this step: the OPS projection publishes that file API as ' + target + ', which is resident and needs no loading.'
        : 'There is no tools.' + called + ' in this step: the OPS projection publishes that file API as ' + target + '. Load it with tools.ops_load_sdk({ tools: [' + shown(api) + '] }) in an earlier program, then call ' + target + '.';
    return { api, kind: 'replaced', name: called, text };
}

function unloadedNotice(called, api) {
    const text = 'tools.' + called + ' is not loaded for this step, so the call throws before the program can catch it. Load it in an earlier program with tools.ops_load_sdk({ tools: [' + shown(api) + '] }); the selection takes effect on the next model step.'
        + ' Calling an unloaded name is an undefined property, not a tool error: .catch() around the call cannot see it.';
    return { api, kind: 'unloaded', name: called, text };
}

function lateLoadNotice(called, api) {
    const text = 'tools.' + called + ' was asked for in this same program, which is too late: tools.ops_load_sdk makes the selection visible on the next model step, so a call that follows it here still throws.'
        + ' Put the load in one program and the call in the next.';
    return { api, kind: 'late', name: called, text };
}

/**
 * Append the notice to a post-execute decision without touching the failure itself.
 * @param decision - the accepted decision produced by earlier handlers.
 * @param notice - what {@link missingApiNotice} returned.
 * @param result - the result being completed, whose content the model would otherwise read.
 * @returns a decision carrying one extra text block.
 */
export function withNotice(decision, notice, result) {
    if (!notice)
        return decision;
    const base = Array.isArray(decision?.content) ? decision.content
        : Array.isArray(result?.content) ? result.content : [];
    return { ...decision, content: [...base, { type: 'text', text: notice.text }] };
}
