import {readNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {computeCodeImportProbes, describeCodeImports} from '#/nativeCodeImports.ts';
import type {TypeScriptDiagnostic} from '#/types/compile.ts';
import type {NotebookImportAcquisition} from '#/types/notebookImports.ts';

/*
 * Constants.
 */

/** TypeScript's "is not assignable", its answer that a probed name is code. */
const NOT_ASSIGNABLE = 2322;

/** TypeScript's "only refers to a type", which a type-only export gives instead. */
const TYPE_ONLY = 2693;

/*
 * Tests.
 */

describe('code import probes', () => {
  it('probes only names a Python or R cell takes from a TypeScript-exports notebook, that JavaScript can name', async () => {
    const cells = readCells(
      '```python {#reader}\nfrom typerion.lab.peaks import scale, peak\nfrom typerion.lab.fits import slope\n```\n\n' +
        '```r {#plot}\nx <- typerion.lab.peaks::my.value + typerion.lab.peaks::scale\n```\n\n' +
        "```ts {#typed}\nimport {scale} from 'typerion:lab/peaks';\n```\n"
    );

    const probes = await computeCodeImportProbes(cells, readAcquisition());

    expect(probes?.probes.map(({cell, language, name}) => [cell, language, name])).toEqual([
      ['reader', 'python', 'scale'],
      ['reader', 'python', 'peak'],
      ['plot', 'r', 'scale']
    ]);
    expect(
      await computeCodeImportProbes(readCells('```python {#reader}\nx = 1\n```\n'), readAcquisition())
    ).toBe(undefined);
  });

  it("turns only the checker's not-assignable answer at a name's own probe into a problem, and drops the probe's other diagnostics", async () => {
    const cells = readCells('```python {#reader}\nfrom typerion.lab.peaks import scale, Shape\n```\n');
    const probes = await computeCodeImportProbes(cells, readAcquisition());
    if (probes === undefined) {
      throw new Error('The fixture has probes.');
    }
    const [scale, shape] = probes.probes;
    const elsewhere = {
      fileName: '/notebook/cells/other.tsx',
      pos: 0,
      end: 1,
      code: 1,
      category: 1,
      text: 'kept'
    } as const;

    const described = describeCodeImports(probes, [
      readDiagnostic(probes.path, scale?.answer.from ?? -1, NOT_ASSIGNABLE),
      readDiagnostic(probes.path, shape?.answer.from ?? -1, TYPE_ONLY),
      elsewhere
    ]);

    expect(described.problems).toMatchObject([
      {cell: 'reader', span: scale?.span, code: 'typescript-code-import', severity: 'error'}
    ]);
    expect(described.diagnostics).toEqual([elsewhere]);
  });
});

/*
 * Helpers.
 */

function readCells(body: string): readonly Cell[] {
  return readNotebook(body).cells;
}

function readNotebook(body: string): Notebook {
  const {notebook} = readNotebookFile(`---\ntyperion: 1\n---\n\n${body}`);
  if (notebook === undefined) {
    throw new Error('The fixture notebook must read.');
  }
  return notebook;
}

/** `typerion:lab/peaks`, whose exports cell is TypeScript, and `typerion:lab/fits`, whose is Python. */
function readAcquisition(): NotebookImportAcquisition {
  const owner = (specifier: string, notebook: Notebook) => ({
    kind: 'notebook' as const,
    node: {
      key: specifier,
      specifier,
      snapshot: {source: '', sha256: 'a'.repeat(64), manifest: []},
      notebook,
      entryCell: 'exports',
      sourceImports: [],
      imports: new Map()
    }
  });
  return {
    imports: new Map([
      [
        'typerion:lab/peaks',
        owner('typerion:lab/peaks', readNotebook('```ts {#exports}\nexport const peak = 1;\n```\n'))
      ],
      [
        'typerion:lab/fits',
        owner('typerion:lab/fits', readNotebook('```python {#exports}\nslope = 1\n```\n'))
      ]
    ]),
    nodes: [],
    failures: new Map(),
    pins: {}
  };
}

function readDiagnostic(fileName: string, pos: number, code: number): TypeScriptDiagnostic {
  return {fileName, pos, end: pos + 1, code, category: 1, text: 'probe'};
}
