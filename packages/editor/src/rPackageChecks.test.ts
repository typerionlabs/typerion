import type {Lock} from '@typerionlabs/format';
import {MAX_CHECKED_R_PACKAGES} from '@typerionlabs/runtime';
import type {RPackageCheck} from '@typerionlabs/runtime';
import {describe, expect, test} from 'vitest';

import {computeRPackageProblems, listCheckedNames} from '#/rPackageChecks.ts';

/*
 * Constants.
 */

const SOURCE = 'x <- oddpkg::f()\nlibrary(glue)\ny <- glue::glue("a")\nrequire("oddpkg")';

const MISSING_ODDPKG: RPackageCheck = {outcome: 'checked', missing: ['oddpkg']};

const NO_LOCK: Pick<Lock, 'packages' | 'resolved'> = {packages: {}, resolved: {}};

const HASH = 'a'.repeat(64);

/*
 * Tests.
 */

describe('computeRPackageProblems', () => {
  test('a package the index lacks is marked once, at its name where the cell first names it', () => {
    expect(computeRPackageProblems({source: SOURCE, lock: NO_LOCK, answer: MISSING_ODDPKG})).toEqual([
      {
        from: 5,
        to: 11,
        line: 1,
        column: 6,
        severity: 'error',
        message: "Error: oddpkg isn't in webR's build of CRAN, so it can't run in the browser.",
        code: undefined,
        isTypeError: false
      }
    ]);
  });

  test('a package the lock pins with a hash, in either table, is left to the run', () => {
    const resolved: Pick<Lock, 'packages' | 'resolved'> = {
      packages: {},
      resolved: {cran: {oddpkg: {version: '1.0', sha256: HASH}}}
    };

    expect(computeRPackageProblems({source: SOURCE, lock: resolved, answer: MISSING_ODDPKG})).toEqual([]);
  });

  test('a pin with only a version is left to the run, which installs it without the index', () => {
    const versioned: Pick<Lock, 'packages' | 'resolved'> = {
      packages: {cran: {oddpkg: {version: '1.0', sha256: undefined}}},
      resolved: {cran: {}}
    };

    expect(computeRPackageProblems({source: SOURCE, lock: versioned, answer: MISSING_ODDPKG})).toEqual([]);
  });

  test('an index never read says nothing', () => {
    expect(computeRPackageProblems({source: SOURCE, lock: NO_LOCK, answer: {outcome: 'unchecked'}})).toEqual(
      []
    );
  });
});

describe('listCheckedNames', () => {
  test('asks about each unpinned package once, in the order the cell first names it', () => {
    const pinned: Pick<Lock, 'packages' | 'resolved'> = {
      packages: {cran: {glue: {version: '1.8.1', sha256: HASH}}},
      resolved: {}
    };

    expect(listCheckedNames(`${SOURCE}\nlibrary(dplyr)`, pinned)).toEqual(['oddpkg', 'dplyr']);
  });

  test('past the most one question holds, asks about the first only', () => {
    const names = Array.from({length: MAX_CHECKED_R_PACKAGES + 1}, (_, at) => `pkg${at}`);
    const source = names.map(name => `library(${name})`).join('\n');

    expect(listCheckedNames(source, NO_LOCK)).toEqual(names.slice(0, MAX_CHECKED_R_PACKAGES));
  });
});
