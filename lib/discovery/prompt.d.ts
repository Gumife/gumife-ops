import type { NativeCatalogEntry } from './catalog.js';
export declare const NATIVE_DIRECTORY_LIMIT = 20;
/** Native only: callers must verify the actual loader is visible in this assembly. */
export declare function renderNativeDirectory(catalog: readonly NativeCatalogEntry[]): string;
