/** The verified per-call tree handed to the shell layer. */
export interface NiubashRuntime {
    file: string;
    env: NodeJS.ProcessEnv;
    /** Stat-only recheck immediately before spawn (full hashes only under NIUBASH_VERIFY=deep). */
    verify(): Promise<void>;
    /** Re-apply the read-only seal after a test or an operator unsealed the tree. */
    seal(): Promise<void>;
    /** Clear the seal so a caller may inspect or delete the shared inodes. */
    unseal(): Promise<void>;
    dispose(): Promise<void>;
}
export declare function isNiubashExecutable(file: string): boolean;
/**
 * Compare two already-reduced volume roots.
 *
 * A path can only prove a shared volume when both roots are the same real drive
 * root (or POSIX `/`). A UNC share or an extended-length prefix never matches the
 * drive pattern, so it is treated as same-volume only when the roots are literally
 * identical: that keeps the caller from inventing a root on a network share.
 * Exported so a test can prove the rule with synthetic roots on any platform.
 */
export declare function sameVolumeRoots(left: string, right: string): boolean;
/**
 * Whether two paths share a volume — the precondition `fs.link` needs.
 *
 * A directory mounted from a second volume below the same drive letter still
 * reads as same-volume here; the clone then falls back to `copy`, which costs time
 * but never correctness.
 */
export declare function sameVolume(left: string, right: string): boolean;
/**
 * Where a per-call execution tree goes when the temp directory is on another
 * volume. `rootOf` is injectable so a test can prove the decision with synthetic
 * drive roots instead of depending on the machine's real layout.
 *
 * The directory name is fixed and readable. Separating accounts by name bought
 * nothing: the ownership check already rejects a directory this account does not
 * own, and a hashed account name would only hide a user name the profile path
 * (`C:\Users\<name>`) already shows in plain text — while making the directory
 * unreadable to whoever has to debug a leftover tree.
 */
export declare function executionRootFor(source: string, temporary: string, rootOf?: (pathname: string) => string): string;
/**
 * The parent directory the per-call execution tree is created below.
 *
 * `DSH_OPS_EXEC_ROOT` moves it to an antivirus allow-list or a specific volume
 * (issue #715) and always wins when set. Otherwise the OS temporary directory
 * is used — **unless the payload lives on another volume**: `fs.link` then fails
 * with `EXDEV` and the clone silently falls back to copying 786 MiB per call.
 * In that case a private directory on the payload's volume is returned, so the
 * default configuration still takes the hardlink path.
 *
 * Whether the returned directory can actually be created is decided by
 * {@link ensureExecutionRoot}, which falls back to `os.tmpdir()` only when this
 * function derived the root itself.
 */
export declare function niubashExecutionRootParent(env?: NodeJS.ProcessEnv, source?: string): string;
/** Whether `NIUBASH_VERIFY=deep` asks for the per-call full re-hash escape hatch. */
export declare function niubashDeepVerification(env?: NodeJS.ProcessEnv): boolean;
/**
 * Whether two paths name the same directory, folding case on Windows.
 *
 * `realpath` is consulted first because a symbolic link is enough to hide the
 * identity: macOS reports its temp directory as `/var/folders/...` while `/var`
 * links to `/private/var`, so a string comparison would call the very same
 * directory two different roots.
 */
export declare function isSameDirectory(left: string, right: string): Promise<boolean>;
export interface NativeShellRuntime {
    file: string;
    env: NodeJS.ProcessEnv;
}
/** Verify the immutable source on every selection and invocation, never an mtime cache or receipt. */
export declare function verifiedNiubash(file: string, inheritedPath?: string): NativeShellRuntime;
/**
 * Each call gets a new, verified execution clone: upstream startup must not
 * mutate package/home sources. The clone is hardlinked from the immutable
 * payload (zero copied data bytes) and sealed read-only while the command runs;
 * only the six documented state directories are writable. Verification before
 * spawn is stat-only unless `NIUBASH_VERIFY=deep` explicitly asks for hashes.
 * No execution copy is reused or trusted after a command. The outer host still
 * owns confinement.
 */
/** Who the execution tree must not share inodes with, when the caller knows it. */
export interface PrepareNiubashOptions {
    /**
     * The session workspace root. A root below it must clone by copy: the host
     * sandbox labels the workspace tree with an inheritable Low mandatory label,
     * and a hard-linked payload would export that label onto the shared inode, so
     * every later executable image would run at Low integrity — including full
     * access, which must not be confined.
     */
    workspaceRoot?: string;
}
export declare function prepareNiubash(file: string, inheritedPath: string | undefined, signal: AbortSignal, options?: PrepareNiubashOptions): Promise<NiubashRuntime>;
/** Cleanup is diagnostic only: it must never replace a command's outcome. */
export declare function disposeNiubash(dispose: (() => Promise<void>) | undefined, warn: (message: string) => void): Promise<void>;
/** Immutable distribution locations; generated execution state lives only in per-call temp trees. */
export declare function niubashCandidates(bundleRoot: string, env: NodeJS.ProcessEnv): {
    file: string;
    source: string;
}[];
