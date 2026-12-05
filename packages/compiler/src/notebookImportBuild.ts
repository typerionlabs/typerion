import {
  checkHasTypeScriptDefaultExport,
  computeNativeNotebookPath,
  listPythonCellImports,
  listTypeScriptImports
} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';

import {BUILT_IN_MODULE_TYPES} from '#/builtInModules.ts';
import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {readCompilers} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {readEmittedModule} from '#/emittedJavaScript.ts';
import type {EmittedModule} from '#/emittedJavaScript.ts';
import {prepareLuaPackageCheck, readLuaAdmissionProblems} from '#/luaChecker/luaPackages.ts';
import type {LuaPackageCheck} from '#/luaChecker/luaPackages.ts';
import {
  computeImportedCellSpecifier,
  pinImportedPackageSpecifier,
  scopeImportedModules
} from '#/notebookImportModules.ts';
import type {ScopedImportedModule} from '#/notebookImportModules.ts';
import {computeNotebookReactModule} from '#/notebookImportReact.ts';
import type {NotebookReactModule} from '#/notebookImportReact.ts';
import {computeNotebookProgram, PROGRAM_ROOT} from '#/notebookProgram.ts';
import type {NotebookProgram, ProgramDependency} from '#/notebookProgram.ts';
import {listMissingPackages, listPackageSpecifiers, readLockedVersions} from '#/npmPackages.ts';
import {findPythonPinProblem} from '#/pythonPins.ts';
import {describePackageSpecifierProblem, parsePackageSpecifier} from '#/typeAcquisition.ts';
import type {BuiltNotebook, CompileProblem, TypeScriptCheck} from '#/types/compile.ts';
import type {
  AcquiredNotebook,
  AcquiredNotebookDependency,
  NotebookImportAcquisition
} from '#/types/notebookImports.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

/*
 * Types.
 */

export type PreparedNotebookImports = {
  readonly dependencies: readonly ProgramDependency[];
  readonly packageSpecifiers: readonly string[];
  readonly problems: readonly CompileProblem[];
  readonly imports: ReadonlyMap<string, string>;
  readonly moduleTypes: string | undefined;
  readonly nodes: readonly {
    readonly node: AcquiredNotebook;
    readonly program: NotebookProgram;
    readonly modules: readonly ScopedImportedModule[];
    readonly packages: PythonPackageCheck;
    readonly luaPackages: LuaPackageCheck;
    readonly packageSpecifiers: readonly string[];
    readonly react: NotebookReactModule | undefined;
  }[];
};

/*
 * Constants.
 */

const MISSING_MODULE_CODE = 2307;
const MISSING_JSX_RUNTIME_CODE = 2875;
const ENTRY_MODULE = '_exports';

/** A lock pin PyPI couldn't serve, which an importer hears in its own words, never its owner's remedy. */
const INVALID_PIN_CODE = 'pypi-invalid-pin';

/**
 * Prepares real selected notebook modules before the root's final shared TypeScript check.
 * @sideEffect Async: loads checked Python package sources and asks native TypeScript about TSX imports.
 */
export async function prepareNotebookImports(
  tools: CompileTools,
  acquired: NotebookImportAcquisition
): Promise<PreparedNotebookImports> {
  const dependencies = new Map<string, string>();
  const nodes: PreparedNotebookImports['nodes'][number][] = [];
  const problems: CompileProblem[] = [];
  const packageSpecifiers = new Set<string>();
  let moduleTypeParts: string[] | undefined;
  const notebookSources = computePythonNotebookSources(acquired.nodes);
  for (const dependency of acquired.imports.values()) {
    includeConstants(dependencies, dependency);
  }
  for (const node of acquired.nodes) {
    for (const dependency of node.imports.values()) {
      includeConstants(dependencies, dependency);
    }
    const prepared = await prepareImportedNotebook(tools, node, notebookSources, problems);
    nodes.push(prepared);
    for (const module of prepared.modules) {
      dependencies.set(module.specifier, module.source);
    }
    if (prepared.react !== undefined) {
      dependencies.set(prepared.react.specifier, prepared.react.source);
      moduleTypeParts ??= [BUILT_IN_MODULE_TYPES];
      moduleTypeParts.push(prepared.react.types);
    }
    dependencies.set(readEntryModule(node), readImportedEntrySource(prepared));
    for (const specifier of prepared.packageSpecifiers) {
      packageSpecifiers.add(specifier);
    }
  }
  includePublicEntries(dependencies, acquired.imports);
  return {
    dependencies: [...dependencies].map(([specifier, source]) => ({specifier, source})),
    packageSpecifiers: [...packageSpecifiers],
    problems,
    imports: readNotebookImportTargets(acquired.imports),
    moduleTypes: moduleTypeParts?.join('\n'),
    nodes
  };
}

export function readDependencyModules(
  emitted: ReadonlyMap<string, string>,
  layout: NotebookProgram
): ReadonlyMap<string, EmittedModule | undefined> {
  const modules = new Map<string, EmittedModule | undefined>();
  for (const [path, specifier] of layout.specifierByPath) {
    const emittedPath = `${PROGRAM_ROOT}/out/${path.slice(PROGRAM_ROOT.length + 1).replace(/\.tsx?$/, '.js')}`;
    const javascript = emitted.get(emittedPath);
    modules.set(specifier, javascript === undefined ? undefined : readEmittedModule(javascript));
  }
  return modules;
}

export function captureNotebookImports(
  prepared: PreparedNotebookImports,
  modules: ReadonlyMap<string, EmittedModule | undefined>,
  packageUrls: ReadonlyMap<string, string>,
  valueExportsByModule: NonNullable<BuiltNotebook['dependencies']>['valueExportsByModule']
): NonNullable<BuiltNotebook['dependencies']> {
  const javascriptByModule = new Map<string, string>();
  for (const [specifier, module] of modules) {
    if (module === undefined) {
      throw new Error(`The compiler emitted no valid JavaScript for ${specifier}.`);
    }
    javascriptByModule.set(specifier, module.javascript);
  }
  const notebooks = prepared.nodes.map(({node, modules, packages, luaPackages, packageSpecifiers, react}) => {
    const moduleUrlByPackage = new Map<string, string>();
    const versions = readLockedVersions(node.notebook.lock);
    for (const specifier of packageSpecifiers) {
      const url = packageUrls.get(specifier);
      if (url === undefined) {
        continue;
      }
      moduleUrlByPackage.set(specifier, url);
      const {name, version, subpath} = parsePackageSpecifier(specifier);
      if (version === versions.get(name)) {
        moduleUrlByPackage.set(`${name}${subpath}`, url);
      }
    }
    return {
      specifier: node.specifier,
      snapshot: node.snapshot,
      notebook: node.notebook,
      entryModule: readEntryModule(node),
      moduleByCell: new Map(modules.map(module => [module.cell, module.specifier])),
      imports: readNotebookImportTargets(node.imports),
      moduleUrlByPackage,
      ...(react === undefined ? {} : {moduleByBuiltIn: new Map([['typerion:react', react.specifier]])}),
      ...(packages.environment === undefined ? {} : {pythonPackages: packages.environment}),
      luaPackages: luaPackages.resolution?.environment
    };
  });
  return {imports: prepared.imports, javascriptByModule, valueExportsByModule, notebooks};
}

/*
 * Helpers.
 */

/**
 * Each imported notebook whose exports cell is Python, by the path a Python cell imports it as, with
 * that cell's source, which types the import. One that reads its own notebook's cells stays untyped,
 * since its `cell` imports would name the importer's cells.
 */
export function computePythonNotebookSources(
  nodes: readonly AcquiredNotebook[]
): ReadonlyMap<string, string> {
  return new Map(
    nodes.flatMap(node => {
      const entry = node.notebook.cells.find(cell => cell.name === node.entryCell);
      if (
        entry === undefined ||
        CHECKING_LANGUAGES[entry.language].checker !== 'python' ||
        listPythonCellImports(entry.source).length > 0
      ) {
        return [];
      }
      return [[computeNativeNotebookPath(node.specifier), entry.source] as const];
    })
  );
}

export function computeNotebookImportTarget(dependency: AcquiredNotebookDependency): string {
  return dependency.kind === 'module' ? dependency.specifier : readEntryModule(dependency.node);
}

function readEntryModule(node: AcquiredNotebook): string {
  return computeImportedCellSpecifier(node.specifier, node.snapshot.sha256, ENTRY_MODULE);
}

function readNotebookImportTargets(
  imports: ReadonlyMap<string, AcquiredNotebookDependency>
): Map<string, string> {
  return new Map(
    [...imports].map(([specifier, dependency]) => [specifier, computeNotebookImportTarget(dependency)])
  );
}

function includeConstants(dependencies: Map<string, string>, dependency: AcquiredNotebookDependency): void {
  if (dependency.kind === 'module') {
    dependencies.set(dependency.specifier, dependency.source);
  }
}

/** @sideEffect Async: checks one actual module in a private import-discovery document. */
async function readNativeModule(
  tools: CompileTools,
  cache: Map<string, Promise<TypeScriptCheck>>,
  path: string,
  source: string
): Promise<TypeScriptCheck> {
  const known = cache.get(source);
  if (known !== undefined) {
    return known;
  }
  const name = path.slice(path.lastIndexOf('/') + 1);
  const file = `${PROGRAM_ROOT}/import-discovery/${name.endsWith('.tsx') ? name : `${name}.tsx`}`;
  const checked = readCompilers(tools).checkImportDiscovery(new Map([[file, source]]));
  cache.set(source, checked);
  return checked;
}

/** @sideEffect Async: uses native literal positions only when the format lexer cannot read TSX. */
async function readPreparedImports(
  tools: CompileTools,
  cache: Map<string, Promise<TypeScriptCheck>>,
  path: string,
  source: string
): Promise<readonly Pick<TypeScriptImport, 'specifier' | 'from' | 'to'>[]> {
  const imports = listTypeScriptImports(source);
  if (imports !== undefined) {
    return imports;
  }
  const checked = await readNativeModule(tools, cache, path, source);
  return checked.diagnostics.flatMap(diagnostic => {
    if (diagnostic.code !== MISSING_MODULE_CODE) {
      return [];
    }
    const literal = source.slice(diagnostic.pos, diagnostic.end);
    const entry = listTypeScriptImports(`import(${literal});`)?.[0];
    return entry === undefined
      ? []
      : [{specifier: entry.specifier, from: diagnostic.pos, to: diagnostic.end}];
  });
}

/** @sideEffect Async: asks native TypeScript which automatic JSX module a file actually uses. */
async function readImportedJsx(
  tools: CompileTools,
  cache: Map<string, Promise<TypeScriptCheck>>,
  program: NotebookProgram,
  versions: ReadonlyMap<string, string>,
  node: AcquiredNotebook,
  problems: CompileProblem[]
): Promise<NonNullable<Parameters<typeof scopeImportedModules>[5]>> {
  const sources = new Map<string, NonNullable<ReturnType<typeof readPinnedJsxImport>>>();
  for (const cell of program.cells) {
    const source = program.files.get(cell.path);
    if (source === undefined || !cell.path.endsWith('.tsx') || !source.includes('<')) {
      continue;
    }
    const checked = await readNativeModule(tools, cache, cell.path, source);
    const binding = readPinnedJsxImport(checked, versions, node.specifier, problems);
    if (binding !== undefined) {
      sources.set(cell.path, binding);
    }
  }
  return sources;
}

function readEmittedJsxRuntime(checked: TypeScriptCheck): string | undefined {
  for (const [path, source] of checked.emitted) {
    if (!path.endsWith('.js')) {
      continue;
    }
    // Native TypeScript prepends its automatic runtime import even when authored diagnostics are disabled.
    const runtime = listTypeScriptImports(source)?.find(
      entry => entry.specifier.endsWith('/jsx-runtime') || entry.specifier.endsWith('/jsx-dev-runtime')
    );
    if (runtime !== undefined) {
      return runtime.specifier;
    }
  }
  return undefined;
}

/** @sideEffect Appends a problem when a published package cannot retain its own version. */
function readPinnedPackage(
  specifier: string,
  versions: ReadonlyMap<string, string>,
  notebook: string,
  problems: CompileProblem[]
): string | undefined {
  const {name, version} = parsePackageSpecifier(specifier);
  const invalid = describePackageSpecifierProblem(specifier, versions);
  const hasPin = version !== undefined || versions.has(name);
  if (invalid === undefined && hasPin) {
    return pinImportedPackageSpecifier(specifier, versions);
  }
  problems.push({
    kind: 'notebook',
    severity: 'error',
    code: invalid === undefined ? 'notebook-package-unpinned' : 'package-missing',
    message: `${notebook}: ${invalid ?? `Pin npm package '${name}' in this notebook and publish it again.`}`
  });
  return undefined;
}

/** @sideEffect Async: checks one selected notebook and appends its preparation problems. */
async function prepareImportedNotebook(
  tools: CompileTools,
  node: AcquiredNotebook,
  notebookSources: ReadonlyMap<string, string>,
  problems: CompileProblem[]
): Promise<PreparedNotebookImports['nodes'][number]> {
  const packages = await readCompilers(tools).preparePythonPackages(node.notebook, 'locked');
  const luaPackages = await prepareLuaPackageCheck(tools, node.notebook, 'locked');
  const pythonTypes = await readCompilers(tools).checkPython(
    node.notebook,
    packages.sources,
    notebookSources
  );
  const luaResult = await readCompilers(tools).checkLua(node.notebook, luaPackages.resolution?.sources);
  // Static imports would load Lua's checking helpers for non-Lua dependencies.
  const luaTypes =
    luaResult === undefined
      ? undefined
      : (await import('#/luaChecker/luaChecker.ts')).luaSharedTypes(luaResult);
  const program = await computeNotebookProgram(node.notebook.cells, [], pythonTypes, luaTypes);
  const versions = readLockedVersions(node.notebook.lock);
  const react = readImportedReactModule(node, versions);
  const targets = readNotebookImportTargets(node.imports);
  if (react !== undefined) {
    targets.set('typerion:react', react.specifier);
  }
  const native = new Map<string, Promise<TypeScriptCheck>>();
  const jsxImports = await readImportedJsx(tools, native, program, versions, node, problems);
  const modules = await scopeImportedModules(
    node,
    program,
    (path, source) => readPreparedImports(tools, native, path, source),
    targets,
    versions,
    jsxImports
  );
  const written = new Set<string>();
  for (const {runtime} of jsxImports.values()) {
    written.add(runtime);
  }
  for (const module of modules) {
    const imports = await readPreparedImports(tools, native, module.specifier, module.originalSource);
    for (const specifier of listPackageSpecifiers(imports.map(entry => entry.specifier))) {
      const pinned = readPinnedPackage(specifier, versions, node.specifier, problems);
      if (pinned !== undefined) {
        written.add(pinned);
      }
    }
  }
  appendImportedProblems(node.specifier, program.problems, problems);
  appendImportedProblems(
    node.specifier,
    await readLuaAdmissionProblems(node.notebook, luaPackages),
    problems
  );
  for (const failure of luaPackages.failures) {
    problems.push({
      kind: 'notebook',
      severity: 'error',
      code: 'luarocks-package',
      message: `${node.specifier}: ${failure.reason}`
    });
  }
  problems.push(...describeImportedPythonPins(node, packages.problems));
  appendImportedProblems(
    node.specifier,
    packages.problems.filter(problem => problem.code !== INVALID_PIN_CODE),
    problems
  );
  return {node, program, modules, packages, luaPackages, packageSpecifiers: [...written], react};
}

/**
 * The malformed PyPI pin an imported notebook's package check stopped at, said for its importer, who
 * can't fix its lock: what's wrong, what it stops, and that its author must fix it. It's the first
 * malformed pin, in the order the check reads them.
 */
function describeImportedPythonPins(
  node: AcquiredNotebook,
  packageProblems: PythonPackageCheck['problems']
): readonly CompileProblem[] {
  if (!packageProblems.some(problem => problem.code === INVALID_PIN_CODE)) {
    return [];
  }
  const {packages, resolved} = node.notebook.lock;
  const problem = [...Object.entries(packages.pypi ?? {}), ...Object.entries(resolved.pypi ?? {})]
    .map(([name, pin]) => findPythonPinProblem(name, pin.version))
    .find(found => found !== undefined);
  if (problem === undefined) {
    return [];
  }
  const message = `\`${node.specifier}\`: ${problem}, so its Python cells can't run here. Its author needs to fix its lock. Import it again once they have.`;
  return [{kind: 'notebook', severity: 'error', code: INVALID_PIN_CODE, message}];
}

/** @sideEffect Appends problems with their actual published owner. */
function appendImportedProblems(
  notebook: string,
  source: NotebookProgram['problems'],
  target: CompileProblem[]
): void {
  for (const problem of source) {
    target.push({
      kind: 'notebook',
      severity: problem.severity,
      code: problem.code,
      message: `${notebook}, cell ${problem.cell}: ${problem.message}`
    });
  }
}

function readImportedEntrySource(prepared: PreparedNotebookImports['nodes'][number]): string {
  const entry = prepared.modules.find(module => module.cell === prepared.node.entryCell);
  if (entry === undefined) {
    return 'export {};\n';
  }
  const source = `export * from ${JSON.stringify(entry.specifier)};\n`;
  return checkHasTypeScriptDefaultExport(entry.originalSource)
    ? `${source}export {default} from ${JSON.stringify(entry.specifier)};\n`
    : source;
}

/** @sideEffect Binds public imports only to verified, prepared notebook entries. */
function includePublicEntries(
  dependencies: Map<string, string>,
  imports: ReadonlyMap<string, AcquiredNotebookDependency>
): void {
  for (const [specifier, dependency] of imports) {
    if (dependency.kind !== 'notebook') {
      continue;
    }
    const source = dependencies.get(readEntryModule(dependency.node));
    if (source === undefined) {
      throw new Error(`The prepared notebook has no entry module: ${specifier}`);
    }
    dependencies.set(specifier, source);
  }
}

/** @sideEffect Appends a problem when an emitted JSX runtime lacks its own saved version. */
function readPinnedJsxImport(
  checked: TypeScriptCheck,
  versions: ReadonlyMap<string, string>,
  notebook: string,
  problems: CompileProblem[]
): {readonly source: string | undefined; readonly runtime: string} | undefined {
  const runtime =
    listMissingPackages(
      checked.diagnostics.filter(diagnostic => diagnostic.code === MISSING_JSX_RUNTIME_CODE)
    )[0] ?? readEmittedJsxRuntime(checked);
  if (runtime === undefined) {
    return undefined;
  }
  const pinned = readPinnedPackage(runtime, versions, notebook, problems);
  if (pinned === undefined) {
    return undefined;
  }
  if (pinned === runtime) {
    return {source: undefined, runtime};
  }
  return {source: pinned.slice(0, pinned.lastIndexOf('/')), runtime: pinned};
}

function readImportedReactModule(
  node: AcquiredNotebook,
  versions: ReadonlyMap<string, string>
): NotebookReactModule | undefined {
  if (!node.sourceImports.some(entry => entry.specifier === 'typerion:react')) {
    return undefined;
  }
  const version = versions.get('react');
  return version === undefined
    ? undefined
    : computeNotebookReactModule(node.specifier, node.snapshot.sha256, `react@${version}`);
}
