import type { AssembleContext, PromptAssembly, SystemPrompt, ToolActivationContext } from '../adapter/dsh/types.js';
/** The section the host uses to mark a PTC step; every layer reads it through the tests below (F262). */
export declare const PTC_ONLY_SECTION = 'tools:ptc-only';
/** A PTC step exposes exactly one tool, and that tool is `run_code`. */
export declare function isPtcTools(tools: PromptAssembly['tools']): boolean;
/** "Is PTC text present" on its own. */
export declare function hasPtcSection(assembly: Pick<PromptAssembly, 'sections'>): boolean;
/** One `run_code` and PTC text: the whole judgement a layer makes about one assembly. */
export declare function isPtcAssembly(assembly: Pick<PromptAssembly, 'tools' | 'sections'>): boolean;
/** A step-less probe of a PTC scope: 0.3.0 renders the section text per step. */
export declare function isPtcProbe(assembly: Pick<PromptAssembly, 'tools' | 'sections'>): boolean;
export declare function isPresentationProbe(context: AssembleContext): boolean;
export declare function inspectPresentation(prompt: Pick<SystemPrompt, 'assemble'>, scope: NonNullable<AssembleContext['scope']>, signal?: AbortSignal): Promise<PromptAssembly>;
/** One read-only mode probe per exact resolve context; never publishes or consumes selection. */
export declare function activationIsPtc(prompt: Pick<SystemPrompt, 'assemble'>, context: ToolActivationContext): Promise<boolean>;
/**
 * A per-agent, per-revision memo for one presentation probe: at most one completed probe per agent
 * and revision, never an in-flight one (F282).
 */
export declare function revisionMemo<T>(revision: () => number): (agent: object, probe: () => Promise<T>) => Promise<T>;
export declare function isNativePresentation(prompt: Pick<SystemPrompt, 'assemble'>, scope: NonNullable<AssembleContext['scope']>, signal?: AbortSignal): Promise<boolean>;
