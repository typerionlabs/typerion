import {checkIsNodeSpecifier} from '@typerionlabs/format/node-specifier';
import * as v from 'valibot';

import type {CodeCellMetadata, ReaderCellMetadata} from '#/schemas/codeCells.ts';
import {textSchema} from '#/schemas/outputValues.ts';

/** The immutable modules and notebook owners captured by a build, with what each owned cell carries. */
export type CapturedGraph<Cell extends ReaderCellMetadata> = {
  readonly imports: Readonly<Record<string, string>>;
  readonly importsByCell: Readonly<Record<string, readonly string[]>>;
  readonly modules: readonly {
    readonly specifier: string;
    readonly javascript: string;
    readonly imports: readonly string[];
  }[];
  readonly notebooks: readonly {
    readonly specifier: string;
    readonly sha256: string;
    readonly entryModule: string;
    readonly cells: readonly {
      readonly module: string;
      readonly cell: Cell;
      readonly language?: 'sql';
    }[];
    readonly imports: Readonly<Record<string, string>>;
    readonly moduleUrlByPackage: Readonly<Record<string, string>>;
    readonly moduleByBuiltIn?: Readonly<Record<string, string>>;
  }[];
};

export type RunDependencies = CapturedGraph<CodeCellMetadata>;

/** The captured graph a stored reader build holds, whose cells restore no controls. */
export type ReaderImports = CapturedGraph<ReaderCellMetadata>;

/**
 * Uses the run transport's package validator and limits without depending on its schemas. `cellSchema`
 * is what an owned cell may carry, which differs between a run and a stored reader build.
 */
export function createCapturedGraphSchema<Cell extends ReaderCellMetadata>(
  packageModuleUrlSchema: v.BaseSchema<unknown, string, v.BaseIssue<unknown>>,
  maxCells: number,
  maxImports: number,
  cellSchema: v.GenericSchema<Record<string, unknown>, Cell>
) {
  const identifier = v.pipe(textSchema, v.minLength(1));
  const record = <T extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
    value: T,
    limit = maxImports
  ) =>
    v.pipe(
      v.custom<Record<string, unknown>>(
        input => checkOwnObject(input, []) && Object.keys(input).length <= limit
      ),
      v.transform(input => new Map(Object.entries(input))),
      v.map(identifier, value),
      v.transform(entries => Object.fromEntries(entries))
    );
  const imports = v.array(identifier);
  const targetMap = v.pipe(
    record(identifier),
    v.check(map => Object.keys(map).every(checkIsNodeSpecifier))
  );
  const schema = v.pipe(
    ownObject(['imports', 'importsByCell', 'modules', 'notebooks']),
    v.strictObject({
      imports: targetMap,
      importsByCell: record(imports, maxCells),
      modules: v.array(
        v.pipe(
          ownObject(['specifier', 'javascript', 'imports']),
          v.strictObject({specifier: identifier, javascript: v.string(), imports})
        )
      ),
      notebooks: v.array(
        v.pipe(
          ownObject(['specifier', 'sha256', 'entryModule', 'cells', 'imports', 'moduleUrlByPackage']),
          v.strictObject({
            specifier: v.pipe(identifier, v.check(checkIsNodeSpecifier)),
            sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)),
            entryModule: identifier,
            cells: v.pipe(
              v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= maxCells),
              v.array(
                v.pipe(
                  ownObject(['module', 'cell']),
                  v.strictObject({
                    module: identifier,
                    cell: v.pipe(ownObject(['name']), cellSchema),
                    language: v.optional(v.literal('sql'))
                  })
                )
              )
            ),
            imports: targetMap,
            moduleUrlByPackage: record(packageModuleUrlSchema),
            moduleByBuiltIn: v.optional(record(identifier))
          })
        )
      )
    })
  );
  return v.pipe(
    schema,
    v.transform((graph): CapturedGraph<Cell> => graph),
    v.check<CapturedGraph<Cell>, string>(
      checkGraphOwnership,
      'Captured modules must have unique owners and valid targets.'
    )
  );
}

function checkOwnObject(input: unknown, required: readonly string[]): input is Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(input);
  return (
    (prototype === Object.prototype || prototype === null) && required.every(key => Object.hasOwn(input, key))
  );
}

function ownObject(required: readonly string[]) {
  return v.pipe(
    v.custom<Record<string, unknown>>(input => checkOwnObject(input, required)),
    v.transform(input => Object.assign(Object.create(null) as Record<string, unknown>, input))
  );
}

function checkGraphOwnership(graph: ReaderImports): boolean {
  const modules = new Set(graph.modules.map(module => module.specifier));
  if (modules.size !== graph.modules.length) {
    return false;
  }
  const ownerByModule = new Map<string, string>();
  const cellNamesByOwner = new Map<string, ReadonlySet<string>>();
  const entries = new Set<string>();
  if (!indexNotebookOwners(graph.notebooks, modules, ownerByModule, cellNamesByOwner, entries)) {
    return false;
  }
  return (
    checkPublicTargets(graph, modules, ownerByModule, entries) &&
    checkModuleImports(graph, modules, ownerByModule, cellNamesByOwner) &&
    checkRootAdjacency(graph, modules)
  );
}

function indexNotebookOwners(
  notebooks: RunDependencies['notebooks'],
  modules: ReadonlySet<string>,
  ownerByModule: Map<string, string>,
  cellNamesByOwner: Map<string, ReadonlySet<string>>,
  entries: Set<string>
): boolean {
  for (const notebook of notebooks) {
    if (entries.has(notebook.entryModule)) {
      return false;
    }
    entries.add(notebook.entryModule);
    const names = notebookCellNames(notebook);
    if (names === undefined) {
      return false;
    }
    cellNamesByOwner.set(notebook.entryModule, names);
    for (const id of [
      notebook.entryModule,
      ...notebook.cells.map(cell => cell.module),
      ...Object.values(notebook.moduleByBuiltIn ?? {})
    ]) {
      if (!modules.has(id) || ownerByModule.has(id)) {
        return false;
      }
      ownerByModule.set(id, notebook.entryModule);
    }
  }
  return true;
}

function notebookCellNames(notebook: RunDependencies['notebooks'][number]): Set<string> | undefined {
  if (Object.keys(notebook.moduleByBuiltIn ?? {}).some(name => !name.startsWith('typerion:'))) {
    return undefined;
  }
  const names = new Set<string>();
  for (const cell of notebook.cells) {
    if (names.has(cell.cell.name)) {
      return undefined;
    }
    names.add(cell.cell.name);
  }
  return names;
}

function checkPublicTargets(
  graph: RunDependencies,
  modules: ReadonlySet<string>,
  ownerByModule: ReadonlyMap<string, string>,
  entries: ReadonlySet<string>
): boolean {
  const isPublicTarget = (target: string): boolean =>
    modules.has(target) && (!ownerByModule.has(target) || entries.has(target));
  return [graph.imports, ...graph.notebooks.map(notebook => notebook.imports)].every(map =>
    Object.values(map).every(isPublicTarget)
  );
}

function checkModuleImports(
  graph: RunDependencies,
  modules: ReadonlySet<string>,
  ownerByModule: ReadonlyMap<string, string>,
  cellNamesByOwner: ReadonlyMap<string, ReadonlySet<string>>
): boolean {
  const allowedEntriesByOwner = new Map(
    graph.notebooks.map(notebook => [notebook.entryModule, new Set(Object.values(notebook.imports))])
  );
  for (const module of graph.modules) {
    const owner = ownerByModule.get(module.specifier);
    const cellNames = owner === undefined ? undefined : cellNamesByOwner.get(owner);
    const allowedEntries = owner === undefined ? undefined : allowedEntriesByOwner.get(owner);
    if (
      !module.imports.every(target =>
        checkModuleImport(target, owner, cellNames, allowedEntries, modules, ownerByModule)
      )
    ) {
      return false;
    }
  }
  return true;
}

function checkModuleImport(
  target: string,
  owner: string | undefined,
  cellNames: ReadonlySet<string> | undefined,
  allowedEntries: ReadonlySet<string> | undefined,
  modules: ReadonlySet<string>,
  ownerByModule: ReadonlyMap<string, string>
): boolean {
  if (target.startsWith('cell:') && !cellNames?.has(target.slice('cell:'.length))) {
    return false;
  }
  if (target.startsWith('typerion:_/') && !modules.has(target)) {
    return false;
  }
  return checkImportOwner(target, owner, allowedEntries, modules, ownerByModule);
}

function checkImportOwner(
  target: string,
  owner: string | undefined,
  allowedEntries: ReadonlySet<string> | undefined,
  modules: ReadonlySet<string>,
  ownerByModule: ReadonlyMap<string, string>
): boolean {
  const targetOwner = ownerByModule.get(target);
  if (targetOwner !== undefined && targetOwner !== owner && !allowedEntries?.has(target)) {
    return false;
  }
  return !(
    owner !== undefined &&
    modules.has(target) &&
    targetOwner === undefined &&
    !allowedEntries?.has(target)
  );
}

function checkRootAdjacency(graph: RunDependencies, modules: ReadonlySet<string>): boolean {
  for (const imports of Object.values(graph.importsByCell)) {
    for (const specifier of imports) {
      if (
        specifier.startsWith('cell:') &&
        modules.has(specifier.slice('cell:'.length)) &&
        !Object.hasOwn(graph.importsByCell, specifier.slice('cell:'.length))
      ) {
        return false;
      }
      if (
        (modules.has(specifier) || specifier.startsWith('typerion:_/')) &&
        !Object.hasOwn(graph.imports, specifier)
      ) {
        return false;
      }
    }
  }
  return true;
}
