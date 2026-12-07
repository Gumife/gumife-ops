import { strict as assert } from 'node:assert';
import { BATCHING_GUIDANCE_ID } from '../../lib/ptc/batching-guidance.js';
import {
    STANDING_GUIDANCE,
    STANDING_GUIDANCE_ID,
    STANDING_GUIDANCE_PRIORITY,
    STANDING_GUIDANCE_REVISION,
    registerStandingGuidance,
} from '../../lib/ptc/standing-guidance.js';

// The standing rules ride the system prompt, so nothing at runtime can report when
// the text stops saying what it is supposed to say. These checks are the contract:
// the identity the section is registered under, the wiring that keeps it out of
// other agents' prompts, and the sentences the rest of the fork assumes are there.

const checks = [];
const check = (name, fn) => { checks.push({ name, fn }); };

/** A minimal stand-in for the host: one agent, one prompt service, one owner. */
const harness = () => {
    const sections = [];
    const disposers = [];
    const ctx = {
        effect: (fn) => { disposers.push(fn); return () => { }; },
        get: (name) => (name === 'systemPrompt'
            ? { section: (options) => { sections.push(options); return () => { sections.pop(); }; } }
            : undefined),
    };
    const owner = { effect: (fn) => { disposers.push(fn); return () => { }; } };
    const agent = { ctx };
    return { owner, agent, sections, disposers };
};

check('the section has one stable identity, namespaced under the batching rules', () => {
    assert.equal(STANDING_GUIDANCE_ID, BATCHING_GUIDANCE_ID + ':standing');
    assert.equal(STANDING_GUIDANCE_REVISION, '1');
    assert.equal(STANDING_GUIDANCE_PRIORITY, 3300, 'it sits beside the bash guidance, not among the tool contract sections');
});

check('registering passes the identity, order and exact text to the prompt service', () => {
    const { owner, agent, sections } = harness();
    registerStandingGuidance(owner, agent);
    assert.equal(sections.length, 1);
    const section = sections[0];
    assert.equal(section.order, STANDING_GUIDANCE_PRIORITY);
    assert.equal(section.interpolate, false, 'the text is literal: a stray brace must not be read as a placeholder');
    assert.ok(section.name.startsWith('dsh-ops:prompt-injection:'), section.name);
    assert.equal(section.text({ scope: agent }), STANDING_GUIDANCE);
    assert.equal(section.text({ scope: {} }), '', 'another agent never receives this text');
});

check('a second registration for one agent is refused, not shadowed', () => {
    const { owner, agent } = harness();
    registerStandingGuidance(owner, agent);
    assert.throws(() => registerStandingGuidance(owner, agent), /Duplicate system section id/u);
});

check('the owner ends the section when it is disposed', () => {
    const { owner, agent, sections } = harness();
    const stop = registerStandingGuidance(owner, agent);
    assert.equal(sections.length, 1);
    stop();
    assert.equal(sections.length, 0);
    // Disposing twice is not an error and does not withdraw a second section.
    stop();
    assert.equal(sections.length, 0);
});

check('the plan line and all three tiers are in the text', () => {
    assert.ok(STANDING_GUIDANCE.includes('// plan:'), 'the plan-line template is the anchor the model copies');
    assert.ok(/\[~\d+min\]/u.test(STANDING_GUIDANCE), 'the size suffix has a concrete shape');
    for (const tier of ['under ~5 minutes', '~5-20 minutes', 'over ~20 minutes'])
        assert.ok(STANDING_GUIDANCE.includes(tier), 'missing tier: ' + tier);
});

check('the estimate never decides whether the work happens', () => {
    assert.ok(STANDING_GUIDANCE.includes('The estimate never decides *whether* to do the work'));
    assert.ok(STANDING_GUIDANCE.includes('guessing low and being wrong is cheap'));
});

check('the three reminder categories and their once-per-session rule are stated', () => {
    for (const category of ['`bypass`', '`plan`', '`shape`'])
        assert.ok(STANDING_GUIDANCE.includes(category), 'missing category: ' + category);
    assert.ok(STANDING_GUIDANCE.includes('Each category speaks once per session'));
    assert.ok(STANDING_GUIDANCE.includes('Complying does not restore it'));
});

let failed = 0;
for (const entry of checks) {
    try {
        entry.fn();
        console.log('  ok  ' + entry.name);
    }
    catch (error) {
        failed += 1;
        console.error('  FAIL ' + entry.name + '\n' + String(error && error.stack || error));
    }
}
if (failed > 0) {
    console.error('standing-guidance: ' + failed + ' check(s) failed');
    process.exit(1);
}
console.log('standing-guidance: ' + checks.length + ' checks passed');
