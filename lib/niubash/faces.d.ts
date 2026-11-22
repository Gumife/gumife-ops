/** Command faces of the pinned Niubash payload: every command the multi-call binary answers.
 *  `env/false/kill/test/[/true` are answered argv0 without a shipped link; `jq` and `link` were removed
 *  from WinuxCmd and are deliberately absent so they never shadow a user's own tools.
 */
export declare const NIUBASH_FACES: readonly string[];
/** Digest of the face list, mixed into the prepared-runtime version key. */
export declare const NIUBASH_FACES_SHA256: string;
/** The multi-call binary every face dispatches to. */
export declare const NIUBASH_WINUXCMD = "winuxcmd/usr/bin/winuxcmd.exe";
/** Payload-relative path of one argv0 face. */
export declare const niubashFacePath: (face: string) => string;
