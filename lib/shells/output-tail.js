/** Keeping the end of a truncated stream: that is where a failure explains itself. */
import fs from 'node:fs';

/** Tail carried alongside a truncated head. Small on purpose: this is presentation, not a copy. */
export const TAIL_CHARS = 8_000;
export const OMISSION = '\n…[前面省略，下面是输出的结尾]…\n';

/** Below this the split has no room to mean anything: a tiny cap keeps the plain head. */
const MIN_HEAD = 200;
/** Head kept when an in-memory stream is cut, so head + marker + tail still fits the caller's cap. */
export function withTail(text, cap, tailChars = TAIL_CHARS) {
    if (text.length <= cap)
        return text;
    const room = cap - OMISSION.length - tailChars;
    if (room < MIN_HEAD)
        return text.slice(0, cap);
    return text.slice(0, room) + OMISSION + text.slice(-tailChars);
}

/** The same tail, read from the file a boundary collector spilled to. Never throws. */
export function tailFromFile(file, deliveredBytes, tailChars = TAIL_CHARS) {
    if (typeof file !== 'string')
        return '';
    try {
        const size = fs.statSync(file).size;
        if (size <= deliveredBytes)
            return '';
        const cap = Math.min(tailChars, size - deliveredBytes);
        const handle = fs.openSync(file, 'r');
        try {
            const buffer = Buffer.alloc(cap);
            fs.readSync(handle, buffer, 0, cap, size - cap);
            let text = buffer.toString('utf8');
            // A cut can land inside a character; drop the broken leading fragment.
            if (text.startsWith('\uFFFD'))
                text = text.slice(text.indexOf('\n') + 1 || text.length);
            return text;
        }
        finally {
            fs.closeSync(handle);
        }
    }
    catch {
        return '';
    }
}