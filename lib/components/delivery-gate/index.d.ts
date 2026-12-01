/**
 * `dsh-ops/delivery-gate` row: run the workspace acceptance script when a turn
 * stops, and steer the model back to work while it fails.
 *
 * WHY THIS IS A ROW AND NOT PART OF A MODE
 *
 * It adds a listener to every turn stop and a prompt section, and it decides
 * whether a turn may be reported as finished. A workspace with no acceptance
 * script must not pay for either, so the decision has to be switchable on its
 * own and torn down through the normal fiber lifecycle.
 *
 * WHY THE GATE ALLOWS BY DEFAULT
 *
 * With no `delivery-gate.scripts` configured this row registers nothing at
 * all. A gate that guesses which script is the acceptance suite would block
 * turns on the wrong command, and blocking a turn is far more expensive than
 * missing one. It also stands down (one log line, no listener) when no usable
 * bash can be resolved, because the WSL launcher on a host without a
 * distribution exits 1 without running anything.
 *
 * @module dsh-ops/components/delivery-gate
 */
import type { Context } from '../../adapter/dsh/types.js';
export declare const name = "dsh-ops-delivery-gate";
/**
 * Mount the row.
 *
 * @param ctx - the row's cordis context.
 * @param rawConfig - the `delivery-gate` section body, validated by
 *   `resolveDeliveryGateConfig`.
 */
export declare function apply(ctx: Context, rawConfig?: unknown): void;
