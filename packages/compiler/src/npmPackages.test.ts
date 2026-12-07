import type {Cell, Lock} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {
  computeLockAdditions,
  computePackageWarnings,
  listPackageSpecifiers,
  relabelPackageFailures
} from '#/npmPackages.ts';
import type {ResolvedPackage, TypeAcquisition} from '#/typeAcquisition.ts';

/*
 * Tests.
 */

describe('listPackageSpecifiers', () => {
  it('expands React built-ins without fetching other built-ins, nodes or local modules', () => {
    expect(
      listPackageSpecifiers([
        'typerion:react',
        'react',
        'react-dom/client',
        'typerion:signal',
        'typerion:constants/physics',
        'cell:earlier',
        './local.ts',
        'node:fs',
        'https://example.com/module.js',
        '@scope/package/subpath',
        'clsx@2.1.0',
        'typerion:react'
      ])
    ).toEqual(['react', 'react-dom/client', '@scope/package/subpath', 'clsx@2.1.0']);
  });

  it('does not imply React for ordinary imports', () => {
    expect(listPackageSpecifiers(['typerion:view', 'typerion:constants/physics', 'clsx'])).toEqual(['clsx']);
  });
});

describe('unsupported import schemes', () => {
  it('distinguishes registry, Node and URL imports without changing ordinary missing modules', () => {
    const specifiers = [
      'npm:@observablehq/plot',
      'jsr:@std/path',
      'node:fs',
      'https://example.com/a.js',
      'cell:missing'
    ];
    const problems = relabelPackageFailures(
      specifiers.map(specifier => ({
        kind: 'notebook',
        severity: 'error',
        code: 'ts2307',
        message: `Cannot find module '${specifier}' or its corresponding type declarations.`
      })),
      computeAcquisition([], {})
    );
    expect(problems.map(problem => problem.code)).toEqual([
      'unsupported-import',
      'unsupported-import',
      'unsupported-import',
      'unsupported-import',
      'ts2307'
    ]);
  });
  it('replaces Node installation advice but preserves ordinary missing-name diagnostics', () => {
    const problems = ['node:fs', 'Buffer'].map(name => ({
      kind: 'notebook' as const,
      severity: 'error' as const,
      code: 'ts2591' as const,
      message: `Cannot find name '${name}'. Do you need to install type definitions for node?`
    }));
    const described = relabelPackageFailures(problems, computeAcquisition([], {}));
    expect(described[0]).toMatchObject({
      severity: 'error',
      code: 'unsupported-import',
      message:
        'Node built-ins are not available in the browser. Import a browser-compatible npm package by name instead.'
    });
    expect(described[1]).toEqual(problems[1]);
  });
});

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

  it.each([
    {
      typesPath: undefined,
      isTypesTruncated: false,
      message:
        '`noop3` has no type declarations. Its values have type `any`, so the checker can’t catch mistakes in how this cell uses them.'
    },
    {
      typesPath: undefined,
      isTypesTruncated: true,
      message:
        'The type declarations for `noop3` are too large to check. Its values have type `any`, so the checker can’t catch mistakes in how this cell uses them.'
    },
    {
      typesPath: 'noop3.d.ts',
      isTypesTruncated: true,
      message:
        'The type declarations for `noop3` are too large to check completely. Some of its types may be missing or `any`.'
    }
  ])('describes missing and incomplete types: $typesPath, $isTypesTruncated', ({message, ...metadata}) => {
    const cell: Cell = {
      language: 'ts',
      name: 'example',
      source: "import data from 'noop3';",
      read: undefined,
      classes: [],
      attributes: [],
      shell: undefined
    };
    const acquisition = computeAcquisition(['noop3'], {noop3: '1.0.0'});
    const packages = new Map(acquisition.getPackages());
    packages.set('noop3', {specifier: 'noop3', moduleUrl: 'https://esm.sh/noop3', ...metadata});
    const warnings = computePackageWarnings([cell], ['noop3'], {...acquisition, getPackages: () => packages});

    expect(warnings).toEqual([expect.objectContaining({severity: 'warning', message})]);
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
