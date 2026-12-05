import { resolveShells } from '../shells.js';
import { mountSessionBash } from '../session-shells.js';
import { mountWorkspacePreparation } from '../workspace-preparation.js';
import { mountNative } from '../publication/native.js';
import { mountReplacements } from '../publication/replacements.js';
import { mountDiscovery } from '../discovery/controller.js';
import { mountPtc } from '../publication/ptc.js';
import { NATIVE_RESIDENT_RAW } from '../capabilities/profiles.js';
import { BASH_TOOL, publicToolName } from '../policy.js';
import { BASH_PROMPT_SECTION, renderBashGuidance, renderBashUnavailable } from '../shells/prompt.js';
import { mountJobWaitGuidance, mountLongSleepDenial } from '../shells/job-wait-guidance.js';
import { mountProgramPauseDenial } from '../shells/program-pause-guard.js';
import { mountSpillRetention } from '../shells/spill-retention-runtime.js';
import { spillRetentionConfig } from '../shells/spill-retention.js';
export function mountConsumer(ctx, plan) {
    const { gate, core } = plan;
    let renderShellGuidance = () => '';
    // A shell slot whose executor never resolved must never hide the official tools it was
    // going to replace (#962): the replacement would advertise a counterpart that cannot run.
    let bashUnavailable = false;
    // The shell slot's own publish entry, captured when its layer mounts. It is the only
    // code allowed to put bash back: the PTC loader can trigger a pass but never supply
    // the host-owned schema. Absent when the slot publishes no bash at all.
    let reloadBash;
    const shellOwnsGuidance = (agent) => Boolean(core.extraGuidance.trim()) && Boolean(renderShellGuidance(agent));
    if (plan.shell) {
        // Host subprocess spills outlive the call that produced them upstream, so the
        // row that publishes the shell also owns one bounded retention runtime.
        const releaseSpillRetention = mountSpillRetention(spillRetentionConfig(core), {
            report: message => ctx.logger?.warn?.(message),
        });
        ctx.effect(() => () => releaseSpillRetention(), 'dsh-ops: spill retention');
        if (process.platform === 'win32')
            mountWorkspacePreparation(ctx);
        const shells = resolveShells(core);
        // Resolved once at mount: a slot whose executor never resolved publishes no tool at all, so the
        // section below has to report that instead of rendering nothing for the whole session.
        const bashResolution = shells.bash;
        bashUnavailable = !bashResolution.available;
        ctx.inject(['tools'], inner => { reloadBash = mountSessionBash(inner, core, shells, gate)?.reloadBash; });
        // Denials are behaviour, not guidance: they stay mounted with promptPolicy off, because
        // silencing the routing text must not silently re-enable a five-second wait.
        ctx.inject(['tools'], inner => {
            mountLongSleepDenial(inner, plan.id, gate);
            mountProgramPauseDenial(inner, plan.id, gate);
        });
        if (core.promptPolicy)
            ctx.inject(['tools', 'systemPrompt'], inner => {
                mountJobWaitGuidance(inner, plan.id, gate);
                let active = true;
                inner.effect(() => () => { active = false; }, 'dsh-ops: Bash guidance lifetime');
                // Every consumer of this slot shares one extra-guidance block, so the notice and the normal
                // guidance must deliver it the same way: exactly once, whichever branch wins.
                const withExtra = (text) => [text, core.extraGuidance.trim()].filter(Boolean).join('\n\n');
                renderShellGuidance = agent => {
                    if (!active || !agent || !gate.allows(agent))
                        return '';
                    const definition = inner.get('tools')?.get(BASH_TOOL, agent);
                    if (!definition)
                        return bashResolution.available ? '' : withExtra(renderBashUnavailable(bashResolution.source, bashResolution.detail));
                    const background = Object.hasOwn(definition.parameters.properties ?? {}, 'run_in_background');
                    return withExtra(renderBashGuidance(background));
                };
                inner.effect(() => inner.systemPrompt.section({ name: `${BASH_PROMPT_SECTION}:${plan.id}`, order: inner.systemPrompt.getSectionOrder('TOOL_BASH'), interpolate: false,
                    text: context => renderShellGuidance(context.agent ?? context.scope),
                }), 'dsh-ops: consumer Bash guidance');
            });
    }
    // The PTC publisher answers "is this agent served by us" for the replacement layer
    // below (#29db05c5); without a PTC projection there is nothing to ask.
    let ptcPublication;
    if (plan.presentation === 'native') {
        const residents = plan.files && plan.residentTools ? (plan.residentNames ?? NATIVE_RESIDENT_RAW) : [];
        const nativeOwnsGuidance = residents.length
            ? mountNative(ctx, core, { id: plan.id, tools: residents, section: plan.section, gate, extraGuidanceOwner: shellOwnsGuidance })
            : () => false;
        if (plan.discovery || plan.native.alwaysLoaded.length || plan.external.allowed.length)
            mountDiscovery(ctx, { ...plan.native, enabled: plan.discovery }, { ...gate, guidance: core.promptPolicy, extraGuidance: core.extraGuidance,
                extraGuidanceOwner: agent => shellOwnsGuidance(agent) || nativeOwnsGuidance(agent),
                residentTools: () => residents.map(publicToolName), external: plan.external });
    }
    else if (plan.files)
        ptcPublication = mountPtc(ctx, plan.ptc, { ...gate, guidance: core.promptPolicy, resident: gate.typedDiscovery ? false : plan.residentTools, dynamic: plan.discovery,
            recoverBash: plan.shell ? (agent, signal) => reloadBash?.(agent, signal) ?? Promise.resolve(false) : undefined });
    // Exact-name discovery never hides an official tool: the directory tells the model
    // which OPS call to select, and a hidden second name for the same capability would
    // only make the prompt disagree with the tool table.
    if (plan.replaceOfficial && !gate.typedDiscovery)
        mountReplacements(ctx, { id: plan.id, targets: plan.replacementTargets, gate, keepOfficial: () => bashUnavailable, ptc: ptcPublication });
}
