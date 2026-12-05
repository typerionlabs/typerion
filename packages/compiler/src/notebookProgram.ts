import type {Cell} from '@typerionlabs/format';
import {LANGUAGE_SYNTAX, R_ONLY} from '@typerionlabs/format/cells';
import {LANGUAGE_NAMES, isCodeCell} from '@typerionlabs/format/languages';

import {BUILT_IN_MODULE_TYPES} from '#/builtInModules.ts';
import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {compileDataCell} from '#/dataCells.ts';
import type {DataCellOrigins} from '#/dataCells.ts';
import {computePythonValueDefinitions} from '#/pythonChecker/pythonProject.ts';
import {compileSqlCell} from '#/sqlCells.ts';
import {compileTextCell} from '#/textCells.ts';
import type {TextSourceSegment} from '#/textCells.ts';
import type {PackageTypes} from '#/typeAcquisition.ts';
import type {SourceProblem} from '#/types/compile.ts';
import type {PythonSharedTypes, PythonValueDefinition} from '#/types/python.ts';

/*
 * Types.
 */

/** A notebook laid out as the open files of one TypeScript program. */
export type NotebookProgram = {
  readonly files: ReadonlyMap<string, string>;
  readonly cells: readonly ProgramCell[];
  /**
   * The modules TypeScript reads Python and R cells as, one declaration per line, so a diagnostic's line
   * names its name.
   */
  readonly sharedModules: readonly {
    readonly cell: string;
    readonly language: 'py' | 'r' | 'lua';
    readonly path: string;
    readonly text: string;
    readonly names: readonly string[];
    /** Every declared export, including names TypeScript cannot import. */
    readonly exportedNames: readonly string[];
    readonly hasDynamicExports: boolean;
    readonly typeByName: ReadonlyMap<string, string>;
    /** The names the cell shares as code, such as a function, which stay with its own language. */
    readonly codeNames: readonly string[];
  }[];
  readonly specifierByPath: ReadonlyMap<string, string>;
  /** Names a Python or R cell shares that TypeScript can't import, and each data cell's own problems. */
  readonly problems: readonly SourceProblem[];
};

/** A TypeScript cell is its own source. Any other is a module made from it. */
export type ProgramCell = {
  readonly name: string;
  readonly source: string;
  readonly path: string;
  readonly emittedPath: string;
  /**
   * How generated names reach authored source. A data diagnostic or a SQL diagnostic outside its
   * imports is a compiler bug, since the cell's own checks report authoring errors.
   */
  readonly module:
    | {readonly kind: 'source'}
    | {
        readonly kind: 'text';
        readonly mapOffset: (offset: number) => number;
        readonly mapping: readonly TextSourceSegment[];
        readonly imports: readonly string[];
      }
    | {readonly kind: 'data'; readonly origins: DataCellOrigins}
    | {readonly kind: 'sql'; readonly importSpan: {readonly from: number; readonly to: number}};
};

export type ProgramDependency = {readonly specifier: string; readonly source: string};

/** The files a TypeScript session reads once, and the key that changes when any of them does. */
export type BaseFiles = {
  readonly key: string;
  readonly files: Readonly<Record<string, string>>;
  readonly unreachable: ReadonlySet<string>;
};

type SharedModule = NotebookProgram['sharedModules'][number];

/*
 * Constants.
 */

/** How a shared module declares each name, one per line, so a name's line is its place in the list. */
export const SHARED_DECLARATION_PREFIX = 'export declare const ';

export const PROGRAM_ROOT = '/notebook';

const CELLS_DIR = `${PROGRAM_ROOT}/cells`;

const QUERY_FOLDER = 'queries';

const QUERY_DIR = `${PROGRAM_ROOT}/${QUERY_FOLDER}`;

const DEPS_DIR = `${PROGRAM_ROOT}/deps`;

const OUT_DIR = `${PROGRAM_ROOT}/out`;

const BUILT_IN_MODULES_FILE = 'built-in-modules.d.ts';

export const BUILT_IN_MODULES_PATH = `${PROGRAM_ROOT}/${BUILT_IN_MODULES_FILE}`;

const DEPENDENCY_EXTENSION = '.tsx';

const JS_IDENTIFIER_PATTERN = /^[A-Za-z_$][\w$]*$/;

/** Words a module can't declare as a name, since it's strict code. */
const RESERVED_WORDS: ReadonlySet<string> = new Set([
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield'
]);

const UNTYPED_PACKAGES_FILE = 'untyped-packages.d.ts';

const EMPTY_SHARED_TYPES: ReadonlyMap<string, string> = new Map();

/**
 * Each cell that runs as its own module, beside the modules its `typerion:` imports bring and the
 * modules TypeScript reads its Python and R cells as.
 */
export async function computeNotebookProgram(
  cells: readonly Cell[],
  dependencies: readonly ProgramDependency[],
  pythonTypes?: PythonSharedTypes,
  luaTypes?: PythonSharedTypes
): Promise<NotebookProgram> {
  const built = cells.flatMap((cell, index) => computeProgramCell(cell, cells.slice(0, index)) ?? []);
  const programCells = built.map(({programCell}) => programCell);
  const pythonDefinitions = cells.some(cell => CHECKING_LANGUAGES[cell.language].checker === 'python')
    ? computePythonValueDefinitions(cells)
    : undefined;
  const shared = (
    await Promise.all(
      cells.map(async cell => {
        const types = CHECKING_LANGUAGES[cell.language].checker === 'lua' ? luaTypes : pythonTypes;
        return (await computeSharedModule(cell, types, pythonDefinitions?.get(cell.name))) ?? [];
      })
    )
  ).flat();
  const dependencyFiles = dependencies.map(
    ({specifier, source}) => [computeDependencyPath(specifier), source] as const
  );
  const files = new Map([
    ...built.map(({programCell, typescript}) => [programCell.path, typescript] as const),
    ...shared.map(({module}) => [module.path, module.text] as const),
    ...dependencyFiles
  ]);
  return {
    files,
    cells: programCells,
    sharedModules: shared.map(({module}) => module),
    specifierByPath: new Map(
      dependencies.map(({specifier}) => [computeDependencyPath(specifier), specifier])
    ),
    problems: [...built.flatMap(({problems}) => problems), ...shared.flatMap(({problems}) => problems)]
  };
}

/*
 * Helpers.
 */

/** Private query views keep public cell imports on their actual execution modules. */
export function computeNotebookQueryProgram(
  program: NotebookProgram,
  cells: readonly Cell[],
  namespace: string
): NotebookProgram {
  const files = new Map(program.files);
  const byName = new Map(program.cells.map(cell => [cell.name, cell] as const));
  const queryCells: ProgramCell[] = [];
  const namesAbove: string[] = [];
  for (const cell of cells) {
    const execution = byName.get(cell.name);
    if (isCodeCell(cell)) {
      if (execution !== undefined) {
        queryCells.push(execution);
      }
      namesAbove.push(cell.name);
      continue;
    }
    const query = computeCellQuery(cell, namesAbove, namespace, execution);
    if (query === undefined) {
      continue;
    }
    queryCells.push(query.programCell);
    files.set(query.path, query.typescript);
    if (query.additionalFiles !== undefined) {
      for (const [path, source] of query.additionalFiles) {
        files.set(path, source);
      }
    }
  }
  return {...program, files, cells: queryCells};
}

/**
 * The files a session reads once, under a key that changes whenever they do. An untyped package is
 * declared a module of `any`, so importing it isn't an error that keeps the cell from running. Emitted
 * JavaScript keeps every specifier as written, so the runtime can point them at its own module URLs.
 */
export function computeBaseFiles(
  packageTypes: PackageTypes,
  moduleTypes: string = BUILT_IN_MODULE_TYPES
): BaseFiles {
  const resolved = [...packageTypes.packages.values()];
  const unreachable = packageTypes.unreachable ?? new Set<string>();
  const packagePaths = resolved.flatMap(({specifier, typesPath}) =>
    typesPath === undefined ? [] : [[specifier, [typesPath]] as const]
  );
  const tsconfig = JSON.stringify({
    compilerOptions: {
      strict: true,
      // For the unused imports the editor fades. A build drops every other unused declaration.
      noUnusedLocals: true,
      target: 'es2022',
      module: 'esnext',
      moduleResolution: 'bundler',
      moduleDetection: 'force',
      jsx: 'react-jsx',
      lib: ['es2023', 'dom', 'dom.iterable'],
      types: [],
      skipLibCheck: true,
      rootDir: PROGRAM_ROOT,
      outDir: OUT_DIR,
      paths: {
        'cell:*': ['./import-faces/cells/*', './cells/*'],
        'typerion:*': ['./import-faces/deps/*', './deps/*'],
        ...Object.fromEntries(packagePaths)
      }
    },
    include: ['cells', QUERY_FOLDER, 'deps', BUILT_IN_MODULES_FILE, UNTYPED_PACKAGES_FILE]
  });
  const untyped = [
    ...resolved.filter(({typesPath}) => typesPath === undefined).map(({specifier}) => specifier),
    ...unreachable
  ]
    .map(specifier => `declare module ${JSON.stringify(specifier)};`)
    .join('\n');
  // A module URL carries its version, and the revision changes with any declaration file, so together
  // they stand in for the contents.
  const key = [
    ...resolved.map(({moduleUrl, typesPath}) => `${moduleUrl} ${typesPath ?? ''}`).toSorted(),
    packageTypes.revision,
    ...[...unreachable].toSorted(),
    moduleTypes === BUILT_IN_MODULE_TYPES ? 'built-in' : `custom:${moduleTypes}`
  ].join('\n');
  return {
    key,
    unreachable,
    files: {
      ...Object.fromEntries(packageTypes.declarationFiles),
      [`${PROGRAM_ROOT}/tsconfig.json`]: tsconfig,
      [BUILT_IN_MODULES_PATH]: moduleTypes,
      [`${PROGRAM_ROOT}/${UNTYPED_PACKAGES_FILE}`]: untyped
    }
  };
}

/** Words a message in the author's terms, never by the file the program holds a module in. */
export function describeProgramPaths(message: string): string {
  return message.replaceAll(`"${CELLS_DIR}/`, '"cell:').replaceAll(`"${DEPS_DIR}/`, '"typerion:');
}

export function checkIsNotebookSourcePath(path: string): boolean {
  return path.startsWith(`${CELLS_DIR}/`) || path.startsWith(`${QUERY_DIR}/`);
}

/** Query views are editor inputs, never module sources offered to an author. */
export function checkIsQueryModuleSpecifier(specifier: string, importerPath: string): boolean {
  const cellPrefix = 'cell:';
  const isCellSpecifier = specifier.startsWith(cellPrefix);
  if (
    !isCellSpecifier &&
    !specifier.startsWith('.') &&
    !specifier.startsWith('/') &&
    !specifier.startsWith('file:')
  ) {
    return false;
  }
  const reference = isCellSpecifier ? specifier.slice(cellPrefix.length) : specifier;
  const base = isCellSpecifier ? `file://${CELLS_DIR}/` : `file://${importerPath}`;
  return new URL(reference, base).pathname.startsWith(`${QUERY_DIR}/`);
}

/** Native query documents are source projections of their one real Markdown cell. */
export function checkIsCellSourcePath(cell: ProgramCell, path: string): boolean {
  return (
    cell.path === path ||
    (cell.module.kind === 'text' && cell.module.mapping.some(segment => segment.path === path))
  );
}

export function readDependencySpecifier(path: string): string | undefined {
  const prefix = `${DEPS_DIR}/`;
  if (!path.startsWith(prefix) || !path.endsWith(DEPENDENCY_EXTENSION)) {
    return undefined;
  }
  return `typerion:${path.slice(prefix.length, -DEPENDENCY_EXTENSION.length)}`;
}

export function describeUnimportable(name: string): string | undefined {
  if (!JS_IDENTIFIER_PATTERN.test(name)) {
    return "it isn't a name JavaScript can write";
  }
  return RESERVED_WORDS.has(name) ? "it's a reserved word in JavaScript" : undefined;
}

function computeCellFields(cell: Cell) {
  return {
    name: cell.name,
    source: cell.source,
    path: `${CELLS_DIR}/${cell.name}.ts`,
    emittedPath: `${OUT_DIR}/cells/${cell.name}.js`
  };
}

function computeCellQuery(
  cell: Extract<Cell, {readonly language: 'md'}>,
  namesAbove: readonly string[],
  namespace: string,
  execution: ProgramCell | undefined
) {
  const path = `${QUERY_DIR}/${namespace}/${cell.name}.ts`;
  const text = compileTextCell(cell.source, namesAbove, 'query', path);
  if (text === undefined) {
    return undefined;
  }
  let mapping = text.mapping;
  if (execution?.module.kind === 'text') {
    const copied = [...mapping];
    for (const segment of execution.module.mapping) {
      copied.push({...segment, path: execution.path});
    }
    mapping = copied;
  }
  const module = {
    kind: 'text',
    mapOffset: text.mapOffset,
    mapping,
    imports: text.imports
  } as const;
  return {
    programCell: {...computeCellFields(cell), module},
    path,
    typescript: text.typescript,
    additionalFiles: text.additionalFiles
  };
}

/** `undefined` for a cell that doesn't run: Python and R cells are read through their shared module. */
function computeProgramCell(
  cell: Cell,
  cellsAbove: readonly Cell[]
):
  | {
      readonly programCell: ProgramCell;
      readonly typescript: string;
      readonly problems: readonly SourceProblem[];
    }
  | undefined {
  const fields = computeCellFields(cell);
  const namesAbove = cellsAbove.filter(isCodeCell).map(above => above.name);
  switch (cell.language) {
    case 'ts':
      return {
        programCell: {...fields, path: `${CELLS_DIR}/${cell.name}.tsx`, module: {kind: 'source'}},
        typescript: cell.source,
        problems: []
      };
    case 'data': {
      const {typescript, problems, origins} = compileDataCell(cell);
      return {programCell: {...fields, module: {kind: 'data', origins}}, typescript, problems};
    }
    case 'sql': {
      const {typescript, importSpan} = compileSqlCell(cell.source, cell.columns, namesAbove);
      return {programCell: {...fields, module: {kind: 'sql', importSpan}}, typescript, problems: []};
    }
    case 'md': {
      const text = compileTextCell(cell.source, namesAbove);
      if (text === undefined) {
        return undefined;
      }
      const module = {
        kind: 'text',
        mapOffset: text.mapOffset,
        mapping: text.mapping,
        imports: text.imports
      } as const;
      return {
        programCell: {...fields, module},
        typescript: text.typescript,
        problems: []
      };
    }
    case 'py':
    case 'r':
    case 'lua':
      return undefined;
    default:
      throw new Error(`Unknown cell: ${String(cell satisfies never)}`);
  }
}

function computeDependencyPath(specifier: string): string {
  return `${DEPS_DIR}/${specifier.slice('typerion:'.length)}${DEPENDENCY_EXTENSION}`;
}

/**
 * Python shares use the checker's source-derived types, with a choice narrowed to its options. R
 * shares use their last run's types. Names without a representable type stay `unknown`, and code
 * stays with its native language.
 */
async function computeSharedModule(
  cell: Cell,
  pythonTypes: PythonSharedTypes | undefined,
  definitions: ReadonlyMap<string, PythonValueDefinition> | undefined
): Promise<{readonly module: SharedModule; readonly problems: readonly SourceProblem[]} | undefined> {
  const declarations = CHECKING_LANGUAGES[cell.language].declarations;
  if (declarations === undefined) {
    return undefined;
  }
  const inferred = pythonTypes?.get(cell.name);
  const typeByName = declarations.readTypes(
    cell.source,
    inferred ?? EMPTY_SHARED_TYPES,
    'shares' in cell ? cell.shares : undefined
  );
  const exports = await LANGUAGE_SYNTAX[declarations.language].readSharedExports(cell.source);
  const checkedLua = CHECKING_LANGUAGES[cell.language].checker === 'lua';
  const exported = checkedLua ? [...(inferred?.keys() ?? [])] : exports.names;
  const readIsCode = (name: string): boolean =>
    typeByName.get(name) === R_ONLY || definitions?.get(name)?.isCode === true;
  const shared = exported.filter(name => !readIsCode(name));
  const names = shared.filter(name => describeUnimportable(name) === undefined);
  const lines = names.map(
    name => `${SHARED_DECLARATION_PREFIX}${name}: ${typeByName.get(name) ?? 'unknown'};`
  );
  const module: SharedModule = {
    cell: cell.name,
    language: declarations.language,
    path: `${CELLS_DIR}/${cell.name}.ts`,
    text: lines.join('\n'),
    names,
    exportedNames: exported,
    hasDynamicExports: exports.isDynamic || (checkedLua && inferred === undefined),
    typeByName,
    codeNames: [...new Set(exported.filter(readIsCode))]
  };
  const language = LANGUAGE_NAMES[declarations.language].name;
  const problems = shared.flatMap((name): readonly SourceProblem[] => {
    const reason = describeUnimportable(name);
    if (reason === undefined) {
      return [];
    }
    const message = `TypeScript cells can't import \`${name}\`, since ${reason}. ${language} cells still can.`;
    return [
      {
        cell: cell.name,
        span: undefined,
        severity: 'warning',
        code: 'unimportable-name',
        message
      }
    ];
  });
  return {module, problems};
}
