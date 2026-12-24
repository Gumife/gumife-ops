/**
 * The `residentRun`-shaped adapter in front of `createPersistentShell`.
 *
 * Same answer contract as `createResidentBash().run(seed)`, so the executor needs no
 * knowledge of it: `{ exitCode, stdout, stderr, timedOut, cancelled }` or
 * `{ unsupported }`, which makes the caller fall back to the host spawn exactly as it
 * does today. Only `bash -c <command>` is served; script files and wrapped argv are
 * declined on purpose rather than guessed at.
 *
 * @module dsh-ops/shells/persistent-bash
 */
import { statSync } from 'node:fs';
import os from 'node:os';
import { createPersistentShell, deathCode } from './persistent-shell.js';
import { recordFallback, recordParentFrame } from '../execution/resident-health.js';
import { traceSpawn } from '../execution/spawn-trace.js';

const pools = new Map();
// A parent that dies before its first frame is a property of this host, not of the command. Paid
// once, then remembered for a while: retrying a dead parent on every call would make the "slow"
// path slower than the path it replaced. It decays because whatever killed it may be gone.
const PARENT_BROKEN_TTL_MS = 10 * 60 * 1000;
const parentBroken = new Map();
/** The pool each binary path currently has, so a superseded one can be closed. */
const poolByPath = new Map();
/**
 * What the file at a path is right now, not merely where it is.
 *
 * A parent shell is the image of the file it was started from, and keying the pool on the path
 * alone would keep a parent serving after the file behind that path was rebuilt or retired. This
 * is a guard, not the explanation for the 2026-12-16 outage: that one could not be reproduced from
 * a payload swap (two swaps, one of them a new sha256, left the parent serving normally), and the
 * parent's own binary - the prepared niu.exe - was never replaced. A changed identity starts a
 * new pool and closes the old one.
 */
function identityOf(binary) {
    try {
        const stat = statSync(binary);
        return String(stat.mtimeMs) + ':' + String(stat.size);
    }
    catch {
        return 'missing';
    }
}

/** Host subprocess handle shaped like the adapter the tests use. */
function hostSpawn(subprocess) {
    return (spec) => {
        const handle = subprocess.spawn({
            argv: spec.argv,
            cwd: spec.cwd,
            stdio: { stdin: "pipe", stdout: "pipe", stderr: "pipe" },
            // The host validates every spawn spec and rejects one without a deadline:
            // "subprocess graceMs must be a positive finite number". Without it the parent
            // could not start at all, and the probe below recorded exactly that (2026-12-13).
            graceMs: 1000,
        });
        if (typeof handle?.stdin?.write !== "function" || typeof handle?.stdout?.on !== "function") {
            const error = new Error("the host subprocess handle does not expose pipe stdio");
            error.code = "PERSISTENT_UNSUPPORTED";
            throw error;
        }
        return {
            stdin: handle.stdin,
            stdout: handle.stdout,
            stderr: handle.stderr,
            kill: () => { try { handle.kill?.(); } catch (error) { void error; } },
            // The host resolves `done` with the exit status. Dropping it left every death as the
            // same opaque word, so a ten-minute outage could not say what killed the parent.
            onExit: (callback) => { Promise.resolve(handle.done).then((info) => callback(info?.exitCode, info?.signal), (error) => callback(undefined, undefined, error?.code)); },
        };
    };
}

/** Anything that looks like NAME=value and names a credential, masked before it reaches disk. */
// The prefix is optional: `PASSWORD=` and `KEY=` are the most common shapes, and a pattern that
// demanded a character before the keyword (API_TOKEN=) never matched them, so those values reached
// the trace in clear text while this comment said assignments were masked.
/** A value the whole of: an unquoted word, or a quoted string that may contain spaces. */
const VALUE = '(?:"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|\\S+)';
const SECRET_ASSIGNMENT = new RegExp('\\b([A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|KEY|CREDENTIAL)[A-Za-z0-9_]*)=' + VALUE, 'giu');
/** An Authorization header, with or without its scheme word: the value is the credential. */
// The value stops at a quote as well as at whitespace: the closing quote belongs to the command,
// and eating it turned `-H "Authorization: X"` into a line with an unbalanced quote.
const AUTH_HEADER = /\b(authorization\s*:\s*)(?:(?:bearer|basic|token|digest)\s+)?[^"\s]+/giu;
/** Credentials embedded in a URL, as in `postgres://user:password@host/db`. */
const URL_USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/giu;
/** A flag whose name says credential, with the value after a space instead of an equals sign. */
const SECRET_FLAG = new RegExp('(\\s--?[A-Za-z0-9-]*(?:token|password|passwd|secret|api-?key|credential)[A-Za-z0-9-]*\\s+)' + VALUE, 'giu');
/**
 * The one line of a command a trace keeps.
 *
 * A frame that answers exit 1 with no output looks exactly like a command that failed on its own,
 * which is why the 2026-12-16 outage left every health surface green: the channel was reporting the
 * truth as it could see it. Keeping the command text, the duration and the byte counts is what
 * would make the next one identifiable. The text is capped and credential shapes are masked - a
 * `NAME=value` assignment, an Authorization header, credentials in a URL, a credential-named flag
 * value - because a trace is evidence, not a keyring. Masking only the assignment shape wrote bearer
 * tokens and database passwords to disk while this comment said credentials were masked.
 */
/** How much of a command one trace line keeps, in UTF-16 units of the masked text. */
const HEAD_LIMIT = 120;
/**
 * Cut the head without splitting a character.
 *
 * A plain `slice(0, 120)` can land between the two halves of a surrogate pair, and the escaped lone
 * surrogate that then reaches the file is not a character anyone can read back (measured: a command
 * of 119 ASCII characters followed by an emoji wrote `\ud83d` into the JSON line). The pair stays
 * whole and one character is spent keeping it that way.
 */
function clipHead(text) {
    if (text.length <= HEAD_LIMIT)
        return text;
    const cut = text.slice(0, HEAD_LIMIT);
    const last = cut.charCodeAt(cut.length - 1);
    const whole = last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
    return whole + '…';
}
function commandHead(command) {
    const flat = String(command ?? '').replace(/\s+/gu, ' ').trim();
    const masked = flat
        .replace(URL_USERINFO, '$1<masked>@')
        .replace(AUTH_HEADER, '$1<masked>')
        .replace(SECRET_FLAG, '$1<masked>')
        .replace(SECRET_ASSIGNMENT, (_whole, name) => name + '=<masked>');
    return clipHead(masked);
}
/**
 * Record one settled frame, when tracing is enabled.
 *
 * Enabled by `DSH_OPS_SPAWN_TRACE` or by the marker file `spawn-trace.on` in the state directory,
 * so an operator can turn it on without restarting the host. Off, this costs one existsSync.
 */
function traceFrame(seed, answer, ms) {
    const command = String(seed?.argv?.[2] ?? '');
    traceSpawn({
        kind: 'bash-frame',
        channel: 'bash',
        argv0: String(seed?.argv?.[0] ?? ''),
        chars: command.length,
        head: commandHead(command),
        ms,
        ...(typeof answer?.exitCode === 'number' ? { exit: answer.exitCode } : {}),
        outBytes: answer?.stdout?.bytesTotal ?? 0,
        errBytes: answer?.stderr?.bytesTotal ?? 0,
        ...(answer?.timedOut === true ? { timedOut: true } : {}),
        ...(answer?.cancelled === true ? { cancelled: true } : {}),
        ...(answer?.died === true ? { died: true } : {}),
        ...(typeof answer?.unsupported === 'string' ? { unsupported: answer.unsupported } : {}),
    });
}
/**
 * One pool per (binary, tempRoot); created on first use, retired by the idle timer.
 * @param {object} input
 * @param {object} [input.subprocess] - host subprocess service (pipe stdio required)
 * @param {string} input.binary - absolute bash path
 * @param {string} [input.tempRoot]
 * @param {Function} [input.spawn] - adapter override (tests)
 * @param {number} [input.maxInstances]
 */
export function createPersistentBash({ subprocess, binary, tempRoot = os.tmpdir(), spawn, maxInstances = 2, brokenTtlMs = PARENT_BROKEN_TTL_MS }) {
    const adapter = spawn ?? (subprocess === undefined ? undefined : hostSpawn(subprocess));
    if (adapter === undefined) return { run: async () => ({ unsupported: "no-subprocess" }), close() {} };
    const pathKey = binary + "|" + tempRoot;
    // The identity is read per call, not once: the same adapter may serve many calls, and the file
    // behind the path can be rebuilt between them.
    const keyOf = () => pathKey + "|" + identityOf(binary);
    let pool;
    let currentKey;
    const ensure = () => {
        const key = keyOf();
        if (pool !== undefined && currentKey === key) return pool;
        const existing = pools.get(key);
        if (existing !== undefined) {
            pool = existing;
            currentKey = key;
            return pool;
        }
        // The file behind this path changed: the process serving the old pool is an image of the
        // file that used to be there, and nothing it answers can be trusted for the new one.
        const previous = poolByPath.get(pathKey);
        if (previous !== undefined && previous.key !== key) {
            try {
                previous.pool.close();
            }
            catch { void 0; }
            pools.delete(previous.key);
        }
        pool = createPersistentShell({ binary, spawn: adapter, tempRoot, maxInstances });
        currentKey = key;
        pools.set(key, pool);
        poolByPath.set(pathKey, { key, pool });
        return pool;
    };

    return {
        async run(seed) {
            const startedAt = Date.now();
            const argv = seed?.argv ?? [];
            if (argv.length !== 3 || argv[1] !== "-c" || typeof argv[2] !== "string") return { unsupported: "script-mode" };
            if (seed?.signal?.aborted) return { cancelled: true, exitCode: null, stdout: emptyStream(), stderr: emptyStream() };
            const key = keyOf();
            const broken = parentBroken.get(key);
            if (broken !== undefined && Date.now() - broken.at < brokenTtlMs) {
                // The refusal repeats for the whole window, so it carries the cause the death
                // recorded: ten minutes of "parent-broken" said nothing about what happened.
                recordFallback("bash", "parent-broken:" + broken.cause);
                return { unsupported: "parent-broken" };
            }
            parentBroken.delete(key);
            let answer;
            try {
                answer = await ensure().run({ command: argv[2], cwd: seed.cwd, env: seed.env ?? {}, timeoutMs: seed.timeoutMs, signal: seed.signal });
            } catch (error) {
                const refused = { unsupported: String(error?.code ?? "persistent-error") };
                traceFrame(seed, refused, Date.now() - startedAt);
                return refused;
            }
            if (answer?.busy === true) {
                const busy = { unsupported: "busy" };
                traceFrame(seed, busy, Date.now() - startedAt);
                return busy;
            }
            // A parent that died took the answer with it: no exit code and no output. Reporting that
            // as a value made the executor build a result carrying neither, and the host refused the
            // tool result entirely. Declining lets the caller run the command the ordinary way.
            if (answer?.died === true) {
                const cause = deathCode(answer.death);
                parentBroken.set(key, { at: Date.now(), cause });
                recordFallback("bash", "parent-died:" + cause);
                traceFrame(seed, { ...answer, unsupported: 'parent-died' }, Date.now() - startedAt);
                return { unsupported: "parent-died" };
            }
            // A served frame is the parent doing the work the snapshot used to credit to the
            // worker: without this line a host on the parent path looked idle.
            recordParentFrame("bash");
            traceFrame(seed, answer, Date.now() - startedAt);
            return {
                exitCode: answer.exitCode ?? undefined,
                stdout: answer.stdout,
                stderr: answer.stderr,
                ...(answer.timedOut ? { timedOut: true } : {}),
                ...(answer.cancelled ? { cancelled: true } : {}),
            };
        },
        close() {
            pool?.close();
            if (currentKey !== undefined) {
                pools.delete(currentKey);
                const current = poolByPath.get(pathKey);
                if (current?.key === currentKey)
                    poolByPath.delete(pathKey);
            }
            pool = undefined;
            currentKey = undefined;
        },
    };
}

const emptyStream = () => ({ text: "", truncated: false, bytesTotal: 0 });
