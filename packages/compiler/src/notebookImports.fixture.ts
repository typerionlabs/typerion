import {computePublishedNotebookHash, readNotebookFile} from '@typerionlabs/format';
import type {Notebook, PublishedNotebookSnapshot} from '@typerionlabs/format';
import {listTypeScriptImports} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';

import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';
import type {NotebookSourceImport} from '#/types/notebookImports.ts';

export function readImportNotebook(source: string): Notebook {
  const result = readNotebookFile(source);
  if (result.notebook === undefined) {
    throw new Error(result.problems.map(problem => problem.message).join('\n'));
  }
  return result.notebook;
}

export async function publishImportNotebook(source: string): Promise<PublishedNotebookSnapshot> {
  return {source, manifest: [], sha256: await computePublishedNotebookHash(source, [])};
}

export function readFixtureTypeScriptImports(source: string): readonly TypeScriptImport[] {
  const imports = listTypeScriptImports(source);
  if (imports === undefined) {
    throw new Error('The TypeScript import fixture could not be parsed.');
  }
  return imports;
}

export async function readFixtureNotebookImports(
  notebook: Notebook
): Promise<readonly NotebookSourceImport[]> {
  return notebook.cells.flatMap(cell =>
    cell.language !== 'ts'
      ? []
      : readFixtureTypeScriptImports(cell.source).map(entry => ({
          cell: cell.name,
          source: cell.source,
          specifier: entry.specifier,
          span: {from: entry.from, to: entry.to}
        }))
  );
}

export function createImportNotebookSource(
  source: string,
  imports?: Readonly<Record<string, string>>
): string {
  return (
    `---\ntyperion: 1\n---\n\n\`\`\`ts {#result}\n${source}\n\`\`\`\n` +
    (imports === undefined ? '' : computeImportPinLockSource(imports))
  );
}

export function resolveImportSnapshots(
  snapshots: ReadonlyMap<string, PublishedNotebookSnapshot>
): DependencyResolver {
  return async specifier => {
    const snapshot = snapshots.get(specifier);
    return snapshot === undefined
      ? {kind: 'missing'}
      : ({kind: 'notebook', snapshot} satisfies DependencyResolution);
  };
}

/*
 * Helpers.
 */

export function computeImportPinLockSource(imports: Readonly<Record<string, string>>): string {
  const entries = Object.entries(imports).map(
    ([specifier, hash]) => `${JSON.stringify(specifier)} = ${JSON.stringify(hash)}`
  );
  return `\n\`\`\`toml {.lock}\n[imports]\n${entries.join('\n')}\n\`\`\`\n`;
}
