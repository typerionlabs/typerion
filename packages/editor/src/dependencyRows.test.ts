import type {Lock} from '@typerionlabs/format';
import {describe, expect, test} from 'vitest';

import {computePackageRows, readPackageHover} from '#/dependencyRows.ts';
import type {DependencyCheck} from '#/dependencyRows.ts';

/*
 * Constants.
 */

const PIN = {version: '1.2.0', sha256: undefined};
const LOCK: Pick<Lock, 'packages' | 'resolved'> = {
  packages: {npm: {axios: PIN, idle: PIN}, pypi: {Scikit_Learn: PIN}, cran: {glue: PIN}},
  resolved: {npm: {axios: PIN}, pypi: {numpy: PIN}, cran: {glue: PIN, rlang: PIN, scales: PIN}}
};
const CRAN_USERS = {rlang: ['ggplot2', 'scales']};
const CHECK: DependencyCheck = {
  dependencies: {
    pythonUsers: {numpy: ['scikit-learn']},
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
    {ecosystem: 'npm', name: 'axios', reason: 'The pinned archive is unavailable.', code: 'package-missing'},
    {ecosystem: 'npm', name: 'missing', reason: 'npm has no package for this name.', code: 'package-missing'}
  ]
};

/*
 * Tests.
 */

describe('computePackageRows', () => {
  test('keeps unchecked pins without claiming that they are unused', () => {
    expect(computePackageRows(LOCK, undefined, {}).find(row => row.name === 'idle')).toMatchObject({
      version: '1.2.0',
      cellNames: undefined,
      isUnused: false
    });
  });

  test('shows LuaRocks pins and their pin-time failure', () => {
    const lock: Pick<Lock, 'packages' | 'resolved'> = {
      packages: {luarocks: {lpeg: PIN}},
      resolved: {}
    };
    const check: DependencyCheck = {
      packageFailures: [
        {ecosystem: 'luarocks', name: 'lpeg', reason: 'Requires compiled C code.', code: 'luarocks-package'}
      ]
    };
    expect(computePackageRows(lock, check, {}).find(row => row.name === 'lpeg')).toMatchObject({
      source: 'luarocks',
      origin: 'authored',
      failure: 'Requires compiled C code.'
    });
  });

  test('deduplicates importers and keeps a locked failure on its authored row', () => {
    const rows = computePackageRows(LOCK, CHECK, {});
    expect(rows.filter(row => row.name === 'axios' && row.origin === 'authored')).toEqual([
      {
        source: 'npm',
        name: 'axios',
        version: '1.2.0',
        cellNames: ['forecast-client', 'summary'],
        failure: 'The pinned archive is unavailable.',
        from: undefined,
        origin: 'authored',
        isUnused: false,
        neededBy: undefined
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
    expect(computePackageRows(LOCK, CHECK, {}).find(row => row.name === 'Scikit_Learn')).toMatchObject({
      cellNames: ['fit'],
      isUnused: false
    });
    const failed: DependencyCheck = {...CHECK, unimportedPins: {npm: [], cran: []}};
    expect(computePackageRows(LOCK, failed, {}).find(row => row.name === 'Scikit_Learn')?.isUnused).toBe(
      false
    );
  });

  test('keeps included, transitive and notebook-owned versions separate from removable pins', () => {
    const rows = computePackageRows(LOCK, CHECK, {});
    expect(rows.find(row => row.name === 'pandas')).toMatchObject({
      origin: 'included',
      version: '3.0.0',
      isUnused: false
    });
    expect(rows.find(row => row.name === 'numpy')).toMatchObject({origin: 'resolved', isUnused: false});
    expect(rows.find(row => row.name === 'numpy')?.neededBy).toEqual(['scikit-learn']);
    expect(rows.find(row => row.from !== undefined)).toMatchObject({
      origin: 'imported',
      name: 'axios',
      version: '0.9.0',
      isUnused: false
    });
    expect(rows.find(row => row.name === 'glue')).toMatchObject({cellNames: ['labels'], isUnused: false});
  });

  test('names the packages a run said need a resolved R dependency, and none before a run has', () => {
    const rows = computePackageRows(LOCK, CHECK, CRAN_USERS);
    expect(rows.find(row => row.name === 'rlang')?.neededBy).toEqual(['ggplot2', 'scales']);
    expect(rows.find(row => row.name === 'scales')?.neededBy).toEqual([]);
  });
});

describe('readPackageHover', () => {
  const source = 'import sklearn';
  const span = {from: source.indexOf('sklearn'), to: source.length};
  const check: DependencyCheck = {
    packageFailures: [],
    dependencies: {
      nodes: [],
      packages: [
        {
          source: 'pypi',
          name: 'scikit-learn',
          cellNames: ['fit'],
          at: {cell: 'fit', source, span}
        }
      ]
    }
  };

  test('shows the current authored spelling and version at a checked distribution import', () => {
    expect(readPackageHover(LOCK, check, 'fit', source, span.from)).toEqual({
      ...span,
      markdown: 'Scikit_Learn 1.2.0, pinned',
      pinned: {source: 'pypi', name: 'Scikit_Learn', version: '1.2.0'}
    });
    const changed = {packages: {pypi: {Scikit_Learn: {...PIN, version: '2.0.0'}}}};
    expect(readPackageHover(changed, check, 'fit', source, span.to - 1)?.pinned?.version).toBe('2.0.0');
  });

  test('rejects stale source, another cell, positions outside the import, and removed pins', () => {
    expect(readPackageHover(LOCK, check, 'fit', `${source} `, span.from)).toBeUndefined();
    expect(readPackageHover(LOCK, check, 'other', source, span.from)).toBeUndefined();
    expect(readPackageHover(LOCK, check, 'fit', source, span.from - 1)).toBeUndefined();
    expect(readPackageHover(LOCK, check, 'fit', source, span.to)).toBeUndefined();
    expect(readPackageHover({packages: {}}, check, 'fit', source, span.from)).toBeUndefined();
    expect(readPackageHover(LOCK, undefined, 'fit', source, span.from)).toBeUndefined();
  });
});
