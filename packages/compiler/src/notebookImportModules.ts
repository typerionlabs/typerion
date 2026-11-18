import type {Notebook} from '@typerionlabs/format';
import {findExportsCell, listTypeScriptImports} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';
import {tokenizer} from 'acorn';

import type {NotebookProgram} from '#/notebookProgram.ts';
import {checkIsPackageSpecifier, parsePackageSpecifier} from '#/typeAcquisition.ts';
import type {
  AcquiredNotebook,
  ImportedNotebookSelection,
  NotebookSourceImport
} from '#/types/notebookImports.ts';

/*
 * Types.
 */

export type ScopedImportedModule = {
  readonly cell: string;
  readonly specifier: string;
  readonly source: string;
  readonly originalSource: string;
  readonly sourceEdits: readonly {
    readonly from: number;
    readonly to: number;
    readonly generatedFrom: number;
    readonly generatedTo: number;
  }[];
};

type SourceChange = {readonly from: number; readonly to: number; readonly replacement: string};

/*
 * Constants.
 */

const PRIVATE_IMPORT_PREFIX = 'typerion:_/';

export function selectImportedNotebook(
  notebook: Notebook,
  imports: readonly NotebookSourceImport[]
): ImportedNotebookSelection {
  const entryCell = findExportsCell(notebook.cells)?.name;
  const cellNames = new Set(notebook.cells.map(cell => cell.name));
  const reachable = new Set(entryCell === undefined ? [] : [entryCell]);
  const edges = new Map<string, string[]>();
  for (const entry of imports) {
    if (!entry.specifier.startsWith('cell:')) {
      continue;
    }
    let targets = edges.get(entry.cell);
    if (targets === undefined) {
      targets = [];
      edges.set(entry.cell, targets);
    }
    targets.push(entry.specifier.slice('cell:'.length));
  }
  for (const cell of reachable) {
    for (const target of edges.get(cell) ?? []) {
      if (cellNames.has(target)) {
        reachable.add(target);
      }
    }
  }
  return {
    notebook: {...notebook, cells: notebook.cells.filter(cell => reachable.has(cell.name))},
    entryCell,
    imports: imports.filter(entry => reachable.has(entry.cell))
  };
}

export function computeImportedCellSpecifier(specifier: string, hash: string, cell: string): string {
  return `${PRIVATE_IMPORT_PREFIX}${hash}/${specifier.slice('typerion:'.length)}/${cell}`;
}

export function checkIsPrivateNotebookImport(specifier: string): boolean {
  return specifier.startsWith(PRIVATE_IMPORT_PREFIX);
}

/**
 * The notebook a module of an imported notebook belongs to, as `typerion:examples/stars` for one of its
 * cells, or `specifier` itself when it names a notebook already.
 */
export function readImportingNotebookSpecifier(specifier: string): string {
  if (!checkIsPrivateNotebookImport(specifier)) {
    return specifier;
  }
  // The hash, then the notebook's own address, then the module's name within it.
  const parts = specifier.slice(PRIVATE_IMPORT_PREFIX.length).split('/');
  return `typerion:${parts.slice(1, -1).join('/')}`;
}

export async function scopeImportedModules(
  node: AcquiredNotebook,
  program: NotebookProgram,
  readImports: (
    path: string,
    source: string
  ) => Promise<readonly Pick<TypeScriptImport, 'specifier' | 'from' | 'to'>[]>,
  targets: ReadonlyMap<string, string>,
  versions: ReadonlyMap<string, string>,
  jsxImports?: ReadonlyMap<string, {readonly source: string | undefined; readonly runtime: string}>
): Promise<readonly ScopedImportedModule[]> {
  const files = new Map<string, string>();
  for (const cell of program.cells) {
    files.set(cell.path, cell.name);
  }
  for (const module of program.sharedModules) {
    if (!files.has(module.path)) {
      files.set(module.path, module.cell);
    }
  }
  const modules: ScopedImportedModule[] = [];
  for (const [path, cell] of files) {
    const originalSource = program.files.get(path);
    if (originalSource === undefined) {
      throw new Error(`Missing prepared notebook module: ${path}`);
    }
    const imports = await readImports(path, originalSource);
    const scoped = rewriteImports(
      originalSource,
      imports,
      node,
      targets,
      versions,
      jsxImports?.get(path)?.source
    );
    modules.push({
      cell,
      specifier: computeImportedCellSpecifier(node.specifier, node.snapshot.sha256, cell),
      originalSource,
      ...scoped
    });
  }
  return modules;
}

/*
 * Helpers.
 */

export function pinImportedPackageSpecifier(
  specifier: string,
  versions: ReadonlyMap<string, string>
): string {
  if (!checkIsPackageSpecifier(specifier)) {
    return specifier;
  }
  const {name, version, subpath} = parsePackageSpecifier(specifier);
  const pinned = versions.get(name);
  return version === undefined && pinned !== undefined ? `${name}@${pinned}${subpath}` : specifier;
}

function rewriteImports(
  source: string,
  imports: readonly Pick<TypeScriptImport, 'specifier' | 'from' | 'to'>[],
  node: AcquiredNotebook,
  targets: ReadonlyMap<string, string>,
  versions: ReadonlyMap<string, string>,
  jsxImportSource: string | undefined
): Pick<ScopedImportedModule, 'source' | 'sourceEdits'> {
  const changes: SourceChange[] = [];
  for (const entry of imports) {
    const replacement = scopeSpecifier(entry.specifier, node, targets, versions);
    if (replacement === entry.specifier) {
      continue;
    }
    const literal = readImportLiteral(source, entry);
    const parsed = listTypeScriptImports(`import(${literal});`)?.[0];
    if (
      parsed?.specifier !== entry.specifier ||
      parsed.from !== 'import('.length ||
      parsed.to !== 'import('.length + literal.length
    ) {
      throw new Error(`Invalid import literal span for ${entry.specifier}`);
    }
    changes.push({from: entry.from, to: entry.to, replacement: JSON.stringify(replacement)});
  }
  if (jsxImportSource !== undefined) {
    const from = readLeadingCommentEnd(source);
    changes.push({from, to: from, replacement: `\n/** @jsxImportSource ${jsxImportSource} */\n`});
  }
  changes.sort((left, right) => left.from - right.from);
  return computeSourceEdits(source, changes);
}

function readImportLiteral(
  source: string,
  entry: Pick<TypeScriptImport, 'specifier' | 'from' | 'to'>
): string {
  if (
    !Number.isInteger(entry.from) ||
    !Number.isInteger(entry.to) ||
    entry.from < 0 ||
    entry.to > source.length ||
    entry.from >= entry.to
  ) {
    throw new Error(`Invalid import literal span for ${entry.specifier}`);
  }
  return source.slice(entry.from, entry.to);
}

function computeSourceEdits(
  source: string,
  changes: readonly SourceChange[]
): Pick<ScopedImportedModule, 'source' | 'sourceEdits'> {
  if (changes.length === 0) {
    return {source, sourceEdits: []};
  }
  const parts: string[] = [];
  const edits: ScopedImportedModule['sourceEdits'][number][] = [];
  let end = 0;
  let generatedEnd = 0;
  for (const change of changes) {
    if (change.from < end) {
      throw new Error('Overlapping import literal spans');
    }
    const between = source.slice(end, change.from);
    const generatedFrom = generatedEnd + between.length;
    const generatedTo = generatedFrom + change.replacement.length;
    parts.push(between, change.replacement);
    edits.push({from: change.from, to: change.to, generatedFrom, generatedTo});
    end = change.to;
    generatedEnd = generatedTo;
  }
  parts.push(source.slice(end));
  return {source: parts.join(''), sourceEdits: edits};
}

function scopeSpecifier(
  specifier: string,
  node: AcquiredNotebook,
  targets: ReadonlyMap<string, string>,
  versions: ReadonlyMap<string, string>
): string {
  if (specifier.startsWith('cell:')) {
    return computeImportedCellSpecifier(
      node.specifier,
      node.snapshot.sha256,
      specifier.slice('cell:'.length)
    );
  }
  const target = targets.get(specifier);
  if (target !== undefined) {
    return target;
  }
  return pinImportedPackageSpecifier(specifier, versions);
}

/** Native TypeScript reads the last leading JSX pragma. Other comments keep their positions. */
function readLeadingCommentEnd(source: string): number {
  let end = 0;
  const tokens = tokenizer(source, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    onComment(_isBlock, _text, _from, to) {
      end = to;
    }
  });
  try {
    tokens.getToken();
  } catch (error) {
    // A TypeScript decorator need not be a JavaScript token. Completed comments still own this gap.
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
  }
  return end;
}
