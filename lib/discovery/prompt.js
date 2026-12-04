/** Native discovery is keyword-driven; schemas carry selection semantics. */
import { DISCOVERY_TOOL_NAME } from '../capabilities/registry.js';
import { publicToolName } from '../policy.js';
import { queryTerms } from './ranking.js';
/** Words the metadata actually carries, so a miss can name one. */
const EXAMPLES = 'pdf, table, grep, read, write, diff';
/** Native only: callers must verify the actual loader is visible in this assembly. */
export function renderNativeDirectory(catalog) {
    return catalog.some(row => row.state === 'discoverable')
        ? `Find on-demand tools with ${publicToolName(DISCOVERY_TOOL_NAME)} using task keywords or "select:exact_tool_name".` : '';
}
/** What an empty result means. A query with no ASCII word cannot match English metadata at all,
 * so it gets told that instead of being asked to refine a query the matcher never looked at. */
export function missMessage(query) {
    if (query.startsWith('select:'))
        return `No selectable capability is named "${query.slice(7).trim()}" in this scope; ${publicToolName(DISCOVERY_TOOL_NAME)} lists the ones it allows.`;
    if (queryTerms(query).length === 0)
        return `No capability matched "${query}": capability metadata is English, so a query needs an English word. Retry with one such as ${EXAMPLES}, or "select:exact_tool_name".`;
    return 'No allowed, implemented capability matched. Refine the query; unavailable formats cannot be activated.';
}
