import type {Pyodide} from '@typerionlabs/python/pyodide';

/*
 * Types.
 */

type Mark = (stage: string) => void;
type Operation = (...args: unknown[]) => unknown;
type NativeManager = Record<string, Operation | undefined>;

type NativeModule = NativeManager & {
  readonly UTF8ToString: (pointer: number) => string;
  readonly FS: {
    readonly stat: (path: string) => {readonly size: number};
    readFile: (path: string, options: unknown) => unknown;
  };
};

/*
 * Constants.
 */

const NATIVE_LOAD_TIMEOUT_MS = 60_000;
const PYTHON_PACKAGE_OBSERVERS = `
def _observe_typerion_packages(mark):
    import importlib._bootstrap
    import sys
    from pyodide_js._api import package_loader

    unpack = package_loader.unpack_buffer
    def unpack_buffer(*args, **kwargs):
        filename = kwargs.get('filename', '<unnamed wheel>')
        mark('package unpack started: ' + filename)
        try:
            result = unpack(*args, **kwargs)
        except BaseException:
            mark('package unpack failed: ' + filename)
            raise
        mark('package unpack finished: ' + filename)
        if kwargs.get('calculate_dynlibs'):
            from pathlib import Path
            for path in result:
                mark('native library queued: ' + path + ' (' + str(Path(path).stat().st_size) + ' bytes)')
        return result
    package_loader.unpack_buffer = unpack_buffer

    find_and_load = importlib._bootstrap._find_and_load
    def import_package(name, import_):
        if '.' in name or name in sys.modules:
            return find_and_load(name, import_)
        mark('package import started: ' + name)
        try:
            result = find_and_load(name, import_)
        except BaseException:
            mark('package import failed: ' + name)
            raise
        mark('package import finished: ' + name)
        return result
    importlib._bootstrap._find_and_load = import_package

_observe_typerion_packages(__typerion_package_mark)
del _observe_typerion_packages
`;

/*
 * Helpers.
 */

/**
 * Pyodide 314.0.7 exposes these manager methods before minification. They retain the package name
 * across dependency resolution, download, dependency waits and native installation.
 * @sideEffect Installs test-only observers in this interpreter and its worker's fetch transport.
 */
export function observePythonPackageInstallation(python: Pyodide, mark: (stage: string) => void): void {
  const manager = python.runPython(
    'from pyodide_js._api import packageManager\npackageManager'
  ) as NativeManager;
  for (const [method, stage] of [
    ['recursiveDependencies', 'SDK resolve'],
    ['loadPackageInner', 'SDK load'],
    ['downloadPackage', 'SDK download'],
    ['installPackage', 'SDK install']
  ] as const) {
    observeOperation(manager, method, stage, mark);
  }
  python.globals.set('__typerion_package_mark', mark);
  try {
    python.runPython(PYTHON_PACKAGE_OBSERVERS);
  } finally {
    python.globals.delete('__typerion_package_mark');
  }
  observeWheelFetch(mark);
  observeNativeInstallation(python, mark);
}

/** @sideEffect Records both settlement paths while preserving synchronous operations and failures. */
function observeOperation(
  manager: NativeManager,
  method: string,
  stage: string,
  mark: Mark,
  describe: (value: unknown) => string = describePackage
): void {
  const operation = manager[method];
  if (typeof operation !== 'function') {
    mark(`boundary not instrumented: ${stage}`);
    return;
  }
  manager[method] = function (...args: unknown[]): unknown {
    const subject = describe(args[0]);
    mark(`${stage} started: ${subject}`);
    try {
      const result = operation.apply(this, args);
      if (result instanceof Promise) {
        return result.then(
          value => {
            mark(`${stage} finished: ${subject}`);
            return value;
          },
          (cause: unknown) => {
            mark(`${stage} failed: ${subject}`);
            throw cause;
          }
        );
      }
      mark(`${stage} finished: ${subject}`);
      return result;
    } catch (cause) {
      mark(`${stage} failed: ${subject}`);
      throw cause;
    }
  };
}

/** @sideEffect Observes response arrival separately from consuming a wheel's body. */
function observeWheelFetch(mark: Mark): void {
  const fetchFile = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!new URL(url, globalThis.location.href).pathname.endsWith('.whl')) {
      return fetchFile(input, init);
    }
    const filename = new URL(url, globalThis.location.href).pathname.split('/').at(-1)!;
    mark(`package fetch started: ${filename}`);
    try {
      const response = await fetchFile(input, init);
      mark(`package response received: ${filename}`);
      const readBody = response.arrayBuffer.bind(response);
      response.arrayBuffer = async () => {
        mark(`package body started: ${filename}`);
        try {
          const body = await readBody();
          mark(`package body finished: ${filename}`);
          return body;
        } catch (cause) {
          mark(`package body failed: ${filename}`);
          throw cause;
        }
      };
      return response;
    } catch (cause) {
      mark(`package fetch failed: ${filename}`);
      throw cause;
    }
  };
}

/**
 * SDK installation owns a private loader, so observing the public `loadDynlib` misses its calls.
 * @sideEffect Observes the shared Emscripten entry and bounds its promise in browser tests.
 */
function observeNativeInstallation(python: Pyodide, mark: Mark): void {
  const module = python.runPython('from pyodide_js import _module\n_module') as NativeModule;
  const pending = new Map<unknown, string>();
  const context = {library: '<outside dlopen>'};
  const dlopen = module._emscripten_dlopen_promise;
  const getPromise = module.getPromise;
  const libraries = observeNativeReads(module, mark);
  if (dlopen === undefined || getPromise === undefined) {
    mark('boundary not instrumented: native dlopen');
    return;
  }
  module._emscripten_dlopen_promise = function (...args: unknown[]): unknown {
    const path = module.UTF8ToString(args[0] as number);
    const subject = `${path} (${module.FS.stat(path).size} bytes)`;
    context.library = subject;
    mark(`native dlopen started: ${subject}`);
    try {
      const handle = dlopen.apply(this, args);
      pending.set(handle, subject);
      return handle;
    } catch (cause) {
      mark(`native dlopen failed: ${subject}`);
      throw cause;
    }
  };
  module.getPromise = function (...args: unknown[]): unknown {
    const result = getPromise.apply(this, args);
    const subject = pending.get(args[0]);
    if (subject === undefined || !(result instanceof Promise)) {
      return result;
    }
    pending.delete(args[0]);
    mark(`native dlopen waiting: ${subject}`);
    return awaitNativeLoad(result, subject, mark).finally(() => {
      context.library = '<outside dlopen>';
    });
  };
  observeOperation(
    WebAssembly as unknown as NativeManager,
    'instantiate',
    'native Wasm instantiate',
    mark,
    value => `${libraries.get(value as object) ?? context.library}: ${describePackage(value)}`
  );
}

/** @sideEffect Associates dependent-library instantiations with the file bytes Emscripten read. */
function observeNativeReads(module: NativeModule, mark: Mark): WeakMap<object, string> {
  const libraries = new WeakMap<object, string>();
  const readFile = module.FS.readFile.bind(module.FS);
  module.FS.readFile = (path, options) => {
    if (!path.endsWith('.so')) {
      return readFile(path, options);
    }
    mark(`native library read started: ${path}`);
    try {
      const bytes = readFile(path, options);
      if (ArrayBuffer.isView(bytes) || bytes instanceof ArrayBuffer) {
        libraries.set(bytes, path);
        mark(`native library read finished: ${path} (${bytes.byteLength} bytes)`);
      }
      return bytes;
    } catch (cause) {
      mark(`native library read failed: ${path}`);
      throw cause;
    }
  };
  return libraries;
}

/** @sideEffect Clears the deadline on either settlement path without hiding late rejections. */
function awaitNativeLoad(result: Promise<unknown>, subject: string, mark: Mark): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      mark(`native dlopen timed out: ${subject}`);
      reject(new Error(`Python native dlopen timed out after ${NATIVE_LOAD_TIMEOUT_MS} ms: ${subject}`));
    }, NATIVE_LOAD_TIMEOUT_MS);
    result.then(
      value => {
        clearTimeout(deadline);
        mark(`native dlopen finished: ${subject}`);
        resolve(value);
      },
      (cause: unknown) => {
        clearTimeout(deadline);
        mark(`native dlopen failed: ${subject}`);
        reject(cause);
      }
    );
  });
}

function describePackage(value: unknown): string {
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `${value.byteLength} bytes`;
  }
  if (typeof value === 'object' && value !== null && 'name' in value) {
    return String(value.name);
  }
  return Array.isArray(value) ? value.join(', ') : String(value);
}
