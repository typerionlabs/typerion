import {expect, test} from 'vitest';

import {readE2ePort, readEditorTestPort, readPythonTestPort, readRuntimeTestPort} from '#/testPorts.ts';

/*
 * Constants.
 */

const PORT_READERS = [
  {
    setting: 'TYPERION_E2E_PORT',
    readPort: readE2ePort,
    defaultPort: 5390,
    selectedPort: 5420,
    maximum: 65_534
  },
  {
    setting: 'TYPERION_RUNTIME_TEST_PORT',
    readPort: readRuntimeTestPort,
    defaultPort: 63_316,
    selectedPort: 63_616,
    maximum: 65_535
  },
  {
    setting: 'TYPERION_PYTHON_TEST_PORT',
    readPort: readPythonTestPort,
    defaultPort: 63_319,
    selectedPort: 63_619,
    maximum: 65_535
  },
  {
    setting: 'TYPERION_EDITOR_TEST_PORT',
    readPort: readEditorTestPort,
    defaultPort: 63_317,
    selectedPort: 63_617,
    maximum: 65_534
  }
] as const;

/*
 * Tests.
 */

test.each(PORT_READERS)(
  '$setting keeps its default only when absent or empty',
  ({readPort, setting, defaultPort, selectedPort}) => {
    expect(readPort({})).toBe(defaultPort);
    expect(readPort({[setting]: ''})).toBe(defaultPort);
    expect(readPort({[setting]: String(selectedPort)})).toBe(selectedPort);
  }
);

test.each(PORT_READERS)(
  '$setting accepts its TCP bounds and refuses a base that overruns them',
  ({readPort, setting, maximum}) => {
    expect(readPort({[setting]: '1024'})).toBe(1024);
    expect(readPort({[setting]: String(maximum)})).toBe(maximum);
    expect(() => readPort({[setting]: String(maximum + 1)})).toThrow(setting);
  }
);

test('the shared parser refuses malformed and privileged port settings', () => {
  const setting = 'TYPERION_RUNTIME_TEST_PORT';
  for (const value of ['1023', 'abc', '54.2', '-5400', '5e3', ' 5420', '5420 ', '0x1f90']) {
    expect(() => readRuntimeTestPort({[setting]: value})).toThrow(setting);
  }
});
