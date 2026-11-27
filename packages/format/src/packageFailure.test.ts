import {expect, test} from 'vite-plus/test';

import {describePackageFailure} from '#/packageFailure.ts';

/*
 * Tests.
 */

test.each([
  {
    failure: {
      name: 'd3-array',
      version: undefined,
      source: 'esm.sh',
      reason: undefined,
      recovery: 'run-cell'
    },
    expected: 'Package `d3-array` couldn’t load from esm.sh. Check the connection, then run the cell again.'
  },
  {
    failure: {
      name: 'numpy',
      version: '2.2.5',
      source: 'PyPI',
      reason: 'The connection closed.',
      recovery: 'retry-runtime'
    },
    expected:
      'Package `numpy@2.2.5` couldn’t load from PyPI. The connection closed. Check the connection, then choose Retry runtime.'
  },
  {
    failure: {name: 'ggplot2', version: '3.5.2', source: 'CRAN', reason: undefined, recovery: 'change-pin'},
    expected:
      'Package `ggplot2@3.5.2` couldn’t load from CRAN. Ask the author to pin an available, browser-compatible package or version in the notebook’s lock.'
  }
] as const)('names the package, source, and $failure.recovery remedy', ({failure, expected}) => {
  expect(describePackageFailure(failure)).toBe(expected);
});
