/**
 * Identify the agent preset a live Agent was composed from.
 *
 * The preset id is the only authority for which OPS mode applies: a preset is a
 * scoped plugin composition, and a prompt or tool name is not a preset identity.
 * The value comes from the public preset registry when that service is mounted, then
 * from the session projection of the selection. The frozen session header is not a
 * source: it records the preset the session was created with, and a later selection
 * change would leave it stale (F306). A host with no preset registry at all is a
 * single-composition deployment (headless/SDK), which this plugin treats as the
 * built-in Standard composition so OPS keeps working there.
 */
import type { Context } from '../adapter/dsh/types.js';
import type { Agent } from '../adapter/dsh/types.js';
/**
 * The preset id an Agent is currently composed from.
 * @param ctx - a context on the same Cordis root as the Agent.
 * @param agent - the live Agent.
 * @returns the preset id, or undefined when no live source can name it.
 */
export declare function presetOf(ctx: Context, agent: Agent): string | undefined;
/**
 * The preset id in the session header: the value the session was created with, never the
 * preset an Agent runs after a selection change. Diagnosis only.
 */
export declare function declaredPreset(agent: Agent): string | undefined;
/** Whether the host has explicit preset compositions; headless fallback is consumer policy. */
export declare function hasPresetRegistry(ctx: Context): boolean;
