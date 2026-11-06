import {describe, expect, it} from 'vite-plus/test';

import {computeTypesPackageRoot, listSubpathDeclarationCandidates} from '#/subpathTypes.ts';

/*
 * Tests.
 */

describe('computeTypesPackageRoot', () => {
  it('finds the package root of a scoped or plain types URL', () => {
    expect(computeTypesPackageRoot('https://esm.sh/@types/three@~0.186.0/index.d.ts')).toBe(
      'https://esm.sh/@types/three@~0.186.0/'
    );
    expect(computeTypesPackageRoot('https://esm.sh/pts@1.0.3/dist/index.d.mts')).toBe(
      'https://esm.sh/pts@1.0.3/'
    );
    expect(computeTypesPackageRoot('https://esm.sh/no-version/index.d.ts')).toBeUndefined();
  });
});

describe('listSubpathDeclarationCandidates', () => {
  it("follows an exports pattern to the declaration beside the mapped file, as three's addons need", () => {
    const manifest = {exports: {'.': './build/three.module.js', './addons/*': './examples/jsm/*'}};
    expect(listSubpathDeclarationCandidates(manifest, '/addons/controls/OrbitControls.js')).toEqual([
      'examples/jsm/controls/OrbitControls.d.ts'
    ]);
  });

  it('prefers the types condition, and falls back to the path itself with no map', () => {
    const conditional = {exports: {'./tool': {types: './types/tool.d.ts', import: './tool.mjs'}}};
    expect(listSubpathDeclarationCandidates(conditional, '/tool')).toEqual(['types/tool.d.ts', 'tool.d.mts']);
    expect(listSubpathDeclarationCandidates({}, '/lib/tool')).toEqual([
      'lib/tool.d.ts',
      'lib/tool/index.d.ts'
    ]);
  });

  it('follows typesVersions', () => {
    const manifest = {typesVersions: {'*': {'*': ['dist/types/*']}}};
    expect(listSubpathDeclarationCandidates(manifest, '/tool')).toEqual([
      'dist/types/tool.d.ts',
      'dist/types/tool/index.d.ts'
    ]);
  });
});
