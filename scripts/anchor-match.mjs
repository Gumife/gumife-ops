/** Locate a mutation anchor by its words, not its bytes. */
/**
 * An anchor is a slice of the file it mutates, so a reindent or a line-wrap used to move it and
 * the mutation silently became a no-op. This matches after collapsing every whitespace run to one
 * space, and maps the match back to the original offsets so the replacement lands exactly where the
 * anchor was written.
 */

/** Collapse whitespace runs to one space and trim, remembering where each kept character came from. */
function normalize(text) {
    const chars = [];
    const map = [];
    let pending = -1;
    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];
        if (character === ' ' || character === '\t' || character === '\n' || character === '\r') {
            if (pending === -1) pending = index;
            continue;
        }
        if (pending !== -1) {
            chars.push(' ');
            map.push(pending);
            pending = -1;
        }
        chars.push(character);
        map.push(index);
    }
    // Drop leading and trailing whitespace so an anchor written with or without ending newlines matches.
    while (chars[0] === ' ') { chars.shift(); map.shift(); }
    while (chars[chars.length - 1] === ' ') { chars.pop(); map.pop(); }
    return { text: chars.join(''), map };
}

/** How many times the anchor occurs, ignoring whitespace differences. */
export function countAnchor(text, anchor) {
    const haystack = normalize(text).text;
    const needle = normalize(anchor).text;
    if (needle === '') return 0;
    let count = 0;
    for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count += 1;
    return count;
}

/** Replace every occurrence; returns the new text and how many replacements landed. */
export function replaceAnchor(text, anchor, replacement) {
    const haystack = normalize(text);
    const needle = normalize(anchor).text;
    if (needle === '') return { text, replaced: 0 };
    const spans = [];
    for (let at = haystack.text.indexOf(needle); at !== -1; at = haystack.text.indexOf(needle, at + needle.length)) {
        const start = haystack.map[at];
        const end = haystack.map[at + needle.length - 1] + 1;
        spans.push([start, end]);
    }
    let out = text;
    for (let index = spans.length - 1; index >= 0; index -= 1) {
        const [start, end] = spans[index];
        out = out.slice(0, start) + replacement + out.slice(end);
    }
    return { text: out, replaced: spans.length };
}