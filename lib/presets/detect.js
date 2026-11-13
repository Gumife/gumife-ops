import { presetOf, hasPresetRegistry } from '../consumer/identity.js';
import { MODE_IDS, MODE_PRESET } from './types.js';
const modes = new Map(MODE_IDS.map(mode => [MODE_PRESET[mode], mode]));
export function modeOf(ctx, agent) {
    const preset = presetOf(ctx, agent);
    return preset === undefined ? (hasPresetRegistry(ctx) ? undefined : 'standard') : modes.get(preset);
}
