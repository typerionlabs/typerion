import type {LockEntry, LockTables, Notebook} from '@typerionlabs/format';
import type {
  PythonBuiltinPackage,
  PythonDistribution,
  PythonNamedPin,
  PythonPackageEnvironment,
  PythonPackageResolution,
  PythonPackagePin,
  PythonPackageResolver,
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

type Entries = ReadonlyMap<string, LockEntry>;
type SelectedPin = PythonPackagePin & Pick<LockEntry, 'isRoot'>;
type Resolution = {
  readonly resolution: PythonPackageResolution;
  readonly closureSha256: string;
};
type PreparedEnvironment = {
  readonly contents: readonly PythonWheelContents[];
  readonly pyodide: readonly PythonNamedPin[];
  readonly providers: ReadonlyMap<string, string>;
  readonly closureSha256: string;
};

class PackagePreparationError extends Error {
  readonly packageName: string;
  readonly failure: PythonPackageError;

  constructor(packageName: string, failure: PythonPackageError) {
    super(failure.message, {cause: failure});
    this.packageName = packageName;
    this.failure = failure;
  }
}

/** Only the injected callback may initialize a native resolver. Checked locks need no interpreter. */
export function createPythonPackageTools(
  fetchFile: typeof fetch,
  loadResolver?: () => Promise<PythonPackageResolver>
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
      .filter(entry => !isBuiltin(entry.module));
    if (imports.length === 0) {
      return emptyCheck();
    }
    try {
      const roots = readEntries(notebook.lock.packages.pypi);
      const resolved = readEntries(notebook.lock.resolved.pypi);
      const modules = [...new Set(imports.map(entry => entry.module))];
      if (roots.size === 0) {
        await checkModules(undefined, roots, modules);
        return emptyCheck();
      }
      if (policy === 'locked' && !checkHasSameRoots(roots, resolved)) {
        const name = [...roots.keys()][0] ?? 'Python packages';
        throw namedError(
          name,
          new PythonPackageError(
            'unlocked',
            `Python package ${name} needs a complete lock. Re-resolve and save the Python package lock before publishing.`
          )
        );
      }
      const environment = await readEnvironment(roots, resolved);
      await checkModules(environment, roots, modules);
      return finish(environment, roots);
    } catch (cause) {
      const error = cause instanceof PackagePreparationError ? cause : namedError('Python packages', cause);
      const namedImports = imports.filter(
        entry =>
          entry.module === error.packageName || normalizePythonPackageName(entry.module) === error.packageName
      );
      const affectedImports = namedImports.length === 0 ? imports : namedImports;
      return {
        ...emptyCheck(),
        packageFailures: [{ecosystem: 'pypi', name: error.packageName, reason: error.message}],
        problems: affectedImports.map(entry => ({
          cell: entry.cell,
          span: {from: entry.from, to: entry.to},
          severity: 'error',
          code: `pypi-${error.failure.code}`,
          message: error.message
        }))
      };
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

  async function checkModules(
    environment: PreparedEnvironment | undefined,
    roots: Entries,
    modules: readonly string[]
  ): Promise<void> {
    const missing = modules.filter(module => !environment?.providers.has(module));
    if (missing.length === 0) {
      return;
    }
    const unprovidedRoot = missing.find(module => roots.has(normalizePythonPackageName(module)));
    const catalog =
      unprovidedRoot === undefined ? await readCatalog(missing[0] ?? 'Python packages') : undefined;
    const module = unprovidedRoot ?? missing.find(name => !catalog?.modules.has(name));
    if (module === undefined) {
      return;
    }
    const canonical = normalizePythonPackageName(module);
    const name = roots.has(canonical) ? canonical : module;
    const code = environment === undefined ? 'unlocked' : 'module-mismatch';
    throw namedError(
      name,
      new PythonPackageError(
        code,
        `Python module ${module} has no checked provider in this notebook's explicitly pinned [pypi] distributions. Add or correct an explicit distribution pin, then regenerate the Python package lock in the browser.`
      )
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

function assemble(
  contents: readonly PythonWheelContents[],
  pyodide: readonly PythonNamedPin[],
  catalog: PythonDistribution | undefined,
  closureSha256: string
): PreparedEnvironment {
  const providers = readWheelProviders(contents);
  if (pyodide.length > 0) {
    appendSdkProviders(providers, readSdkPackages(pyodide, catalog));
  }
  return {contents, pyodide, providers, closureSha256};
}

function readWheelProviders(contents: readonly PythonWheelContents[]): Map<string, string> {
  const providers = new Map<string, string>();
  const paths = new Map<string, string>();
  for (const content of contents) {
    for (const module of content.modules) {
      recordProvider(providers, module, content.wheel.name);
    }
    checkSourceOwners(paths, content);
  }
  return providers;
}

function rejectSdkWheel(name: string, catalog: PythonDistribution): void {
  if (catalog.packages.has(normalizePythonPackageName(name))) {
    throw namedError(
      name,
      new PythonPackageError(
        'integrity',
        `Python package ${name} is provided by the pinned SDK and cannot be replaced by a PyPI wheel.`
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
          `Python package ${pin.name}@${pin.version} does not match the pinned SDK catalog.`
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
  if (!isBuiltin(module)) {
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

function finish(environment: PreparedEnvironment, roots: Entries): PythonPackageCheck {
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
  return {
    sources,
    environment: result,
    closureSha256: environment.closureSha256,
    lockAdditions: tables(additions),
    packageFailures: [],
    problems: []
  };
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

function readEntries(entries: Readonly<Record<string, LockEntry>> | undefined): Entries {
  const result = new Map<string, LockEntry>();
  for (const [name, pin] of Object.entries(entries ?? {})) {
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

function isBuiltin(module: string): boolean {
  return BUILTIN_MODULES.has(module) || STANDARD_PYTHON_MODULES.has(module);
}

function tables(entries: readonly (readonly [string, LockEntry])[]): LockTables {
  return entries.length === 0 ? {} : {pypi: Object.fromEntries(entries)};
}

function emptyCheck(): PythonPackageCheck {
  return {
    sources: new Map(),
    environment: undefined,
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
