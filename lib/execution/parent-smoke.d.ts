/** Proves, once per mount, that a parent shell can start and answer one frame. */
/** Where the record goes; undefined when the caller is a test process or the writer is off. */
export declare function parentSmokeFile(env?: NodeJS.ProcessEnv, argv1?: string): string | undefined;
export declare function recordParentSmoke(record: object, file: string | undefined): void;
export declare function readParentSmoke(file: string | undefined): object | undefined;
/** Start one parent shell, say whether it lived, and end it either way. */
export declare function probeParentShell(options: object): Promise<Record<string, unknown>>;
export declare function mountParentSmoke(root: object, options?: object): void;
