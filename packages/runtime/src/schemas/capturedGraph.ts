import type {WorkerLanguage} from '@typerionlabs/format/languages';
import {checkIsNodeSpecifier} from '@typerionlabs/format/node-specifier';
import type {LuaPackageEnvironment} from '@typerionlabs/lua';
import type {PythonPackageEnvironment} from '@typerionlabs/python';
import * as v from 'valibot';

import type {CodeCellMetadata, ReaderCellMetadata} from '#/schemas/codeCells.ts';
import {textSchema} from '#/schemas/outputValues.ts';

/** The immutable modules and notebook owners captured by a build, with what each owned cell carries. */
export type CapturedDependencies<Cell extends ReaderCellMetadata> = {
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
    readonly cells: readonly CapturedCell<Cell>[];
    readonly imports: Readonly<Record<string, string>>;
    readonly moduleUrlByPackage: Readonly<Record<string, string>>;
    readonly moduleByBuiltIn?: Readonly<Record<string, string>>;
    /** The Python packages its notebook's lock pins, which its Python cells install. */
    readonly pythonPackages?: PythonPackageEnvironment;
    /** The CRAN archives its notebook's lock pins, which its R cells install. */
    readonly cranPins?: Readonly<Record<string, CapturedCranPin>>;
    readonly luaPackages?: LuaPackageEnvironment;
  }[];
};

/**
 * A cell an imported notebook owns. A TypeScript or SQL cell runs its module's JavaScript. A Python or
 * R cell runs its source in its language's runtime, and has no JavaScript module.
 */
export type CapturedCell<Cell extends ReaderCellMetadata> =
  | {readonly module: string; readonly cell: Cell; readonly language?: 'sql'}
  | {
      readonly [Language in WorkerLanguage]: {
        readonly module: string;
        readonly cell: Cell;
        readonly language: Language;
        readonly source: string;
        /** What it reads, as resolved in its notebook: a cell or an imported notebook's address. */
        readonly imports: readonly string[];
      };
    }[WorkerLanguage];

export type CapturedCranPin = {readonly version: string; readonly sha256?: string};

export type CapturedGraphSchemaOptions<Cell extends ReaderCellMetadata> = {
  readonly packageModuleUrlSchema: v.BaseSchema<unknown, string, v.BaseIssue<unknown>>;
  readonly pythonPackagesSchema: v.GenericSchema<unknown, PythonPackageEnvironment>;
  readonly luaPackagesSchema: v.GenericSchema<unknown, LuaPackageEnvironment>;
  readonly cranPinsSchema: v.GenericSchema<unknown, Readonly<Record<string, CapturedCranPin>>>;
  readonly cellSchema: v.GenericSchema<Record<string, unknown>, Cell>;
  readonly maxCells: number;
  readonly maxImports: number;
};

export type RunDependencies = CapturedDependencies<CodeCellMetadata>;

/** The captured graph a stored reader build holds, whose cells restore no controls. */
export type ReaderImports = CapturedDependencies<ReaderCellMetadata>;

/**
 * Uses the run transport's package validators and limits without depending on its schemas. `cellSchema`
 * is what an owned cell may carry, which differs between a run and a stored reader build.
 */
export function createCapturedGraphSchema<Cell extends ReaderCellMetadata>({
  packageModuleUrlSchema,
  pythonPackagesSchema,
  luaPackagesSchema,
  cranPinsSchema,
  cellSchema,
  maxCells,
  maxImports
}: CapturedGraphSchemaOptions<Cell>) {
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
  const ownedCell = v.pipe(ownObject(['name']), cellSchema);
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
                  v.union([
                    v.strictObject({
                      module: identifier,
                      cell: ownedCell,
                      language: v.optional(v.literal('sql'))
                    }),
                    v.strictObject({
                      module: identifier,
                      cell: ownedCell,
                      language: v.picklist(['python', 'r', 'lua']),
                      source: v.string(),
                      imports
                    })
                  ])
                )
              )
            ),
            imports: targetMap,
            moduleUrlByPackage: record(packageModuleUrlSchema),
            moduleByBuiltIn: v.optional(record(identifier)),
            pythonPackages: v.optional(pythonPackagesSchema),
            cranPins: v.optional(cranPinsSchema),
            luaPackages: v.optional(luaPackagesSchema)
          })
        )
      )
    })
  );
  return v.pipe(
    schema,
    v.transform((graph): CapturedDependencies<Cell> => graph),
    v.check<CapturedDependencies<Cell>, string>(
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
  // A Python or R cell has no JavaScript module, but its importers name it as one.
  const importable = new Set([...modules, ...ownerByModule.keys()]);
  return (
    checkPublicTargets(graph, modules, ownerByModule, entries) &&
    checkModuleImports(graph, importable, ownerByModule, cellNamesByOwner) &&
    graph.notebooks.every(checkNativeImports) &&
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
    const compiled = [
      notebook.entryModule,
      ...notebook.cells.flatMap(cell => (checkIsNativeCell(cell) ? [] : [cell.module])),
      ...Object.values(notebook.moduleByBuiltIn ?? {})
    ];
    const native = notebook.cells.filter(checkIsNativeCell).map(cell => cell.module);
    // A Python or R cell's module names the lane module it runs as, so it sits under its own snapshot.
    if (!native.every(id => id.startsWith(`typerion:_/${notebook.sha256}/`))) {
      return false;
    }
    if (
      !claimModules(compiled, 'compiled', notebook.entryModule, modules, ownerByModule) ||
      !claimModules(native, 'native', notebook.entryModule, modules, ownerByModule)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Gives each of `ids` to `owner`, once. A compiled module is one of the graph's modules, and a Python or
 * R cell's never is, since it runs from its source.
 * @sideEffect Records each claimed module's owner.
 */
function claimModules(
  ids: readonly string[],
  kind: 'compiled' | 'native',
  owner: string,
  modules: ReadonlySet<string>,
  ownerByModule: Map<string, string>
): boolean {
  for (const id of ids) {
    const isListed = modules.has(id) === (kind === 'compiled');
    if (!isListed || ownerByModule.has(id)) {
      return false;
    }
    ownerByModule.set(id, owner);
  }
  return true;
}

/** New wire languages must update ownership validation before they can cross this boundary. */
function checkIsNativeCell(cell: {readonly language?: WorkerLanguage | 'sql'}): boolean {
  return cell.language === 'python' || cell.language === 'r' || cell.language === 'lua';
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
  const computeIsPublicTarget = (target: string): boolean =>
    modules.has(target) && (!ownerByModule.has(target) || entries.has(target));
  return [graph.imports, ...graph.notebooks.map(notebook => notebook.imports)].every(map =>
    Object.values(map).every(computeIsPublicTarget)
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

/**
 * A Python or R cell reads only its own notebook's cells, by name, and the notebooks that notebook
 * imports, by their public address. Its own module stands for it, so it imports nothing private.
 */
function checkNativeImports(notebook: ReaderImports['notebooks'][number]): boolean {
  const names = new Set(notebook.cells.map(cell => cell.cell.name));
  return notebook.cells.every(cell => {
    if (cell.language !== 'python' && cell.language !== 'r') {
      return true;
    }
    return cell.imports.every(target => checkIsNativeImport(target, names, notebook.imports));
  });
}

function checkIsNativeImport(
  target: string,
  names: ReadonlySet<string>,
  imports: Readonly<Record<string, string>>
): boolean {
  if (target.startsWith('cell:')) {
    return names.has(target.slice('cell:'.length));
  }
  return Object.hasOwn(imports, target);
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
