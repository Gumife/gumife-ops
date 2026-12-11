/**
 * The environment an acceptance script is allowed to inherit.
 *
 * A verify script runs unattended at a turn boundary and its tail is pasted into the steer text,
 * which the model then reads. Handing it the host's whole environment turns that into a leak path:
 * one `env` in the script and every API key lands in the transcript. The script needs PATH, a home
 * directory and its own tool flags - not the operator's credentials.
 *
 * Two classes are removed, for different reasons:
 * - credentials, by name (`*_KEY`, `*TOKEN*`, `*SECRET*`, `AWS_*`, ...) or by shape (a URL with a
 *   userinfo part, a connection string with `Password=`);
 * - interpreter hijacks, variables that make a child load code the operator did not intend
 *   (`NODE_OPTIONS`, `BASH_ENV`, `LD_PRELOAD`, `GIT_SSH_COMMAND`, `BASH_FUNC_*`), because the
 *   acceptance script is the one process whose output is trusted.
 *
 * `DSH_OPS_*` survives: those name state directories for this plugin, and stripping them would change
 * which ledger a nested tool writes to. Every other `DSH_*` variable is treated as a credential.
 */

/** Names that mean 'this value authenticates something'. */
const SECRET_NAME = /KEY|PASSWORD|PASSWD|PASSPHRASE|SECRET|TOKEN|CREDENTIAL|COOKIE|JWT|OAUTH|WEBHOOK|CONN(?:ECTION)?_?STR|(^|_)PASS($|_)|_PWD($|_)|(^|_)PAT($|_)|(^|_)AUTH(?!OR(_|$))/i;

/** Vendor prefixes whose whole namespace is credentials or package-manager tokens. */
const SECRET_PREFIX = /^(DSH_|AWS_|GITHUB_|GH_|NPM_CONFIG_|AZURE_DEVOPS_)/i;

/** This plugin's own configuration: kept, or a nested tool would write somewhere else. */
const KEEP_PREFIX = /^DSH_OPS_/i;

/** `scheme://user:password@host` - the credentials are inside the value, not its name. */
const URL_WITH_CREDENTIALS = /[a-z][a-z0-9+.-]*:\/\/[^/\s@]+@/i;

/** Azure/SQL style connection strings. */
const CONN_STR_SECRET = /(?:^|;)\s*(?:AccountKey|SharedAccessSignature|Password|Pwd)\s*=/i;

/** Variables that make a child load code the operator did not ask for. */
const EXEC_HIJACK = /^(NODE_OPTIONS|NODE_PATH|NODE_REPL_EXTERNAL_MODULE|BASH_ENV|ENV|PROMPT_COMMAND|PS4|SHELLOPTS|BASHOPTS|CDPATH|LD_PRELOAD|LD_AUDIT|LD_LIBRARY_PATH|DYLD_LIBRARY_PATH|DYLD_INSERT_LIBRARIES|PYTHONPATH|PYTHONHOME|PYTHONSTARTUP|GIT_CONFIG_GLOBAL|GIT_CONFIG_SYSTEM|GIT_CONFIG_COUNT|PERL5OPT|RUBYOPT|GIT_CONFIG_PARAMETERS|GIT_SSH_COMMAND|GIT_SSH|GIT_DIR|GIT_WORK_TREE|GIT_EXTERNAL_DIFF|GIT_PAGER|GIT_EXEC_PATH|GIT_ASKPASS|DOTNET_STARTUP_HOOKS|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS)$/i;

/**
 * Why one variable would be removed, or undefined to keep it.
 * @param name - the variable name.
 * @param value - its value, for the checks that look inside.
 * @returns {'exec' | 'secret' | undefined} the category.
 */
export function scrubReason(name, value = '') {
    const key = String(name);
    // A DSH_OPS_ variable that names a secret is a secret first: the prefix exception
    // exists so nested tools find their state directory, not so credentials survive.
    if (SECRET_NAME.test(key) || (!KEEP_PREFIX.test(key) && SECRET_PREFIX.test(key)))
        return 'secret';
    if (KEEP_PREFIX.test(key))
        return undefined;
    if (EXEC_HIJACK.test(key) || /^BASH_FUNC_/i.test(key))
        return 'exec';
    const text = String(value);
    if (SECRET_PREFIX.test(key) || SECRET_NAME.test(key))
        return 'secret';
    if (URL_WITH_CREDENTIALS.test(text) || CONN_STR_SECRET.test(text))
        return 'secret';
    return undefined;
}

/**
 * A copy of `env` with credentials and interpreter hijacks removed.
 * @param env - the source environment, `process.env` by default.
 * @returns {Record<string, string>} what the acceptance script may see.
 */
export function scrubbedEnv(env = process.env) {
    const out = {};
    for (const [key, value] of Object.entries(env)) {
        if (value === undefined)
            continue;
        if (scrubReason(key, value) !== undefined)
            continue;
        out[key] = value;
    }
    return out;
}
