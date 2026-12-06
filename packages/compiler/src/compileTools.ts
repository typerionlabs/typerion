import type {Cell, Notebook} from '@typerionlabs/format';
import type {LuaPackagePolicy, LuaPackageResolution, PinnedFileStore} from '@typerionlabs/lua';
import type {PythonPackageResolver, PythonProjectFinder} from '@typerionlabs/python';
import {normalizePythonPackageName} from '@typerionlabs/python/names';

import {createCdnClient} from '#/cdnClient.ts';
import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import {createImportFaces, describeImportWrites} from '#/importFaces.ts';
import type {LuaAnalyzer, LuaResult, LuaStub} from '#/luaChecker/luaChecker.ts';
import {BUILT_IN_MODULES_PATH, computeBaseFiles, PROGRAM_ROOT} from '#/notebookProgram.ts';
import type {BaseFiles} from '#/notebookProgram.ts';
import {createTypeAcquisition} from '#/typeAcquisition.ts';
import type {TypeAcquisition} from '#/typeAcquisition.ts';
import type {LanguageAnswer, LanguageQuestion} from '#/types/checker.ts';
import type {SourceProblem, TypeScriptCheck, TypeScriptChecker, TypeScriptSession} from '#/types/compile.ts';
import type {CellReferences} from '#/types/language.ts';
import type {
  PythonChecker,
  PythonCheckRecovery,
  PythonDefinitions,
  PythonPackageCheck,
  PythonSharedTypes,
  SharedSymbol,
  TypeScriptStubs
} from '#/types/python.ts';
import {computeUnreachableImports, filterUnreachableTypeDiagnostics} from '#/unreachableTypes.ts';

/*
 * Types.
 */

/** The loaded compilers, which a caller passes to `buildNotebook` and never looks inside. */
export type CompileTools = {
  readonly [COMPILERS]: {
    /**
     * Checks a notebook's files, all of them open, and closes those of the notebook before. A session
     * caches the files it reads once, so a change to `base` starts a new one.
     */
    readonly checkTypeScript: (
      base: BaseFiles,
      files: ReadonlyMap<string, string>
    ) => Promise<TypeScriptCheck>;
    /** Checks imports in an isolated session without acquiring packages or changing language requests. */
    readonly checkImportDiscovery: (files: ReadonlyMap<string, string>) => Promise<TypeScriptCheck>;
    /** Questions in the isolated build-discovery project never replace the live language program. */
    readonly askImportDiscovery: <T>(
      files: ReadonlyMap<string, string>,
      ask: (session: TypeScriptSession) => T
    ) => T;
    /** Prepares checked wheel sources without loading a package backend for non-Python notebooks. */
    readonly preparePythonPackages: (
      notebook: Notebook,
      policy?: 'resolve' | 'locked'
    ) => Promise<PythonPackageCheck>;
    readonly prepareLuaPackages: (
      notebook: Notebook,
      policy?: LuaPackagePolicy
    ) => Promise<LuaPackageResolution | undefined>;
    /**
     * Loads ty only for Python cells and keeps their source-derived shared types. `notebookSources` is
     * each imported notebook's Python exports cell, by the path a cell imports it as, and
     * `typeScriptStubs` types the TypeScript modules a cell imports. Without stubs, it checks as
     * TypeScript's types read Python's, with each TypeScript module untyped.
     */
    readonly checkPython: (
      notebook: Notebook,
      packageSources?: ReadonlyMap<string, string>,
      notebookSources?: ReadonlyMap<string, string>,
      typeScriptStubs?: TypeScriptStubs
    ) => Promise<PythonSharedTypes>;
    /** Loads publication positions without adding definition queries to ordinary type checks. */
    readonly readPythonDefinitions: (
      notebook: Notebook,
      packageSources?: ReadonlyMap<string, string>
    ) => Promise<PythonDefinitions>;
    /** A synchronous question reuses the latest checked types for the current draft and Python lock. */
    readonly readPythonTypes: (notebook: Notebook) => PythonSharedTypes | undefined;
    /** Uses checked package sources for the current lock, without acquiring packages for a question. */
    readonly askPython: (question: LanguageQuestion) => Promise<LanguageAnswer>;
    /** The Python cells that import `name` from `owner`, a cell in another language. */
    readonly askPythonImporters: (
      notebook: Notebook,
      owner: string,
      name: string
    ) => Promise<readonly CellReferences[]>;
    /** A Python rename or search, with the name it shares when another language's cell may read it. */
    readonly askPythonSymbol: (
      question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>
    ) => Promise<{readonly answer: LanguageAnswer; readonly shared: SharedSymbol | undefined}>;
    /**
     * ty's diagnostics on every Python cell, in Typerion's words where a cell's sharing is the cause.
     * Without `typeScriptStubs`, it reads with the last check's.
     */
    readonly readPythonProblems: (
      notebook: Notebook,
      packageSources?: ReadonlyMap<string, string>,
      notebookSources?: ReadonlyMap<string, string>,
      typeScriptStubs?: TypeScriptStubs
    ) => Promise<readonly SourceProblem[]>;
    readonly checkLua: (notebook: Notebook, stubs?: readonly LuaStub[]) => Promise<LuaResult | undefined>;
    readonly readLuaAnalyzer: () => Promise<LuaAnalyzer>;
    readonly readLuaStubs: (notebook: Notebook) => readonly LuaStub[];
    readonly readLuaTypes: (notebook: Notebook) => PythonSharedTypes | undefined;
    /**
     * The npm packages acquired so far, pinned to `lockedVersions`. A lock the acquisition can't serve
     * starts a new one, which reads its files from the shared cache, and so does a notebook that writes
     * a package the acquisition is too full to type, so one notebook's packages never crowd out another's.
     */
    readonly readTypeAcquisition: (
      lockedVersions: ReadonlyMap<string, string>,
      specifiers: readonly string[]
    ) => TypeAcquisition;
    /** Asks the session the last check left, so a language request fetches nothing. */
    readonly askTypeScript: <T>(
      computeFiles: (openFiles: ReadonlyMap<string, string>) => ReadonlyMap<string, string>,
      ask: (session: TypeScriptSession, files: ReadonlyMap<string, string>) => T
    ) => T;
  };
};

type PythonSnapshot = {
  readonly cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[];
  readonly lockKey: string;
  readonly packageSources: ReadonlyMap<string, string>;
  readonly notebookSources: ReadonlyMap<string, string>;
  readonly typeScriptStubs: TypeScriptStubs;
  readonly types: PythonSharedTypes;
};

type PythonPackageTools = {
  readonly prepare: (notebook: Notebook, policy?: 'resolve' | 'locked') => Promise<PythonPackageCheck>;
};

/*
 * Constants.
 */

const COMPILERS = Symbol('compilers');

const EMPTY_PYTHON_TYPES: PythonSharedTypes = new Map();
const EMPTY_PYTHON_SOURCES: ReadonlyMap<string, string> = new Map();
const EMPTY_TYPESCRIPT_STUBS: TypeScriptStubs = new Map();
const EMPTY_PYTHON_PACKAGES: PythonPackageCheck = {
  sources: EMPTY_PYTHON_SOURCES,
  environment: undefined,
  runEnvironment: undefined,
  unimportedRoots: [],
  closureSha256: undefined,
  lockAdditions: {},
  packageFailures: [],
  problems: []
};

const EMPTY_PYTHON_DEFINITIONS: PythonDefinitions = new Map();
const EMPTY_PYTHON_PROBLEMS: readonly SourceProblem[] = [];

/**
 * One TypeScript session serves every build, while import discovery lazily keeps a separate session so
 * it never replaces the program language requests read. Crashes end only their own session. Acquired
 * packages outlive builds, and every acquisition shares one cache of declaration files.
 * A package type provider adds declarations after package validation, without changing runtime wheels
 * or the notebook's lock.
 */
export function createCompileTools(
  checker: TypeScriptChecker,
  fetchFile: typeof fetch,
  loadPython: () => Promise<PythonChecker> = () => loadBrowserPythonChecker(fetchFile),
  loadPackageResolver?: () => Promise<PythonPackageResolver>,
  findPythonProject?: PythonProjectFinder,
  readPythonPackageTypes?: (
    notebook: Notebook,
    packages: PythonPackageCheck
  ) => Promise<ReadonlyMap<string, string>>,
  loadLua: () => Promise<LuaAnalyzer> = () => loadBrowserLuaChecker(fetchFile),
  pinnedFiles?: PinnedFileStore
): CompileTools {
  let session:
    | {readonly key: string; readonly session: TypeScriptSession; readonly base: BaseFiles}
    | undefined;
  const openFiles = new Map<string, string>();
  const faceFiles = new Map<string, string>();
  const computeImportFaces = createImportFaces();
  // `let` because a crash replaces the discovery session.
  let discoverySession: TypeScriptSession | undefined;
  const discoveryFiles = new Map<string, string>();
  const cdn = createCdnClient(fetchFile);
  // `let` because a lock it can't serve replaces it.
  let acquisition = createTypeAcquisition(cdn);
  const pythonState: {
    checker: Promise<PythonChecker> | undefined;
    packages: Promise<PythonPackageTools> | undefined;
    /**
     * The latest check with TypeScript's stubs and the latest without, newest first. A build checks
     * without stubs, then with them, so a rebuild of the same draft repeats neither.
     */
    snapshots: readonly PythonSnapshot[];
  } = {checker: undefined, packages: undefined, snapshots: []};
  const luaState: {
    checker?: Promise<LuaAnalyzer>;
    stubs: readonly LuaStub[];
    snapshot?: {
      readonly cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[];
      readonly types: PythonSharedTypes;
      readonly sourceCells: Notebook['cells'];
      readonly lock: string;
    };
  } = {stubs: []};
  const luaPackages: {
    resolver?: Promise<{
      prepare: (lock: Notebook['lock'], policy?: LuaPackagePolicy) => Promise<LuaPackageResolution>;
    }>;
  } = {};
  const prepareLuaPackages = async (
    notebook: Notebook,
    policy: LuaPackagePolicy = 'resolve'
  ): Promise<LuaPackageResolution | undefined> => {
    if (
      !notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].packageResolver === 'luarocks') &&
      Object.keys(notebook.lock.packages.luarocks ?? {}).length === 0 &&
      Object.keys(notebook.lock.resolved.luarocks ?? {}).length === 0
    ) {
      return undefined;
    }
    // Load the rock resolver only for notebooks that use Lua or retain LuaRocks pins.
    luaPackages.resolver ??= import('@typerionlabs/lua').then(({createLuaPackageResolver}) =>
      createLuaPackageResolver(fetchFile, pinnedFiles)
    );
    return (await luaPackages.resolver).prepare(notebook.lock, policy);
  };
  const readLuaAnalyzer = (): Promise<LuaAnalyzer> => {
    luaState.checker ??= loadLua();
    return luaState.checker;
  };
  const checkLua = async (
    notebook: Notebook,
    stubs: readonly LuaStub[] = []
  ): Promise<LuaResult | undefined> => {
    if (!notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].checker === 'lua')) {
      return undefined;
    }
    const {analyzeLua, luaSharedTypes} = await import('#/luaChecker/luaChecker.ts');
    const result = analyzeLua(await readLuaAnalyzer(), notebook, [], stubs);
    luaState.stubs = stubs;
    luaState.snapshot = {
      cells: notebook.cells
        .filter(cell => CHECKING_LANGUAGES[cell.language].checker === 'lua')
        .map(({name, language, source}) => ({name, language, source})),
      types: luaSharedTypes(result),
      sourceCells: notebook.cells,
      lock: JSON.stringify(notebook.lock)
    };
    return result;
  };
  const preparePythonPackages = async (
    notebook: Notebook,
    policy?: 'resolve' | 'locked'
  ): Promise<PythonPackageCheck> => {
    if (!notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].packageResolver === 'pypi')) {
      // With no Python cell, every pin is one no cell imports.
      const roots = Object.keys(notebook.lock.packages.pypi ?? {}).map(normalizePythonPackageName);
      return {...EMPTY_PYTHON_PACKAGES, unimportedRoots: [...new Set(roots)].toSorted()};
    }
    const loading =
      pythonState.packages ??
      import('#/pythonChecker/pythonPackages.ts').then(({createPythonPackageTools}) =>
        createPythonPackageTools(fetchFile, loadPackageResolver, findPythonProject)
      );
    pythonState.packages = loading;
    const packages = await loading.catch(error => {
      if (pythonState.packages === loading) {
        pythonState.packages = undefined;
      }
      throw error;
    });
    const prepared = await packages.prepare(notebook, policy);
    if (readPythonPackageTypes === undefined) {
      return prepared;
    }
    const packageTypes = await readPythonPackageTypes(notebook, prepared);
    return packageTypes.size === 0
      ? prepared
      : {...prepared, sources: new Map([...prepared.sources, ...packageTypes])};
  };
  /** The last check, while its lock is the notebook's. */
  const readLatestSnapshot = (notebook: Notebook): PythonSnapshot | undefined => {
    const [latest] = pythonState.snapshots;
    return latest?.lockKey === computePythonLockKey(notebook) ? latest : undefined;
  };
  /** The imported notebooks the last check read, while its lock is the notebook's. */
  const readNotebookSources = (notebook: Notebook): ReadonlyMap<string, string> =>
    readLatestSnapshot(notebook)?.notebookSources ?? EMPTY_PYTHON_SOURCES;
  /** The TypeScript stubs the last check read, while its lock is the notebook's. */
  const readTypeScriptStubs = (notebook: Notebook): TypeScriptStubs =>
    readLatestSnapshot(notebook)?.typeScriptStubs ?? EMPTY_TYPESCRIPT_STUBS;
  const readPythonTypes = (notebook: Notebook): PythonSharedTypes | undefined => {
    const lockKey = computePythonLockKey(notebook);
    return pythonState.snapshots.find(
      snapshot => snapshot.lockKey === lockKey && checkSamePythonDraft(snapshot.cells, notebook.cells)
    )?.types;
  };
  const readPythonChecker = async (): Promise<PythonChecker> => {
    const loading = pythonState.checker ?? loadPython();
    pythonState.checker = loading;
    try {
      return await loading;
    } catch (error) {
      if (pythonState.checker === loading) {
        pythonState.checker = undefined;
      }
      throw error;
    }
  };
  const checkPython = async (
    notebook: Notebook,
    packageSources?: ReadonlyMap<string, string>,
    notebookSources: ReadonlyMap<string, string> = EMPTY_PYTHON_SOURCES,
    typeScriptStubs: TypeScriptStubs = EMPTY_TYPESCRIPT_STUBS
  ): Promise<PythonSharedTypes> => {
    if (!notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].checker === 'python')) {
      pythonState.snapshots = [];
      return EMPTY_PYTHON_TYPES;
    }
    const sources = new Map(packageSources ?? (await preparePythonPackages(notebook)).sources);
    const lockKey = computePythonLockKey(notebook);
    const known = pythonState.snapshots.find(
      snapshot =>
        snapshot.lockKey === lockKey &&
        checkSamePythonDraft(snapshot.cells, notebook.cells) &&
        checkSamePythonSources(snapshot.packageSources, sources) &&
        checkSamePythonSources(snapshot.notebookSources, notebookSources) &&
        checkSameTypeScriptStubs(snapshot.typeScriptStubs, typeScriptStubs)
    );
    if (known !== undefined) {
      // The latest check is the one questions read with.
      pythonState.snapshots = placeSnapshot(
        known,
        pythonState.snapshots.filter(snapshot => snapshot !== known)
      );
      return known.types;
    }
    const cells = notebook.cells.map(cell => ({...cell}));
    const current = await readPythonChecker();
    const types = await current.check(cells, sources, notebookSources, typeScriptStubs);
    const snapshot: PythonSnapshot = {
      cells: cells.map(({name, language, source}) => ({name, language, source})),
      lockKey,
      packageSources: sources,
      notebookSources,
      typeScriptStubs,
      types
    };
    pythonState.snapshots = placeSnapshot(
      snapshot,
      pythonState.snapshots.filter(
        other => (other.typeScriptStubs.size === 0) !== (typeScriptStubs.size === 0)
      )
    );
    return types;
  };
  const readPythonDefinitions = async (
    notebook: Notebook,
    packageSources?: ReadonlyMap<string, string>
  ): Promise<PythonDefinitions> => {
    if (!notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].checker === 'python')) {
      return EMPTY_PYTHON_DEFINITIONS;
    }
    const snapshot = readLatestSnapshot(notebook);
    const sources =
      packageSources ??
      (snapshot !== undefined && checkSamePythonDraft(snapshot.cells, notebook.cells)
        ? snapshot.packageSources
        : (await preparePythonPackages(notebook)).sources);
    return (await readPythonChecker()).readDefinitions(
      notebook.cells,
      sources,
      readNotebookSources(notebook),
      readTypeScriptStubs(notebook)
    );
  };
  const askPython = async (question: LanguageQuestion): Promise<LanguageAnswer> =>
    (await readPythonChecker()).ask(
      question,
      readQuestionSources(question.notebook),
      readNotebookSources(question.notebook),
      readTypeScriptStubs(question.notebook)
    );
  const askPythonImporters = async (notebook: Notebook, owner: string, name: string) =>
    (await readPythonChecker()).askImporters(
      notebook,
      owner,
      name,
      readQuestionSources(notebook),
      readNotebookSources(notebook),
      readTypeScriptStubs(notebook)
    );
  const askPythonSymbol = async (question: Extract<LanguageQuestion, {feature: 'rename' | 'references'}>) =>
    (await readPythonChecker()).askSymbol(
      question,
      readQuestionSources(question.notebook),
      readNotebookSources(question.notebook),
      readTypeScriptStubs(question.notebook)
    );
  /** The checked package sources for the notebook's lock, or none when its lock isn't the current one. */
  const readQuestionSources = (notebook: Notebook): ReadonlyMap<string, string> =>
    readLatestSnapshot(notebook)?.packageSources ?? EMPTY_PYTHON_SOURCES;
  const readPythonProblems = async (
    notebook: Notebook,
    packageSources?: ReadonlyMap<string, string>,
    notebookSources?: ReadonlyMap<string, string>,
    typeScriptStubs?: TypeScriptStubs
  ): Promise<readonly SourceProblem[]> => {
    if (!notebook.cells.some(cell => CHECKING_LANGUAGES[cell.language].checker === 'python')) {
      return EMPTY_PYTHON_PROBLEMS;
    }
    return (await readPythonChecker()).readProblems(
      notebook.cells,
      packageSources ?? readQuestionSources(notebook),
      notebookSources ?? readNotebookSources(notebook),
      typeScriptStubs ?? readTypeScriptStubs(notebook)
    );
  };
  const readSession = (base: BaseFiles): TypeScriptSession => {
    if (session !== undefined && session.key !== base.key) {
      session.session.dispose();
      faceFiles.clear();
      session = undefined;
      openFiles.clear();
    }
    const current = session?.session ?? checker.startSession(PROGRAM_ROOT, base.files);
    session = {key: base.key, session: current, base};
    return current;
  };
  /** A request the session couldn't serve leaves it as it was. Only a crash ends it. */
  const dropCrashed = (current: TypeScriptSession): void => {
    if (!current.readHasCrashed()) {
      return;
    }
    disposeCrashed(current);
    if (session?.session === current) {
      session = undefined;
      openFiles.clear();
      faceFiles.clear();
    }
  };
  const checkTypeScript = async (
    base: BaseFiles,
    files: ReadonlyMap<string, string>
  ): Promise<TypeScriptCheck> => {
    const current = readSession(base);
    try {
      syncOpenFiles(current, openFiles, files);
      const faces = computeImportFaces(files);
      syncOpenFiles(current, faceFiles, faces);
      const checked = await current.check(computeCheckPaths(files));
      const described = describeImportWrites(checked.diagnostics, files, current);
      if (base.unreachable.size > 0) {
        // Dependency tracing follows authored exports, not the read-only check view.
        for (const path of faceFiles.keys()) {
          current.close(path);
        }
        faceFiles.clear();
      }
      const diagnostics =
        base.unreachable.size === 0
          ? described
          : filterUnreachableTypeDiagnostics(
              described,
              new Map([...Object.entries(base.files), ...files]),
              current,
              base.unreachable
            );
      return {...checked, diagnostics};
    } catch (error) {
      dropCrashed(current);
      throw error;
    }
  };
  const readDiscoverySession = (): TypeScriptSession => {
    discoverySession ??= checker.startSession(
      PROGRAM_ROOT,
      computeBaseFiles({packages: new Map(), declarationFiles: new Map(), revision: ''}, '').files
    );
    return discoverySession;
  };
  const dropDiscovery = (current: TypeScriptSession): void => {
    if (!current.readHasCrashed()) {
      return;
    }
    disposeCrashed(current);
    discoverySession = undefined;
    discoveryFiles.clear();
  };
  const checkImportDiscovery = async (files: ReadonlyMap<string, string>): Promise<TypeScriptCheck> => {
    const current = readDiscoverySession();
    try {
      syncOpenFiles(current, discoveryFiles, files);
      return await current.check(computeCheckPaths(files));
    } catch (error) {
      dropDiscovery(current);
      throw error;
    }
  };
  const askImportDiscovery = <T>(
    files: ReadonlyMap<string, string>,
    ask: (current: TypeScriptSession) => T
  ): T => {
    const current = readDiscoverySession();
    try {
      syncOpenFiles(current, discoveryFiles, files);
      return ask(current);
    } catch (error) {
      dropDiscovery(current);
      throw error;
    }
  };
  const askTypeScript = <T>(
    computeFiles: (open: ReadonlyMap<string, string>) => ReadonlyMap<string, string>,
    ask: (current: TypeScriptSession, files: ReadonlyMap<string, string>) => T
  ): T => {
    const base =
      session?.base ??
      computeBaseFiles({
        packages: acquisition.getPackages(),
        declarationFiles: acquisition.getFiles(),
        revision: acquisition.getRevision(),
        unreachable: computeUnreachableImports(openFiles, acquisition.getUnreachable())
      });
    const current = readSession(base);
    const files = computeFiles(openFiles);
    try {
      // Navigation and native stubs read authored types, not the check-only import view.
      for (const path of faceFiles.keys()) {
        current.close(path);
        faceFiles.delete(path);
      }
      syncOpenFiles(current, openFiles, files);
      return ask(current, files);
    } catch (error) {
      dropCrashed(current);
      throw error;
    }
  };
  const readTypeAcquisition = (
    lockedVersions: ReadonlyMap<string, string>,
    specifiers: readonly string[]
  ): TypeAcquisition => {
    if (!acquisition.checkFitsLock(lockedVersions) || acquisition.checkIsFullFor(specifiers)) {
      acquisition = createTypeAcquisition(cdn);
    }
    acquisition.pin(lockedVersions);
    return acquisition;
  };
  return {
    [COMPILERS]: {
      checkTypeScript,
      checkImportDiscovery,
      askImportDiscovery,
      preparePythonPackages,
      prepareLuaPackages,
      checkPython,
      readPythonDefinitions,
      readPythonTypes,
      askPython,
      askPythonImporters,
      askPythonSymbol,
      readPythonProblems,
      checkLua,
      readLuaAnalyzer,
      readLuaStubs: notebook => (checkLuaStubDraft(luaState.snapshot, notebook) ? luaState.stubs : []),
      readLuaTypes: notebook =>
        luaState.snapshot !== undefined &&
        checkSamePythonDraft(
          luaState.snapshot.cells,
          notebook.cells.filter(cell => CHECKING_LANGUAGES[cell.language].checker === 'lua')
        )
          ? luaState.snapshot.types
          : undefined,
      readTypeAcquisition,
      askTypeScript
    }
  };
}

/*
 * Helpers.
 */

export function readCompilers(tools: CompileTools): CompileTools[typeof COMPILERS] {
  return tools[COMPILERS];
}

/** An empty notebook still checks its real base declarations and project diagnostics. */
function computeCheckPaths(files: ReadonlyMap<string, string>): readonly string[] {
  return files.size === 0 ? [BUILT_IN_MODULES_PATH] : [...files.keys()];
}

/** @sideEffect Opens, changes and closes `session`'s files. */
function syncOpenFiles(
  session: TypeScriptSession,
  openFiles: Map<string, string>,
  files: ReadonlyMap<string, string>
): void {
  for (const path of [...openFiles.keys()].filter(path => !files.has(path))) {
    session.close(path);
    openFiles.delete(path);
  }
  for (const [path, text] of files) {
    const openText = openFiles.get(path);
    if (openText === undefined) {
      session.open(path, text);
    } else if (openText !== text) {
      session.change(path, text);
    }
    openFiles.set(path, text);
  }
}

/** A crashed session throws on every later call, its disposal included, which adds nothing to the crash. */
function disposeCrashed(session: TypeScriptSession): void {
  try {
    session.dispose();
  } catch {
    return;
  }
}

/** @sideEffect Loads the Python checker and its Wasm after a Python notebook asks for them. */
export async function loadBrowserPythonChecker(
  fetchFile: typeof fetch,
  recovery?: PythonCheckRecovery
): Promise<PythonChecker> {
  const {loadPythonChecker} = await import('#/pythonChecker/pythonChecker.ts');
  return loadPythonChecker(await fetchFile(new URL('./vendor/ty/ty.wasm', import.meta.url)), recovery);
}

async function loadBrowserLuaChecker(fetchFile: typeof fetch): Promise<LuaAnalyzer> {
  const {loadLuaAnalyzer} = await import('#/luaChecker/luaChecker.ts');
  return loadLuaAnalyzer(await fetchFile(new URL('./vendor/emmylua/checker_bg.wasm', import.meta.url)));
}

function checkSamePythonDraft(previous: PythonSnapshot['cells'], current: readonly Cell[]): boolean {
  return (
    previous.length === current.length &&
    current.every((cell, index) => {
      const before = previous[index];
      return (
        before !== undefined &&
        before.name === cell.name &&
        before.language === cell.language &&
        before.source === cell.source
      );
    })
  );
}

function checkSameTypeScriptStubs(previous: TypeScriptStubs, current: TypeScriptStubs): boolean {
  return (
    previous.size === current.size &&
    [...current].every(([path, {stub, code}]) => {
      const before = previous.get(path);
      return (
        before !== undefined &&
        before.stub === stub &&
        before.code.length === code.length &&
        before.code.every((name, index) => code[index] === name)
      );
    })
  );
}

/**
 * The snapshots with `snapshot` as the one questions read, unless it read no other notebook and the
 * latest for its lock did. A TypeScript cell's own check reads Python without other notebooks' types,
 * and would otherwise leave a Python cell's questions without them.
 */
function placeSnapshot(snapshot: PythonSnapshot, others: readonly PythonSnapshot[]): PythonSnapshot[] {
  const [latest, ...rest] = others;
  if (
    latest !== undefined &&
    latest.lockKey === snapshot.lockKey &&
    checkReadsNoNotebook(snapshot) &&
    !checkReadsNoNotebook(latest)
  ) {
    return [latest, snapshot, ...rest];
  }
  return [snapshot, ...others];
}

function checkReadsNoNotebook(snapshot: PythonSnapshot): boolean {
  return snapshot.notebookSources.size === 0 && snapshot.typeScriptStubs.size === 0;
}

function computePythonLockKey(notebook: Notebook): string {
  return JSON.stringify(
    [notebook.lock.packages.pypi, notebook.lock.resolved.pypi].map(table =>
      Object.entries(table ?? {})
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([name, entry]) => [
          name,
          Object.entries(entry).toSorted(([left], [right]) => left.localeCompare(right))
        ])
    )
  );
}

function checkSamePythonSources(
  previous: ReadonlyMap<string, string>,
  current: ReadonlyMap<string, string>
): boolean {
  return (
    previous.size === current.size && [...current].every(([path, source]) => previous.get(path) === source)
  );
}

function checkLuaStubDraft(
  previous: {readonly sourceCells: Notebook['cells']; readonly lock: string} | undefined,
  notebook: Notebook
): boolean {
  if (previous === undefined || previous.lock !== JSON.stringify(notebook.lock)) {
    return false;
  }
  return (
    previous.sourceCells.length === notebook.cells.length &&
    notebook.cells.every((cell, index) => {
      const before = previous.sourceCells[index];
      return (
        before?.name === cell.name &&
        before.language === cell.language &&
        (CHECKING_LANGUAGES[cell.language].checker === 'lua' || before.source === cell.source)
      );
    })
  );
}
