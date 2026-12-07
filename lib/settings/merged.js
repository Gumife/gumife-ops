import { RETIRED_MODES, withoutRetiredModes } from '../local/profile.js';
/**
 * The one configuration surface of the single `dsh-ops` row.
 *
 * The maintainer's page is deliberately small: bundle-wide switches and mode
 * switches (including resident tools only for enhanced presets). Every other
 * accepted key stays YAML-only, so the page cannot grow into a second settings
 * application. Features keep their own
 * resolver for those keys; this module only owns what the page exposes.
 *
 * Gating, as specified: a mode's "hide official tools" and "dynamic tools" only
 * take effect while the matching bundle-wide switch is on. The mode switch keeps
 * the operator's intent and simply stops applying.
 */
import { ConfigError } from '../config.js';
import { resolveModeConfig } from '../presets/config.js';
import { MODE_IDS } from '../presets/types.js';
import { resolveDiscoveryConfig } from '../discovery/config.js';
import { resolveConfig, resolveResultCacheConfig } from '../config.js';
import { MAX_WORKER_TIMEOUT_MS } from '../execution/protocol.js';
import { resolvePanelConfig } from '../panel/collect.js';
import { resolveActivityConfig } from '../tui/activity.js';
import { resolveDiskConfig } from '../disk/ownership.js';
import { resolveDeliveryGateConfig } from '../delivery-gate/config.js';
import { companionVersion } from './companion.js';
import { PRESET_SETTINGS } from './preset-schema.js';
import { customPresets } from './presets.js';
import { editable, settingsConfig } from './schema.js';
/** Preset sections, in page order. */
export const MODES = MODE_IDS;
/** Every section the row accepts. */
export const FEATURES = [...MODES, 'discovery', 'download-guard', 'delivery-gate', 'resultCache', 'panel', 'tui', 'disk', 'other'];
// The upstream table keeps every built-in preset, retired ones included: it is a
// default lookup, and the retired preset is dropped from the resolved object below
// instead. Removing its entry here would also remove the default that resolves it.
const ENABLED_BY_DEFAULT = Object.freeze({
    minimal: true, standard: true, ptc: true, 'ops-ptc': true, cordis: true, discovery: true,
    // The download guard is off until an operator names a downloader: mounting it
    // against an empty template would register a listener that can never act.
    'download-guard': false, resultCache: true, panel: false, tui: false, disk: true, other: false,
    // The delivery gate runs a workspace script on every stop; opt-in, like the
    // download guard, because a profile without a script gains only a listener.
    'delivery-gate': false,
});
function object(name, value) {
    if (value === undefined || value === null)
        return {};
    if (typeof value !== 'object' || Array.isArray(value))
        throw new ConfigError(`${name} must be an object`);
    return value;
}
function split(name, value) {
    const raw = object(name, value);
    const enabled = raw.enabled ?? ENABLED_BY_DEFAULT[name];
    if (typeof enabled !== 'boolean')
        throw new ConfigError(`${name}.enabled must be boolean`);
    const keys = Object.keys(raw);
    if (keys.includes('config') && keys.every(key => key === 'enabled' || key === 'config' || key === 'raw')) {
        // The {enabled, config} envelope is this module's own resolved output, not a row an
        // operator writes, and it cannot be read back: five of the six resolvers reject their own
        // output (the panel's and the TUI's throw while reading a list), and the sixth —
        // delivery-gate — accepts it but leaves the raw body empty, so the next save writes the
        // switch and drops every knob. Saying so is the only outcome that cannot lose data.
        throw new ConfigError(`${name} was given its resolved slice; write the section's own keys instead`);
    }
    const { enabled: _ignored, ...rest } = raw;
    return { enabled, rest };
}
function flag(container, key, fallback) {
    const value = container[key];
    if (value === undefined)
        return fallback;
    if (typeof value !== 'boolean')
        throw new ConfigError(`${key} must be boolean`);
    return value;
}
/** The worker budget a global row may set; absent leaves the mode's own value in charge. */
function budget(container) {
    const value = container.toolCallTimeoutMs;
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > MAX_WORKER_TIMEOUT_MS)
        throw new ConfigError(`toolCallTimeoutMs must be a positive finite number of milliseconds up to ${MAX_WORKER_TIMEOUT_MS}`);
    return value;
}
/**
 * Validate the whole row configuration.
 * @param raw - the Loader row's config.
 * @returns every section, enabled or not, with its own validated slice.
 * @throws ConfigError naming the section and key that failed.
 */
export function resolveMergedConfig(raw) {
    if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
        throw new ConfigError('config must be an object');
    }
    const input = (raw ?? {});
    for (const key of Object.keys(input)) {
        if (key === 'global' || key === 'presets' || FEATURES.includes(key))
            continue;
        // A retired preset's section is the leftover of a feature this fork dropped on purpose, and
        // an operator restoring an old row is the normal way to meet one. The body is still
        // validated below (modeState throws on a malformed one) and then dropped by
        // withoutRetiredModes, so tolerating the name here only changes the outcome of a *stale*
        // section: the row mounts its tools instead of being unloaded whole. A name that is not
        // retired still rejects, which is what keeps a typo loud (#1049).
        if (RETIRED_MODES.includes(key))
            continue;
        throw new ConfigError(`unknown section ${JSON.stringify(key)}; accepted sections are global, ${FEATURES.join(', ')}`);
    }
    const globalRaw = object('global', input.global);
    for (const key of Object.keys(globalRaw)) {
        if (!['bash', 'hidePwsh', 'hideOfficialTools', 'dynamicTools', 'forceDefaultOpsPtc', 'toolCallTimeoutMs'].includes(key))
            throw new ConfigError(`unknown global key ${JSON.stringify(key)}`);
    }
    const normalized = Object.hasOwn(input, 'presets') ? unwrapPresetOptions(object('presets', input.presets)) : input.presets;
    // The upstream table is keyed by every built-in preset; the local profile drops the
    // retired ones from both this table and the accepted-section lists above.
    const modeStates = withoutRetiredModes({
        minimal: modeState('minimal', input.minimal),
        standard: modeState('standard', input.standard),
        ptc: modeState('ptc', input.ptc),
        'ops-ptc': modeState('ops-ptc', input['ops-ptc']),
        cordis: modeState('cordis', input.cordis),
    });
    return {
        presets: customPresets(normalized),
        global: {
            bash: flag(globalRaw, 'bash', true),
            hidePwsh: flag(globalRaw, 'hidePwsh', true),
            hideOfficialTools: flag(globalRaw, 'hideOfficialTools', true),
            dynamicTools: flag(globalRaw, 'dynamicTools', true),
            forceDefaultOpsPtc: flag(globalRaw, 'forceDefaultOpsPtc', true),
            toolCallTimeoutMs: budget(globalRaw),
        },
        ...modeStates,
        discovery: discoveryState(input.discovery),
        'download-guard': downloadGuardState(input['download-guard']),
        'delivery-gate': deliveryGateState(input['delivery-gate']),
        resultCache: resultCacheState(input.resultCache),
        panel: panelState(input.panel),
        tui: tuiState(input.tui),
        disk: diskState(input.disk),
        other: otherState(input.other),
    };
}
/**
 * Unwrap the `options:` envelope an older settings page saved around each preset body.
 *
 * A null or scalar body is a configuration error, not something to hand to the next
 * validator: destructuring it threw a `TypeError`, which `apply` rethrows because it
 * is not a `ConfigError`, so the row went away with no rejection notice (M7).
 */
function unwrapPresetOptions(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return raw;
    // One entry at a time. The old shape was all-or-nothing: every preset had to be exactly
    // {options:{...}} or the object went through untouched, so a single entry carrying anything
    // else kept every envelope intact and the whole row was rejected. That is exactly what the
    // page produces on its first save over an old config — it reads `presets.<id>.profile` flat,
    // shows defaults, and writes one sibling next to the stale envelope (#F28, same outcome as
    // #1049: a rejected row publishes no ops tool at all).
    const out = {};
    for (const [id, value] of Object.entries(raw)) {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
            // Not an object: hand it on unchanged so `customPresets` reports it, with its own text.
            out[id] = value;
            continue;
        }
        if (!Object.hasOwn(value, 'options')) {
            out[id] = value;
            continue;
        }
        const { options: envelope, ...siblings } = value;
        let base = envelope;
        // Tolerate a doubled envelope (`options.options`) as well: the resolved slice is
        // `{options:{...}}`, so a row saved straight from that object carries one more level.
        for (let depth = 0; depth < 2 && base !== null && typeof base === 'object' && !Array.isArray(base)
            && Object.hasOwn(base, 'options'); depth += 1) {
            base = base.options;
        }
        if (base === null || typeof base !== 'object' || Array.isArray(base))
            throw new ConfigError(`presets.${id}.options must be an object`);
        const { preset: _ignored, ...rest } = base;
        // A sibling key is the page's most recent edit and must win over the stale envelope, or
        // flipping one switch would be silently undone by the value inside `options`.
        out[id] = { ...rest, ...siblings };
    }
    return out;
}
function modeState(name, value) {
    const { enabled, rest } = split(name, value);
    return { enabled, config: resolveModeConfig(rest, name), raw: rest };
}
function discoveryState(value) {
    const { enabled, rest } = split('discovery', value);
    return { enabled, config: resolveDiscoveryConfig(rest), raw: rest };
}
function downloadGuardState(value) {
    const { enabled, rest } = split('download-guard', value);
    return { enabled, config: resolveConfig(rest).downloadGuard, raw: rest };
}
function deliveryGateState(value) {
    const { enabled, rest } = split('delivery-gate', value);
    // The switch lives in the section envelope, the knobs in the resolved body;
    // folding it in keeps one object for the component and its YAML mirror.
    return { enabled, config: { ...resolveDeliveryGateConfig(rest), enabled }, raw: rest };
}
function resultCacheState(value) {
    const { enabled, rest } = split('resultCache', value);
    return { enabled, config: resolveResultCacheConfig(rest), raw: rest };
}
function panelState(value) {
    const { enabled, rest } = split('panel', value);
    return { enabled, config: resolvePanelConfig(rest), raw: rest };
}
function diskState(value) {
    const { enabled, rest } = split('disk', value);
    return { enabled, config: resolveDiskConfig(rest), raw: rest };
}
function otherState(value) {
    const raw = object('other', value);
    if (Object.hasOwn(raw, 'config') && Object.keys(raw).every(key => ['config', 'raw', 'enabled'].includes(key)))
        return otherState(raw.raw ?? raw.config);
    // `enabled` may arrive from the validated shape; this section has no enable switch.
    for (const key of Object.keys(raw))
        if (key !== 'pwsh7Link' && key !== 'enabled')
            throw new ConfigError(`unknown other key ${JSON.stringify(key)}`);
    // Absent keeps detection in charge; only a saved boolean counts as an explicit choice.
    const saved = raw.pwsh7Link;
    return { enabled: false, config: { pwsh7Link: typeof saved === 'boolean' ? saved : false },
        raw: typeof saved === 'boolean' ? { pwsh7Link: saved } : {} };
}
function tuiState(value) {
    const { enabled, rest } = split('tui', value);
    return { enabled, config: resolveActivityConfig(rest), raw: rest };
}
/**
 * One mode's slice with the bundle gates applied.
 * @param state - the mode's own section.
 * @param global - the bundle-wide switches.
 * @returns keys safe to hand the component module.
 */
export function effectiveMode(state, global, pwsh7Link = false) {
    const raw = state.raw ?? {};
    return {
        ...raw,
        residentTools: state.config.residentTools,
        bash: flag(raw, 'bash', true) && global.bash,
        // The companion plugin replaces pwsh 5.1 only while the host shell stays visible.
        hidePwsh: flag(raw, 'hidePwsh', state.config.hidePwsh) && global.hidePwsh && !pwsh7Link,
        hideOfficialTools: flag(raw, 'hideOfficialTools', true) && global.hideOfficialTools,
        dynamicTools: flag(raw, 'dynamicTools', true) && global.dynamicTools,
        // The full tier is only meaningful while on-demand loading exists; a bundle-wide
        // switch that turns dynamic loading off hands the row back its legacy default.
        ...(raw.disclosurePolicy === 'full' && !(flag(raw, 'dynamicTools', true) && global.dynamicTools)
            ? { disclosurePolicy: 'on-demand' } : {}),
        // A bundle-wide budget wins over the mode row's own; absent keeps the row's value.
        toolCallTimeoutMs: global.toolCallTimeoutMs ?? raw.toolCallTimeoutMs,
    };
}
/**
 * Whether the host shell stays visible because the companion plugin is installed.
 *
 * This decision was spelled out three times — the row's own mount, the custom-preset loop and
 * the settings snapshot's per-mode view — and the third copy had already dropped the caller's
 * environment, so an injected tree answered the mount while `process.env` answered the page.
 * One function, one answer: a saved boolean wins, and absence asks the learner's own tree.
 * @param merged - the resolved row.
 * @param options - environment and clock, injectable for tests.
 * @returns whether the companion keeps the host pwsh visible.
 */
export function linkedPwsh(merged, options = {}) {
    const saved = merged?.other?.raw?.pwsh7Link;
    return typeof saved === 'boolean' ? saved : companionVersion({ ...options, sweep: false }) !== undefined;
}

/** Whether this mode's sessions receive the discovery entry. */
export function dynamicForMode(state, global) {
    return global.dynamicTools && flag(state.raw ?? {}, 'dynamicTools', true);
}
const boolean = (description) => editable('boolean', description);
const MODE_SWITCHES = {
    bash: boolean('Publish Bash for authorized sessions.'),
    hidePwsh: boolean('Hide the official Windows shell; off leaves it visible to the model.'),
    hideOfficialTools: boolean('Hide the official file tools this mode replaces (bundle switch must be on).'),
    dynamicTools: boolean('Publish the discovery entry to this mode (bundle switch must be on).'),
};
function modeSection(mode) {
    // The compact OPS PTC row exposes only its apply switch and the JSON directory
    // gate; Bash, resident tools and disclosure stay in YAML for this preset.
    if (mode === 'ops-ptc')
        return { type: 'object', dict: {
                enabled: boolean('Apply this mode to its sessions.'),
                dynamicTools: boolean('Publish the JSON tool directory to this mode (bundle switch must be on).'),
            } };
    return { type: 'object', dict: { enabled: boolean('Apply this mode to its sessions.'),
            ...(mode === 'minimal' ? {} : { residentTools: boolean('Publish baseline file tools independently of dynamic loading.') }),
            bashPath: editable('string', 'Optional explicit Bash executable selected on the runtime page.'),
            ...MODE_SWITCHES } };
}
/**
 * The row's own keys, as the Loader hands them to apply.
 * @param value - a raw or already-validated row config.
 * @returns the config with every section's keys preserved.
 */
export function hostConfig(value) {
    const merged = resolveMergedConfig(value);
    const out = { global: { ...merged.global } };
    if (Object.keys(merged.presets).length)
        out.presets = Object.fromEntries(Object.entries(merged.presets).map(([id, row]) => {
            const { preset: _identity, ...options } = row.options;
            return [id, options];
        }));
    for (const feature of FEATURES) {
        const state = merged[feature];
        out[feature] = state.raw === undefined ? { enabled: state.enabled } : { enabled: state.enabled, ...state.raw };
    }
    return out;
}
/** The host settings descriptor of the single row. */
export const Config = settingsConfig(hostConfig, {
    presets: PRESET_SETTINGS,
    global: { type: 'object', dict: {
            bash: boolean('Bundle switch: allow presets to publish Bash.'),
            hidePwsh: boolean('Bundle switch: allow presets to hide the official Windows shell.'),
            hideOfficialTools: boolean('Bundle switch: allow presets to hide the official file tools.'),
            dynamicTools: boolean('Bundle switch: allow presets to publish the discovery entry.'),
            forceDefaultOpsPtc: boolean('Bundle switch: make new sessions default to the OPS (PTC) preset; off restores the previous or official default.'),
        } },
    minimal: modeSection('minimal'), standard: modeSection('standard'), ptc: modeSection('ptc'),
    cordis: modeSection('cordis'),
    // Only the switch is editable; capture limits, PTC pools, routing text, worker
    // paths and the credential fence stay YAML-only by design.
    panel: { type: 'object', dict: { enabled: boolean('Capture OPS activity for developer diagnosis.') } },
    tui: { type: 'object', dict: { enabled: boolean('Link OPS into dsh-tui when both plugins are installed.') } },
    // The knobs stay YAML-only: only the switch is a settings-page choice.
    'delivery-gate': { type: 'object', dict: { enabled: boolean('Run the workspace acceptance script when a turn stops and steer the model back with the tail of a failure.') } },
    other: { type: 'object', dict: { pwsh7Link: boolean('With dsh-win-pwsh7, keep the host pwsh visible so the plugin can point it at pwsh 7.') } },
});

/**
 * Read the Host row config, or say why it could not be read.
 *
 * The caller needs to tell two situations apart: a row that resolves, and a row the Host
 * rejected. Substituting defaults for the second one describes a configuration nobody wrote.
 * @param read - the Host's config getter, or undefined when the fiber has none.
 * @returns the resolved row, or the rejection message.
 */
export function readMergedConfig(read) {
    let raw;
    try {
        raw = typeof read === 'function' ? read() : undefined;
    }
    catch (error) {
        return { configError: error instanceof Error ? error.message : String(error) };
    }
    try {
        return { merged: resolveMergedConfig(raw) };
    }
    catch (error) {
        return { configError: error instanceof Error ? error.message : String(error) };
    }
}
