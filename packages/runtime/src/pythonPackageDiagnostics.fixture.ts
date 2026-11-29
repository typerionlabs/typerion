import type {Pyodide} from '@typerionlabs/python/pyodide';

/*
 * Types.
 */

type Mark = (stage: string) => void;
type Operation = (...args: unknown[]) => unknown;
type NativeManager = Record<string, Operation | undefined>;

/*
 * Constants.
 */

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
}

/** @sideEffect Records both settlement paths while preserving synchronous operations and failures. */
function observeOperation(manager: NativeManager, method: string, stage: string, mark: Mark): void {
  const operation = manager[method];
  if (typeof operation !== 'function') {
    mark(`boundary not instrumented: ${stage}`);
    return;
  }
  manager[method] = function (...args: unknown[]): unknown {
    const subject = describePackage(args[0]);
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

function describePackage(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'name' in value) {
    return String(value.name);
  }
  return Array.isArray(value) ? value.join(', ') : String(value);
}
