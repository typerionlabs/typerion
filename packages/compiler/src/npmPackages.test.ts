import type {Cell, Lock} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeLockAdditions, computePackageWarnings} from '#/npmPackages.ts';
import type {ResolvedPackage, TypeAcquisition} from '#/typeAcquisition.ts';

/*
 * Tests.
 */

describe('computeLockAdditions', () => {
  it("adds only what the lock lacks, leaving an imported notebook's versioned specifier to it", () => {
    const lock = computeLock({left: '1.0.0'});
    const acquisition = computeAcquisition(['left', 'constructor', 'lit-html@3.3.3'], {
      left: '1.0.0',
      constructor: '2.0.0',
      'lit-html': '2.8.0'
    });

    expect(computeLockAdditions(lock, ['left', 'constructor', 'lit-html@3.3.3'], acquisition)).toEqual({
      npm: {constructor: {version: '2.0.0', sha256: undefined}}
    });
  });
});

describe('computePackageWarnings', () => {
  it('warns at every import of an untyped package, in either quote', () => {
    const cell: Cell = {
      language: 'ts',
      name: 'cell-1',
      source: `import a from 'noop3';\nexport {b} from "noop3";\nconst c = 'noop3x';`,
      read: undefined,
      classes: [],
      attributes: [],
      shell: undefined
    };
    const warnings = computePackageWarnings(
      [cell],
      ['noop3'],
      computeAcquisition(['noop3'], {noop3: '1.0.0'})
    );

    expect(warnings.map(warning => warning.span)).toEqual([
      {from: 14, to: 21},
      {from: 39, to: 46}
    ]);
  });
});

/*
 * Helpers.
 */

function computeLock(npm: Readonly<Record<string, string>>): Lock {
  const entries = Object.entries(npm).map(([name, version]) => [name, {version, sha256: undefined}]);
  return {packages: {npm: Object.fromEntries(entries)}, resolved: {}, kept: {}};
}

/** An acquisition that resolved each specifier untyped, at the version given for its name. */
function computeAcquisition(
  specifiers: readonly string[],
  versions: Readonly<Record<string, string>>
): TypeAcquisition {
  const packages = new Map(
    specifiers.map((specifier): readonly [string, ResolvedPackage] => [
      specifier,
      {specifier, moduleUrl: `https://esm.sh/${specifier}`, typesPath: undefined, isTypesTruncated: false}
    ])
  );
  return {
    acquire: () => Promise.resolve(),
    getPackages: () => packages,
    getFiles: () => new Map(),
    getRevision: () => '0',
    getFailures: () => new Map(),
    getUnreachable: () => new Set(),
    getVersions: () => new Map(Object.entries(versions)),
    checkFitsLock: () => true,
    checkIsFullFor: () => false,
    pin: () => undefined
  };
}
