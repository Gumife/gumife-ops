/** Keep a rejected row configuration visible instead of silent.
 *
 * A bundle row whose config fails validation throws inside `apply`, and the host unloads the
 * whole row with it: the label disappears, every tool it published goes with it, and the only
 * trace is a host-side error nobody reads. The session then sees an agent that quietly stopped
 * using `ops_bash` and reaches for whatever native tool is left (#1049, 11-17 21:11).
 *
 * This module owns the two halves of the answer: one ledger row naming the failed layer, and a
 * once-per-session step-tail notice that says the shell tools are gone and why. Both run on the
 * failure path they describe, so nothing here throws.
 */
import { publicationRecord } from '../publication/publication-ledger.js';
import { containListener } from '../lifecycle/contain.js';
import { registerStepTailProvider } from '../prompt-injection/index.js';

export const CONFIG_FAILURE_ID = 'dsh-ops:config-failure';
export const CONFIG_FAILURE_REVISION = '1';
/** The reason is clipped before it enters durable history; a stack trace has no place there. */
const REASON_LIMIT = 400;

/** The first line of the failure reason, clipped and trimmed. */
export function configFailureReason(error) {
    const message = error instanceof Error ? error.message : String(error ?? '');
    const first = message.split(/\r?\n/)[0].trim();
    return first.length > REASON_LIMIT ? first.slice(0, REASON_LIMIT) + '...' : first;
}

/** What the session is told: the consequence first, the cause second, the fallback last. */
export function configFailureText(error) {
    return 'The local ops tool set did not mount: this plugin\'s configuration failed validation and the whole row was unloaded. Use pwsh for shell work until the configuration is fixed and the host restarted. Reason: ' + configFailureReason(error);
}

/** Record the rejected configuration; a sink failure never replaces the error being reported. */
export function recordConfigFailure(error, record = publicationRecord) {
    try {
        record({ kind: 'error', layer: 'config', site: 'config:apply', reason: 'config-invalid' });
    }
    catch {
        // The ledger declines to write on its own failure path; the caller still gets the text.
    }
    return configFailureText(error);
}

/**
 * Whether this session already carries the notice, read from its own surface.
 *
 * A provider cannot latch on the value it returned: a batch can be withdrawn before admission,
 * and that would silence the notice for the whole session without a trace. Reading the surface
 * back is the same rule the batching lesson uses. An unreadable surface counts as undelivered:
 * saying it twice is better than a session that never learns its tools are missing.
 */
export function configNoticeLanded(session, id = CONFIG_FAILURE_ID) {
    try {
        const nodes = session && session.surface && Array.isArray(session.surface.nodes) ? session.surface.nodes : undefined;
        if (!nodes)
            return false;
        for (const seq of nodes) {
            const event = typeof session.eventAt === 'function' ? session.eventAt(seq) : undefined;
            const data = event && event.data;
            const source = data && data.source;
            if (source && source.kind === 'dsh-ops:step-tail' && source.contributor === id)
                return true;
        }
    }
    catch {
        // Treated as undelivered, by the rule above.
    }
    return false;
}

/**
 * Mount a notice-only fiber in place of the rejected row.
 *
 * The row cannot publish any tool, but it can still speak: every agent gets a step-tail provider
 * that stays silent once the notice has landed. Agents that exist before this fiber mounts are
 * attached too, because a rejected reload usually has live sessions behind it.
 * @param root - the row's plugin context.
 * @param error - the rejected configuration error.
 * @param deps - injection seam for tests; production passes nothing.
 */
export function mountConfigFailureNotice(root, error, deps = {}) {
    const register = deps.registerStepTailProvider ?? registerStepTailProvider;
    const text = configFailureText(error);
    root.plugin({
        name: 'dsh-ops/config-failure-notice',
        apply(ctx) {
            const attach = (agent) => {
                try {
                    register(ctx, agent, {
                        id: CONFIG_FAILURE_ID,
                        revision: CONFIG_FAILURE_REVISION,
                        provide() { return configNoticeLanded(agent.session) ? undefined : text; },
                    });
                }
                catch {
                    // One agent that cannot be attached must not hide the notice from the rest.
                }
            };
            // Contained (F171): a failing notice must not abort the serial creation dispatch.
            ctx.on('agent/created', containListener('config:attach', (error, label) => {
                ctx.logger?.warn?.(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
            }, ({ agent }) => { attach(agent); }));
            for (const agent of ctx.get('agents')?.list() ?? [])
                attach(agent);
        },
    });
}
