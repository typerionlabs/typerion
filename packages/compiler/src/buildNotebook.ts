import type {Cell, LockEntry, Notebook} from '@typerionlabs/format';
import {
  checkIsNodeSpecifier,
  computeNativeNotebookPath,
  describeMissingNameImport,
  findMissingNameImport,
  readMissingName,
  listPythonCellImports,
  listPythonNotebookImports,
  listLuaCellImports,
  listLuaNotebookImports,
  LANGUAGE_SYNTAX,
  listTypeScriptImports
} from '@typerionlabs/format/cells';
import {isQueryCell, isTextCell, isWorkerCell} from '@typerionlabs/format/languages';
import {escapeRegExp} from '@typerionlabs/format/reg-exp';
import {CELL_NAME_PATTERN} from '@typerionlabs/format/schemas';
import type {PythonNamedPin} from '@typerionlabs/python';
import {normalizePythonPackageName} from '@typerionlabs/python/names';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {CHECK_UNAVAILABLE} from '#/checkUnavailable.ts';
import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {readDefinitionPositions} from '#/definitionPositions.ts';
import {computeDependencyUsage, computeUnimportedPins} from '#/dependencyUsage.ts';
import {readEmittedModule} from '#/emittedJavaScript.ts';
import type {EmittedModule} from '#/emittedJavaScript.ts';
import {computeFormulaProblems} from '#/formulaProblems.ts';
import type {LuaResult, LuaStub} from '#/luaChecker/luaChecker.ts';
import {prepareLuaPackageCheck, readLuaAdmissionProblems} from '#/luaChecker/luaPackages.ts';
import type {LuaPackageCheck} from '#/luaChecker/luaPackages.ts';
import {
  checkIsCompiledModule,
  computeCodeExportProbes,
  computeCodeImportProbes,
  describeCodeImports,
  describeTypeScriptCodeImport,
  readCodeExportNames
} from '#/nativeCodeImports.ts';
import type {CodeImportProbes, NotebookCodeImports} from '#/nativeCodeImports.ts';
import {computeNotebookExportCatalog} from '#/notebookExportCatalog.ts';
import {acquireNotebookImports} from '#/notebookImportAcquisition.ts';
import {
  captureNotebookImports,
  computePythonNotebookSources,
  prepareNotebookImports,
  readDependencyModules
} from '#/notebookImportBuild.ts';
import type {PreparedNotebookImports} from '#/notebookImportBuild.ts';
import {checkIsPrivateNotebookImport, selectImportedNotebook} from '#/notebookImportModules.ts';
import {
  computeImportedCranLockProblems,
  computeNotebookPackageConflicts,
  computePythonNotebookPackageConflicts
} from '#/notebookImportPackages.ts';
import {readResolvedImportProblems} from '#/notebookImportVisibility.ts';
import {
  computeBaseFiles,
  computeNotebookProgram,
  describeProgramPaths,
  PROGRAM_ROOT
} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramCell} from '#/notebookProgram.ts';
import {
  computeLockAdditions,
  computeModuleUrls,
  computePackageWarnings,
  listMissingPackages,
  listPackageFailures,
  listPackageSpecifiers,
  readLockedVersions,
  relabelPackageFailures
} from '#/npmPackages.ts';
import {describeObservableSlider} from '#/observableSlider.ts';
import {computeIgnoreFix, computeTypeScriptFixes, findIgnoreFixes} from '#/problemFixes.ts';
import {computeCellModule} from '#/pythonChecker/pythonProject.ts';
import {computeTypeScriptStub} from '#/pythonChecker/typeScriptStubs.ts';
import {computeRUnimportedProblems} from '#/r/rUnimported.ts';
import {computeRUnsharedProblems, listRUnsharedTypeScriptOwners} from '#/r/rUnshared.ts';
import {checkStopsRun, TEXT_REFERENCE_CODE} from '#/runProblems.ts';
import {describeComputedPythonShares, describeUnsharedName, describeUnsharedValue} from '#/shareHints.ts';
import {
  computeSqlNonTableProblems,
  computeSqlTableProblems,
  listSqlParameterReferences,
  listSqlTableReferences
} from '#/sqlCells.ts';
import type {SqlSourceCell} from '#/sqlCells.ts';
import {describeCellBelow, describeTextReference} from '#/textCells.ts';
import type {TypeAcquisition} from '#/typeAcquisition.ts';
import type {
  BuildResult,
  CellRange,
  CompileProblem,
  DependencyResolver,
  ProblemFix,
  ProblemSeverity,
  SourceProblem,
  TypeScriptCheck,
  TypeScriptDiagnostic
} from '#/types/compile.ts';
import type {
  AcquiredNotebook,
  NotebookImportAcquisition,
  NotebookImportFailure,
  NotebookSourceImport
} from '#/types/notebookImports.ts';
import type {PythonPackageCheck, TypeScriptStubs} from '#/types/python.ts';
import {computeSecondFaceProblems} from '#/typescript/cellFaces.ts';
import {computeMissingViewProblems} from '#/typescript/viewProblems.ts';
import {computeUnreachableImports} from '#/unreachableTypes.ts';

/*
 * Types.
 */

type CrossLanguageCheck = {
  readonly imported: PreparedNotebookImports;
  readonly acquired: NotebookImportAcquisition;
  readonly pythonPackages: PythonPackageCheck;
  readonly notebookSources: ReadonlyMap<string, string>;
  readonly acquisition: TypeAcquisition;
  readonly written: readonly string[];
  readonly codeProbes: CodeImportProbes | undefined;
  readonly luaResult: LuaResult | undefined;
  readonly luaPackages: LuaPackageCheck;
};

/*
 * Constants.
 */

const SEVERITY_BY_CATEGORY: Readonly<Record<TypeScriptDiagnostic['category'], ProblemSeverity>> = {
  0: 'warning',
  1: 'error',
  2: 'info',
  3: 'info'
};

/**
 * TypeScript's reports of a declaration nothing reads: a name, every name of an import, every element of
 * a destructuring, or every variable of a declaration.
 */
const UNUSED_CODES: ReadonlySet<number> = new Set([6133, 6192, 6196, 6198, 6199]);

/** An import statement that starts a line, through the module string that ends it. */
const IMPORT_STATEMENT = /^[ \t]*import\b[^'"]*?(['"])[^'"\n]+\1/gm;

/** TypeScript's "Cannot find module", which a node the resolver failed to load would repeat. */
const MISSING_MODULE_CODE = 2307;

/** A known declaration can be shared, unlike a name the cell never defines. */
const PRIVATE_NAME_CODE = 2459;

/** A Python or R cell's import of a notebook the resolver doesn't know. */
const NATIVE_IMPORT_MISSING_CODE = 'notebook-import-unknown';

const MESSAGE_CHAIN_INDENT = '  ';
const EMPTY_PYTHON_PINS: Readonly<Record<string, LockEntry>> = Object.freeze({});
const EMPTY_VISIBILITY_PROBLEMS: ReturnType<typeof readResolvedImportProblems> = {cells: [], notebooks: []};

const CELL_PREFIX = 'cell:';

/** Where the program writes a module's declarations, beside its emitted JavaScript. */
const DECLARATIONS_DIR = `${PROGRAM_ROOT}/out`;
const SOURCE_EXTENSION_PATTERN = /\.tsx?$/;

/**
 * A check finds packages through diagnostics and emitted imports, including the JSX runtime and a
 * built-in module's dependencies. Their declarations bring their own dependencies, so two follow-ups
 * always suffice.
 */
const MAX_CHECK_ROUNDS = 3;

/**
 * Builds a notebook: every problem, in the cell it's in, and the JavaScript of each cell. A cell whose
 * own error stops it still builds, so the cells that don't read it can run. Only a problem that stops
 * every cell leaves the build out.
 * @sideEffect Async: runs the compiler, and asks `resolve` for each node the cells import.
 */
export async function buildNotebook(
  tools: CompileTools,
  notebook: Notebook,
  resolve: DependencyResolver,
  options?: {readonly imports?: 'pinned' | 'update'}
): Promise<BuildResult> {
  const imports = await listSourceImports(tools, notebook);
  const nodeImports = imports.filter(({specifier}) => checkIsNodeSpecifier(specifier));
  const acquired = await acquireNotebookImports(
    notebook,
    imports,
    resolve,
    source => listSourceImports(tools, source, 'imported'),
    selectImportedNotebook,
    options?.imports ?? 'pinned'
  );
  const graphProblems = computeImportGraphProblems(notebook, imports, acquired);
  if (graphProblems.length !== 0) {
    return {problems: graphProblems, built: undefined, lockAdditions: {}, packageFailures: []};
  }
  const imported = await prepareNotebookImports(tools, acquired);
  if (imported.problems.some(problem => problem.severity === 'error')) {
    return {
      problems: imported.problems,
      built: undefined,
      lockAdditions: {},
      packageFailures: imported.nodes.flatMap(({packages}) => packages.packageFailures),
      importPins: acquired.pins
    };
  }
  const dependencies = imported.dependencies;
  const failures = acquired.failures;
  const pythonPackages = await readCompilers(tools).preparePythonPackages(notebook);
  const luaPackages = await prepareLuaPackageCheck(tools, notebook);
  const notebookSources = computePythonNotebookSources(acquired.nodes);
  const pythonTypes = await readCompilers(tools).checkPython(
    notebook,
    pythonPackages.sources,
    notebookSources
  );
  const uncheckedPythonProblems = await readCompilers(tools).readPythonProblems(
    notebook,
    pythonPackages.sources,
    notebookSources
  );
  const luaResult = await readCompilers(tools).checkLua(notebook, luaPackages.resolution?.sources);
  // Static imports would load Lua's checking helpers for every notebook.
  const luaTypes =
    luaResult === undefined
      ? undefined
      : (await import('#/luaChecker/luaChecker.ts')).luaSharedTypes(luaResult);
  const initialLayout = await computeNotebookProgram(notebook.cells, dependencies, pythonTypes, luaTypes);
  const written = listPackageSpecifiers([
    ...imports.map(({specifier}) => specifier),
    ...imported.packageSpecifiers
  ]);
  const acquisition = readCompilers(tools).readTypeAcquisition(readLockedVersions(notebook.lock), written);
  const codeProbes = await computeCodeImportProbes(notebook.cells, acquired);
  const {layout, typeScript, pythonProblems, checkedLua} = await checkCrossLanguageProgram(
    tools,
    notebook,
    initialLayout,
    uncheckedPythonProblems,
    {
      imported,
      acquired,
      pythonPackages,
      luaPackages,
      notebookSources,
      acquisition,
      written,
      codeProbes,
      luaResult
    }
  );
  const codeImports = describeCodeImports(codeProbes, typeScript.diagnostics);
  const {diagnostics} = codeImports;
  const {emitted} = typeScript;
  const modules = new Map(
    layout.cells.map(cell => [cell.name, readEmittedModule(readEmitted(emitted, cell))] as const)
  );
  const dependencyModules = readDependencyModules(emitted, layout);
  const packages = [
    ...new Set([
      ...written,
      ...listPackageSpecifiers([...modules.values()].flatMap(module => module?.importSpecifiers ?? [])),
      ...listMissingPackages(diagnostics)
    ])
  ];
  const visibility =
    imported.nodes.length === 0
      ? EMPTY_VISIBILITY_PROBLEMS
      : readResolvedImportProblems(tools, layout, imported);
  const valueExports = await computeNotebookExportCatalog(
    notebook.cells,
    modules,
    dependencyModules,
    imported.nodes,
    layout.sharedModules
  );
  // Only a notebook whose R cell reads an unshared name pays for this, to word it as the run does.
  const codeExportNames = await probeCodeExports(
    tools,
    layout.files,
    computeCodeExportProbes(listRUnsharedTypeScriptOwners(notebook.cells, valueExports.cells)),
    {acquisition, written, moduleTypes: imported.moduleTypes}
  );
  const formulaProblems = await computeFormulaProblems(notebook.cells);
  const luaAdmissionProblems = await readLuaAdmissionProblems(notebook, luaPackages);
  const sourceProblems = [
    ...layout.problems,
    ...pythonPackages.problems,
    ...luaAdmissionProblems,
    ...pythonProblems,
    ...(checkedLua === undefined
      ? []
      : (await import('#/luaChecker/luaChecker.ts')).luaProblems(notebook, checkedLua)),
    ...codeImports.problems,
    ...visibility.cells,
    ...computeOrderProblems(notebook.cells, layout.cells, modules),
    ...(await computeWorkerOrderProblems(notebook.cells)),
    ...computeEmittedProblems(layout.cells, modules),
    ...computeSecondFaceProblems(notebook.cells),
    ...computeMissingViewProblems(notebook.cells),
    ...(await computeSqlProblems(notebook.cells, modules)),
    ...computeImplicitPackageProblems(layout.cells, modules, acquisition),
    ...computePackageWarnings(notebook.cells, packages, acquisition),
    ...computeRUnsharedProblems(notebook.cells, valueExports.cells, codeExportNames),
    ...(await computeRUnimportedProblems(notebook.cells, valueExports.cells)),
    ...formulaProblems
  ];
  const checked = [
    ...relabelPackageFailures(
      placeDiagnostics(
        diagnostics.filter(
          diagnostic =>
            !checkRepeatsFailure(diagnostic, failures) &&
            (!checkIsUnusedReport(diagnostic) || checkIsUnusedCellImport(diagnostic, layout))
        ),
        layout,
        {acquired, nodes: imported.nodes}
      ),
      acquisition
    ),
    ...placeSourceProblems(notebook.cells, sourceProblems),
    ...describeFailures(nodeImports, failures),
    ...describeMissingNativeImports(nodeImports, acquired),
    ...imported.problems,
    ...computePythonNotebookPackageConflicts(notebook, pythonPackages, imported.nodes),
    ...visibility.notebooks,
    ...(await computeImportedProblems(imported, dependencyModules))
  ];
  const problems = orderProblems(
    notebook,
    await Promise.all(
      [...checked, ...describeUnreadModules(layout.cells, modules, checked)].map(problem =>
        explainMissingName(notebook, problem)
      )
    )
  );
  const dependencyUsage = await computeDependencyUsage(
    notebook,
    imports,
    pythonPackages,
    acquired,
    luaPackages
  );
  const packageResults = {
    lockAdditions: computeLockAdditions(notebook.lock, packages, acquisition),
    packageFailures: [
      ...listPackageFailures(packages, acquisition),
      ...pythonPackages.packageFailures,
      ...luaPackages.failures
    ],
    lockUpdates: computePackageLockUpdates(notebook, pythonPackages, luaPackages),
    dependencies: dependencyUsage,
    unimportedPins: computeUnimportedPins(notebook, dependencyUsage, pythonPackages, luaPackages),
    ...(notebook.lock.imports === undefined && acquired.nodes.length === 0 ? {} : {importPins: acquired.pins})
  };
  if (
    luaPackages.failures.length > 0 ||
    luaAdmissionProblems.length > 0 ||
    checkStopsBuild(problems, packageResults.packageFailures.length + failures.size)
  ) {
    return {problems, built: undefined, ...packageResults};
  }
  const javascriptByCell = new Map(
    layout.cells.flatMap(cell => {
      const module = modules.get(cell.name);
      return module === undefined ? [] : [[cell.name, module.javascript] as const];
    })
  );
  const moduleUrlByPackage = computeModuleUrls(packages, acquisition);
  const definitionPositionsByCell = await readDefinitionPositions(tools, notebook, layout, modules);
  return {
    problems,
    built: {
      javascriptByCell,
      moduleUrlByPackage,
      definitionPositionsByCell,
      valueExportsByCell: valueExports.cells,
      pythonPackages: pythonPackages.runEnvironment,
      luaPackages: luaPackages.resolution?.environment,
      ...(acquired.imports.size === 0
        ? {}
        : {
            dependencies: captureNotebookImports(
              imported,
              dependencyModules,
              moduleUrlByPackage,
              valueExports.modules
            )
          })
    },
    ...packageResults
  };
}

/*
 * Helpers.
 */

/** The cells whose own problems stop them running, which a run leaves out with the cells that read them. */
export function listStoppedCells(problems: readonly CompileProblem[]): ReadonlySet<string> {
  return new Set(
    problems.flatMap(problem => (problem.kind === 'cell' && checkStopsRun(problem) ? [problem.cell] : []))
  );
}

/**
 * Whether no cell of the notebook can run: a run-stopping problem is the notebook's own, or one stops a
 * cell while something outside the notebook's cells failed to load, a package or an imported notebook,
 * which leaves what the cells run with incomplete. A cell's own problem stops only that cell.
 */
function checkStopsBuild(problems: readonly CompileProblem[], loadFailureCount: number): boolean {
  const stopping = problems.filter(checkStopsRun);
  return (
    stopping.some(problem => problem.kind === 'notebook') || (stopping.length > 0 && loadFailureCount > 0)
  );
}

/**
 * Refines declarations across the ordered language boundaries until both checkers agree.
 * @sideEffect Async: checks TypeScript and Python and updates their cached query programs.
 */
async function checkCrossLanguageProgram(
  tools: CompileTools,
  notebook: Notebook,
  initialLayout: NotebookProgram,
  uncheckedPythonProblems: readonly SourceProblem[],
  context: CrossLanguageCheck
) {
  const {imported, acquired, pythonPackages, notebookSources, acquisition, written, codeProbes} = context;
  // `let` because each language crossing can refine the next round's declarations.
  let layout = initialLayout;
  // `let` because the convergence loop replaces the checked program and its Python diagnostics.
  let typeScript = await checkWithPackages(
    tools,
    computeCheckFiles(layout, codeProbes),
    acquisition,
    written,
    imported.moduleTypes
  );
  let pythonProblems = uncheckedPythonProblems;
  let checkedLua = context.luaResult;
  // Each round advances at least one crossing in the ordered cell graph.
  for (let round = 0; round < notebook.cells.length; round += 1) {
    const typeScriptStubs = readPythonTypeScriptStubs(tools, notebook.cells, layout, acquired);
    const luaStubs = [
      ...(context.luaPackages.resolution?.sources ?? []),
      ...(await readLuaTypeScriptStubs(tools, notebook.cells, layout))
    ];
    if (typeScriptStubs.size === 0 && checkedLua === undefined) {
      break;
    }
    const checkedPythonTypes = await readCompilers(tools).checkPython(
      notebook,
      pythonPackages.sources,
      notebookSources,
      typeScriptStubs
    );
    pythonProblems = await readCompilers(tools).readPythonProblems(
      notebook,
      pythonPackages.sources,
      notebookSources,
      typeScriptStubs
    );
    checkedLua = await readCompilers(tools).checkLua(notebook, luaStubs);
    const checkedTypes =
      checkedLua === undefined
        ? undefined
        : (await import('#/luaChecker/luaChecker.ts')).luaSharedTypes(checkedLua);
    const checkedLayout = await computeNotebookProgram(
      notebook.cells,
      imported.dependencies,
      checkedPythonTypes,
      checkedTypes
    );
    if ([...checkedLayout.files].every(([path, text]) => layout.files.get(path) === text)) {
      break;
    }
    layout = checkedLayout;
    typeScript = await checkWithPackages(
      tools,
      computeCheckFiles(layout, codeProbes),
      acquisition,
      written,
      imported.moduleTypes
    );
  }
  return {layout, typeScript, pythonProblems, checkedLua};
}

function computeCheckFiles(layout: NotebookProgram, codeProbes: CodeImportProbes | undefined) {
  if (codeProbes === undefined) {
    return layout.files;
  }
  return new Map([...layout.files, [codeProbes.path, codeProbes.text]]);
}

/**
 * The Python stub of each imported TypeScript declaration, including an R cell's retained types.
 * Types read from another module follow that module's declarations in the last checked program.
 * @sideEffect Queries the TypeScript session the last check left.
 */
function readPythonTypeScriptStubs(
  tools: CompileTools,
  cells: readonly Cell[],
  layout: NotebookProgram,
  acquired: NotebookImportAcquisition
): TypeScriptStubs {
  const modules = listPythonTypeScriptImports(cells, layout, acquired);
  if (modules.length === 0) {
    return new Map();
  }
  const pathBySpecifier = new Map([
    ...layout.cells.map(cell => [`${CELL_PREFIX}${cell.name}`, cell.path] as const),
    ...[...layout.specifierByPath].map(([path, specifier]) => [specifier, path] as const),
    ...layout.sharedModules.map(module => [`${CELL_PREFIX}${module.cell}`, module.path] as const)
  ]);
  return readCompilers(tools).askTypeScript(
    openFiles => openFiles,
    session => {
      const readModuleDeclarations = (specifier: string): string | undefined => {
        const path = pathBySpecifier.get(specifier);
        if (path === undefined) {
          return undefined;
        }
        const shared = layout.sharedModules.find(
          module =>
            module.path === path && CHECKING_LANGUAGES[module.language].declarations.origin === 'recorded'
        );
        return shared?.text ?? session.declarations([path]).get(computeDeclarationPath(path));
      };
      return new Map(
        modules.flatMap(({specifier, path}) => {
          const declarations = readModuleDeclarations(specifier);
          if (declarations === undefined) {
            return [];
          }
          return [[path, computeTypeScriptStub(declarations, readModuleDeclarations)] as const];
        })
      );
    }
  );
}

/**
 * Imported cells represented in TypeScript, including retained R declarations, and notebooks whose
 * exports cell is TypeScript. Each keeps the path its Python reader imports.
 */
function listPythonTypeScriptImports(
  cells: readonly Cell[],
  layout: NotebookProgram,
  acquired: NotebookImportAcquisition
): readonly {readonly specifier: string; readonly path: string}[] {
  const programCells = new Set([
    ...layout.cells.map(cell => cell.name),
    ...layout.sharedModules
      .filter(module => CHECKING_LANGUAGES[module.language].checker !== 'python')
      .map(module => module.cell)
  ]);
  const modules = new Map<string, string>();
  for (const cell of cells) {
    if (CHECKING_LANGUAGES[cell.language].checker !== 'python') {
      continue;
    }
    for (const name of listPythonCellImports(cell.source)) {
      if (programCells.has(name)) {
        modules.set(`${CELL_PREFIX}${name}`, `cell.${computeCellModule(name)}`);
      }
    }
    for (const {specifier} of listPythonNotebookImports(cell.source)) {
      if (checkIsCompiledModule(cells, acquired, specifier)) {
        modules.set(specifier, computeNativeNotebookPath(specifier));
      }
    }
  }
  return [...modules].map(([specifier, path]) => ({specifier, path}));
}

async function readLuaTypeScriptStubs(
  tools: CompileTools,
  cells: readonly Cell[],
  layout: NotebookProgram
): Promise<readonly LuaStub[]> {
  const lastLua = cells.findLastIndex(cell => CHECKING_LANGUAGES[cell.language].checker === 'lua');
  const modules = new Map<string, string>(
    cells
      .slice(0, Math.max(0, lastLua))
      .filter(cell => CHECKING_LANGUAGES[cell.language].checker !== 'lua')
      .map(cell => [`${CELL_PREFIX}${cell.name}`, `cell.${cell.name}`] as const)
  );
  for (const cell of cells) {
    if (CHECKING_LANGUAGES[cell.language].checker !== 'lua') {
      continue;
    }
    for (const name of await listLuaCellImports(cell.source)) {
      if (cells.some(owner => owner.name === name && CHECKING_LANGUAGES[owner.language].checker !== 'lua')) {
        modules.set(`${CELL_PREFIX}${name}`, `cell.${name}`);
      }
    }
    for (const {specifier, path} of await listLuaNotebookImports(cell.source)) {
      modules.set(specifier, path);
    }
  }
  if (modules.size === 0) {
    return [];
  }
  // Static imports would load the Lua declaration converter without a Lua import.
  const {computeLuaCrossTypeStub} = await import('#/luaChecker/luaCrossTypes.ts');
  const paths = new Map([
    ...layout.cells.map(cell => [`${CELL_PREFIX}${cell.name}`, cell.path] as const),
    ...layout.sharedModules.map(module => [`${CELL_PREFIX}${module.cell}`, module.path] as const),
    ...[...layout.specifierByPath].map(([path, specifier]) => [specifier, path] as const)
  ]);
  return readCompilers(tools).askTypeScript(
    openFiles => openFiles,
    session => {
      const readDeclarations = (specifier: string): string | undefined => {
        const path = paths.get(specifier);
        if (path === undefined) {
          return undefined;
        }
        const shared = layout.sharedModules.find(module => module.path === path);
        return shared?.text ?? session.declarations([path]).get(computeDeclarationPath(path));
      };
      return [...modules].flatMap(([specifier, name]) => {
        const declarations = readDeclarations(specifier);
        return declarations === undefined
          ? []
          : [{name, source: computeLuaCrossTypeStub(declarations, readDeclarations).source}];
      });
    }
  );
}

/** Where the program writes the declarations of the module at `path`. */
function computeDeclarationPath(path: string): string {
  const relative = path.slice(PROGRAM_ROOT.length + 1).replace(SOURCE_EXTENSION_PATTERN, '.d.ts');
  return `${DECLARATIONS_DIR}/${relative}`;
}

/**
 * Checks the program with the packages its cells write fetched first, then again with each package the
 * check found missing.
 * @sideEffect Async: runs the compiler, and fetches packages' declarations.
 */
/** The names each probed TypeScript cell exports that are code, from a check of the program with `probes`. */
async function probeCodeExports(
  tools: CompileTools,
  files: ReadonlyMap<string, string>,
  probes: CodeImportProbes | undefined,
  packages: {
    readonly acquisition: TypeAcquisition;
    readonly written: readonly string[];
    readonly moduleTypes: string | undefined;
  }
): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
  if (probes === undefined) {
    return new Map();
  }
  const {acquisition, written, moduleTypes} = packages;
  const probed = new Map([...files, [probes.path, probes.text]]);
  const checked = await checkWithPackages(tools, probed, acquisition, written, moduleTypes);
  return readCodeExportNames(probes, checked.diagnostics);
}

async function checkWithPackages(
  tools: CompileTools,
  files: ReadonlyMap<string, string>,
  acquisition: TypeAcquisition,
  written: readonly string[],
  moduleTypes: string | undefined
): Promise<TypeScriptCheck> {
  const {checkTypeScript} = readCompilers(tools);
  await acquisition.acquire(written);
  const readBase = () =>
    computeBaseFiles(
      {
        packages: acquisition.getPackages(),
        declarationFiles: acquisition.getFiles(),
        revision: acquisition.getRevision(),
        unreachable: computeUnreachableImports(files, acquisition.getUnreachable())
      },
      moduleTypes
    );
  // Each package is asked about once per build. One that failed in an earlier build, such as while
  // offline, is asked about again.
  const asked = new Set(written);
  // `let` because each round replaces the check.
  let check = await checkTypeScript(readBase(), files);
  for (let round = 1; round < MAX_CHECK_ROUNDS; round += 1) {
    const emittedImports = [...check.emitted.values()].flatMap(
      javascript => listTypeScriptImports(javascript)?.map(entry => entry.specifier) ?? []
    );
    const missing = [
      ...new Set([...listMissingPackages(check.diagnostics), ...listPackageSpecifiers(emittedImports)])
    ].filter(specifier => !acquisition.getPackages().has(specifier) && !asked.has(specifier));
    if (missing.length === 0) {
      return check;
    }
    for (const specifier of missing) {
      asked.add(specifier);
    }
    await acquisition.acquire(missing);
    const unreachable = acquisition.getUnreachable();
    if (!missing.some(specifier => acquisition.getPackages().has(specifier) || unreachable.has(specifier))) {
      return check;
    }
    check = await checkTypeScript(readBase(), files);
  }
  return check;
}

/**
 * The lexer handles ordinary cells without a check. For JSX, missing-module diagnostics retain erased
 * type imports and their source spans, while emission retains runtime imports hidden by directives.
 * @sideEffect Async: runs the compiler for cells the lexer cannot read.
 */
async function listSourceImports(
  tools: CompileTools,
  notebook: Notebook,
  scope: 'root' | 'imported' = 'root'
): Promise<readonly NotebookSourceImport[]> {
  const scanned = notebook.cells.flatMap(cell => {
    const readImports = CHECKING_LANGUAGES[cell.language].readSourceImports;
    return readImports === undefined ? [] : [{cell, imports: readImports(cell.source)}];
  });
  const unread = scanned.filter(({imports}) => imports === undefined).map(({cell}) => cell);
  const discovered =
    unread.length === 0
      ? new Map<string, readonly NotebookSourceImport[]>()
      : await listCompiledImports(tools, unread);
  const typescript = scanned.flatMap(({cell, imports}): readonly NotebookSourceImport[] => {
    if (imports === undefined) {
      return discovered.get(cell.name) ?? [];
    }
    return imports.map(({specifier, from, to}) => ({
      cell: cell.name,
      source: cell.source,
      specifier,
      span: {from, to}
    }));
  });
  const notebooks = (await Promise.all(notebook.cells.map(listNativeNotebookImports))).flat();
  if (scope === 'root') {
    return [...typescript, ...notebooks];
  }
  const native: NotebookSourceImport[] = [];
  const namesAbove: string[] = [];
  for (const cell of notebook.cells) {
    const names = await computeNativeCellImports(cell, namesAbove);
    for (const name of names) {
      native.push({cell: cell.name, source: cell.source, specifier: `cell:${name}`, span: undefined});
    }
    if (!isTextCell(cell)) {
      namesAbove.push(cell.name);
    }
  }
  return [...typescript, ...notebooks, ...native];
}

async function computeNativeCellImports(
  cell: Cell,
  namesAbove: readonly string[]
): Promise<readonly string[]> {
  if (isQueryCell(cell)) {
    return [
      ...new Set([
        ...listSqlTableReferences(cell.source, namesAbove).map(reference => reference.cellName),
        ...listSqlParameterReferences(cell.source, namesAbove).map(reference => reference.cellName)
      ])
    ];
  }
  return (await LANGUAGE_SYNTAX[cell.language].listCellImports?.(cell.source)) ?? [];
}

/** A Python or R cell's notebook imports, each with its address and as the cell spelled it. */
async function listNativeNotebookImports(cell: Cell): Promise<readonly NotebookSourceImport[]> {
  const found = (await LANGUAGE_SYNTAX[cell.language].listNotebookImports?.(cell.source)) ?? [];
  return found.map(({specifier, path, from, to}) => ({
    cell: cell.name,
    source: cell.source,
    specifier,
    span: {from, to},
    spelling: path
  }));
}

/** @sideEffect Async: checks lexer-unreadable cells without fetching packages or resolving nodes. */
async function listCompiledImports(
  tools: CompileTools,
  cells: readonly Cell[]
): Promise<ReadonlyMap<string, readonly NotebookSourceImport[]>> {
  const layout = await computeNotebookProgram(cells, []);
  const {diagnostics, emitted} = await readCompilers(tools).checkImportDiscovery(layout.files);
  const diagnosticsByPath = new Map<string, Set<TypeScriptDiagnostic>>();
  for (const diagnostic of diagnostics) {
    if (diagnostic.fileName === undefined || diagnostic.code !== MISSING_MODULE_CODE) {
      continue;
    }
    const entries = diagnosticsByPath.get(diagnostic.fileName) ?? new Set<TypeScriptDiagnostic>();
    entries.add(diagnostic);
    diagnosticsByPath.set(diagnostic.fileName, entries);
  }
  return new Map(
    layout.cells.map(cell => {
      const positioned = [...(diagnosticsByPath.get(cell.path) ?? [])].flatMap(
        (diagnostic): readonly NotebookSourceImport[] => {
          // Only a compiler-identified module literal reaches the lexer, never arbitrary source text.
          const literal = cell.source.slice(diagnostic.pos, diagnostic.end);
          const entry = listTypeScriptImports(`import(${literal});`)?.[0];
          if (entry === undefined) {
            return [];
          }
          return [
            {
              cell: cell.name,
              source: cell.source,
              specifier: entry.specifier,
              span: {from: diagnostic.pos, to: diagnostic.end}
            }
          ];
        }
      );
      const known = new Set(positioned.map(({specifier}) => specifier));
      const module = readEmittedModule(readEmitted(emitted, cell));
      const unpositioned = [...new Set(module?.importSpecifiers ?? [])]
        .filter(specifier => !known.has(specifier))
        .map(specifier => ({
          cell: cell.name,
          source: cell.source,
          specifier,
          span: undefined
        }));
      return [cell.name, [...positioned, ...unpositioned]] as const;
    })
  );
}

function readEmitted(emitted: ReadonlyMap<string, string>, cell: ProgramCell): string {
  const javascript = emitted.get(cell.emittedPath);
  if (javascript === undefined) {
    throw new Error(`The compiler emitted no JavaScript for the cell ${cell.name}.`);
  }
  return javascript;
}

/**
 * A cell that imports itself or a cell below it can never run, whatever its language.
 */
function computeOrderProblems(
  cells: readonly Cell[],
  programCells: readonly ProgramCell[],
  modules: ReadonlyMap<string, EmittedModule | undefined>,
  cellByModule?: ReadonlyMap<string, string>
): readonly SourceProblem[] {
  const indexByName = new Map(cells.map((cell, index) => [cell.name, index]));
  return programCells.flatMap(cell => {
    const index = indexByName.get(cell.name) ?? 0;
    return listCellImports(cell, modules.get(cell.name)).flatMap(
      ({specifier, span}): readonly SourceProblem[] => {
        const name = specifier.startsWith(CELL_PREFIX)
          ? specifier.slice(CELL_PREFIX.length)
          : cellByModule?.get(specifier);
        const imported = name === undefined ? undefined : indexByName.get(name);
        if (imported === undefined || imported < index) {
          return [];
        }
        const message =
          imported === index
            ? "A cell can't import itself."
            : `\`${CELL_PREFIX}${name}\` is below this cell. A cell imports only the cells above it.`;
        return [{cell: cell.name, span, severity: 'error', code: 'import-from-below', message}];
      }
    );
  });
}

/**
 * The same rule for Python, R and Lua cells, which read cells by name rather than through the program.
 * Without it such a cell waits on a cell that never runs first, and the run says only that it didn't
 * finish.
 */
async function computeWorkerOrderProblems(cells: readonly Cell[]): Promise<readonly SourceProblem[]> {
  const indexByName = new Map(cells.map((cell, index) => [cell.name, index]));
  const problems = await Promise.all(
    cells.map(async (cell, index) => {
      if (!isWorkerCell(cell)) {
        return [];
      }
      const syntax = LANGUAGE_SYNTAX[cell.language];
      const names = (await syntax.listCellImports?.(cell.source)) ?? [];
      const late = names.filter(name => (indexByName.get(name) ?? -1) >= index);
      return (
        await Promise.all(
          late.map(async (name): Promise<readonly SourceProblem[]> => {
            const message = name === cell.name ? "A cell can't import itself." : describeCellBelow(name);
            // A rename to the same name edits exactly where the cell names the one it reads.
            const mentions = (await syntax.renameCellImports?.(cell.source, name, name)) ?? [];
            const spans = mentions.length === 0 ? [undefined] : mentions.map(({from, to}) => ({from, to}));
            return spans.map(span => ({
              cell: cell.name,
              span,
              severity: 'error' as const,
              code: 'import-from-below',
              message
            }));
          })
        )
      ).flat();
    })
  );
  return problems.flat();
}

function listCellImports(
  cell: ProgramCell,
  module: EmittedModule | undefined
): readonly {readonly specifier: string; readonly span: SourceProblem['span']}[] {
  const lexed = cell.module.kind === 'source' ? listTypeScriptImports(cell.source) : undefined;
  if (lexed === undefined) {
    return (module?.importSpecifiers ?? []).map(specifier => ({specifier, span: undefined}));
  }
  return lexed
    .filter(entry => !entry.isTypeOnly)
    .map(entry => ({specifier: entry.specifier, span: {from: entry.from, to: entry.to}}));
}

/** Built-ins need runtime packages that declaration diagnostics may never name. */
function computeImplicitPackageProblems(
  programCells: readonly ProgramCell[],
  modules: ReadonlyMap<string, EmittedModule | undefined>,
  acquisition: TypeAcquisition
): readonly SourceProblem[] {
  const failures = acquisition.getFailures();
  const unreachable = acquisition.getUnreachable();
  return programCells.flatMap(cell =>
    listCellImports(cell, modules.get(cell.name)).flatMap(({specifier, span}) =>
      listPackageSpecifiers([specifier]).flatMap((required): readonly SourceProblem[] => {
        const reason = required === specifier ? undefined : failures.get(required);
        if (reason === undefined) {
          return [];
        }
        return [
          {
            cell: cell.name,
            span,
            severity: 'error',
            code: unreachable.has(required) ? 'package-unreachable' : 'package-missing',
            message: `Couldn't load ${specifier}: ${reason}`
          }
        ];
      })
    )
  );
}

/**
 * What a cell's JavaScript shows that its source can't: a name with the loop guard's prefix, which could
 * turn the guard off, and a text cell's live value that ends its expression to import a module.
 */
function computeEmittedProblems(
  programCells: readonly ProgramCell[],
  modules: ReadonlyMap<string, EmittedModule | undefined>
): readonly SourceProblem[] {
  return programCells.flatMap((cell): readonly SourceProblem[] => {
    const module = modules.get(cell.name);
    if (module === undefined) {
      return [];
    }
    const reserved: readonly SourceProblem[] = module.usesReservedName
      ? [
          describeCellProblem(
            cell.name,
            'reserved-name',
            'Names that start with `__typerion` are Typerion’s own, so a cell can’t use one.'
          )
        ]
      : [];
    const allowed = cell.module.kind === 'text' ? cell.module.imports : undefined;
    const isStatement =
      allowed !== undefined && module.importSpecifiers.some(specifier => !allowed.includes(specifier));
    const statement = isStatement
      ? [describeCellProblem(cell.name, 'live-value-statement', 'A live value is one expression.')]
      : [];
    return [...reserved, ...statement];
  });
}

/**
 * A cell whose JavaScript doesn't parse, though TypeScript reported no error in it, can't run. That's
 * Typerion's bug, since the two parsers disagree.
 */
function describeUnreadModules(
  programCells: readonly ProgramCell[],
  modules: ReadonlyMap<string, EmittedModule | undefined>,
  problems: readonly CompileProblem[]
): readonly CompileProblem[] {
  const cellsWithErrors = new Set(
    problems.flatMap(problem =>
      problem.kind === 'cell' && problem.severity === 'error' ? [problem.cell] : []
    )
  );
  return programCells
    .filter(cell => modules.get(cell.name) === undefined && !cellsWithErrors.has(cell.name))
    .map((cell): CompileProblem => ({
      kind: 'cell',
      cell: cell.name,
      range: undefined,
      severity: 'error',
      code: 'generated-code-bug',
      message:
        "Typerion couldn't read the JavaScript this cell compiles to. That's a bug in Typerion, not in the cell."
    }));
}

function describeCellProblem(cell: string, code: SourceProblem['code'], message: string): SourceProblem {
  return {cell, span: undefined, severity: 'error', code, message};
}

/** Each SQL cell's problems with the tables and values its query names. */
async function computeSqlProblems(
  cells: readonly Cell[],
  modules: ReadonlyMap<string, EmittedModule | undefined>
): Promise<readonly SourceProblem[]> {
  if (!cells.some(cell => isQueryCell(cell))) {
    return [];
  }
  const sources = (
    await Promise.all(
      cells.map(async (cell): Promise<readonly SqlSourceCell[]> => {
        if (isTextCell(cell)) {
          return [];
        }
        return [{name: cell.name, language: cell.language, exports: await listShared(cell, modules)}];
      })
    )
  ).flat();
  return cells.flatMap((cell, index) => {
    if (!isQueryCell(cell)) {
      return [];
    }
    const above = new Set(cells.slice(0, index).map(candidate => candidate.name));
    const cellsAbove = sources.filter(source => above.has(source.name));
    const namesBelow = cells.slice(index + 1).map(below => below.name);
    return computeSqlTableProblems(cell.name, cell.source, cellsAbove, namesBelow);
  });
}

/** What a cell shares by name, as its own language says: from its source for Python and R. */
async function listShared(
  cell: Cell,
  modules: ReadonlyMap<string, EmittedModule | undefined>
): Promise<readonly string[]> {
  return (
    (await LANGUAGE_SYNTAX[cell.language].readSharedExports?.(cell.source))?.names ??
    modules.get(cell.name)?.exportNames ??
    []
  );
}

function checkRepeatsFailure(
  diagnostic: TypeScriptDiagnostic,
  failures: ReadonlyMap<string, NotebookImportFailure>
): boolean {
  const specifier = /'([^']+)'/.exec(diagnostic.text)?.[1];
  return diagnostic.code === MISSING_MODULE_CODE && specifier !== undefined && failures.has(specifier);
}

function describeFailures(
  imports: readonly NotebookSourceImport[],
  failures: ReadonlyMap<string, NotebookImportFailure>
): readonly CompileProblem[] {
  return imports.flatMap(({cell, source, specifier, span, spelling}): readonly CompileProblem[] => {
    const failure = failures.get(specifier);
    if (failure === undefined) {
      return [];
    }
    const range =
      span === undefined ? undefined : computeRange(computeLineStarts(source), span.from, span.to);
    const message = spellFailure(failure.message, specifier, spelling);
    return [{kind: 'cell', cell, range, severity: 'error', code: failure.code, message}];
  });
}

function placeSourceProblems(
  cells: readonly Cell[],
  problems: readonly SourceProblem[]
): readonly CompileProblem[] {
  const sources = new Map(cells.map(cell => [cell.name, cell.source]));
  const lineStartsByCell = new Map<string, readonly number[]>();
  const readLineStarts = (cell: string): readonly number[] => {
    const known = lineStartsByCell.get(cell);
    if (known !== undefined) {
      return known;
    }
    const lineStarts = computeLineStarts(sources.get(cell) ?? '');
    lineStartsByCell.set(cell, lineStarts);
    return lineStarts;
  };
  return problems.map(({cell, span, severity, code, message, fixes}): CompileProblem => {
    const range = span === undefined ? undefined : computeRange(readLineStarts(cell), span.from, span.to);
    return withFixes({kind: 'cell', cell, range, severity, code, message}, fixes ?? []);
  });
}

/**
 * A diagnostic in a Python or R cell's module is about a type its last run gave a name, so it's that
 * cell's, once per name.
 */
function placeDiagnostics(
  diagnostics: readonly TypeScriptDiagnostic[],
  layout: NotebookProgram,
  imports: NotebookCodeImports
): readonly CompileProblem[] {
  const placedPaths = new Set([
    ...layout.cells.map(cell => cell.path),
    ...layout.sharedModules.map(module => module.path)
  ]);
  const cellProblems = layout.cells.flatMap(cell =>
    placeCellDiagnostics(
      cell,
      diagnostics.filter(diagnostic => diagnostic.fileName === cell.path),
      layout,
      imports
    )
  );
  const sharedProblems = layout.sharedModules.flatMap(module => {
    const lineStarts = computeLineStarts(module.text);
    const names = new Set(
      diagnostics
        .filter(diagnostic => diagnostic.fileName === module.path)
        .flatMap(diagnostic => module.names[computeLineIndex(lineStarts, diagnostic.pos)] ?? [])
    );
    return [...names].map((name): CompileProblem => {
      const type = module.typeByName.get(name) ?? 'unknown';
      const message = `The type of \`${name}\` from this cell's last run, \`${type}\`, isn't one TypeScript reads, so TypeScript cells can't import it.`;
      return {
        kind: 'cell',
        cell: module.cell,
        range: undefined,
        severity: 'error',
        code: 'invalid-shared-type',
        message
      };
    });
  });
  const notebookProblems = diagnostics
    .filter(diagnostic => diagnostic.fileName === undefined || !placedPaths.has(diagnostic.fileName))
    .map((diagnostic): CompileProblem => {
      const message = describeNotebookDiagnostic(diagnostic, layout.specifierByPath);
      return {kind: 'notebook', ...describeDiagnostic(diagnostic), message};
    });
  return [...cellProblems, ...sharedProblems, ...notebookProblems];
}

/**
 * A diagnostic in code Typerion made, in a data cell's module or
 * a SQL cell's beyond its imports, shows one problem that says so.
 */
function placeCellDiagnostics(
  cell: ProgramCell,
  diagnostics: readonly TypeScriptDiagnostic[],
  layout: NotebookProgram,
  imports: NotebookCodeImports
): readonly CompileProblem[] {
  const {module} = cell;
  if (module.kind === 'source' || module.kind === 'text') {
    const mapOffset = module.kind === 'text' ? module.mapOffset : (offset: number) => offset;
    const lineStarts = computeLineStarts(cell.source);
    return diagnostics.map((diagnostic): CompileProblem => {
      const from = mapOffset(Math.max(diagnostic.pos, 0));
      const range = computeRange(lineStarts, from, Math.max(from, mapOffset(diagnostic.end)));
      const described = describeDiagnostic(diagnostic);
      const owner = /Module '"cell:([^"]+)"' (?:declares|has no exported member)/.exec(diagnostic.text)?.[1];
      const hasDynamicPythonExports = layout.sharedModules.some(
        shared =>
          shared.cell === owner &&
          shared.hasDynamicExports &&
          CHECKING_LANGUAGES[shared.language].checker === 'python'
      );
      const problem: CompileProblem = {
        kind: 'cell',
        cell: cell.name,
        range,
        ...described,
        message:
          hasDynamicPythonExports && owner !== undefined
            ? describeComputedPythonShares(owner)
            : (describeTypeScriptCodeImport(diagnostic.text, layout, imports) ?? described.message)
      };
      const fixed = withCellFixes(
        withTextReference(problem, diagnostic, cell, layout),
        diagnostic,
        cell,
        layout
      );
      const ignore = computeIgnoreFix(fixed, cell, diagnostic.pos);
      return ignore === undefined ? fixed : {...fixed, fixes: [...(fixed.fixes ?? []), ignore]};
    });
  }
  const isGenerated = diagnostics.some(diagnostic => {
    const isProblem = diagnostic.category === 0 || diagnostic.category === 1;
    const isImport =
      module.kind === 'sql' &&
      diagnostic.pos >= module.importSpan.from &&
      diagnostic.end <= module.importSpan.to;
    return isProblem && !isImport;
  });
  const nonTables = module.kind === 'sql' ? placeSqlNonTables(cell, diagnostics, layout) : [];
  if (!isGenerated) {
    return nonTables;
  }
  return [
    ...nonTables,
    {
      kind: 'cell',
      cell: cell.name,
      range: undefined,
      severity: 'error',
      code: 'generated-code-bug',
      // The code at fault is made from the cell, and the author never sees it, so it isn't shown.
      message: CHECK_UNAVAILABLE
    }
  ];
}

/** A query's tables whose type says they're no list of rows, from the checker's errors on its module. */
function placeSqlNonTables(
  cell: ProgramCell,
  diagnostics: readonly TypeScriptDiagnostic[],
  layout: NotebookProgram
): readonly CompileProblem[] {
  const places = diagnostics
    .filter(diagnostic => diagnostic.category === 1)
    .map(diagnostic => diagnostic.pos);
  const typescript = layout.files.get(cell.path);
  if (places.length === 0 || typescript === undefined) {
    return [];
  }
  const lineStarts = computeLineStarts(cell.source);
  return computeSqlNonTableProblems(cell.name, cell.source, typescript, places).map(
    ({span, severity, code, message}): CompileProblem => ({
      kind: 'cell',
      cell: cell.name,
      range: span === undefined ? undefined : computeRange(lineStarts, span.from, span.to),
      severity,
      code,
      message
    })
  );
}

function checkIsUnusedReport(diagnostic: TypeScriptDiagnostic): boolean {
  return diagnostic.reportsUnnecessary === true && UNUSED_CODES.has(diagnostic.code);
}

/**
 * Whether an unused report sits in an import statement of a cell's own source. An unused declaration
 * anywhere else, in a cell or in code Typerion made, is a draft's loose end, not a problem.
 */
function checkIsUnusedCellImport(diagnostic: TypeScriptDiagnostic, layout: NotebookProgram): boolean {
  const cell = layout.cells.find(candidate => candidate.path === diagnostic.fileName);
  if (cell?.module.kind !== 'source') {
    return false;
  }
  const text = layout.files.get(cell.path) ?? '';
  return Array.from(text.matchAll(IMPORT_STATEMENT)).some(
    match => diagnostic.pos >= match.index && diagnostic.pos < match.index + match[0].length
  );
}

function describeNotebookDiagnostic(
  diagnostic: TypeScriptDiagnostic,
  specifierByPath: ReadonlyMap<string, string>
): string {
  const message = computeMessage(diagnostic);
  const specifier = diagnostic.fileName === undefined ? undefined : specifierByPath.get(diagnostic.fileName);
  if (specifier === undefined) {
    return message;
  }
  return `${specifier} has a problem: ${message}`;
}

/** A problem with its fixes, or as it is when it has none, so a problem without one carries no key. */
function withFixes(problem: CompileProblem, fixes: readonly ProblemFix[]): CompileProblem {
  return fixes.length === 0 ? problem : {...problem, fixes};
}

function withCellFixes(
  problem: CompileProblem,
  diagnostic: TypeScriptDiagnostic,
  cell: ProgramCell,
  layout: NotebookProgram
): CompileProblem {
  // A text cell's fixes target generated code, whose edits do not map back to the author's prose.
  if (cell.module.kind !== 'source') {
    return problem;
  }
  const slider = describeObservableSlider(diagnostic, cell.source);
  if (slider !== undefined) {
    return withFixes({...problem, message: slider.message}, slider.fixes);
  }
  const fixes = computeTypeScriptFixes(diagnostic, cell, layout);
  const shared = fixes.find(fix => fix.kind === 'share');
  if (shared === undefined || diagnostic.code !== PRIVATE_NAME_CODE) {
    return withFixes(problem, fixes);
  }
  const owner = layout.sharedModules.find(module => module.cell === shared.cell);
  const shareFix = owner === undefined ? undefined : CHECKING_LANGUAGES[owner.language].declarations.shareFix;
  return {
    ...problem,
    message:
      shareFix?.describeUnsharedValue(shared.cell, shared.name) ??
      describeUnsharedValue(shared.cell, shared.name, 'ts'),
    fixes
  };
}

/**
 * A text cell's live value that names a cell or value it can't read says so in the author's terms, as
 * the notebook's structure rather than a type.
 */
function withTextReference(
  problem: CompileProblem,
  diagnostic: TypeScriptDiagnostic,
  cell: ProgramCell,
  layout: NotebookProgram
): CompileProblem {
  if (cell.module.kind !== 'text') {
    return problem;
  }
  const describers = new Map<string, (value: string) => string>([
    ...layout.cells.flatMap(owner =>
      owner.module.kind === 'text' ? [] : [[owner.name, readTextDescriber(owner)] as const]
    ),
    ...layout.sharedModules.map(owner => {
      const shareFix = CHECKING_LANGUAGES[owner.language].declarations.shareFix;
      const describe = (value: string) =>
        shareFix?.describeUnsharedValue(owner.cell, value) ?? describeUnsharedName(owner.cell, value);
      return [owner.cell, describe] as const;
    })
  ]);
  const message = describeTextReference(diagnostic.text, describers);
  return message === undefined ? problem : {...problem, code: TEXT_REFERENCE_CODE, message};
}

/** A TypeScript cell shares a value by exporting it. A data or SQL cell's shares are fixed by its kind. */
function readTextDescriber(owner: ProgramCell): (value: string) => string {
  if (owner.module.kind === 'source') {
    return value => describeUnsharedValue(owner.name, value, 'ts');
  }
  return value => describeUnsharedName(owner.name, value);
}

function describeDiagnostic(
  diagnostic: TypeScriptDiagnostic
): Pick<CompileProblem, 'severity' | 'code' | 'message' | 'unknownCell'> {
  const described = {
    severity: checkIsUnusedReport(diagnostic) ? 'unused' : SEVERITY_BY_CATEGORY[diagnostic.category],
    code: `ts${diagnostic.code}` as const,
    message: computeMessage(diagnostic)
  };
  if (diagnostic.unknownCell === undefined) {
    return described;
  }
  return {...described, unknownCell: diagnostic.unknownCell};
}

function orderProblems(notebook: Notebook, problems: readonly CompileProblem[]): readonly CompileProblem[] {
  const cellIndex = new Map(notebook.cells.map((cell, index) => [cell.name, index]));
  return problems.toSorted((left, right) => {
    const byCell = computeCellOrder(left, cellIndex) - computeCellOrder(right, cellIndex);
    if (byCell !== 0) {
      return byCell;
    }
    const leftRange = readRange(left);
    const rightRange = readRange(right);
    if (leftRange === undefined || rightRange === undefined) {
      return Number(leftRange !== undefined) - Number(rightRange !== undefined);
    }
    if (leftRange.line !== rightRange.line) {
      return leftRange.line - rightRange.line;
    }
    return leftRange.column - rightRange.column;
  });
}

function computeCellOrder(problem: CompileProblem, cellIndex: ReadonlyMap<string, number>): number {
  return problem.kind === 'cell' ? (cellIndex.get(problem.cell) ?? 0) : cellIndex.size;
}

function readRange(problem: CompileProblem): CellRange | undefined {
  return problem.kind === 'cell' ? problem.range : undefined;
}

/** A diagnostic with no span has a negative offset, which maps to the start. */
function computeRange(lineStarts: readonly number[], from: number, to: number): CellRange {
  const start = computePosition(lineStarts, Math.max(from, 0));
  const end = computePosition(lineStarts, Math.max(to, from, 0));
  return {line: start.line, column: start.column, endLine: end.line, endColumn: end.column};
}

function computeLineStarts(text: string): readonly number[] {
  return [0, ...Array.from(text.matchAll(/\r\n?|\n/g), match => match.index + match[0].length)];
}

function computePosition(
  lineStarts: readonly number[],
  offset: number
): {readonly line: number; readonly column: number} {
  const lineIndex = computeLineIndex(lineStarts, offset);
  return {line: lineIndex + 1, column: offset - (lineStarts[lineIndex] ?? 0) + 1};
}

function computeLineIndex(lineStarts: readonly number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >>> 1;
    if ((lineStarts[middle] ?? 0) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
}

function computeMessage(diagnostic: TypeScriptDiagnostic, depth = 0): string {
  if (diagnostic.code === 2304 && diagnostic.text === "Cannot find name 'viewof'.") {
    return "Observable’s `viewof` syntax isn’t TypeScript. Add `import {slider} from 'typerion:input'` and read the slider’s value with `.get()`.";
  }
  const line = `${MESSAGE_CHAIN_INDENT.repeat(depth)}${describeProgramPaths(diagnostic.text)}`;
  const chain = (diagnostic.messageChain ?? []).map(link => computeMessage(link, depth + 1));
  return [line, ...chain].join('\n');
}

function computePackageLockUpdates(
  notebook: Notebook,
  python: PythonPackageCheck,
  lua: LuaPackageCheck
): BuildResult['lockUpdates'] {
  const pythonUpdates = computePythonLockUpdates(notebook, python);
  const resolution = lua.resolution;
  if (resolution === undefined) {
    return pythonUpdates;
  }
  const unchanged =
    JSON.stringify(notebook.lock.packages.luarocks ?? {}) === JSON.stringify(resolution.packages) &&
    JSON.stringify(notebook.lock.resolved.luarocks ?? {}) === JSON.stringify(resolution.resolved);
  if (unchanged) {
    return pythonUpdates;
  }
  return {
    packages: {...pythonUpdates?.packages, luarocks: resolution.packages},
    resolved: {...pythonUpdates?.resolved, luarocks: resolution.resolved}
  };
}

function computePythonLockUpdates(
  notebook: Notebook,
  packages: PythonPackageCheck
): BuildResult['lockUpdates'] {
  const direct = readPythonDirectPins(notebook, packages);
  if (packages.environment === undefined && Object.keys(direct).length > 0) {
    return undefined;
  }
  const resolved = readPythonResolvedPins(notebook, direct, packages);
  if (
    checkIsSamePinTable(notebook.lock.packages.pypi, direct) &&
    checkIsSamePinTable(notebook.lock.resolved.pypi, resolved)
  ) {
    return undefined;
  }
  return {packages: {pypi: direct}, resolved: {pypi: resolved}};
}

function readPythonDirectPins(
  notebook: Notebook,
  packages: PythonPackageCheck
): Readonly<Record<string, LockEntry>> {
  const authored = notebook.lock.packages.pypi ?? EMPTY_PYTHON_PINS;
  const additions = packages.lockAdditions.pypi;
  if (additions === undefined) {
    return authored;
  }
  const authoredNames = new Set(Object.keys(authored).map(normalizePythonPackageName));
  // A project a check found for an unpinned import joins the pins the author wrote.
  const found = Object.entries(additions).filter(([name]) => !authoredNames.has(name));
  return Object.fromEntries([
    ...Object.entries(authored).map(([name, pin]) => {
      const canonical = normalizePythonPackageName(name);
      const addition = Object.hasOwn(additions, canonical) ? additions[canonical] : undefined;
      return [name, addition ?? pin] as const;
    }),
    ...found
  ]);
}

function readPythonResolvedPins(
  notebook: Notebook,
  direct: Readonly<Record<string, LockEntry>>,
  packages: PythonPackageCheck
): Readonly<Record<string, LockEntry>> {
  if (packages.environment === undefined) {
    return EMPTY_PYTHON_PINS;
  }
  if (packages.closureSha256 === undefined) {
    throw new Error('The checked Python environment has no closure digest.');
  }
  const environment = packages.environment;
  const spellings = new Map<string, string>();
  for (const name of Object.keys(notebook.lock.resolved.pypi ?? EMPTY_PYTHON_PINS)) {
    spellings.set(normalizePythonPackageName(name), name);
  }
  for (const name of Object.keys(direct)) {
    spellings.set(normalizePythonPackageName(name), name);
  }
  const resolved: Record<string, LockEntry> = Object.create(null);
  for (const pin of environment.wheels) {
    recordPythonResolvedPin(resolved, direct, spellings, pin, packages.closureSha256);
  }
  for (const pin of environment.pyodide) {
    recordPythonResolvedPin(resolved, direct, spellings, pin, packages.closureSha256);
  }
  return resolved;
}

/** @sideEffect Writes the admitted pin using the notebook's authored package spelling. */
function recordPythonResolvedPin(
  resolved: Record<string, LockEntry>,
  direct: Readonly<Record<string, LockEntry>>,
  spellings: ReadonlyMap<string, string>,
  pin: PythonNamedPin,
  closureSha256: string
): void {
  const name = spellings.get(normalizePythonPackageName(pin.name)) ?? pin.name;
  resolved[name] = Object.hasOwn(direct, name)
    ? {version: pin.version, sha256: pin.sha256, isRoot: true, closureSha256}
    : {version: pin.version, sha256: pin.sha256};
}

function checkIsSamePinTable(
  previous: Readonly<Record<string, LockEntry>> | undefined,
  next: Readonly<Record<string, LockEntry>>
): boolean {
  if (previous === undefined) {
    return Object.keys(next).length === 0;
  }
  return (
    Object.keys(previous).length === Object.keys(next).length &&
    Object.entries(next).every(
      ([name, pin]) =>
        Object.hasOwn(previous, name) &&
        previous[name]?.version === pin.version &&
        previous[name]?.sha256 === pin.sha256 &&
        previous[name]?.isRoot === pin.isRoot &&
        previous[name]?.closureSha256 === pin.closureSha256
    )
  );
}

function computeImportGraphProblems(
  notebook: Notebook,
  imports: readonly NotebookSourceImport[],
  acquired: NotebookImportAcquisition
): readonly CompileProblem[] {
  const problems = [...placeSourceProblems(notebook.cells, computeAuthoredImportProblems(imports))];
  for (const node of acquired.nodes) {
    problems.push(
      ...describeImportedProblems(node, [
        ...computeAuthoredImportProblems(node.sourceImports),
        ...computeNativeImportOrderProblems(node)
      ])
    );
  }
  problems.push(...computeNotebookPackageConflicts(notebook, acquired.nodes));
  problems.push(...computeImportedCranLockProblems(acquired.nodes));
  return problems;
}

function computeAuthoredImportProblems(imports: readonly NotebookSourceImport[]): readonly SourceProblem[] {
  const problems: SourceProblem[] = [];
  for (const {cell, specifier, span} of imports) {
    if (checkIsPrivateNotebookImport(specifier)) {
      problems.push({
        cell,
        span,
        severity: 'error',
        code: 'notebook-import-private',
        message: 'This is an internal compiled module. Import the published notebook instead.'
      });
    } else if (
      specifier.startsWith(CELL_PREFIX) &&
      !CELL_NAME_PATTERN.test(specifier.slice(CELL_PREFIX.length))
    ) {
      problems.push({
        cell,
        span,
        severity: 'error',
        code: 'cell-import-invalid',
        message: `Import a cell by its exact name: ${specifier}`
      });
    }
  }
  return problems;
}

function computeNativeImportOrderProblems(node: AcquiredNotebook): readonly SourceProblem[] {
  const cells = new Map(node.notebook.cells.map((cell, index) => [cell.name, {cell, index}]));
  return node.sourceImports.flatMap(entry => {
    const owner = cells.get(entry.cell);
    if (owner === undefined || !isWorkerCell(owner.cell) || !entry.specifier.startsWith(CELL_PREFIX)) {
      return [];
    }
    const target = cells.get(entry.specifier.slice(CELL_PREFIX.length));
    if (target === undefined || target.index < owner.index) {
      return [];
    }
    return [
      {
        cell: entry.cell,
        span: entry.span,
        severity: 'error' as const,
        code: 'import-from-below',
        message: 'A cell imports only the cells above it.'
      }
    ];
  });
}

async function computeImportedProblems(
  imported: PreparedNotebookImports,
  modules: ReadonlyMap<string, EmittedModule | undefined>
): Promise<readonly CompileProblem[]> {
  return (
    await Promise.all(
      imported.nodes.map(async ({node, program, modules: sources}) => {
        const byCell = new Map(sources.map(source => [source.cell, modules.get(source.specifier)]));
        const cellByModule = new Map(sources.map(source => [source.specifier, source.cell]));
        const problems = [
          ...computeOrderProblems(node.notebook.cells, program.cells, byCell, cellByModule),
          ...computeEmittedProblems(program.cells, byCell),
          ...(await computeSqlProblems(node.notebook.cells, byCell))
        ];
        return describeImportedProblems(node, problems);
      })
    )
  ).flat();
}

function describeImportedProblems(
  node: AcquiredNotebook,
  problems: readonly SourceProblem[]
): readonly CompileProblem[] {
  return problems.map(({cell, severity, code, message}) => ({
    kind: 'notebook',
    severity,
    code,
    message: `${node.specifier}, cell ${cell}: ${message}`
  }));
}

/**
 * A Python or R cell's import of a notebook the resolver doesn't know. TypeScript's own check reports
 * one in a TypeScript cell, and nothing would in these, so the notebook says it, in the cell's spelling.
 * A failed import says only its failure.
 */
function describeMissingNativeImports(
  imports: readonly NotebookSourceImport[],
  acquired: NotebookImportAcquisition
): readonly CompileProblem[] {
  return imports.flatMap(({cell, source, specifier, span, spelling}): readonly CompileProblem[] => {
    if (spelling === undefined || acquired.imports.has(specifier) || acquired.failures.has(specifier)) {
      return [];
    }
    const range =
      span === undefined ? undefined : computeRange(computeLineStarts(source), span.from, span.to);
    const message = `${spelling} isn't a notebook you can import.`;
    return [{kind: 'cell', cell, range, severity: 'error', code: NATIVE_IMPORT_MISSING_CODE, message}];
  });
}

/**
 * A failure said as the cell that imports the notebook spelled it, wherever it names that notebook as a
 * whole address, so `typerion:lab/core` never re-spells inside `typerion:lab/core-v2`.
 */
function spellFailure(message: string, specifier: string, spelling: string | undefined): string {
  if (spelling === undefined) {
    return message;
  }
  return message.replaceAll(new RegExp(`(?<![\\w@:/-])${escapeRegExp(specifier)}(?![\\w/-])`, 'g'), spelling);
}

function computeMissingImportEdit(cell: Cell, line: string): {from: number; to: number; insert: string} {
  return (
    LANGUAGE_SYNTAX[cell.language].computeImportEdit?.(cell.source, line) ?? {
      from: 0,
      to: 0,
      insert: `${line}\n`
    }
  );
}

async function explainMissingName(notebook: Notebook, problem: CompileProblem): Promise<CompileProblem> {
  if (problem.kind !== 'cell' || !['ts2304', 'ts2552', 'ty-unresolved-reference'].includes(problem.code)) {
    return problem;
  }
  const name = readMissingName(problem.message);
  const line =
    name === undefined ? undefined : await findMissingNameImport(notebook.cells, problem.cell, name);
  if (line === undefined) {
    return problem;
  }
  if (line.move !== undefined) {
    return {
      ...problem,
      message: `${problem.message}\n${describeMissingNameImport(line)}`,
      fixes: findIgnoreFixes(problem.fixes)
    };
  }
  const module = /from ['"]?([^'"\s]+)/.exec(line.line)?.[1];
  const existing = problem.fixes?.find(
    fix => module !== undefined && fix.title === `Import ${name} from ${module}`
  );
  const fix: ProblemFix =
    line.share === undefined
      ? (existing ?? {
          kind: 'edit',
          title: `Import ${name}`,
          edits: [
            computeMissingImportEdit(
              notebook.cells.find(cell => cell.name === problem.cell)!,
              line.line
            )
          ]
        })
      : {
          kind: 'share',
          title: `Export ${name} from ${line.share.cell}`,
          cell: line.share.cell,
          name: line.share.name
        };
  return {
    ...problem,
    message: `${problem.message}\n${describeMissingNameImport(line)}`,
    fixes: [fix, ...findIgnoreFixes(problem.fixes)]
  };
}
