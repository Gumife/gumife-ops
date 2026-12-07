import type { Agent } from '../adapter/dsh/types.js';
/** Identity of the guidance in the host message source. */
export declare const BATCHING_GUIDANCE_ID = "batching-guidance";
/** Revision of the guidance text; bump it when the wording or the file format changes. */
export declare const BATCHING_GUIDANCE_REVISION = "9";
/**
 * Load the batch-call guidance from an editable Markdown file.
 * The file is read once per location and cached; an unreadable or empty file
 * yields '' so delivery is skipped instead of failing a tool result.
 * @param filePath - optional override location (absolute path or file URL).
 * @returns the trimmed guidance text, or '' when it cannot be read.
 */
export declare function loadBatchingGuidance(filePath?: string | URL): string;
/** A program shorter than this is treated as single-step unless it is structured. */
export declare const THIN_CODE_CHARS = 800;
/** The directive every program opens with: its declared operation list. */
export declare const PLAN_DIRECTIVE = "// plan:";
/** Features observable in the program text alone. */
export interface ProgramShape {
    /** Whether the first physical line carries a nonempty plan comment. */
    readonly hasFirstLinePlan: boolean;
    /** Operations the plan line declares; 0 when there is no plan line. */
    readonly declaredOperations: number;
    /** Static dispatch sites; a loop or map counts one, not its runtime fan-out. */
    readonly dispatchSites: number;
    readonly hasBatchingStructure: boolean;
    readonly hasBranching: boolean;
    readonly isWaiting: boolean;
    /** File work routed through the shell or raw Node IO instead of the OPS APIs. */
    readonly bypassesFileTools: boolean;
    /** A direct Node IO call (`fs.x(...)`, `spawn(...)`), judged even with no dispatch site (F181). */
    readonly directFileCalls: boolean;
    readonly chars: number;
    /** Every dispatch is a terminal tool (present / todo_write / ask_user_question). */
    readonly terminalOnly: boolean;
}
/**
 * Read the operations a program declared on its first line.
 * @param code - the `run_code` program text.
 * @returns the declared entries; empty when the first line carries no plan comment.
 */
export declare function parsePlan(code: unknown): string[];
/**
 * Read the static shape of one program.
 * @param code - the `run_code` program text, or anything that is not a string.
 * @returns the observable features; an absent program has zero of each.
 */
export declare function analyzeProgram(code: unknown): ProgramShape;
/** Which of the three tracked categories one program breaks. */
export interface ProgramViolations {
    /** The first line declares no operations. */
    readonly plan: boolean;
    /** File work bypassed the OPS APIs. */
    readonly bypass: boolean;
    /** The program spent a round trip on one operation it could have batched. */
    readonly shape: boolean;
}
/**
 * Classify one program into the three independently latched categories.
 *
 * They are kept separate on purpose: a write window or a single verdict would let
 * one category mask another, and the notice for each one names a different fix.
 * @param shape - the parsed shape of the program.
 * @returns whether each category was violated.
 */
export declare function violationsOf(shape: ProgramShape): ProgramViolations;
/** The three independently latched categories. */
export type BatchingCategory = 'plan' | 'bypass' | 'shape';
/** Delivery priority when one program breaks several categories at once. */
export declare const CATEGORY_PRIORITY: readonly BatchingCategory[];
/** One notice to deliver, attributed to the category that earned it. */
export interface ProgramNotice {
    readonly category: BatchingCategory;
    /** Host turn the notice belongs to; 0 until the host reported one. */
    readonly turn: number;
    readonly text: string;
}
/** The opening sentence that identifies each delivered notice. */
export declare const NOTICE_HEADS: Readonly<Record<BatchingCategory, string>>;
/**
 * Categories whose notice already sits in the session surface.
 *
 * The latch is memory-only, so a restarted host would re-arm every category and repeat
 * notices the conversation already carries. The notices are durable `user/message`
 * events, so the session's own history answers the question; an unreadable session
 * reports none (repeat, never silence).
 * @param session - the session whose surface is read.
 * @returns the categories already delivered in this session.
 */
export declare function deliveredCategoriesInSurface(session: unknown): Set<BatchingCategory>;
/** Per-agent latch over the three categories. */
export interface ProgramLatch {
    /** Advance the host turn. Repeating the same turn is a no-op; latches stay as they are. */
    noteTurn(agent: Agent, turn: number): void;
    /**
     * Record one program and return the notice it earns, if any.
     *
     * The notice is a reservation: the category stays armed until commit() confirms that
     * the notice reached the host, so a failed delivery is offered again by the next program.
     */
    observe(agent: Agent, code: unknown): ProgramNotice | undefined;
    /**
     * Close the latch for a reserved notice once it was handed to the host.
     * @returns whether this call closed it; a category that already delivered returns false.
     */
    commit(agent: Agent, category: BatchingCategory): boolean;
    /** Whether a category may still deliver in this session. */
    isArmed(agent: Agent, category: BatchingCategory): boolean;
    /** Deliveries so far in this session, for the optional telemetry line. */
    stats(agent: Agent): {
        turn: number;
        plan: number;
        bypass: number;
        shape: number;
        total: number;
    };
    /** Drop all state for one agent. */
    forget(agent: Agent): void;
}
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
export declare function noticeText(category: BatchingCategory, shape: ProgramShape): string;
/**
 * Create the per-agent latch used by the root `run_code` trigger.
 *
 * Each category speaks once per agent session. Compliance does not restore the right
 * to speak: one delivery tells the model the rule exists, while the same notice repeated
 * on every regression stops being read — past the first copy the marginal value is zero
 * and the context cost keeps being paid. Only a fresh agent, or an explicit forget,
 * restores the latches. A latch closes only once its notice reached the host: observe()
 * reserves and commit() confirms, so an undelivered notice is retried, never lost.
 * @returns the latch; state is keyed by agent identity and never serialized.
 */
export declare function createProgramLatch(): ProgramLatch;
