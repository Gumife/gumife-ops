/** Compatibility re-export: the sink moved to lib/publication/publication-ledger.js when it
 * stopped being the shell's private file and started carrying every publication layer.
 * Import from the new path in new code; this file exists so the shell layer keeps one import.
 */
export { publicationTarget, createPublicationLog, publicationRecord, publicationLogPath, sessionIdOf, PUBLICATION_LOG_ENV, LEGACY_PUBLICATION_LOG_ENV, PUBLICATION_LOG_LIMIT, LAYERS, REASONS } from '../publication/publication-ledger.js';
