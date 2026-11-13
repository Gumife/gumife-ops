/**
 * The per-call Niubash execution tree: a hardlink clone of the immutable
 * distribution, plus its stat-only verification.
 *
 * The old preparation copied 107.63 MiB and then materialized 153 argv0 faces by
 * copying `winuxcmd.exe` 153 times, writing 785.75 MiB per call. A clone by
 * `fs.link` writes no file data at all: every payload name and every face share
 * the one source inode. When the execution root lives on another volume (or the
 * filesystem refuses hardlinks) the whole tree falls back to `copyFile`, and the
 * execution receipt records which mode ran.
 *
 * Verification is stat-only. The compiled manifest authorizes bytes once, at
 * installation/selection time ({@link verifyNiubashTree} in the payload module);
 * a running call compares the path set, every file size, the directory set, the
 * read-only seal and stable file identities recorded at creation. Shared link
 * counts are diagnostic only: another call/host can add or remove hardlinks. It reads zero payload
 * bytes, which is what removes the old 1.85 GiB of SHA-256 per call. The
 * `NIUBASH_VERIFY=deep` escape hatch restores a full re-hash for operators who
 * want it.
 *
 * Every filesystem call is injected through {@link TreeOps}, so a synthetic tree
 * can prove hardlink cloning, EXDEV fallback, cancellation and every rejection
 * on a platform that cannot run the Windows payload itself.
 *
 * @module dsh-ops/niubash/execution-tree
 */
import fs from 'node:fs';
/** The filesystem calls cloning and verification need. */
export interface TreeOps {
    mkdir(directory: string): Promise<void>;
    readdir(directory: string): Promise<fs.Dirent[]>;
    lstat(file: string): Promise<fs.Stats>;
    link(source: string, target: string): Promise<void>;
    copyFile(source: string, target: string): Promise<void>;
    readFile(file: string): Promise<string>;
    rm(directory: string): Promise<void>;
}
export declare const nodeTreeOps: TreeOps;
/** `hardlink` when the clone shares source inodes, `copy` after an EXDEV fallback. */
export type CloneMode = 'hardlink' | 'copy';
/** What the execution tree must contain, in relative-path terms. */
export interface TreeInventory {
    /** Immutable distribution files: relative path -> expected byte size. */
    files: Readonly<Record<string, number>>;
    /** argv0 faces: target relative path -> the relative file it is linked from. */
    derived: Readonly<Record<string, string>>;
    /** Directories the payload itself owns. */
    directories: readonly string[];
    /** Fresh writable state directories created for this call only. */
    stateDirectories: readonly string[];
    /** Additional immutable files copied from the source (its provenance receipt). */
    extra: readonly string[];
}
export interface CloneRequest extends TreeInventory {
    /** The verified source payload root. */
    source: string;
    /** The fresh, empty execution root. */
    root: string;
    /**
     * Share the immutable payload's inodes. A tree placed below a directory the
     * host sandbox labels (the workspace) must pass `false`: an inheritable
     * mandatory label applied to that tree would otherwise reach the payload's
     * shared file objects and make every later executable image run Low.
     */
    hardlink?: boolean;
    signal?: AbortSignal;
    ops?: Partial<TreeOps>;
}
/** Why the hardlink fast path was abandoned. */
export interface CloneFallback {
    /** The errno code of the first failed `link` (`EXDEV`, `EPERM`, …), or `unknown`. */
    code: string;
    /** The first failed operation's message, kept for the execution receipt. */
    detail: string;
}
/** The created tree, recorded for the stat-only check that runs before spawn. */
export interface CloneResult {
    mode: CloneMode;
    /** Expected byte size for every relative path in the tree. */
    sizes: Record<string, number>;
    /** Stable file identity per relative path; unlike nlink this survives sibling clones. */
    identities: Record<string, FileIdentity>;
    /** Observed link counts (diagnostic for shared inodes, invariant only for private copies). */
    links: Record<string, number>;
    /** File data actually written into the tree; zero for a hardlink clone. */
    dataBytes: number;
    /** Present when the tree was rebuilt with copies; says why the fast path failed. */
    fallback?: CloneFallback;
}
/**
 * Clone the immutable distribution into `root`, materialize the argv0 faces and
 * create the writable state directories. Returns the sizes and link counts the
 * later stat-only check must see, plus the clone mode and copied data bytes.
 */
export declare function cloneExecutionTree(request: CloneRequest): Promise<CloneResult>;
/** One stat-only walk of a tree, rejecting links and special files. */
export interface TreeListing {
    files: Map<string, fs.Stats>;
    directories: string[];
}
export interface TreeReadOptions {
    signal?: AbortSignal;
    ops?: Partial<TreeOps>;
}
export declare function readTree(root: string, options?: TreeReadOptions): Promise<TreeListing>;
/** The filesystem identity of a file, not its process-global hardlink count. */
export interface FileIdentity {
    dev: number;
    ino: number;
}
/** What a stat-only verification expects to see. */
export interface TreeExpectation {
    /** Expected byte size per relative file path. */
    sizes: Readonly<Record<string, number>>;
    /** Stable identity per relative file path, including hardlinked payload members. */
    identities?: Readonly<Record<string, FileIdentity>>;
    /** Expected link counts for private files only; shared counts change across calls/hosts. */
    links?: Readonly<Record<string, number>>;
    /** The complete allowed directory set, relative to the root. */
    directories: readonly string[];
    /** Whether every file must have lost its write bits. */
    sealed: boolean;
}
export interface TreeVerifyRequest extends TreeExpectation {
    root: string;
    signal?: AbortSignal;
    ops?: Partial<TreeOps>;
}
/**
 * Compare a tree with a recorded expectation without reading one payload byte:
 * path set, sizes, directory set, seal, identities and private link counts only. Every deviation is
 * fail-closed; the caller does not retry a changed tree.
 */
export declare function verifyTreeStat(request: TreeVerifyRequest): Promise<void>;
/**
 * Confirm the recorded execution receipt still names this exact tree. The
 * receipt is metadata, so reading it does not weaken the stat-only promise.
 */
export declare function verifyExecutionReceipt(root: string, name: string, expected: Record<string, unknown>, options?: {
    ops?: Partial<TreeOps>;
}): Promise<void>;
