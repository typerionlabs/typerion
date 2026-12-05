import {describe, expect, it} from 'vite-plus/test';

import {
  computeImportedCellSpecifier,
  scopeImportedModules,
  selectImportedNotebook
} from '#/notebookImportModules.ts';
import {
  publishImportNotebook,
  readFixtureNotebookImports,
  readFixtureTypeScriptImports,
  readImportNotebook
} from '#/notebookImports.fixture.ts';
import {computeNotebookProgram} from '#/notebookProgram.ts';
import type {AcquiredNotebook, NotebookSourceImport} from '#/types/notebookImports.ts';

/*
 * Tests.
 */

describe('imported notebook modules', () => {
  it('selects the last code cell and its real reachable siblings even through a cycle', () => {
    const notebook = readImportNotebook(
      `---\ntyperion: 1\n---\n\n\`\`\`ts {#unused}\nexport {}\n\`\`\`\n\n\`\`\`ts {#helper}\nexport {}\n\`\`\`\n\n\`\`\`ts {#result}\nexport {}\n\`\`\`\n\n<!-- cell conclusion -->\nEnd.\n`
    );
    const imports: readonly NotebookSourceImport[] = [
      {cell: 'result', source: '', specifier: 'cell:helper', span: undefined},
      {cell: 'helper', source: '', specifier: 'cell:result', span: undefined},
      {cell: 'helper', source: '', specifier: 'cell:missing', span: undefined},
      {cell: 'unused', source: '', specifier: 'cell:helper', span: undefined}
    ];
    const selected = selectImportedNotebook(notebook, imports);
    expect(selected.entryCell).toBe('result');
    expect(selected.notebook.cells.map(cell => cell.name)).toEqual(['helper', 'result']);
    expect(selected.imports).toEqual(imports.slice(0, 3));
  });

  it('rewrites only import literals and maps each generated span to its original literal', async () => {
    const authored = `// cell:helper stays here\nexport {value} from 'cell:helper';\nimport('typerion:@team/base');\nimport x from '@scope/pkg/sub';\nconst text = 'cell:helper';\n`;
    const source = `---\ntyperion: 1\n---\n\n\`\`\`ts {#result}\n${authored}\`\`\`\n`;
    const notebook = readImportNotebook(source);
    const snapshot = await publishImportNotebook(source);
    const hash = snapshot.sha256;
    const node: AcquiredNotebook = {
      key: JSON.stringify(['typerion:@team/example', hash]),
      specifier: 'typerion:@team/example',
      snapshot,
      notebook,
      entryCell: 'result',
      sourceImports: await readFixtureNotebookImports(notebook),
      imports: new Map()
    };
    const target = 'typerion:_/other/@team/base/result';
    const [module] = await scopeImportedModules(
      node,
      await computeNotebookProgram(notebook.cells, []),
      async (_path, text) => readFixtureTypeScriptImports(text),
      new Map([['typerion:@team/base', target]]),
      new Map([['@scope/pkg', '1.2.3']])
    );
    if (module === undefined) {
      throw new Error('Missing module');
    }
    const sibling = computeImportedCellSpecifier(node.specifier, hash, 'helper');
    expect(module.source).toBe(
      module.originalSource
        .replace("'cell:helper';", `${JSON.stringify(sibling)};`)
        .replace("'typerion:@team/base'", JSON.stringify(target))
        .replace("'@scope/pkg/sub'", '"@scope/pkg@1.2.3/sub"')
    );
    expect(
      module.sourceEdits.map(edit => [
        module.originalSource.slice(edit.from, edit.to),
        module.source.slice(edit.generatedFrom, edit.generatedTo)
      ])
    ).toEqual([
      ["'cell:helper'", JSON.stringify(sibling)],
      ["'typerion:@team/base'", JSON.stringify(target)],
      ["'@scope/pkg/sub'", '"@scope/pkg@1.2.3/sub"']
    ]);
  });
});
