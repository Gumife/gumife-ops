import { LONG_SLEEP_DENY_SECONDS } from './job-wait-guidance.js';

/** A wait written into a program is denied above this length, in milliseconds. */
export const PROGRAM_PAUSE_DENY_MS = LONG_SLEEP_DENY_SECONDS * 1000;

/** Why a program that waits is denied, and what replaces the wait. */
export const PROGRAM_PAUSE_DENIAL = `A run_code program that waits ${LONG_SLEEP_DENY_SECONDS} seconds or more is denied: every tool call it makes is already awaited, so a timer only spends the round trip. Wait for a host job with job_output({ jobId, wait: true, timeoutMs }); to let other work finish, end the turn and read the notification; start long work with run_in_background.`;

const TIMER = /(?<![\w$.])(setTimeout|setInterval)\s*\(/gu;
const ATOMICS_WAIT = /\bAtomics\.wait\s*\(/gu;
const NAME = /^[A-Za-z_$][\w$]*$/u;
const NUMBER = /^[0-9][0-9_]*(?:\.[0-9_]+)?(?:e[0-9]+)?$/iu;
/** A regex literal may follow these tokens (JSON/TS compile time, then JS `return /x/`). */
const REGEX_PREFIX_WORDS = new Set(['return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'of', 'yield', 'await', 'new', 'else', 'do']);
const REGEX_PREFIX_PUNCT = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '/', '%', '^', '~', '<', '>']);

/**
 * Blank comments, quoted text and regex literals, keeping every offset and newline. A template
 * literal keeps its `${...}` expressions (scanned as code, recursively) and drops only its text
 * parts, so a wait written in an interpolation is still a wait and a wait written in text is not.
 * @param code - program source.
 * @returns the masked source of the same length.
 */
export function maskProgramSource(code) {
    if (typeof code !== 'string')
        return '';
    let out = '';
    let at = 0;
    const end = code.length;
    // The last significant token: a word, one punctuation character, or 'literal'.
    let prev = '';
    const exprStart = () => prev === '' || REGEX_PREFIX_PUNCT.has(prev) || REGEX_PREFIX_WORDS.has(prev);
    const quoted = (quote) => {
        out += ' ';
        at += 1;
        while (at < end) {
            const ch = code[at];
            if (ch === '\\' && at + 1 < end) {
                out += code[at + 1] === '\n' ? ' \n' : '  ';
                at += 2;
                continue;
            }
            if (ch === '\n')
                return;
            out += ' ';
            at += 1;
            if (ch === quote)
                return;
        }
    };
    const regex = () => {
        let j = at + 1;
        let inClass = false;
        let closed = false;
        while (j < end && code[j] !== '\n' && code[j] !== '\r') {
            const ch = code[j];
            if (ch === '\\' && j + 1 < end) {
                j += 2;
                continue;
            }
            if (ch === '[')
                inClass = true;
            else if (ch === ']')
                inClass = false;
            else if (ch === '/' && !inClass) {
                closed = true;
                j += 1;
                break;
            }
            j += 1;
        }
        if (!closed)
            return false;
        while (j < end && /[a-z]/iu.test(code[j]))
            j += 1;
        out += ' '.repeat(j - at);
        at = j;
        return true;
    };
    const template = () => {
        out += '`';
        at += 1;
        while (at < end) {
            const ch = code[at];
            if (ch === '\\' && at + 1 < end) {
                out += code[at + 1] === '\n' ? ' \n' : '  ';
                at += 2;
                continue;
            }
            if (ch === '`') {
                out += '`';
                at += 1;
                return;
            }
            if (ch === '$' && code[at + 1] === '{') {
                out += '${';
                at += 2;
                const outer = prev;
                prev = '';
                scan(true);
                prev = outer;
                continue;
            }
            out += ch === '\n' ? '\n' : ' ';
            at += 1;
        }
    };
    const scan = (stopOnBrace) => {
        let depth = 0;
        while (at < end) {
            const char = code[at];
            const next = code[at + 1];
            if (stopOnBrace && char === '}' && depth === 0) {
                out += char;
                at += 1;
                return;
            }
            if (char === '/' && next === '/') {
                while (at < end && code[at] !== '\n') {
                    out += ' ';
                    at += 1;
                }
                continue;
            }
            if (char === '/' && next === '*') {
                out += '  ';
                at += 2;
                while (at < end && !(code[at] === '*' && code[at + 1] === '/')) {
                    out += code[at] === '\n' ? '\n' : ' ';
                    at += 1;
                }
                if (at < end) {
                    out += '  ';
                    at += 2;
                }
                continue;
            }
            if (char === '`') {
                template();
                prev = 'literal';
                continue;
            }
            if (char === "'" || char === '"') {
                quoted(char);
                prev = 'literal';
                continue;
            }
            if (char === '/' && exprStart() && regex()) {
                prev = 'literal';
                continue;
            }
            if (/[A-Za-z_$]/u.test(char)) {
                let j = at;
                while (j < end && /[\w$]/u.test(code[j]))
                    j += 1;
                out += code.slice(at, j);
                prev = code.slice(at, j);
                at = j;
                continue;
            }
            if (/[0-9]/u.test(char)) {
                let j = at;
                while (j < end && /[\w.]/u.test(code[j]))
                    j += 1;
                out += code.slice(at, j);
                prev = 'literal';
                at = j;
                continue;
            }
            if (/\s/u.test(char)) {
                out += char;
                at += 1;
                continue;
            }
            out += char;
            at += 1;
            if (char === '{')
                depth += 1;
            else if (char === '}')
                depth -= 1;
            prev = REGEX_PREFIX_WORDS.has(char) || char === ')' || char === ']' ? 'literal' : char;
        }
    };
    scan(false);
    return out;
}

/** The top-level arguments of the call whose `(` sits at `open`, or undefined when unbalanced. */
export function callArguments(masked, open) {
    const args = [];
    let depth = 1;
    let start = open + 1;
    for (let at = open + 1; at < masked.length; at++) {
        const char = masked[at];
        if (char === '(' || char === '[' || char === '{')
            depth += 1;
        else if (char === ')' || char === ']' || char === '}') {
            depth -= 1;
            if (depth === 0) {
                args.push(masked.slice(start, at).trim());
                return { args: args.filter(arg => arg !== ''), end: at };
            }
        }
        else if (char === ',' && depth === 1) {
            args.push(masked.slice(start, at).trim());
            start = at + 1;
        }
    }
    return undefined;
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** The value of a literal, a named constant, or their product; undefined when unreadable. */
function constantValue(text, declaration, depth = 0) {
    if (depth > 3 || typeof text !== 'string' || text === '')
        return undefined;
    let value = 1;
    for (const factor of text.split('*').map(part => part.trim())) {
        let number;
        if (NUMBER.test(factor))
            number = Number(factor.replaceAll('_', ''));
        else if (NAME.test(factor))
            number = constantValue(declaration(factor), declaration, depth + 1);
        if (number === undefined || !Number.isFinite(number))
            return undefined;
        value *= number;
    }
    return value;
}

/**
 * The pause a run_code program really waits for, or undefined. Text, comments and unresolved
 * durations pass through: a parser miss usually makes the guard quieter.
 *
 * One miss goes the other way. A regex literal in statement position (`if (x) /re/.test(s)`) is
 * seen as a division because the previous significant token is `)`, so its body is scanned as
 * code: measured 2026-12-26, `if (x) /setTimeout(r, 999999)/.test(s)` is denied even though the
 * program waits for nothing. Telling the two apart needs statement context, which a token scan
 * does not have; the cost is a refusal, never a missed wait, and the shape is rare (the literal
 * body has to read like a timer call with a literal delay above the limit).
 * @param code - program source.
 * @returns `{ ms, what }` when a real wait exceeds the limit.
 */
export function programPauseIssue(code) {
    if (typeof code !== 'string' || code === '')
        return undefined;
    const masked = maskProgramSource(code);
    const declaration = name => new RegExp(`\\b(?:const|let|var)\\s+${escapeRegExp(name)}\\s*(?::[^=\\n]+)?=\\s*([^;,\\n]+)`, 'u').exec(masked)?.[1];
    const value = text => constantValue(text, declaration);
    for (const match of masked.matchAll(TIMER)) {
        const call = callArguments(masked, match.index + match[0].length - 1);
        if (call === undefined)
            continue;
        const leading = value(call.args[0]);
        // timers/promises takes the delay first; the callback form takes it second.
        const delay = leading ?? value(call.args[1]);
        if (delay !== undefined && delay >= PROGRAM_PAUSE_DENY_MS)
            return { ms: delay, what: `${match[1]} of ${delay} ms` };
    }
    for (const match of masked.matchAll(ATOMICS_WAIT)) {
        const call = callArguments(masked, match.index + match[0].length - 1);
        if (call === undefined)
            continue;
        if (call.args.length < 4)
            return { ms: Number.POSITIVE_INFINITY, what: 'Atomics.wait without a timeout' };
        const delay = value(call.args[3]);
        if (delay !== undefined && delay >= PROGRAM_PAUSE_DENY_MS)
            return { ms: delay, what: `Atomics.wait of ${delay} ms` };
    }
    return undefined;
}

/**
 * The pre-execute decision for one run_code call, or null when the program may run.
 * @param code - the program source of the call.
 */
export function programPauseDenial(code) {
    const issue = programPauseIssue(code);
    if (issue === undefined)
        return null;
    return { kind: 'deny', reason: `${PROGRAM_PAUSE_DENIAL} (${issue.what})`, info: { pauseMs: Number.isFinite(issue.ms) ? issue.ms : null, what: issue.what } };
}

/**
 * Deny a run_code program that writes a real wait into itself.
 * @param ctx - owner of the hook and its lifetime.
 * @param id - component id used in logs.
 * @param gate - `{ allows(agent) }` policy gate.
 */
export function mountProgramPauseDenial(ctx, id, gate) {
    let active = true;
    ctx.effect(() => () => {
        active = false;
    });
    ctx.on('tools/pre-execute', async (exec, next) => {
        try {
            const agent = exec?.agent;
            if (!active || exec?.signal?.aborted || exec?.name !== 'run_code' || !gate.allows(agent))
                return next();
            const decision = programPauseDenial(exec?.arguments?.code);
            if (decision === null)
                return next();
            ctx.logger?.debug?.(`dsh-ops: ${id} refused a waiting program`);
            return decision;
        }
        catch {
            return next();
        }
    });
}
