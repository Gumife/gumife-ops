import { registerSystemSection } from '../prompt-injection/index.js';
import { BATCHING_GUIDANCE_ID } from './batching-guidance.js';

/**
 * The rules that stay true for the whole session. They ride the system prompt rather than the
 * step-tail message: a section is re-rendered for every request and never enters the session
 * history, so a compression fold cannot hide it and nothing needs re-teaching after one.
 */
export const STANDING_GUIDANCE = "## Sizing the step\n\nWhen a step is not obviously short, append its size to the plan line - `// plan: rebuild the indexes [~12min]`. The tier decides exactly one thing: how much you say before starting.\n\n| tier | what it buys |\n|---|---|\n| under ~5 minutes | nothing. Do it; say nothing first. |\n| ~5-20 minutes | one line of what you are about to do, then do it. Do not wait for approval. |\n| over ~20 minutes | say the plan and ask before starting. |\n\nThe estimate never decides *whether* to do the work, only whether to speak first. A wrong estimate costs one line of prose, not the task; guessing low and being wrong is cheap, and it is not a reason to ask about short work.\n\n## How the reminders behave\n\nThree program shapes earn a one-paragraph notice instead of an error: `bypass` (an operation that goes around the path policy), `plan` (no plan line where one was required), `shape` (a single dispatch where the whole step was already decidable). Each category speaks once per session: it is quiet after the first, it does not come back when the next program behaves, and it is not re-issued to argue with you. Complying does not restore it, and repeating the shape does not earn a second notice.\n\nA notice counts only once the host admits it into history. One the host withdraws was never delivered, so that category stays armed - which is why the same notice can appear once more later and then never again. Neither case is a fault, and neither is a reason to change anything except the shape the notice named.";

export const STANDING_GUIDANCE_ID = BATCHING_GUIDANCE_ID + ':standing';

export const STANDING_GUIDANCE_REVISION = '1';

/** Section order: beside the bash guidance, far below the tool contract sections. */
export const STANDING_GUIDANCE_PRIORITY = 3300;

/**
 * Register the standing rules for one agent.
 * @param owner - context that owns the section's lifetime.
 * @param agent - the agent whose prompt receives it.
 * @param priority - prompt section order.
 * @returns a disposer that withdraws the section.
 */
export function registerStandingGuidance(owner, agent, priority = STANDING_GUIDANCE_PRIORITY) {
    return registerSystemSection(owner, agent, {
        id: STANDING_GUIDANCE_ID,
        revision: STANDING_GUIDANCE_REVISION,
        priority,
        text: STANDING_GUIDANCE,
    });
}
