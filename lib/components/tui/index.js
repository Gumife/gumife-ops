import { createActivityStore, resolveActivityConfig } from '../../tui/activity.js';
import { containListener } from '../../lifecycle/contain.js';
import { publicationRecord } from '../../publication/publication-ledger.js';
import { createOpsPanel } from '../../tui/panel.js';
import { createAttentionStore } from '../../tui/attention.js';
import { retired as retiredLegacyRow } from '../../settings/legacy.js';
export { Config } from '../../settings/tui-config.js';
export const name = 'dsh-ops-tui';
export const inject = ['tuiPanels'];
export { resolveActivityConfig as resolveTuiConfig };
/**
 * The host-assigned id of this activation's panel, when the host can name it.
 *
 * `list()` returns host-prefixed ids, unlike `register()`'s disposer, but it is the only way to
 * learn the prefix. A host that does not implement it, or throws from it, must not take down a
 * panel that already registered: the badge simply never updates.
 * @param panels - the `tuiPanels` service.
 * @returns the id, or undefined when this host cannot report one.
 */
export function overviewPanelId(panels) {
    try {
        const listed = panels?.list?.();
        if (!Array.isArray(listed))
            return undefined;
        return listed.find(panel => typeof panel?.id === 'string' && panel.id.endsWith(':overview'))?.id;
    }
    catch {
        return undefined;
    }
}
export function apply(ctx, rawConfig) {
    if (retiredLegacyRow(ctx, 'tui'))
        return;
    const config = resolveActivityConfig(rawConfig);
    const panels = ctx.get('tuiPanels');
    const store = createActivityStore(config);
    const attention = createAttentionStore();
    const dispose = panels.register({ apiVersion: 1, id: 'overview', title: 'OPS', minColumns: 28,
        component: createOpsPanel(store, attention) });
    if (typeof dispose !== 'function') {
        attention.dispose();
        store.dispose();
        ctx.logger?.warn?.('dsh-ops: TUI panel API v1 registration was declined; OPS tools are unchanged.');
        publicationRecord({ kind: 'error', layer: 'ui', site: 'tui:panel', reason: 'declined', action: 'register' });
        return;
    }
    const panelId = overviewPanelId(panels);
    if (panelId === undefined)
        ctx.logger?.warn?.('dsh-ops: tuiPanels.list() did not name this activation\'s OPS panel; the unread badge stays off. OPS tools are unchanged.');
    const unsubscribe = attention.subscribe(() => {
        const alert = attention.snapshot();
        try {
            if (panelId)
                panels.badge(panelId, alert.unread ? { level: alert.level, unread: alert.unread } : null);
        }
        catch { /* A presentation failure cannot escape into the committed event observer. */ }
    });
    // Contained (F171): a store that throws must not abort the host's committed event observer.
    ctx.on('session/event', containListener('tui:event', (error, label) => {
        ctx.logger?.warn?.(`dsh-ops: ${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    }, (session, event) => {
        if (store.observe(session.id, event) && (event.type === 'tool/result' || event.type === 'tool/ptc-dispatch')) {
            attention.observe(store.snapshot(session.id).recent[0]);
        }
    }));
    ctx.effect(() => () => { unsubscribe(); dispose(); attention.dispose(); store.dispose(); });
}
