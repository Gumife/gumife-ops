/**
 * Repeated-write detection and the model-facing batch-call guidance it loads.
 *
 * The guidance text lives in an editable Markdown file (prompts/batching-guidance.md)
 * so wording changes never require a code change. The module imports no host
 * values, so a unit test can drive it with plain objects and a fake agent. The
 * caller owns delivery.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { literalShellFileWork } from './shell-file-work.js';
/** Identity of the guidance in the host message source. */
export const BATCHING_GUIDANCE_ID = 'batching-guidance';
/** Revision of the guidance text; bump it when the wording or the file format changes. */
export const BATCHING_GUIDANCE_REVISION = '9';
/**
 * Marker splitting the file into the part taught up front and the reference below it.
 * Everything before the marker must be enough for a first correct program; everything
 * after it is example material a step-tail notice can point at. A file without the
 * marker is taught whole, so an edited copy never loses its lesson by accident.
 */
export const FIRST_REQUEST_MARKER = '<!-- first-request-excerpt-end -->';
/** The shipped guidance file, resolved from this module's own location (src or lib). */
const DEFAULT_GUIDANCE_FILE = new URL('../../prompts/batching-guidance.md', import.meta.url);
/** Loaded text by absolute location; a failed load caches '' instead of retrying. */
const loaded = new Map();
/** First-request excerpt by absolute location; derived once from the cached full text. */
const excerpts = new Map();
let warned = false;
/** Report an unreadable guidance file once, never once per agent or call. */
function warnUnavailable(location, error) {
    if (warned)
        return;
    warned = true;
    console.warn('dsh-ops: batching guidance is unavailable at ' + location + '; guidance is skipped. ' + String(error));
}
/**
 * Load the batch-call guidance from an editable Markdown file.
 * The file is read once per location and cached; an unreadable or empty file
 * yields '' so delivery is skipped instead of failing a tool result.
 * @param filePath - optional override location (absolute path or file URL).
 * @returns the trimmed guidance text, or '' when it cannot be read.
 */
function resolveLocation(filePath) {
    try {
        return path.resolve(filePath instanceof URL ? fileURLToPath(filePath)
            : filePath ?? fileURLToPath(DEFAULT_GUIDANCE_FILE));
    }
    catch (error) {
        warnUnavailable(String(filePath), error);
        return undefined;
    }
}
export function loadBatchingGuidance(filePath) {
    const location = resolveLocation(filePath);
    if (location === undefined)
        return '';
    const cached = loaded.get(location);
    if (cached !== undefined)
        return cached;
    try {
        const text = readFileSync(location, 'utf8').trim();
        loaded.set(location, text);
        return text;
    }
    catch (error) {
        loaded.set(location, '');
        warnUnavailable(location, error);
        return '';
    }
}
/**
 * Cut the full guidance at the first-request marker.
 * @param text - the full guidance text.
 * @returns everything before the marker, trimmed; the whole text when it has no marker.
 */
export function firstRequestExcerpt(text) {
    const at = text.indexOf(FIRST_REQUEST_MARKER);
    return (at === -1 ? text : text.slice(0, at)).trim();
}
/**
 * Load only the part a first request needs, which is what a new session pays for.
 * @param filePath - optional override location (absolute path or file URL).
 * @returns the trimmed excerpt, or '' when the file cannot be read.
 */
export function loadFirstRequestGuidance(filePath) {
    const location = resolveLocation(filePath);
    if (location === undefined)
        return '';
    const cached = excerpts.get(location);
    if (cached !== undefined)
        return cached;
    const excerpt = firstRequestExcerpt(loadBatchingGuidance(filePath));
    excerpts.set(location, excerpt);
    return excerpt;
}
// ---- program shape: what one run_code program says about its step ----
/** A program shorter than this is treated as single-step unless it is structured. */
export const THIN_CODE_CHARS = 800;
/** The directive every program opens with: its declared operation list. */
export const PLAN_DIRECTIVE = '// plan:';
/**
 * Only the first physical line may carry the plan comment.
 *
 * The rule is what makes the declaration binding: a comment parked further down
 * is written after the step was already decided, so it cannot constrain the step.
 */
const PLAN_LINE = /^[\t ]*\/\/\s*plan\s*:\s*(.*)$/u;
/** Entries inside one plan line; the full-width semicolon separates them too. */
const PLAN_ENTRY_SEPARATOR = /[;；]/u;
/** One dispatch site: dot access or bracket access on `tools`. */
const DISPATCH = /\btools\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]+)['"]\s*\])\s*\(/gu;
const BATCHED = /Promise\.all|Promise\.allSettled|\.map\s*\(|for\s*\(|while\s*\(|forEach\s*\(|\[\s*\.\.\./u;
const BRANCHING = /\bif\s*\(|\btry\s*\{|\bswitch\s*\(|\?\s*[^:]{1,80}:/u;
const WAITING = /\bwait\s*:\s*true\b/u;
/**
 * Tools whose call is itself a wait on other work.
 *
 * Recognised only at a real dispatch site: a program whose only call is
 * `tools.wait_agent(...)` or `tools.job_output(...)` is waiting by definition, and a
 * single round trip there is the correct shape (#893). Reading the call text alone
 * missed every such program whose arguments named no job.
 */
const WAITING_TOOL = /^(?:wait_agent|job_output)$/u;
const BYPASS = /node:fs|node:child_process|\bfs\./u;
/**
 * A direct Node IO call, for the programs that never dispatch a tool at all.
 *
 * `BYPASS` fires on a module specifier alone, which is right where the program does dispatch
 * something else — the import then belongs to real work. A program with no dispatch site has no
 * such work, so the bare import must not be accused; only a call is (F181).
 */
const DIRECT_IO_CALL = /\bfs\s*\.\s*[A-Za-z_$][\w$]*\s*\(|\b(?:spawn|spawnSync|exec|execFile|execFileSync|execSync)\s*\(/u;
/**
 * Keywords a value can follow, so a `/` right after them opens a regex, not a division.
 *
 * The list stays small on purpose: every name missing here costs a missed regex (today's
 * behaviour), while a name that does not belong would blank real code.
 */
const REGEX_AFTER_KEYWORD = new Set(['await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);
const SHELL_TOOL = /^(?:pwsh|bash|shell|ops_bash|pwsh_persistent|bash_persistent)$/u;
/**
 * Tools that cannot be batched with the work they belong to.
 *
 * Three of them end the turn by themselves: a program whose only dispatch hands the report
 * over, updates the todo list or asks the user a question has nothing left to batch with, so
 * a single round trip is the correct shape and must not earn a notice.
 *
 * `ops_load_sdk` is the fourth for a different reason: a load only takes effect on the NEXT
 * program, so the program that spends the round trip loading cannot also use what it loaded.
 * A session with nothing else to do spends that round trip legitimately, and the shape notice
 * is latched once per session — billing a program that could not have been batched would spend
 * the session's single notice on the wrong step.
 */
const TERMINAL_TOOL = /^(?:present|todo_write|ask_user_question|ops_load_sdk)$/u;
/**
 * Whether one string literal opens in a module-specifier position.
 *
 * A real import of `node:fs` must stay visible to the bypass rule, while the same
 * text inside a message or a comment must not.
 * @param code - the program text.
 * @param open - index of the opening quote.
 * @returns whether the quote follows `from`, `import`, `require(` or `import(`.
 */
function isModuleSpecifier(code, open) {
    let index = open - 1;
    while (index >= 0 && /\s/u.test(code[index]))
        index -= 1;
    if (index < 0)
        return false;
    if (code[index] === '(') {
        index -= 1;
        while (index >= 0 && /\s/u.test(code[index]))
            index -= 1;
        const end = index;
        while (index >= 0 && /[\w$]/u.test(code[index]))
            index -= 1;
        const callee = code.slice(index + 1, end + 1);
        return callee === 'require' || callee === 'import';
    }
    if (!/[\w$]/u.test(code[index]))
        return false;
    const end = index;
    while (index >= 0 && /[\w$]/u.test(code[index]))
        index -= 1;
    const keyword = code.slice(index + 1, end + 1);
    return keyword === 'from' || keyword === 'import';
}
/**
 * Separate executable program text from comments and string bodies.
 *
 * A false bypass is worse than a missed one: a program that only mentions
 * `node:fs` in a comment or a message must not be accused of raw file IO. Module
 * specifiers and template expressions stay readable, so real imports and real
 * `fs.readFileSync(...)` calls still count.
 * @param code - the program text.
 * @returns the comment-free view and the comment-and-string-free view.
 */
function readProgram(code) {
    const comments = [...code];
    const bare = [...code];
    const blank = (target, from, to) => {
        for (let index = from; index < to; index += 1) {
            const char = target[index];
            if (char !== '\n' && char !== '\r')
                target[index] = ' ';
        }
    };
    const stringEnd = (open, quote) => {
        let index = open + 1;
        while (index < code.length) {
            const char = code[index];
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === quote)
                return index + 1;
            if (char === '\n')
                return index;
            index += 1;
        }
        return code.length;
    };
    const commentEnd = (open, block) => {
        let end;
        if (block) {
            const close = code.indexOf('*/', open + 2);
            end = close === -1 ? code.length : close + 2;
        }
        else {
            end = code.indexOf('\n', open);
            if (end === -1)
                end = code.length;
        }
        blank(comments, open, end);
        blank(bare, open, end);
        return end;
    };
    const quotedEnd = (open, quote) => {
        const end = stringEnd(open, quote);
        if (!isModuleSpecifier(code, open)) {
            const close = end > open && code[end - 1] === quote ? end - 1 : end;
            blank(bare, open + 1, close);
        }
        return end;
    };
    const templateEnd = (open) => {
        let index = open + 1;
        let literal = index;
        while (index < code.length) {
            const char = code[index];
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '\x60') {
                blank(bare, literal, index);
                return index + 1;
            }
            if (char === '$' && code[index + 1] === '{') {
                blank(bare, literal, index);
                index = expressionEnd(index + 2);
                literal = index;
                continue;
            }
            index += 1;
        }
        blank(bare, literal, code.length);
        return code.length;
    };
    const expressionEnd = (open) => {
        let depth = 1;
        let index = open;
        while (index < code.length) {
            const char = code[index];
            if (char === '/' && code[index + 1] === '/') {
                index = commentEnd(index, false);
                continue;
            }
            if (char === '/' && code[index + 1] === '*') {
                index = commentEnd(index, true);
                continue;
            }
            if (char === "'" || char === '"') {
                index = quotedEnd(index, char);
                continue;
            }
            if (char === '\x60') {
                index = templateEnd(index);
                continue;
            }
            if (char === '/' && valueCanStart(index)) {
                const end = regexLiteral(index);
                if (end !== -1) {
                    index = end;
                    continue;
                }
            }
            if (char === '{')
                depth += 1;
            else if (char === '}' && --depth === 0)
                return index + 1;
            index += 1;
        }
        return code.length;
    };
    // A regex literal is not code either: its body may hold quotes and slashes that would
    // otherwise be read as a string or a comment and swallow the rest of the line (F181). It
    // starts only where a value may start, and it cannot span a line — that bound is what keeps
    // `total / count` from being read as one.
    const regexEnd = (open) => {
        let index = open + 1;
        let inClass = false;
        while (index < code.length) {
            const char = code[index];
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '\n' || char === '\r')
                return -1;
            if (char === '[')
                inClass = true;
            else if (char === ']')
                inClass = false;
            else if (char === '/' && !inClass) {
                let end = index + 1;
                while (end < code.length && /[a-z]/iu.test(code[end]))
                    end += 1;
                return end;
            }
            index += 1;
        }
        return -1;
    };
    const valueCanStart = (at) => {
        let index = at - 1;
        while (index >= 0 && /\s/u.test(code[index]))
            index -= 1;
        if (index < 0)
            return true;
        const char = code[index];
        if ('(,=:[!&|?{};+-*%<>~^'.includes(char))
            return true;
        if (')]'.includes(char))
            return false;
        if (!/[\w$]/u.test(char))
            return false;
        let start = index;
        while (start >= 0 && /[\w$]/u.test(code[start]))
            start -= 1;
        return REGEX_AFTER_KEYWORD.has(code.slice(start + 1, index + 1));
    };
    const regexLiteral = (at) => {
        const end = regexEnd(at);
        if (end === -1)
            return -1;
        blank(bare, at + 1, end - 1);
        return end;
    };
    let index = 0;
    while (index < code.length) {
        const char = code[index];
        if (char === '/' && valueCanStart(index)) {
            const end = regexLiteral(index);
            if (end !== -1) {
                index = end;
                continue;
            }
        }
        if (char === '/' && code[index + 1] === '/') {
            index = commentEnd(index, false);
            continue;
        }
        if (char === '/' && code[index + 1] === '*') {
            index = commentEnd(index, true);
            continue;
        }
        if (char === "'" || char === '"') {
            index = quotedEnd(index, char);
            continue;
        }
        if (char === '\x60') {
            index = templateEnd(index);
            continue;
        }
        index += 1;
    }
    return { code: comments.join(''), bare: bare.join('') };
}
/**
 * Read the operations a program declared on its first line.
 * @param code - the `run_code` program text.
 * @returns the declared entries; empty when the first line carries no plan comment.
 */
export function parsePlan(code) {
    if (typeof code !== 'string' || code.length === 0)
        return [];
    // A leading BOM must not hide the first line from the anchor.
    const body = code.charCodeAt(0) === 0xfeff ? code.slice(1) : code;
    const newline = body.search(/\r?\n/u);
    const firstLine = newline === -1 ? body : body.slice(0, newline);
    const match = PLAN_LINE.exec(firstLine);
    if (match === null)
        return [];
    return match[1].split(PLAN_ENTRY_SEPARATOR).map(entry => entry.trim()).filter(entry => entry.length > 0);
}
/**
 * Read the static shape of one program.
 * @param code - the `run_code` program text, or anything that is not a string.
 * @returns the observable features; an absent program has zero of each.
 */
export function analyzeProgram(code) {
    if (typeof code !== 'string' || code.length === 0) {
        return { hasFirstLinePlan: false, declaredOperations: 0, dispatchSites: 0, hasBatchingStructure: false,
            hasBranching: false, isWaiting: false, bypassesFileTools: false, directFileCalls: false, chars: 0 };
    }
    const readable = readProgram(code);
    // A commented-out call is not a call: dispatch sites are read from comment-free
    // text, which is also what lets a truly dispatch-free program earn no notice.
    const sites = [...readable.code.matchAll(DISPATCH)].filter(match => readable.bare.slice(match.index, match.index + 5) === 'tools');
    const plan = parsePlan(code);
    const shellForFiles = sites.some(match => SHELL_TOOL.test(match[1] ?? match[2] ?? '')
        && literalShellFileWork(readable.code, match.index + match[0].length));
    return {
        hasFirstLinePlan: plan.length > 0,
        declaredOperations: plan.length,
        dispatchSites: sites.length,
        hasBatchingStructure: BATCHED.test(code),
        hasBranching: BRANCHING.test(code),
        isWaiting: WAITING.test(code) || sites.some(match => WAITING_TOOL.test(match[1] ?? match[2] ?? '')),
        // Comments and message text are not file work; module specifiers stay readable
        // so a real import of node:fs still bypasses.
        bypassesFileTools: BYPASS.test(readable.bare) || shellForFiles,
        directFileCalls: DIRECT_IO_CALL.test(readable.bare),
        chars: code.length,
        // Every dispatch in this program is a terminal tool, so the step ends here.
        terminalOnly: sites.length > 0 && sites.every(match => TERMINAL_TOOL.test(match[1] ?? match[2] ?? '')),
    };
}
/**
 * Classify one program into the three independently latched categories.
 *
 * They are kept separate on purpose: a write window or a single verdict would let
 * one category mask another, and the notice for each one names a different fix.
 * @param shape - the parsed shape of the program.
 * @returns whether each category was violated.
 */
export function violationsOf(shape) {
    // No dispatch site means there is no call shape to correct: a value program or a
    // comment-only program must never earn a plan, bypass or shape notice.
    if (shape.dispatchSites === 0)
        return { plan: false, bypass: shape.directFileCalls === true, shape: false };
    return {
        plan: !shape.hasFirstLinePlan,
        bypass: shape.bypassesFileTools,
        // Waiting on a job and branching are legitimate non-batched shapes, and a long
        // program is not judged from its text alone.
        // A terminal dispatch (present / todo_write / ask_user_question) ends the turn, so a
        // single round trip is the right shape there and the notice would be noise.
        shape: !shape.hasBatchingStructure && !shape.hasBranching && !shape.isWaiting
            && !shape.terminalOnly && shape.chars < THIN_CODE_CHARS,
    };
}
/** Delivery priority when one program breaks several categories at once. */
export const CATEGORY_PRIORITY = Object.freeze(['bypass', 'plan', 'shape']);
/**
 * The text one category delivers.
 *
 * Each notice names one fix, because the teacher trajectory already carries the full
 * procedure: repeating it here would spend the same words on every turn. The plan
 * notice says only that the comment is missing, which is all that category asks for.
 * @param category - the category that earned the notice.
 * @param shape - the program shape the notice describes.
 * @returns the model-facing text, without the plugin-context envelope.
 */
/** Public names of the file-work APIs the bypass notice talks about. */
const FILE_APIS = Object.freeze(['ops_glob', 'ops_grep', 'ops_read_files', 'ops_inspect_local_file', 'ops_edit_file']);
/**
 * One sentence naming the file-work APIs this scope really publishes.
 *
 * The shipped wording survives when every name it mentions is reachable, so a loader
 * scope reads exactly as before; a narrower scope gets its own subset, and a scope
 * with none of them is pointed at the official tools instead of at a dead name.
 * @param names - public names available for file work in this scope.
 * @returns the sentence for the bypass notice.
 */
function fileWorkHint(names) {
    const usable = FILE_APIS.filter(name => names.includes(name));
    if (usable.length === 0)
        return 'No OPS file API is available here: do file work with the official tools.';
    if (usable.length === FILE_APIS.length) {
        return 'List with `ops_glob`, search with `ops_grep`, read with `ops_read_files` or `ops_inspect_local_file`, edit with `ops_edit_file`.';
    }
    return 'Do file work with the APIs this scope publishes: `' + usable.join('`, `') + '`.';
}
/** The bypass notice; every line names only what this scope publishes (#1045 §3). */
function bypassNotice(surface) {
    if (surface === undefined) {
        // No surface was resolved: keep the shipped sentence rather than guess a subset.
        return [
            'Your last program did file work through the shell or Node IO, which bypasses path policy and the audit trail.',
            fileWorkHint(FILE_APIS),
            'Only `ops_inspect_local_file` is resident: load the others with `tools.ops_load_sdk` in the previous program, then call them here.',
        ].join('\n');
    }
    const available = surface.loader === true
        ? [...new Set([...(surface.resident ?? []), ...(surface.loadable ?? [])])]
        : [...(surface.resident ?? [])];
    const fileUsable = FILE_APIS.filter(name => available.includes(name)).length;
    const coversFiles = fileUsable === FILE_APIS.length;
    return [
        'Your last program did file work through the shell or Node IO, which bypasses path policy and the audit trail.',
        // A pool that cannot load ops_edit_file must not be told to load it either.
        fileWorkHint(available),
        surface.loader === true
            ? coversFiles
                ? 'Use the APIs in the current SDK; load only missing names with `tools.ops_load_sdk` for the next program.'
                : fileUsable === 0
                    ? 'The loadable pool holds no file API either, so loading adds nothing here.'
                    : 'Load only names this scope publishes with `tools.ops_load_sdk` for the next program; an API outside that pool is not reachable.'
            : fileUsable === 0
                ? 'There is no loader here, and retrying a name will not publish one.'
                : 'There is no loader here: call those APIs directly in the next program.',
    ].join('\n');
}
/**
 * The text one category delivers.
 * @param category - the category that earned the notice.
 * @param surface - what the scope publishes; only the bypass notice reads it.
 * @returns the model-facing text, without the plugin-context envelope.
 */
export function noticeText(category, surface) {
    if (category === 'plan') {
        return [
            'Your last program did not open with a plan line.',
            'Start the next program on its first line with `// plan: <operation>; <operation>`, one entry per tool call.',
            'A plan comment further down does not count.',
        ].join('\n');
    }
    if (category === 'bypass')
        return bypassNotice(surface);
    return [
        'Your last program spent a round trip on a single operation.',
        'Put independent operations in one program under `Promise.all`; keep a dependent call as a second `await` in the same program.',
        'This is read from the program text alone: a loop or map counts as one dispatch site, so state the intended shape in the plan line.',
    ].join('\n');
}
/**
 * The sentence each notice opens with.
 *
 * The head is the identity of a category: the body names the fix, the head names the
 * topic, and one fixed opening sentence per category is what lets a later process
 * recognise a delivery it did not make itself.
 */
export const NOTICE_HEADS = Object.freeze({
    plan: 'Your last program did not open with a plan line.',
    bypass: 'Your last program did file work through the shell or Node IO',
    shape: 'Your last program spent a round trip on a single operation.',
});
/**
 * Categories whose notice already sits in the session surface.
 *
 * The latch lives in memory, so a restarted host re-arms every category and repeats
 * notices the conversation already carries. The notices are durable `user/message`
 * events (source.kind `dsh-ops:step-tail`), so the session's own history answers
 * the question. An unreadable session reports none, which repeats a notice at worst;
 * staying silent on a guess would be the worse failure.
 * @param session - the session whose surface is read.
 * @returns the categories already delivered in this session.
 */
export function deliveredCategoriesInSurface(session) {
    const found = new Set();
    try {
        for (const seq of session.surface.nodes) {
            const data = session.eventAt(seq)?.data;
            const source = data?.source;
            if (source?.kind !== 'dsh-ops:step-tail' || source.contributor !== BATCHING_GUIDANCE_ID)
                continue;
            const text = (data.content ?? []).map(part => part?.type === 'text' ? part.text : '').join(' ');
            for (const category of Object.keys(NOTICE_HEADS)) {
                if (text.includes(NOTICE_HEADS[category]))
                    found.add(category);
            }
        }
    }
    catch (error) {
        return found;
    }
    return found;
}
/**
 * Create the per-agent latch used by the root `run_code` trigger.
 *
 * Each category speaks once per agent session. Compliance does not restore the right
 * to speak: one delivery tells the model the rule exists, while the same notice repeated
 * on every regression stops being read — past the first copy the marginal value is zero
 * and the context cost keeps being paid. Only a fresh agent, or an explicit forget,
 * restores the latches.
 *
 * A latch closes only once its notice was handed to the host: observe() reserves and
 * commit() confirms, so a delivery that never arrives is retried by the next program
 * instead of silencing the category forever.
 * @returns the latch; state is keyed by agent identity and never serialized.
 */
export function createProgramLatch() {
    // Keyed by session, not by the transient agent handle: a detach/re-attach cycle would
    // otherwise hand out a fresh armed state and the categories would speak again.
    const states = new WeakMap();
    // Sessions already hydrated from their own surface; one scan per process is enough.
    const hydrated = new WeakSet();
    const keyOf = (agent) => agent?.session ?? agent;
    const fresh = (turn) => ({ turn, armed: { plan: true, bypass: true, shape: true }, sent: { plan: 0, bypass: 0, shape: 0 } });
    const stateFor = (agent) => {
        const key = keyOf(agent);
        let state = states.get(key);
        if (state === undefined) {
            state = fresh(0);
            states.set(key, state);
            // A restarted process starts armed; the session's own surface says which
            // categories already spoke. Read it once, before the first verdict.
            const session = agent?.session;
            if (session !== undefined && session !== null && !hydrated.has(session)) {
                hydrated.add(session);
                for (const category of deliveredCategoriesInSurface(session))
                    state.armed[category] = false;
            }
        }
        return state;
    };
    return {
        noteTurn(agent, turn) {
            const normalised = Number.isSafeInteger(turn) ? turn : 0;
            const state = stateFor(agent);
            // The host may announce one turn more than once; only a change advances the turn.
            // Advancing must not re-arm anything: the latches are session-scoped.
            if (state.turn === normalised)
                return;
            state.turn = normalised;
        },
        observe(agent, code, surface) {
            const state = stateFor(agent);
            const shape = analyzeProgram(code);
            const violations = violationsOf(shape);
            // Compliance never restores the right to speak: a category that already
            // delivered stays silent for the rest of the session.
            const category = CATEGORY_PRIORITY.find(entry => violations[entry] && state.armed[entry]);
            if (category === undefined)
                return undefined;
            // The notice only reserves the category. commit() closes the latch, because an
            // undelivered notice must stay offered: closing here would turn one failed
            // delivery into a permanent silence for the rest of the session.
            return { category, turn: state.turn, text: noticeText(category, surface) };
        },
        commit(agent, category) {
            const state = stateFor(agent);
            if (!state.armed[category])
                return false;
            state.armed[category] = false;
            state.sent[category] += 1;
            return true;
        },
        isArmed(agent, category) { return stateFor(agent).armed[category]; },
        stats(agent) {
            const state = stateFor(agent);
            const { plan, bypass, shape } = state.sent;
            return { turn: state.turn, plan, bypass, shape, total: plan + bypass + shape };
        },
        forget(agent) { states.delete(keyOf(agent)); },
    };
}

/**
 * One line stating the sandbox tier this session actually runs at.
 *
 * The shipped lesson teaches all three tiers because it is also delivered
 * without a host policy. Reading the live mode and naming it keeps a
 * full-access session from being primed to request a wider one, and a read-only
 * session from believing writes need no request.
 */
export function sandboxModeNote(mode) {
    switch (mode) {
        case 'read-only':
            return 'Sandbox mode: read-only. Reads and searches only; to write, send sandbox_permissions: "workspace-write" (or "danger-full-access") with a justification.';
        case 'workspace-write':
            return 'Sandbox mode: workspace-write. Work inside the workspace needs no request; send sandbox_permissions: "danger-full-access" with a justification only to leave it.';
        case 'danger-full-access':
            return 'Sandbox mode: danger-full-access. Never send sandbox_permissions or justification: no wider tier exists.';
        default:
            return '';
    }
}
