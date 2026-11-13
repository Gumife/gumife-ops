/**
 * Read-only sealing of the immutable Niubash payload.
 *
 * A per-call execution tree is a hardlink clone: every name in it shares one
 * immutable inode with the source payload. Sealing therefore protects the
 * shared inode, not only the execution names:
 *
 * · `chmod` removes every write bit. On Windows this toggles the READONLY
 *   attribute, the only mode bit Node exposes there; a writable file whose
 *   hardened ACL was cleared still cannot be deleted while READONLY is set.
 * · On Windows one recursive `icacls` invocation additionally denies the write
 *   rights (FILE_WRITE_DATA, FILE_APPEND_DATA, FILE_WRITE_ATTRIBUTES) and the
 *   delete rights (DELETE, FILE_DELETE_CHILD) to Everyone. WRITE_DAC is left
 *   alone, so the owner can always unseal, delete or upgrade. Invoking icacls
 *   once for the tree instead of once per file matters: 313 files would be
 *   thousands of milliseconds of process creation per call.
 *
 * Sealing degrades explicitly. When `icacls` is unavailable or fails, the
 * READONLY attribute is still applied and the caller records the degraded level
 * and the diagnostics in the execution receipt instead of failing silently.
 *
 * Sealing applies to the shared inode, so every removal path must unseal first:
 * {@link removeSealedTree} for disposal and {@link unsealDirectorySync} for
 * provisioning, `--force` replacement, upgrade and uninstall.
 *
 * @module dsh-ops/niubash/seal
 */
import fs from 'node:fs';
/** How strongly an immutable file was sealed. */
export type SealLevel = 'readonly+acl' | 'readonly';
/** The outcome of one sealing pass, recorded in the execution receipt. */
export interface SealResult {
    level: SealLevel;
    diagnostics: string[];
}
/** The filesystem calls sealing needs, injectable so a synthetic tree can test it. */
export interface SealFileOps {
    chmod(file: string, mode: number): Promise<void>;
    lstat(file: string): Promise<fs.Stats>;
}
export declare const nodeSealOps: SealFileOps;
/** Runs one batched icacls invocation; returns its diagnostics (empty on success). */
export type AclRunner = (args: readonly string[]) => Promise<readonly string[]>;
export interface SealOptions {
    /** Defaults to `process.platform`; a test can name `win32` to exercise the ACL path. */
    platform?: NodeJS.Platform;
    /** Whether to apply the Windows deny ACL. Defaults to true on Windows. */
    acl?: boolean;
    ops?: Partial<SealFileOps>;
    runAcl?: AclRunner;
}
export interface SealTreeRequest extends SealOptions {
    /** The execution root: one recursive deny covers every object below it. */
    root: string;
    /** Every immutable file that must lose its write bits. */
    files: readonly string[];
    /** Directories that must stay writable after the recursive deny (state dirs and the root). */
    writableDirectories?: readonly string[];
}
/** Whether a mode carries no write bit (the READONLY attribute on Windows). */
export declare function isSealedMode(mode: number): boolean;
/**
 * Make every named file read-only, deduplicated by inode so the 153 argv0 faces
 * sharing `winuxcmd.exe` cost one chmod instead of 153.
 */
export declare function sealReadOnly(files: readonly string[], options?: SealOptions): Promise<void>;
/** Give the write bit back to every named file; a file that is already writable is left alone. */
export declare function unsealFiles(files: readonly string[], options?: SealOptions): Promise<void>;
/**
 * Seal one execution tree: chmod every immutable file, then (on Windows) deny
 * write and delete rights across the tree in one icacls call and re-open only
 * the writable state directories and the root the receipt is written into.
 */
export declare function sealTree(request: SealTreeRequest): Promise<SealResult>;
/**
 * Remove the deny ACL (when asked) and give every regular file below `directory`
 * its write bit back. Symlinks are never followed and never chmodded. The
 * diagnostics of the ACL step are returned for logging.
 */
export declare function unsealTree(directory: string, options?: SealOptions): Promise<string[]>;
/**
 * Unseal and delete one execution tree, retrying once after a fresh unseal pass
 * when the first removal fails (a Windows handle or an antivirus scanner can
 * hold a name for a moment). A missing tree is a successful cleanup.
 */
export declare function removeSealedTree(directory: string, options?: SealOptions): Promise<void>;
/**
 * Synchronous best-effort unseal, for the provisioning/uninstall paths that must
 * clear the shared inode's read-only attribute before replacing or deleting a
 * payload. Failures surface through the subsequent rm/rename error.
 */
export declare function unsealDirectorySync(directory: string, options?: {
    platform?: NodeJS.Platform;
}): void;
/** Reserve a tree before cloning so sibling disposal cannot unseal it mid-preparation. */
export declare function retainShared(key: string, root: string): Promise<void>;
/** Seal one execution tree and count it against the shared payload's live trees. */
export declare function sealShared(key: string, request: SealTreeRequest): Promise<SealResult>;
/** Release one execution tree; the last release unseals and removes every deferred tree. */
export declare function releaseShared(key: string, root: string, options?: SealOptions): Promise<void>;
