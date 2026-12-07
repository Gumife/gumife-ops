/**
 * Built-in file publication defaults, independent of any preset identity.
 *
 * This is the single authority for "which file tools a native profile mounts resident": the
 * consumer mount reads it directly, and `registry.js` derives its `NATIVE_RESIDENT_FILE_TOOLS`
 * from it so the legacy component host mounts the same set. The two entries used to disagree —
 * the derived list held `read_files` alone, so the legacy host started with one eager tool while
 * every other mount started with the read/glob/grep trio, and neither name said which was true.
 */
export const NATIVE_RESIDENT_RAW = Object.freeze(['inspect_local_file', 'glob', 'grep']);
export const SHELL_OFFICIAL_NAMES = Object.freeze(['pwsh', 'pwsh_persistent']);
