import type {Lock} from '@typerionlabs/format';
import {describe, expect, test} from 'vitest';

import {computePackageRows} from '#/dependencyRows.ts';
import type {DependencyCheck} from '#/dependencyRows.ts';

/*
 * Constants.
 */

const PIN = {version: '1.2.0', sha256: undefined};
const LOCK: Pick<Lock, 'packages' | 'resolved'> = {
  packages: {npm: {axios: PIN, idle: PIN}, pypi: {Scikit_Learn: PIN}, cran: {glue: PIN}},
  resolved: {npm: {axios: PIN}, pypi: {numpy: PIN}}
};
const CHECK: DependencyCheck = {
  dependencies: {
    packages: [
      {source: 'npm', name: 'axios', cellNames: ['forecast-client']},
      {source: 'npm', name: 'axios', cellNames: ['forecast-client', 'summary']},
      {source: 'pypi', name: 'scikit-learn', cellNames: ['fit']},
      {source: 'cran', name: 'glue', cellNames: ['labels']},
      {source: 'python', name: 'pandas', version: '3.0.0', cellNames: ['fit']},
      {source: 'npm', name: 'axios', version: '0.9.0', cellNames: [], from: 'typerion:examples/forecast'}
    ],
    nodes: []
  },
  unimportedPins: {npm: ['idle'], pypi: [], cran: []},
  packageFailures: [
    {ecosystem: 'npm', name: 'axios', reason: 'The pinned archive is unavailable.'},
    {ecosystem: 'npm', name: 'missing', reason: 'npm has no package for this name.'}
  ]
};

/*
 * Tests.
 */

describe('computePackageRows', () => {
  test('keeps unchecked pins without claiming that they are unused', () => {
    expect(computePackageRows(LOCK, undefined).find(row => row.name === 'idle')).toMatchObject({
      version: '1.2.0',
      cellNames: undefined,
      isUnused: false
    });
  });

  test('deduplicates importers and keeps a locked failure on its authored row', () => {
    const rows = computePackageRows(LOCK, CHECK);
    expect(rows.filter(row => row.name === 'axios' && row.origin === 'authored')).toEqual([
      {
        source: 'npm',
        name: 'axios',
        version: '1.2.0',
        cellNames: ['forecast-client', 'summary'],
        failure: 'The pinned archive is unavailable.',
        from: undefined,
        origin: 'authored',
        isUnused: false
      }
    ]);
    expect(rows.find(row => row.name === 'missing')).toMatchObject({
      origin: 'failed',
      version: undefined,
      failure: 'npm has no package for this name.'
    });
    expect(rows.find(row => row.name === 'idle')).toMatchObject({isUnused: true, cellNames: []});
  });

  test('matches Python project spellings without confusing distributions with import modules', () => {
    expect(computePackageRows(LOCK, CHECK).find(row => row.name === 'Scikit_Learn')).toMatchObject({
      cellNames: ['fit'],
      isUnused: false
    });
    const failed: DependencyCheck = {...CHECK, unimportedPins: {npm: [], cran: []}};
    expect(computePackageRows(LOCK, failed).find(row => row.name === 'Scikit_Learn')?.isUnused).toBe(false);
  });

  test('keeps included, transitive and notebook-owned versions separate from removable pins', () => {
    const rows = computePackageRows(LOCK, CHECK);
    expect(rows.find(row => row.name === 'pandas')).toMatchObject({
      origin: 'included',
      version: '3.0.0',
      isUnused: false
    });
    expect(rows.find(row => row.name === 'numpy')).toMatchObject({origin: 'resolved', isUnused: false});
    expect(rows.find(row => row.from !== undefined)).toMatchObject({
      origin: 'imported',
      name: 'axios',
      version: '0.9.0',
      isUnused: false
    });
    expect(rows.find(row => row.name === 'glue')).toMatchObject({cellNames: ['labels'], isUnused: false});
  });
});
