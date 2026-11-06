import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {checkIsNodeSpecifier, computeBaseFiles, computeNotebookProgram} from '#/notebookProgram.ts';

/*
 * Constants.
 */

const R_CELLS = `---
typerion: 1
---

\`\`\`r {#fit shares="count:number model:R"}
#' @export
count <- 3
#' @export
model <- lm(y ~ x)
\`\`\`

\`\`\`r {#not-run-yet}
#' @export
total <- 4
\`\`\`
`;

/*
 * Tests.
 */

describe('computeNotebookProgram', () => {
  it("declares an R cell's names by its last run, leaving out the ones only R cells read", () => {
    const {notebook} = readNotebookFile(R_CELLS);
    if (notebook === undefined) {
      throw new Error('Expected the R cells to read.');
    }
    const {files} = computeNotebookProgram(notebook.cells, []);
    expect(files.get('/notebook/cells/fit.ts')).toBe('export declare const count: number;');
    expect(files.get('/notebook/cells/not-run-yet.ts')).toBe('export declare const total: unknown;');
  });
});

describe('checkIsNodeSpecifier', () => {
  it('takes a node, scoped or not, and no built-in module, cell, package or malformed name', () => {
    expect(checkIsNodeSpecifier('typerion:physics/constants')).toBe(true);
    expect(checkIsNodeSpecifier('typerion:@lab/constants')).toBe(true);
    expect(checkIsNodeSpecifier('typerion:view')).toBe(false);
    expect(checkIsNodeSpecifier('cell:constants')).toBe(false);
    expect(checkIsNodeSpecifier('physics/constants')).toBe(false);
    expect(checkIsNodeSpecifier('typerion:Physics/constants')).toBe(false);
    expect(checkIsNodeSpecifier('typerion:physics/constants/light')).toBe(false);
  });
});

describe('computeBaseFiles', () => {
  it('can omit built-in declarations for discovery, with a different session key', () => {
    const packages = {packages: new Map(), declarationFiles: new Map(), revision: ''};
    const checked = computeBaseFiles(packages);
    const discovery = computeBaseFiles(packages, '');
    const modulePath = '/notebook/built-in-modules.d.ts';

    expect(checked.files[modulePath]).not.toBe('');
    expect(discovery.files[modulePath]).toBe('');
    expect(discovery.key).not.toBe(checked.key);
  });

  it('changes its key when a declaration file changes at the same count', () => {
    const packages = new Map([
      [
        'lib',
        {
          specifier: 'lib',
          moduleUrl: 'https://esm.sh/lib@1.0.0',
          typesPath: '/esm.sh/lib@1.0.0/index.d.ts',
          isTypesTruncated: false
        }
      ]
    ]);
    const before = computeBaseFiles({
      packages,
      declarationFiles: new Map([['/esm.sh/lib@1.0.0/index.d.ts', 'a']]),
      revision: '0.1'
    });
    const after = computeBaseFiles({
      packages,
      declarationFiles: new Map([['/esm.sh/lib@1.0.0/index.d.ts', 'b']]),
      revision: '0.2'
    });

    expect(after.key).not.toBe(before.key);
  });
});
