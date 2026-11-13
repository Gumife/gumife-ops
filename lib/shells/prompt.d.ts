export declare const BASH_PROMPT_SECTION = "dsh-ops:tool-bash";
/** Describe the executor honestly without changing the host's OS identity. */
export declare function bashOperationDescription(platform?: string): string;
/** Cross-call guidance belongs only to a scope that can actually call OPS Bash. */
export declare function renderBashGuidance(background: boolean, platform?: string): string;
