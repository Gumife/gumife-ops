// The batching-guidance lesson rides durable history: the step-tail message it
// delivered becomes a surface node of its own session. A restarted process starts
// with an empty in-memory latch, so the session's own surface is the only record
// that can answer "was this session already taught?".
//
// Same-source notices (plan-line, shape) carry the identical source shape and
// revision, so the caller passes the lesson's text head and only a message that
// contains it counts.
//
// The newest matching seq is returned, not a boolean: the caller needs the seq to
// ask whether a compression fold has since hidden that exact message.
//
// A scan that cannot read the session returns undefined: a missing lesson is the
// cheaper failure, and withholding one silently is not.
import { BATCHING_GUIDANCE_ID } from './batching-guidance.js';
export const lessonSeqInSurface = (session, head) => {
    if (typeof head !== 'string' || head.length === 0)
        return undefined;
    let newest;
    try {
        for (const seq of session.surface.nodes) {
            const data = session.eventAt(seq)?.data;
            const source = data?.source;
            if (source?.kind !== 'dsh-ops:step-tail' || source.contributor !== BATCHING_GUIDANCE_ID)
                continue;
            const text = (data.content ?? []).map(part => part?.type === 'text' ? part.text : '').join('\n');
            if (text.includes(head) && (newest === undefined || seq > newest))
                newest = seq;
        }
    }
    catch (error) {
        return undefined;
    }
    return newest;
};
export const lessonInSurface = (session, head) => lessonSeqInSurface(session, head) !== undefined;
