import { registerSystemSection } from '../prompt-injection/index.js';

/**
 * A3, first two steps, from the deep-ptc borrowing list: a restated requirement has
 * to carry the operator's own words, and the plugin checks the quote instead of
 * trusting it. Only `todo_write` is checked - step three of that list (substring
 * checks on every task-shaped output) needs an intent parser, and a check that fires
 * on prose would block work for no evidence.
 *
 * A quote is matched against the whole readable session surface, not only the
 * operator's messages: quoting a tool result or a file the session actually read is
 * not fabrication. Invented text is what this refuses.
 */
export const QUOTE_RULE = [
    '## Quoting what was asked',
    '',
    'When a task card, plan line, or todo restates a requirement, put the original words in',
    'quotes: `「…」`, `“…”` or `"…"`. The plugin checks quoted prose against this',
    "session's own history and blocks the call when a span cannot be found there.",
    '',
    'Quote, do not paraphrase into quotation marks. When the words are not at hand, describe',
    'the request without quotes - an invented requirement costs more than a plain summary.',
].join(String.fromCharCode(10));

export const QUOTE_RULE_ID = 'dsh-ops:quote-rule';

export const QUOTE_RULE_REVISION = '1';

/** Section order: just above the standing rules, far below the tool contract. */
export const QUOTE_RULE_PRIORITY = 3310;

/** The one tool this checks. */
export const QUOTE_TOOL = 'todo_write';

/** Shortest span worth checking: below this a quote is punctuation, not evidence. */
export const MIN_QUOTE_CHARS = 2;

const SPANS = [
    /「([^」\n]{2,})」/g,
    /『([^』\n]{2,})』/g,
    /“([^”\n]{2,})”/g,
    /"([^"\n]{2,})"/g,
];

/**
 * The quoted spans of one string, in order, without repeats.
 * @param text - any string; other types yield an empty list.
 * @returns the inner text of each quote, trimmed.
 */
/**
 * A quote of a bare name is a reference, not a restatement of a requirement.
 *
 * Paths, keys and flags carry a separator ("lib/ptc/quote-check.js", "delivery-gate.enabled",
 * "run-all.sh") or an inner capital ("maxRounds"), have no spaces and nothing outside ASCII:
 * quoting one is simply how prose names it. Demanding that a path occur in the session history
 * blocked ordinary writing ("update \"package.json\"") on evidence that says nothing about what the
 * operator asked. Prose - a space, a non-ASCII character, or a bare word that names nothing -
 * stays checked, so an invented "urgent" is still refused.
 * @param span - one trimmed quoted span.
 * @returns whether the span could be a restatement of what was asked.
 */
const NAMES_SOMETHING = /[/\\:._=-]|[a-z][A-Z]/u;
export const restatedQuote = (span) => /[^\x20-\x7e]/u.test(span) || /\s/u.test(span) || !NAMES_SOMETHING.test(span);

export const quotedSpans = (text) => {
    if (typeof text !== 'string' || text.length === 0)
        return [];
    const found = new Set();
    for (const pattern of SPANS) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const span = match[1].trim();
            if (span.length >= MIN_QUOTE_CHARS && restatedQuote(span))
                found.add(span);
        }
    }
    return [...found];
};

/**
 * A comparison form: whitespace is not evidence, and the quote glyph itself is not
 * part of the words (a straight quote in history matches a curly quote in a card).
 * @param text - any string.
 * @returns the string with whitespace removed and quote glyphs unified.
 */
export const normaliseQuote = (text) => String(text ?? '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’]/g, "'");

/**
 * Everything the session has actually shown or said, in the order it was shown, as the separate
 * pieces it arrived in. The pieces matter: comparison drops whitespace, so gluing two messages into
 * one string would let a quote be assembled out of words that were never next to each other.
 * A surface that cannot be read yields an empty array, and an empty array disables the check rather
 * than blocking every card.
 * @param session - the agent's session (surface nodes + eventAt).
 * @returns the text parts of the visible session, or [].
 */
export const surfaceSegments = (session) => {
    const parts = [];
    try {
        for (const seq of session.surface.nodes) {
            const data = session.eventAt(seq)?.data;
            const content = data?.content;
            if (!Array.isArray(content))
                continue;
            for (const part of content) {
                if (part?.type === 'text' && typeof part.text === 'string')
                    parts.push(part.text);
                else if (typeof part?.text === 'string')
                    parts.push(part.text);
            }
        }
    }
    catch (error) {
        return [];
    }
    return parts;
};
/**
 * The same surface as one string, for callers that only need to know whether anything was said.
 * @param session - the agent's session.
 * @returns concatenated text of the visible session, or ''.
 */
export const surfaceText = (session) => surfaceSegments(session).join('\n');
/**
 * Which of these strings carry a quote the session never said.
 * @param texts - the candidate strings (todo contents, card lines).
 * @param history - the session surface text.
 * @returns the offending spans, normalised form preserved for the message.
 */
export const unfoundQuotes = (texts, history) => {
    // Each piece is compared on its own: a quote may reflow inside one message, but it may not be
    // stitched together from the tail of one message and the head of the next.
    const haystack = (Array.isArray(history) ? history : [history]).map(normaliseQuote).filter(piece => piece.length > 0);
    if (haystack.length === 0)
        return [];
    const missing = new Set();
    for (const text of texts) {
        for (const span of quotedSpans(text)) {
            const wanted = normaliseQuote(span);
            if (!haystack.some(piece => piece.includes(wanted)))
                missing.add(span);
        }
    }
    return [...missing];
};

/**
 * Build the block decision that turns a fabricated quote into an error result.
 * @param spans - the spans that were not found.
 * @param tool - the tool name, for the message.
 * @returns a `tools/post-execute` block decision.
 */
export const quoteBlock = (spans, tool = QUOTE_TOOL) => {
    const quoted = spans.map(span => '「' + span + '」').join('、');
    return {
        kind: 'block',
        feedback: [{
                type: 'text',
                text: `Blocked by the quote rule: ${tool} quotes words this session never said - ${quoted}. `
                    + 'Restate the item with the original words (they must occur in the session history), '
                    + 'or drop the quotation marks and describe the request. An invented requirement is worse '
                    + `than a plain paraphrase. This check runs after the call took effect: reissue ${tool} `
                    + 'with the corrected text so the stored item stops carrying it.',
            }],
        info: { code: 'QUOTE_NOT_FOUND', quotes: spans },
    };
};

/**
 * Check one `todo_write` argument set.
 * @param session - the agent's session.
 * @param args - the tool arguments.
 * @returns a block decision, or undefined when the call may proceed.
 */
export const quoteCheck = (session, args) => {
    const todos = Array.isArray(args?.todos) ? args.todos : [];
    const texts = todos.map(todo => typeof todo?.content === 'string' ? todo.content : '').filter(Boolean);
    if (texts.length === 0)
        return undefined;
    const spans = texts.flatMap(text => quotedSpans(text));
    if (spans.length === 0)
        return undefined;
    const segments = surfaceSegments(session);
    if (segments.length === 0)
        return undefined;
    const missing = unfoundQuotes(texts, segments);
    return missing.length > 0 ? quoteBlock(missing) : undefined;
};

/**
 * Apply the check to one post-execute decision. Kept separate from the hook so the
 * fail-open paths can be tested without a host context.
 * @param exec - the executed call.
 * @param decision - the decision produced by the previous post-execute handlers.
 * @param agent - the mounted agent, used when the call carries no agent.
 * @returns the original decision, or a block decision.
 */
export const quoteHookDecision = (exec, decision, agent) => {
    try {
        if (decision?.kind !== 'accept')
            return decision;
        if (exec?.name !== QUOTE_TOOL || exec?.signal?.aborted)
            return decision;
        const session = exec.agent?.session ?? agent?.session;
        return quoteCheck(session, exec.arguments) ?? decision;
    }
    catch (error) {
        return decision;
    }
};

/**
 * Register the rule as a resident section: it is re-rendered every request and never
 * enters the history, so a fold cannot drop it.
 * @param owner - context that owns the section's lifetime.
 * @param agent - the agent whose prompt receives it.
 * @param priority - prompt section order.
 * @returns a disposer that withdraws the section.
 */
export function registerQuoteRule(owner, agent, priority = QUOTE_RULE_PRIORITY) {
    return registerSystemSection(owner, agent, {
        id: QUOTE_RULE_ID,
        revision: QUOTE_RULE_REVISION,
        priority,
        text: QUOTE_RULE,
    });
}

/**
 * Mount both halves for one agent: the section, and the `todo_write` validator.
 * The validator never fails the step: an exception or an unreadable surface accepts.
 * @param ctx - the agent's context.
 * @param agent - the agent being mounted.
 * @returns a disposer that removes the hook.
 */
export function mountQuoteCheck(ctx, agent) {
    const offSection = registerQuoteRule(ctx, agent);
    const offHook = ctx.on('tools/post-execute', async (exec, result, next) => {
        const decision = await next();
        return quoteHookDecision(exec, decision, agent);
    });
    return () => {
        try {
            offHook?.();
        }
        catch (error) { /* the hook is gone already; nothing to undo */ }
        try {
            offSection?.();
        }
        catch (error) { /* the section is gone already; nothing to undo */ }
    };
}
