/**
 * Delivery byte counters for the two independent result paths.
 *
 * native - the text a direct tool result shows the model (renderNative output).
 * ptc    - the serialized Outcome a run_code program receives (toOutcome value).
 *
 * The paths are separate by design (the header above renderNative says so). Under PTC the model
 * sees only what the program returns, which neither this module nor the plugin can observe, so
 * the two numbers stay apart and are never summed into one "model-visible" figure.
 */
import { Buffer } from 'node:buffer';
const counters = {
    native: { calls: 0, bytes: 0 },
    ptc: { calls: 0, bytes: 0 },
};
const size = (text) => typeof text === 'string' ? Buffer.byteLength(text, 'utf8') : 0;
/** Count one native presentation: the text the model reads from a direct tool result. */
export function noteNativeDelivery(text) {
    counters.native.calls += 1;
    counters.native.bytes += size(text);
}
/** Count one PTC delivery: the bytes a run_code program receives, not what the model reads. */
export function notePtcDelivery(value) {
    counters.ptc.calls += 1;
    let text;
    try {
        text = JSON.stringify(value);
    }
    catch {
        text = undefined;
    }
    counters.ptc.bytes += size(text);
}
/** Snapshot both paths; the numbers are intentionally reported separately. */
export function deliverySnapshot() {
    return {
        native: { ...counters.native },
        ptc: { ...counters.ptc },
        note: 'native = text the model reads; ptc = bytes the program receives. Not additive.',
    };
}
/** Test hook: zero both paths. */
export function resetDeliveryStats() {
    counters.native.calls = 0;
    counters.native.bytes = 0;
    counters.ptc.calls = 0;
    counters.ptc.bytes = 0;
}
