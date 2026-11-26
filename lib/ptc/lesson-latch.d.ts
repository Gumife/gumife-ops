import type { Session } from '@deepseek-ai/dsh-session';
/**
 * The sequence number of the newest durable step-tail message whose body contains head, or
 * undefined when the session surface carries no such message.
 */
export declare const lessonSeqInSurface: (session: Session, head: string) => number | undefined;
/** True when that newest message exists. */
export declare const lessonInSurface: (session: Session, head: string) => boolean;
