import {describePackageFailure, describePackageRemedy} from '@typerionlabs/format/package-failure';
import type {PythonPackageEnvironment, PythonWheel} from '@typerionlabs/python';
import {PYODIDE_URL} from '@typerionlabs/python/distribution';
import {PythonPackageError} from '@typerionlabs/python/errors';
import type {Pyodide} from '@typerionlabs/python/pyodide';
import {createPythonWheelClient} from '@typerionlabs/python/wheels';
import * as v from 'valibot';

import INSTALL_PACKAGES from '#/sandbox/python/installPackages.py?raw';
import type {RunLoading} from '#/schemas/messages.ts';

type NativeHandle = {readonly destroy: () => void};
type NativeFunction<Args extends readonly unknown[], Result> = ((...args: Args) => Result) & NativeHandle;
type NativeAwaitable = PromiseLike<unknown> & NativeHandle;
type PackageHelpers = NativeHandle & {
  readonly plan: NativeFunction<[string, string, string], unknown>;
  readonly stage: NativeFunction<[], unknown>;
  readonly validate: NativeFunction<[string], unknown>;
  readonly install: NativeFunction<
    [(name: string, completed: number, total: number) => void],
    NativeAwaitable
  >;
  readonly close: NativeFunction<[], NativeAwaitable | undefined>;
};
type NativeOwner = <T extends NativeHandle>(handle: T) => T;
type InstalledPins = Map<string, v.InferOutput<typeof pinSchema>>;

const pinSchema = v.object({name: v.string(), version: v.string(), sha256: v.string()});
const errorSchema = v.object({
  error: v.object({
    code: v.picklist([
      'unsupported-wheel',
      'module-mismatch',
      'invalid-wheel',
      'invalid-metadata',
      'unlocked',
      'version-conflict'
    ]),
    message: v.string(),
    moduleName: v.optional(v.pipe(v.string(), v.minLength(1)))
  })
});
const planSchema = v.object({
  skip: v.boolean(),
  sdk: v.array(v.string()),
  named: v.array(v.string()),
  downloads: v.array(v.pipe(v.number(), v.integer(), v.minValue(0))),
  pins: v.array(pinSchema)
});
const validationSchema = v.object({ok: v.literal(true)});
const EMPTY_ENVIRONMENT: PythonPackageEnvironment = {wheels: [], pyodide: [], modules: []};
const installedByInterpreter = new WeakMap<Pyodide, InstalledPins>();
const brokenInterpreters = new WeakSet<Pyodide>();

/** An admission failure that identifies the Python module involved. */
export class PythonModuleAdmissionError extends PythonPackageError {
  readonly moduleName: string;

  constructor(code: PythonPackageError['code'], message: string, moduleName: string) {
    super(code, message);
    this.moduleName = moduleName;
  }
}

/** Whether native package state requires the parent to retire this interpreter. */
export function checkHasBrokenPythonPackages(python: Pyodide): boolean {
  return brokenInterpreters.has(python);
}

/**
 * Admits imports against this environment, not whatever an earlier cell left installed.
 * @sideEffect Loads pinned SDK packages and installs verified local wheels in the existing interpreter.
 */
export async function installPythonPackages(
  python: Pyodide,
  source: string,
  environment: PythonPackageEnvironment | undefined,
  onLoading?: (loading: RunLoading) => void
): Promise<void> {
  if (checkHasBrokenPythonPackages(python)) {
    throw new PythonPackageError(
      'version-conflict',
      'This Python interpreter has conflicting or incomplete package state.'
    );
  }
  const admitted = environment ?? EMPTY_ENVIRONMENT;
  const installed = installedByInterpreter.get(python);
  const handles = new Set<NativeHandle>();
  const own = <T extends NativeHandle>(handle: T): T => {
    handles.add(handle);
    return handle;
  };
  const helpers = own(python.runPython(INSTALL_PACKAGES) as PackageHelpers);
  let close: PackageHelpers['close'] | undefined;
  try {
    python.globals.delete('_create_typerion_package_installer');
    close = own(helpers.close);
    const plan = own(helpers.plan);
    const planned = readNativeResult(
      planSchema,
      plan(
        source,
        JSON.stringify(admitted),
        JSON.stringify(installed === undefined ? [] : [...installed.values()])
      )
    );
    if (planned.skip) {
      return;
    }
    await loadSdkPackages(python, planned, onLoading);
    if (admitted.wheels.length === 0) {
      return;
    }
    const paths = await stageWheelFiles(python, helpers, own, admitted.wheels, planned.downloads, onLoading);
    const validate = own(helpers.validate);
    readNativeResult(
      validationSchema,
      validate(JSON.stringify([...paths].map(([name, path]) => ({name, path}))))
    );
    if (paths.size === 0) {
      return;
    }
    await commitNativeInstallation(python, helpers, own, installed, planned.pins, onLoading);
  } catch (cause) {
    if (cause instanceof PythonPackageError && cause.code === 'version-conflict') {
      brokenInterpreters.add(python);
    }
    throw cause;
  } finally {
    try {
      const closing = close?.();
      if (closing !== undefined) {
        await own(closing);
      }
    } finally {
      for (const handle of handles) {
        handle.destroy();
      }
    }
  }
}

/** @sideEffect Writes only hash-checked wheels into this installer's temporary directory. */
async function stageWheelFiles(
  python: Pyodide,
  helpers: PackageHelpers,
  own: NativeOwner,
  wheels: readonly PythonWheel[],
  downloads: readonly number[],
  onLoading: ((loading: RunLoading) => void) | undefined
): Promise<ReadonlyMap<string, string>> {
  const paths = new Map<string, string>();
  if (downloads.length === 0) {
    return paths;
  }
  const stage = own(helpers.stage);
  const directory = readNativeString(stage());
  const client = createPythonWheelClient();
  for (const index of downloads) {
    const wheel = wheels[index];
    if (wheel === undefined) {
      throw new PythonPackageError(
        'invalid-metadata',
        'Python returned an invalid locked wheel installation plan.'
      );
    }
    onLoading?.({
      phase: 'wheel-download',
      name: wheel.name,
      completed: paths.size,
      total: downloads.length
    });
    const bytes = await client.downloadVerified(wheel).catch((cause: unknown) => {
      const recovery =
        cause instanceof PythonPackageError && cause.code === 'network' ? 'run-cell' : 'change-pin';
      throw new PythonPackageError(
        cause instanceof PythonPackageError ? cause.code : 'network',
        describePackageFailure({
          name: wheel.name,
          version: wheel.version,
          source: 'PyPI',
          reason: cause instanceof Error ? cause.message : String(cause),
          recovery
        }),
        {cause}
      );
    });
    const path = `${directory}/${readWheelFilename(wheel)}`;
    python.FS.writeFile(path, bytes, {canOwn: true});
    paths.set(wheel.name, path);
    if (paths.size === downloads.length) {
      onLoading?.({
        phase: 'wheel-download',
        name: wheel.name,
        completed: paths.size,
        total: downloads.length
      });
    }
  }
  return paths;
}

/** @sideEffect Keeps a partially mutated interpreter retired until installation commits all pins. */
async function commitNativeInstallation(
  python: Pyodide,
  helpers: PackageHelpers,
  own: NativeOwner,
  installed: InstalledPins | undefined,
  pins: readonly v.InferOutput<typeof pinSchema>[],
  onLoading: ((loading: RunLoading) => void) | undefined
): Promise<void> {
  const install = own(helpers.install);
  brokenInterpreters.add(python);
  const installation = own(
    install((name, completed, total) => {
      onLoading?.({phase: 'wheel-install', name, completed, total});
    })
  );
  await installation;
  const next = installed ?? new Map();
  for (const pin of pins) {
    next.set(pin.name, pin);
  }
  installedByInterpreter.set(python, next);
  brokenInterpreters.delete(python);
}

/**
 * Loads hash-checked SDK packages and retires incomplete native package state. Progress names only the
 * packages the cell imports, since their dependencies and the installer are the runtime's own concern.
 * @sideEffect Loads packages into `python`.
 */
async function loadSdkPackages(
  python: Pyodide,
  {sdk, named}: Pick<v.InferOutput<typeof planSchema>, 'sdk' | 'named'>,
  onLoading: ((loading: RunLoading) => void) | undefined
): Promise<void> {
  const names = sdk.filter(name => !Object.hasOwn(python.loadedPackages, name));
  if (names.length === 0) {
    return;
  }
  const shown = named.filter(name => names.includes(name));
  if (shown.length > 0) {
    onLoading?.({phase: 'packages', names: shown});
  }
  const errors = new Set<string>();
  const downloads = watchSdkDownloads();
  try {
    await python.loadPackage(names, {
      checkIntegrity: true,
      // Pyodide's own progress lines, such as "Loading numpy", would otherwise print as the running
      // cell's output. They are the runtime's work, not the author's, and which cell shows them depends
      // only on which ran first.
      messageCallback: () => undefined,
      errorCallback: message => errors.add(message)
    });
    if (errors.size > 0) {
      const detail = `Python could not load its pinned SDK packages:\n${[...errors].join('\n')}`;
      if (downloads.state.hasFailed) {
        throw new PythonPackageError('network', `${detail}\n${describePackageRemedy('run-cell')}`);
      }
      throw new PythonPackageError('resolution', detail);
    }
  } catch (cause) {
    brokenInterpreters.add(python);
    throw cause;
  } finally {
    downloads.stop();
  }
}

/**
 * Pyodide reports a failed download only as the browser's own words, which differ by browser, so the
 * SDK's requests are watched to tell a lost connection from a package that won't install.
 * @sideEffect Wraps `fetch` until `stop`.
 */
function watchSdkDownloads(): {readonly state: {hasFailed: boolean}; readonly stop: () => void} {
  const state = {hasFailed: false};
  const networkFetch = globalThis.fetch;
  const watchingFetch: typeof fetch = async (input, init) => {
    try {
      return await networkFetch(input, init);
    } catch (cause) {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith(PYODIDE_URL)) {
        state.hasFailed = true;
      }
      throw cause;
    }
  };
  globalThis.fetch = watchingFetch;
  return {
    state,
    stop: () => {
      if (globalThis.fetch === watchingFetch) {
        globalThis.fetch = networkFetch;
      }
    }
  };
}

function readNativeString(value: unknown): string {
  const parsed = v.safeParse(v.string(), value);
  if (!parsed.success) {
    throw new PythonPackageError('invalid-metadata', 'Python returned invalid package metadata.');
  }
  return parsed.output;
}

function readNativeResult<const Schema extends v.GenericSchema>(
  schema: Schema,
  value: unknown
): v.InferOutput<Schema> {
  const result: unknown = JSON.parse(readNativeString(value));
  const error = v.safeParse(errorSchema, result);
  if (error.success) {
    const {code, message, moduleName} = error.output.error;
    if (moduleName !== undefined) {
      throw new PythonModuleAdmissionError(code, message, moduleName);
    }
    throw new PythonPackageError(code, message);
  }
  const parsed = v.safeParse(schema, result);
  if (!parsed.success) {
    throw new PythonPackageError('invalid-metadata', 'Python returned invalid package metadata.');
  }
  return parsed.output;
}

function readWheelFilename(wheel: PythonWheel): string {
  try {
    const filename = decodeURIComponent(new URL(wheel.url).pathname.split('/').at(-1) ?? '');
    if (
      !filename.endsWith('.whl') ||
      filename.includes('/') ||
      filename.includes('\\') ||
      filename.includes('\0')
    ) {
      throw new Error('The URL does not contain a safe wheel filename.');
    }
    return filename;
  } catch (cause) {
    throw new PythonPackageError(
      'invalid-wheel',
      `Locked Python package ${wheel.name}@${wheel.version} has an invalid wheel filename.`,
      {cause}
    );
  }
}
