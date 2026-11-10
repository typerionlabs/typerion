import {expect, test} from 'vitest';

import {readE2ePort} from '#/e2ePort.ts';

/*
 * Constants.
 */

const SETTING = 'TYPERION_E2E_PORT';

/*
 * Tests.
 */

test('no setting keeps the default port', () => {
  expect(readE2ePort({})).toBe(5390);
  expect(readE2ePort({[SETTING]: ''})).toBe(5390);
});

test('a whole number in range reads as the port, edges included', () => {
  expect(readE2ePort({[SETTING]: '5420'})).toBe(5420);
  expect(readE2ePort({[SETTING]: '1024'})).toBe(1024);
  expect(readE2ePort({[SETTING]: '65534'})).toBe(65_534);
});

test('anything else throws, naming the variable and the value', () => {
  for (const setting of ['1023', '65535', '0', 'abc', '54.2', '-5400', '5e3', ' 5420', '0x1f90']) {
    expect(() => readE2ePort({[SETTING]: setting})).toThrow(new RegExp(`${SETTING}.*"${setting}"`));
  }
});
