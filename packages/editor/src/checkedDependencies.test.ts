import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Lock} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {computeCheckedLockUpdates} from '#/checkedDependencies.ts';

/*
 * Tests.
 */

test('adds newly imported npm packages without replacing hand pins or retaining an obsolete Python closure', () => {
  const pin = {version: '1.0.0', sha256: undefined};
  const lock: Lock = {
    packages: {npm: {hand: pin}, pypi: {obsolete: pin}},
    resolved: {pypi: {obsolete: pin}},
    kept: {}
  };
  const outcome: CheckOutcome = {
    kind: 'checked',
    result: {
      problems: [],
      built: undefined,
      packageFailures: [],
      lockAdditions: {npm: {discovered: pin}},
      lockUpdates: {packages: {pypi: {}}, resolved: {pypi: {}}}
    }
  };
  expect(computeCheckedLockUpdates(lock, outcome)).toEqual({
    packages: {npm: {hand: pin, discovered: pin}, pypi: {}},
    resolved: {pypi: {}}
  });
});
