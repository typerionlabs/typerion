import {describePackageFailure} from '@typerionlabs/format';
import type {LockEntry, LockTables, Notebook} from '@typerionlabs/format';
import type {
  PythonBuiltinPackage,
  PythonDistribution,
  PythonNamedPin,
  PythonImport,
  PythonPackageEnvironment,
  PythonPackageResolution,
  PythonPackagePin,
  PythonPackageResolver,
  PythonProjectFinder,
  PythonWheelClient,
  PythonWheelContents
} from '@typerionlabs/python';
import {readPyodideDistribution} from '@typerionlabs/python/distribution';
import {PythonPackageError} from '@typerionlabs/python/errors';
import {listPythonImports} from '@typerionlabs/python/imports';
import {normalizePythonPackageName} from '@typerionlabs/python/names';
import {STANDARD_PYTHON_MODULES} from '@typerionlabs/python/stdlib';
import {createPythonWheelClient} from '@typerionlabs/python/wheels';

import {checkPythonClosureDigest, computePythonClosureDigest} from '#/pythonLock.ts';
import {checkIsPythonPackageName, findPythonPinProblem} from '#/pythonPins.ts';
import type {PythonPackageCheck} from '#/types/python.ts';

const BUILTIN_MODULES: ReadonlySet<string> = new Set([
  '__main__',
  'cell',
  'typerion',
  'js',
  'pyodide_js',
  'pyodide',
  '_pyodide'
]);
const SHA256_PATTERN = /^[a-f\d]{64}$/i;

const PYPI_NAME_REMEDY = 'Use the name PyPI lists, such as `milo-typed`.';

const PYPI_VERSION_REMEDY = 'Write it as PyPI lists it, such as `1.2.0`.';

type Entries = ReadonlyMap<string, LockEntry>;
type SelectedPin = PythonPackagePin & Pick<LockEntry, 'isRoot'>;
type Resolution = {
  readonly resolution: PythonPackageResolution;
  readonly closureSha256: string;
};
type PreparedEnvironment = {
  readonly contents: readonly PythonWheelContents[];
  readonly pyodide: readonly PythonNamedPin[];
  /** What each pinned SDK package depends on, by its normalized name. */
  readonly sdkDepends: ReadonlyMap<string, readonly string[]>;
  readonly providers: ReadonlyMap<string, string>;
  readonly closureSha256: string;
};

const NO_MODULES: ReadonlySet<string> = new Set();

class PackagePreparationError extends Error {
  readonly packageName: string;
  readonly failure: PythonPackageError;

  constructor(packageName: string, failure: PythonPackageError) {
    super(failure.message, {cause: failure});
    this.packageName = packageName;
    this.failure = failure;
  }
}

/**
 * Only the injected callback may initialize a native resolver. Checked locks need no interpreter.
 * `findProject` lets a check pin the PyPI project an unpinned import names, as the editor does. Without
 * it, nothing reaches PyPI for a project the lock doesn't name.
 */
export function createPythonPackageTools(
  fetchFile: typeof fetch,
  loadResolver?: () => Promise<PythonPackageResolver>,
  findProject?: PythonProjectFinder
) {
  const state: {
    current: {readonly key: string; readonly pending: Promise<PythonPackageCheck>} | undefined;
    environment: {readonly key: string; readonly pending: Promise<PreparedEnvironment>} | undefined;
  } = {current: undefined, environment: undefined};

  async function prepare(notebook: Notebook, policy: 'resolve' | 'locked'): Promise<PythonPackageCheck> {
    const imports = notebook.cells
      .flatMap(cell =>
        cell.language === 'py'
          ? listPythonImports(cell.source).map(entry => ({...entry, cell: cell.name}))
          : []
      )
      .filter(entry => !checkIsPythonBuiltinModule(entry.module));
    if (imports.length === 0) {
      return emptyCheck(listRootNames(notebook));
    }
    const refused: PackagePreparationError[] = [];
    try {
      const check = await prepareImports(
        notebook,
        policy,
        [...new Set(imports.map(entry => entry.module))],
        refused
      );
      return refused.length === 0 ? check : withRefusals(check, imports, refused, notebook);
    } catch (cause) {
      return withRefusals(describeFailure(imports, cause, notebook), imports, refused, notebook);
    }
  }

  /** @sideEffect Adds each import discovery refused to `refused`, and checks the rest without it. */
  async function prepareImports(
    notebook: Notebook,
    policy: 'resolve' | 'locked',
    imported: readonly string[],
    refused: PackagePreparationError[]
  ): Promise<PythonPackageCheck> {
    const roots = new Map(readEntries(notebook.lock.packages.pypi));
    const resolved = readEntries(notebook.lock.resolved.pypi);
    // A published notebook runs only its saved lock, so nothing resolves or reaches PyPI for it.
    if (policy === 'locked' && roots.size > 0 && !checkHasSameRoots(roots, resolved)) {
      const name = [...roots.keys()][0] ?? 'Python packages';
      throw namedError(
        name,
        new PythonPackageError(
          'unlocked',
          `Python package ${name} needs a complete lock. Open the notebook in the browser to resolve its Python packages again, then save it before publishing.`
        )
      );
    }
    const pinned = roots.size === 0 ? undefined : await readEnvironment(roots, resolved);
    const discovered = await discoverRoots(pinned, roots, imported, policy, refused);
    const refusedModules = new Set(refused.map(error => error.packageName));
    const modules = imported.filter(module => !refusedModules.has(module));
    if (roots.size === 0) {
      await checkModules(undefined, roots, modules, discovered);
      return readIncluded(modules);
    }
    const environment =
      discovered.size === 0 && pinned !== undefined
        ? pinned
        : await readFoundEnvironment(roots, resolved, discovered);
    await checkModules(environment, roots, modules, discovered);
    return finish(environment, roots, modules);
  }

  /** @sideEffect Reads the already verified interpreter catalog for its imported package versions. */
  async function readIncluded(modules: readonly string[]): Promise<PythonPackageCheck> {
    if (modules.length === 0) {
      return emptyCheck([]);
    }
    const catalog = await readCatalog(modules[0] ?? 'Python packages');
    const included = [...catalog.packages.values()].filter(entry =>
      entry.imports.some(module => modules.includes(module.split('.')[0] ?? module))
    );
    return {...emptyCheck([]), included};
  }

  /**
   * The environment with the found projects added. The pins before them resolved already, so a failure
   * now is a found project's, and it shows at that project's import.
   */
  async function readFoundEnvironment(
    roots: Entries,
    resolved: Entries,
    discovered: ReadonlySet<string>
  ): Promise<PreparedEnvironment> {
    try {
      return await readEnvironment(roots, resolved);
    } catch (cause) {
      const [found] = discovered;
      if (found === undefined) {
        throw cause;
      }
      const failure = cause instanceof PackagePreparationError ? cause.failure : cause;
      throw namedError(found, failure);
    }
  }

  /** Source edits keep the same verified wheels and never rerun lock creation. */
  function readEnvironment(roots: Entries, resolved: Entries): Promise<PreparedEnvironment> {
    const key = JSON.stringify([[...roots], [...resolved]]);
    if (state.environment?.key === key) {
      return state.environment.pending;
    }
    const pending = prepareEnvironment(roots, resolved).catch((cause: unknown) => {
      if (state.environment?.pending === pending) {
        state.environment = undefined;
      }
      throw cause;
    });
    state.environment = {key, pending};
    return pending;
  }

  async function prepareEnvironment(roots: Entries, resolved: Entries): Promise<PreparedEnvironment> {
    const client = createPythonWheelClient(fetchFile);
    if (checkHasSameRoots(roots, resolved)) {
      return readLocked(client, roots, resolved);
    }
    const {resolution, closureSha256} = await resolvePins(roots);
    const catalog = await readCatalog([...roots.keys()][0] ?? 'Python packages');
    for (const wheel of resolution.wheels) {
      rejectSdkWheel(wheel.name, catalog);
    }
    const contents = await Promise.all(
      resolution.wheels.map(({name, version, sha256, url, bytes}) =>
        forPackage(name, () => client.read({name, version, sha256, url}, bytes))
      )
    );
    return assemble(contents, resolution.pyodide, catalog, closureSha256);
  }

  async function resolvePins(roots: Entries): Promise<Resolution> {
    const name = [...roots.keys()][0] ?? 'Python packages';
    if (loadResolver === undefined) {
      throw namedError(
        name,
        new PythonPackageError(
          'unlocked',
          `Python package ${name} needs a complete lock. Open this notebook in the browser to resolve and save its Python package lock before checking it here.`
        )
      );
    }
    const requirements = [...roots].map(([root, pin]) => `${root}==${pin.version}`);
    const resolution = await forPackage(name, async () => (await loadResolver()).resolve(requirements, []));
    const pins = new Map<string, SelectedPin>();
    recordSelectedPins(pins, resolution.wheels, roots);
    recordSelectedPins(pins, resolution.pyodide, roots);
    for (const [root, pin] of roots) {
      checkAuthoredPin(root, pin, pins.get(root));
    }
    return {resolution, closureSha256: await computePythonClosureDigest(pins)};
  }

  async function readCatalog(name: string): Promise<PythonDistribution> {
    return forPackage(name, () => readPyodideDistribution(fetchFile));
  }

  /**
   * Pins, by version, the PyPI project each import names that nothing pinned or bundled provides.
   * Discovery only adds a root, so a pin the author made, used or not, stays as they wrote it.
   * @sideEffect Adds each found project to `roots`, and asks PyPI once per module a session.
   * @returns The modules whose projects were found.
   */
  async function discoverRoots(
    pinned: PreparedEnvironment | undefined,
    roots: Map<string, LockEntry>,
    modules: readonly string[],
    policy: 'resolve' | 'locked',
    refused: PackagePreparationError[]
  ): Promise<ReadonlySet<string>> {
    if (policy !== 'resolve' || findProject === undefined) {
      return NO_MODULES;
    }
    const unprovided = modules.filter(
      module => !pinned?.providers.has(module) && !roots.has(normalizePythonPackageName(module))
    );
    if (unprovided.length === 0) {
      return NO_MODULES;
    }
    const catalog = await readCatalog(unprovided[0] ?? 'Python packages');
    const wanted = unprovided.filter(module => !catalog.modules.has(module));
    // One import PyPI refuses never keeps the others from being found and pinned.
    const answers = await Promise.allSettled(
      wanted.map(module => forPackage(module, () => findProject(module)))
    );
    const found = new Set<string>();
    for (const [index, answer] of answers.entries()) {
      const module = wanted[index] ?? 'Python packages';
      if (answer.status === 'rejected') {
        refused.push(namedError(module, answer.reason));
        continue;
      }
      roots.set(normalizePythonPackageName(answer.value.name), {
        version: answer.value.version,
        sha256: undefined
      });
      found.add(module);
    }
    return found;
  }

  async function checkModules(
    environment: PreparedEnvironment | undefined,
    roots: Entries,
    modules: readonly string[],
    discovered: ReadonlySet<string>
  ): Promise<void> {
    const missing = modules.filter(module => !environment?.providers.has(module));
    if (missing.length === 0) {
      return;
    }
    const unprovidedRoot = missing.find(module => roots.has(normalizePythonPackageName(module)));
    const catalog =
      unprovidedRoot === undefined ? await readCatalog(missing[0] ?? 'Python packages') : undefined;
    const module = unprovidedRoot ?? missing.find(name => !catalog?.modules.has(name));
    if (module !== undefined) {
      throw refuseUnprovided(module, environment, roots, discovered);
    }
  }

  /** Why nothing provides `module`: a found project without it, or no pin with it. */
  function refuseUnprovided(
    module: string,
    environment: PreparedEnvironment | undefined,
    roots: Entries,
    discovered: ReadonlySet<string>
  ): PackagePreparationError {
    if (discovered.has(module)) {
      return namedError(
        module,
        new PythonPackageError('module-mismatch', describeFoundWithoutModule(module))
      );
    }
    const canonical = normalizePythonPackageName(module);
    const code = environment === undefined ? 'unlocked' : 'module-mismatch';
    const surface = findProject === undefined ? 'no-lookup' : 'lookup';
    return namedError(
      roots.has(canonical) ? canonical : module,
      new PythonPackageError(code, describeUnprovided(module, surface))
    );
  }

  async function readLocked(
    client: PythonWheelClient,
    roots: Entries,
    resolved: Entries
  ): Promise<PreparedEnvironment> {
    const closureSha256 = await forPackage([...roots.keys()][0] ?? 'Python packages', () =>
      checkPythonClosureDigest(resolved)
    );
    const catalog = await readCatalog([...roots.keys()][0] ?? 'Python packages');
    const admitted = await Promise.all(
      [...resolved].map(async ([name, pin]) => {
        const builtin = catalog.packages.get(name);
        if (builtin !== undefined && samePin(pin, builtin)) {
          return builtin;
        }
        rejectSdkWheel(name, catalog);
        return forPackage(name, async () => {
          if (!hasHash(pin)) {
            throw new PythonPackageError('unlocked', `${name} has no locked SHA-256 digest.`);
          }
          const artifact = await client.locate(name, pin);
          return client.read(artifact);
        });
      })
    );
    const contents = admitted.filter((entry): entry is PythonWheelContents => 'wheel' in entry);
    const pyodide = admitted.filter((entry): entry is PythonBuiltinPackage => !('wheel' in entry));
    return assemble(contents, pyodide, catalog, closureSha256);
  }

  return {
    prepare: (notebook: Notebook, policy: 'resolve' | 'locked' = 'resolve'): Promise<PythonPackageCheck> => {
      const key = JSON.stringify([
        policy,
        notebook.lock.packages.pypi,
        notebook.lock.resolved.pypi,
        notebook.cells.filter(cell => cell.language === 'py').map(cell => [cell.name, cell.source])
      ]);
      if (state.current?.key === key) {
        return state.current.pending;
      }
      const pending = prepare(notebook, policy).then(result => {
        if (result.packageFailures.length > 0 && state.current?.pending === pending) {
          state.current = undefined;
        }
        return result;
      });
      state.current = {key, pending};
      return pending;
    }
  };
}

/*
 * Helpers.
 */

/** Python's own modules and the interpreter bridge never resolve through PyPI. */
export function checkIsPythonBuiltinModule(module: string): boolean {
  return BUILTIN_MODULES.has(module) || STANDARD_PYTHON_MODULES.has(module);
}

/** A failure placed at each import of the package it names, or at every import when it names none. */
function describeFailure(
  imports: readonly (PythonImport & {readonly cell: string})[],
  cause: unknown,
  notebook: Notebook
): PythonPackageCheck {
  const error = cause instanceof PackagePreparationError ? cause : namedError('Python packages', cause);
  const namedImports = imports.filter(
    entry =>
      entry.module === error.packageName || normalizePythonPackageName(entry.module) === error.packageName
  );
  const affectedImports = namedImports.length === 0 ? imports : namedImports;
  const pin = Object.entries({...notebook.lock.resolved.pypi, ...notebook.lock.packages.pypi}).find(
    ([name]) => normalizePythonPackageName(name) === error.packageName
  )?.[1];
  const message = describePackageFailure({
    name: error.packageName,
    version: pin?.version,
    source: 'PyPI',
    reason: error.message,
    recovery: error.failure.code === 'network' ? 'run-cell' : 'change-pin'
  });
  return {
    ...emptyCheck(undefined),
    packageFailures: [
      {ecosystem: 'pypi', name: error.packageName, reason: message, code: `pypi-${error.failure.code}`}
    ],
    problems: affectedImports.map(entry => ({
      cell: entry.cell,
      span: {from: entry.from, to: entry.to},
      severity: 'error',
      code: `pypi-${error.failure.code}` as const,
      message
    }))
  };
}

/**
 * Why no pin provides a module. Where a check can look projects up, as the editor's does, only a hand
 * pin can be at fault. Elsewhere, as in the CLIs, the editor is where a lookup happens.
 */
function describeUnprovided(module: string, surface: 'lookup' | 'no-lookup'): string {
  const unprovided = `No package pinned in this notebook provides Python module \`${module}\`.`;
  const pin = "pin the project that provides it in the notebook's lock.";
  if (surface === 'lookup') {
    return `${unprovided} Pin the project that provides it in the notebook's lock.`;
  }
  return `${unprovided} Open the notebook in the editor, which finds it on PyPI and pins it, or ${pin}`;
}

function describeFoundWithoutModule(module: string): string {
  return `The PyPI project \`${module}\` has no module \`${module}\`. Pin the project that provides it in the notebook's lock.`;
}

/** The check with each refused import's failure added at that import. */
function withRefusals(
  check: PythonPackageCheck,
  imports: readonly (PythonImport & {readonly cell: string})[],
  refused: readonly PackagePreparationError[],
  notebook: Notebook
): PythonPackageCheck {
  const failures = refused.map(error => describeFailure(imports, error, notebook));
  return {
    ...check,
    packageFailures: [...check.packageFailures, ...failures.flatMap(failure => failure.packageFailures)],
    problems: [...check.problems, ...failures.flatMap(failure => failure.problems)]
  };
}

function assemble(
  contents: readonly PythonWheelContents[],
  pyodide: readonly PythonNamedPin[],
  catalog: PythonDistribution | undefined,
  closureSha256: string
): PreparedEnvironment {
  const providers = readWheelProviders(contents);
  const sdkDepends = new Map<string, readonly string[]>();
  if (pyodide.length > 0) {
    const selected = readSdkPackages(pyodide, catalog);
    appendSdkProviders(providers, selected);
    for (const [name, builtin] of selected) {
      sdkDepends.set(name, builtin.depends.map(normalizePythonPackageName));
    }
  }
  return {contents, pyodide, sdkDepends, providers, closureSha256};
}

function readWheelProviders(contents: readonly PythonWheelContents[]): Map<string, string> {
  const providers = new Map<string, string>();
  const paths = new Map<string, string>();
  for (const content of contents) {
    for (const module of content.modules) {
      checkSoleProvider(providers, contents, module, content);
      recordProvider(providers, module, content.wheel.name);
    }
    checkSourceOwners(paths, content);
  }
  return providers;
}

/**
 * Two wheels may share a namespace package's folder, but a regular module, `m.py` or `m/__init__.py`,
 * shadows every other provider of `m`. Such a pair is refused, so no pin, found or written, can take
 * another package's module.
 */
function checkSoleProvider(
  providers: ReadonlyMap<string, string>,
  contents: readonly PythonWheelContents[],
  module: string,
  content: PythonWheelContents
): void {
  const other = providers.get(module);
  if (other === undefined || other === content.wheel.name) {
    return;
  }
  const checkIsRegular = (candidate: PythonWheelContents | undefined): boolean =>
    candidate !== undefined &&
    (candidate.sources.has(`${module}.py`) || candidate.sources.has(`${module}/__init__.py`));
  if (checkIsRegular(content) || checkIsRegular(contents.find(entry => entry.wheel.name === other))) {
    throw namedError(
      module,
      new PythonPackageError(
        'module-mismatch',
        `Python packages ${other} and ${content.wheel.name} both provide module ${module}.`
      )
    );
  }
}

function rejectSdkWheel(name: string, catalog: PythonDistribution): void {
  if (catalog.packages.has(normalizePythonPackageName(name))) {
    throw namedError(
      name,
      new PythonPackageError(
        'integrity',
        `Python package ${name} comes with Typerion’s Python and can’t be replaced by a PyPI wheel.`
      )
    );
  }
}

function readSdkPackages(
  pyodide: readonly PythonNamedPin[],
  catalog: PythonDistribution | undefined
): ReadonlyMap<string, PythonBuiltinPackage> {
  const selected = new Map<string, PythonBuiltinPackage>();
  for (const pin of pyodide) {
    const builtin = catalog?.packages.get(normalizePythonPackageName(pin.name));
    if (builtin === undefined || !samePin(pin, builtin)) {
      throw namedError(
        pin.name,
        new PythonPackageError(
          'integrity',
          `Python package ${pin.name}@${pin.version} doesn’t match the version bundled with Typerion’s Python.`
        )
      );
    }
    selected.set(normalizePythonPackageName(pin.name), builtin);
  }
  return selected;
}

/** @sideEffect Adds SDK import roots and refuses dependencies missing from the selected closure. */
function appendSdkProviders(
  providers: Map<string, string>,
  selected: ReadonlyMap<string, PythonBuiltinPackage>
): void {
  for (const builtin of selected.values()) {
    for (const imported of builtin.imports) {
      const module = imported.split('.')[0];
      if (module !== undefined) {
        recordProvider(providers, module, builtin.name);
      }
    }
    for (const dependency of builtin.depends) {
      if (!selected.has(normalizePythonPackageName(dependency))) {
        throw namedError(
          builtin.name,
          new PythonPackageError(
            'unlocked',
            `The locked SDK package ${builtin.name} is missing dependency ${dependency}.`
          )
        );
      }
    }
  }
}

/** @sideEffect Records import roots without shadowing runtime-provided modules. */
function recordProvider(providers: Map<string, string>, module: string, packageName: string): void {
  if (!checkIsPythonBuiltinModule(module)) {
    providers.set(module, packageName);
  }
}

/** @sideEffect Reserves installed source paths across the whole wheel closure. */
function checkSourceOwners(paths: Map<string, string>, content: PythonWheelContents): void {
  for (const path of content.sources.keys()) {
    const owner = paths.get(path);
    if (owner !== undefined) {
      throw namedError(
        content.wheel.name,
        new PythonPackageError(
          'invalid-wheel',
          `Python packages ${owner} and ${content.wheel.name} both install ${path}.`
        )
      );
    }
    paths.set(path, content.wheel.name);
  }
}

function finish(
  environment: PreparedEnvironment,
  roots: Entries,
  modules: readonly string[]
): PythonPackageCheck {
  const sources = new Map<string, string>();
  const additions: [string, LockEntry][] = [];
  for (const content of environment.contents) {
    for (const [path, source] of content.sources) {
      sources.set(path, source);
    }
    recordRootAddition(additions, roots, content.wheel);
  }
  for (const pin of environment.pyodide) {
    recordRootAddition(additions, roots, pin);
  }
  const result: PythonPackageEnvironment = {
    wheels: environment.contents.map(content => content.wheel),
    pyodide: environment.pyodide.map(({name, version, sha256}) => ({name, version, sha256})),
    modules: [...environment.providers].map(([module, packageName]) => ({module, packageName}))
  };
  const imported = computeImportedClosure(environment, modules);
  const selected = new Set(
    [...result.wheels, ...result.pyodide].map(pin => normalizePythonPackageName(pin.name))
  );
  const packageUsers: Record<string, readonly string[]> = {};
  const requirements = [
    ...environment.contents.map(content => [content.wheel.name, [...content.requires]] as const),
    ...environment.sdkDepends
  ];
  for (const [parent, needs] of requirements) {
    for (const needed of needs) {
      const normalized = normalizePythonPackageName(needed);
      if (selected.has(normalized)) {
        packageUsers[normalized] = [
          ...new Set([...(packageUsers[normalized] ?? []), normalizePythonPackageName(parent)])
        ].toSorted();
      }
    }
  }
  return {
    sources,
    environment: result,
    packageUsers,
    runEnvironment: {
      wheels: result.wheels.filter(wheel => imported.has(normalizePythonPackageName(wheel.name))),
      pyodide: result.pyodide.filter(pin => imported.has(normalizePythonPackageName(pin.name))),
      modules: result.modules.filter(entry => imported.has(normalizePythonPackageName(entry.packageName)))
    },
    unimportedRoots: listUnimportedRoots(environment, roots, modules),
    closureSha256: environment.closureSha256,
    lockAdditions: tables(additions),
    packageFailures: [],
    problems: []
  };
}

/** Each root no cell's import is provided by, even one an imported package requires. */
function listUnimportedRoots(
  environment: PreparedEnvironment,
  roots: Entries,
  modules: readonly string[]
): readonly string[] {
  const providers = new Set(listImportedProviders(environment, modules));
  return [...roots.keys()].filter(name => !providers.has(name)).toSorted();
}

/**
 * Every package that provides a module a cell imports, by normalized name. Wheels may share a
 * namespace package's folder, so one module can have several.
 */
function listImportedProviders(
  environment: PreparedEnvironment,
  modules: readonly string[]
): readonly string[] {
  const imported = new Set(modules);
  const wheels = environment.contents.flatMap(content =>
    [...content.modules].some(module => imported.has(module))
      ? [normalizePythonPackageName(content.wheel.name)]
      : []
  );
  const others = modules.flatMap(module => {
    const provider = environment.providers.get(module);
    return provider === undefined ? [] : [normalizePythonPackageName(provider)];
  });
  return [...new Set([...wheels, ...others])];
}

/**
 * The packages a run needs: each that provides a module a cell imports, and everything those require,
 * within the pinned closure. A pin no cell imports, nor any imported package needs, is left out.
 */
function computeImportedClosure(
  environment: PreparedEnvironment,
  modules: readonly string[]
): ReadonlySet<string> {
  const requires = new Map<string, readonly string[]>([
    ...environment.contents.map(
      content => [normalizePythonPackageName(content.wheel.name), [...content.requires]] as const
    ),
    ...environment.sdkDepends
  ]);
  const pending = [...listImportedProviders(environment, modules)];
  const imported = new Set<string>();
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    const needs = requires.get(name);
    if (imported.has(name) || needs === undefined) {
      continue;
    }
    imported.add(name);
    pending.push(...needs);
  }
  return imported;
}

/** @sideEffect Records missing direct pins from the admitted environment. */
function recordRootAddition(additions: [string, LockEntry][], roots: Entries, pin: PythonNamedPin): void {
  const name = normalizePythonPackageName(pin.name);
  if (roots.has(name) && !samePin(pin, roots.get(name))) {
    additions.push([name, {version: pin.version, sha256: pin.sha256}]);
  }
}

function checkHasSameRoots(roots: Entries, resolved: Entries): boolean {
  let rootCount = 0;
  for (const [name, pin] of resolved) {
    if (pin.isRoot !== true) {
      continue;
    }
    rootCount++;
    if (!samePin(pin, roots.get(name))) {
      return false;
    }
  }
  return rootCount === roots.size;
}

/** @sideEffect Rejects duplicate resolver selections before recording their canonical identities. */
function recordSelectedPins(
  selected: Map<string, SelectedPin>,
  pins: readonly PythonNamedPin[],
  roots: Entries
): void {
  for (const pin of pins) {
    const name = normalizePythonPackageName(pin.name);
    if (selected.has(name)) {
      throw namedError(
        name,
        new PythonPackageError('version-conflict', `The resolver selected ${name} more than once.`)
      );
    }
    const entry: SelectedPin = roots.has(name)
      ? {version: pin.version, sha256: pin.sha256, isRoot: true}
      : pin;
    selected.set(name, entry);
  }
}

function checkAuthoredPin(name: string, authored: LockEntry, selected: PythonPackagePin | undefined): void {
  if (selected === undefined || selected.version !== authored.version) {
    throw namedError(
      name,
      new PythonPackageError(
        'version-conflict',
        `The resolver did not preserve the authored Python pin ${name}==${authored.version}.`
      )
    );
  }
  if (authored.sha256 !== undefined && authored.sha256.toLowerCase() !== selected.sha256.toLowerCase()) {
    throw namedError(
      name,
      new PythonPackageError(
        'integrity',
        `The resolver did not preserve the authored SHA-256 digest for ${name}==${authored.version}.`
      )
    );
  }
}

/**
 * Every `[pypi]` root, by normalized name, which no cell imports when none imports anything. Nothing is
 * fetched then, so a malformed pin here is left alone: it would stop nothing.
 */
function listRootNames(notebook: Notebook): readonly string[] {
  const names = Object.keys(notebook.lock.packages.pypi ?? {}).map(normalizePythonPackageName);
  return [...new Set(names)].toSorted();
}

/** The lock's pins, each checked before any request, so a malformed one is never blamed on PyPI. */
function readEntries(entries: Readonly<Record<string, LockEntry>> | undefined): Entries {
  const result = new Map<string, LockEntry>();
  for (const [name, pin] of Object.entries(entries ?? {})) {
    refuseMalformedPin(name, pin.version);
    const canonical = normalizePythonPackageName(name);
    const previous = result.get(canonical);
    if (
      previous !== undefined &&
      (previous.version !== pin.version ||
        previous.sha256 !== pin.sha256 ||
        previous.isRoot !== pin.isRoot ||
        previous.closureSha256 !== pin.closureSha256)
    ) {
      throw namedError(
        canonical,
        new PythonPackageError(
          'version-conflict',
          `Conflicting lock entries for Python package ${canonical}.`
        )
      );
    }
    result.set(canonical, pin);
  }
  return result;
}

function refuseMalformedPin(name: string, version: string): void {
  const problem = findPythonPinProblem(name, version);
  if (problem === undefined) {
    return;
  }
  const remedy = checkIsPythonPackageName(name) ? PYPI_VERSION_REMEDY : PYPI_NAME_REMEDY;
  throw namedError(name, new PythonPackageError('invalid-pin', `${problem}. ${remedy}`));
}

function hasHash(pin: LockEntry): pin is PythonPackagePin {
  return pin.sha256 !== undefined && SHA256_PATTERN.test(pin.sha256);
}

function samePin(left: LockEntry, right: LockEntry | undefined): boolean {
  return (
    right !== undefined &&
    hasHash(left) &&
    hasHash(right) &&
    left.version === right.version &&
    left.sha256.toLowerCase() === right.sha256.toLowerCase()
  );
}

function tables(entries: readonly (readonly [string, LockEntry])[]): LockTables {
  return entries.length === 0 ? {} : {pypi: Object.fromEntries(entries)};
}

/** No environment, with the roots no cell imports, or `undefined` when a failed check can't tell. */
function emptyCheck(unimportedRoots: readonly string[] | undefined): PythonPackageCheck {
  return {
    sources: new Map(),
    environment: undefined,
    runEnvironment: undefined,
    unimportedRoots,
    closureSha256: undefined,
    lockAdditions: {},
    packageFailures: [],
    problems: []
  };
}

function namedError(name: string, cause: unknown): PackagePreparationError {
  if (cause instanceof PackagePreparationError) {
    return cause;
  }
  const failure =
    cause instanceof PythonPackageError
      ? cause
      : new PythonPackageError('resolution', cause instanceof Error ? cause.message : String(cause), {cause});
  return new PackagePreparationError(name, failure);
}

async function forPackage<T>(name: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (cause) {
    throw namedError(name, cause);
  }
}
