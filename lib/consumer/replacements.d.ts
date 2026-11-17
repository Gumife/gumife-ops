export declare function replacementTargets(files: boolean, hidePwsh: boolean, platform?: NodeJS.Platform): ReadonlyMap<string, string>;
export declare function ptcFileTargets(allowedTools: readonly string[], options?: {
    resident?: boolean;
    dynamic?: boolean;
}): ReadonlyMap<string, string>;
