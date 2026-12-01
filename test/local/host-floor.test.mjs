import assert from 'node:assert/strict';
import { declaredHostFloor, versionBelowFloor } from '../../lib/adapter/dsh/host-floor.js';

// Deterministic: pure semver comparison, no host needed (R17).
assert.equal(versionBelowFloor('0.2.1', '0.2.2-rc.1'), true, 'an older patch is below the floor');
assert.equal(versionBelowFloor('0.2.2', '0.2.2-rc.1'), false, 'a release outranks its own prerelease');
assert.equal(versionBelowFloor('0.2.2-rc.1', '0.2.2-rc.1'), false, 'the floor itself is supported');
assert.equal(versionBelowFloor('0.2.2-rc.0', '0.2.2-rc.1'), true, 'an earlier prerelease is below');
assert.equal(versionBelowFloor('0.2.3-alpha.2', '0.2.2-rc.1'), false, 'a newer minor loads');
assert.equal(versionBelowFloor('unknown', '0.2.2-rc.1'), false, 'an unreported version is never punished');
assert.equal(versionBelowFloor('not-a-version', '0.2.2-rc.1'), false, 'an unparseable version is never punished');
assert.equal(declaredHostFloor(), '0.2.2-rc.1', 'the floor is read from this package.json engines.dsh');
console.log('host-floor: 8 assertions passed');
