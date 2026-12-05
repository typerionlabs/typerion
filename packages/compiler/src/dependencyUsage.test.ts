import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, test} from 'vite-plus/test';

import {computeDependencyUsage, computeUnimportedPins} from '#/dependencyUsage.ts';
import type {NotebookImportAcquisition} from '#/types/notebookImports.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

/*
 * Constants.
 */

const ACQUIRED: NotebookImportAcquisition = {imports: new Map(), nodes: [], failures: new Map(), pins: {}};
const PYTHON: PythonPackageCheck = {
  sources: new Map(),
  environment: {
    wheels: [],
    pyodide: [],
    modules: [{module: 'sklearn', packageName: 'scikit-learn'}]
  },
  runEnvironment: undefined,
  unimportedRoots: ['idle-python'],
  closureSha256: undefined,
  lockAdditions: {},
  packageFailures: [],
  problems: [],
  included: [{name: 'numpy', version: '2.3.0', imports: ['numpy']}]
};

/*
 * Tests.
 */

describe('dependency usage', () => {
  test('uses project ownership for Python, source imports for R, and package roots for npm subpaths', async () => {
    const read = readNotebookFile(
      `---\ntyperion: 1\n---\n\n\`\`\`py {#fit}\nimport sklearn\nimport numpy\nimport os\nimport js\nimport pyodide\n\`\`\`\n\n\`\`\`r {#labels}\nx <- glue::glue("x")\nlibrary(stats)\n# library(comment)\n\`\`\`\n\n\`\`\`toml {.lock}\n[npm]\n"@scope/pkg" = "1.0.0"\nidle = "1.0.0"\n[cran]\nglue = "1.0.0"\nunused = "1.0.0"\n\`\`\`\n`
    );
    if (read.notebook === undefined) {
      throw new Error('The ownership fixture must read.');
    }
    const imports = [{cell: 'client', source: '', specifier: '@scope/pkg/subpath', span: undefined}];
    const usage = await computeDependencyUsage(read.notebook, imports, PYTHON, ACQUIRED);
    expect(usage.packages).toMatchObject([
      {source: 'npm', name: '@scope/pkg', cellNames: ['client']},
      {source: 'pypi', name: 'scikit-learn', cellNames: ['fit']},
      {source: 'python', name: 'numpy', version: '2.3.0', cellNames: ['fit']},
      {source: 'cran', name: 'glue', cellNames: ['labels']}
    ]);
    expect(computeUnimportedPins(read.notebook, usage, PYTHON)).toEqual({
      npm: ['idle'],
      cran: ['unused'],
      pypi: ['idle-python']
    });
    expect(computeUnimportedPins(read.notebook, usage, {...PYTHON, unimportedRoots: undefined})).toEqual({
      npm: ['idle'],
      cran: ['unused']
    });
  });

  test('retains exact import locations for scoped npm subpaths and Python distribution providers', async () => {
    const source = 'import sklearn\nfrom sklearn.metrics import score';
    const read = readNotebookFile(`---\ntyperion: 1\n---\n\n\`\`\`py {#fit}\n${source}\n\`\`\`\n`);
    if (read.notebook === undefined) {
      throw new Error('The import location fixture must read.');
    }
    const client = 'import {value} from "@scope/pkg/subpath";';
    const span = {from: client.indexOf('"'), to: client.lastIndexOf('"') + 1};
    const usage = await computeDependencyUsage(
      read.notebook,
      [{cell: 'client', source: client, specifier: '@scope/pkg/subpath', span}],
      PYTHON,
      ACQUIRED
    );
    expect(
      usage.packages.map(use => ({
        name: use.name,
        cell: use.at?.cell,
        text: use.at?.source.slice(use.at.span.from, use.at.span.to)
      }))
    ).toEqual([
      {name: '@scope/pkg', cell: 'client', text: '"@scope/pkg/subpath"'},
      {name: 'scikit-learn', cell: 'fit', text: 'sklearn'},
      {name: 'scikit-learn', cell: 'fit', text: 'sklearn'}
    ]);
  });
});
