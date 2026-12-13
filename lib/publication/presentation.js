/** Inspect public presentation before publishing a replacement. Inspection is
 * marked by exact context identity and never becomes a provider request. */
import { AsyncLocalStorage } from 'node:async_hooks';
const probes = new WeakSet();
/** Probe depth per asynchronous execution context, not per process: a probe that
 * is still awaiting a slow handler must not make an unrelated later change look
 * like our own, and a nested assembly must stay attributable to its outermost
 * probe. */
const ambient = new AsyncLocalStorage();
export function isPresentationProbe(context) { return probes.has(context); }
export async function inspectPresentation(prompt, scope, signal, modelSelection) {
    // Prompt variables such as {{model}} and {{provider}} read context.agent?.options and
    // context.modelSelection, so a probe assembled without them throws on every interpolation and
    // leaks a warning into the session. Every caller hands the agent in as the scope; carry it
    // rather than fabricate one, and forward the host's selection when the caller has it (#954).
    const agent = scope !== null && typeof scope === 'object' && scope.options !== null && typeof scope.options === 'object'
        ? scope : undefined;
    const context = { scope, signal, ...(agent ? { agent } : {}), ...(modelSelection === undefined ? {} : { modelSelection }) };
    probes.add(context);
    try {
        return await ambient.run((ambient.getStore() ?? 0) + 1, () => prompt.assemble(context));
    }
    finally {
        probes.delete(context);
    }
}
/** The host marks a PTC step with this section; its text says whether PTC text is actually present. */
export const PTC_ONLY_SECTION = 'tools:ptc-only';
/** A PTC step exposes exactly one tool, and that tool is `run_code`. */
export function isPtcTools(tools) {
    return tools.length === 1 && tools[0]?.name === 'run_code';
}
/** Every layer that only needs "is PTC text present" reads this one test. */
export function hasPtcSection(assembly) {
    return assembly.sections.some(section => section.name === PTC_ONLY_SECTION && Boolean(section.text.trim()));
}
/** The whole judgement a layer makes about one assembly: one `run_code` and PTC text. */
export function isPtcAssembly(assembly) {
    return isPtcTools(assembly.tools) && hasPtcSection(assembly);
}
/**
 * A step-less probe of a PTC scope.
 *
 * 0.3.0 renders the `tools:ptc-only` text per step, so an assembly built without one carries
 * the section with an empty string and {@link hasPtcSection} says no even for a PTC scope.
 * Where the step is genuinely absent the host's own definition still holds: exactly one tool,
 * and it is run_code. Real assemblies keep the strict text test.
 */
export function isPtcProbe(assembly) {
    if (isPtcAssembly(assembly))
        return true;
    return isPtcTools(assembly.tools ?? [])
        && assembly.sections.some(section => section.name === PTC_ONLY_SECTION);
}
const activationPresentations = new WeakMap();
/** One read-only mode probe per exact resolve context; never publishes or consumes selection. */
export async function activationIsPtc(prompt, context) {
    let pending = activationPresentations.get(context);
    if (!pending) {
        pending = inspectPresentation(prompt, context.agent, context.signal, context.modelSelection);
        activationPresentations.set(context, pending);
    }
    const assembly = await pending;
    return isPtcAssembly(assembly);
}
/**
 * A per-agent, per-revision memo for one presentation probe.
 *
 * The probe costs a whole `prompt.assemble`, and a PTC tool call asked it on every admitted
 * call (F282). The answer cannot change while the presentation revision holds, because every
 * `system-prompt/change` bumps it. Only **completed** answers are memoized: an in-flight probe can
 * nest into another assembly, and awaiting the outer promise from inside it would hang the call it
 * is answering. An answer is tagged with the revision it started under, so a change that lands
 * during the probe makes the next question recompute rather than trust it.
 * @param revision - reads the current revision.
 * @returns a function that asks `probe` at most once per agent and revision.
 */
export function revisionMemo(revision) {
    const answers = new WeakMap();
    return async (agent, probe) => {
        const at = revision();
        const known = answers.get(agent);
        if (known !== undefined && known.at === at)
            return known.value;
        const value = await probe();
        answers.set(agent, { at, value });
        return value;
    };
}
export async function isNativePresentation(prompt, scope, signal) {
    const assembly = await inspectPresentation(prompt, scope, signal);
    return !hasPtcSection(assembly);
}
