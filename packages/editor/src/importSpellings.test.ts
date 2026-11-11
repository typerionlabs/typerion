import type {RunDependencies} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';

import {computeImportSpellings} from '#/importSpellings.ts';

/*
 * Constants.
 */

const STARS = 'typerion:examples/stars';
const PRIVATE = `typerion:_/${'a'.repeat(64)}/examples/stars`;

/*
 * Tests.
 */

test("an imported cell is spelled by its path, and the notebook's entry and built-ins by the notebook", () => {
  const dependencies: RunDependencies = {
    imports: {[STARS]: `${PRIVATE}/_exports`},
    importsByCell: {},
    modules: [],
    notebooks: [
      {
        specifier: STARS,
        sha256: 'a'.repeat(64),
        entryModule: `${PRIVATE}/_exports`,
        cells: [{module: `${PRIVATE}/light`, cell: {name: 'light', viewShell: undefined}}],
        imports: {},
        moduleUrlByPackage: {},
        moduleByBuiltIn: {'typerion:react': `${PRIVATE}/_react`}
      }
    ]
  };

  expect(computeImportSpellings(dependencies)).toEqual(
    new Map([
      [`${PRIVATE}/_exports`, STARS],
      [`${PRIVATE}/_react`, STARS],
      [`${PRIVATE}/light`, `${STARS}/light`]
    ])
  );
});
