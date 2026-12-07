import type {PythonNamedPin, PythonPackageEnvironment, PythonWheel} from '@typerionlabs/python';
import {loadPyodide} from '@typerionlabs/python/pyodide';
import type {Pyodide} from '@typerionlabs/python/pyodide';
import * as v from 'valibot';
import {afterEach, expect, test, vi} from 'vite-plus/test';

import {disposers, readExport, startRuntime} from '#/runtimeHost.fixture.ts';
import {checkHasBrokenPythonPackages, installPythonPackages} from '#/sandbox/python/pythonPackages.ts';

const PYODIDE_TEST_TIMEOUT_MS = 90_000;
const DACITE: PythonWheel = {
  name: 'dacite',
  version: '1.9.2',
  sha256: '053f7c3f5128ca2e9aceb66892b1a3c8936d02c686e707bee96e19deef4bc4a0',
  url: 'https://files.pythonhosted.org/packages/94/35/386550fd60316d1e37eccdda609b074113298f23cef5bddb2049823fe666/dacite-1.9.2-py3-none-any.whl'
};
const SLUGIFY: PythonWheel = {
  name: 'python-slugify',
  version: '8.0.4',
  sha256: '276540b79961052b66b7d116620b36518847f52d5fd9e3a70164fc8c50faa6b8',
  url: 'https://files.pythonhosted.org/packages/a4/62/02da182e544a51a5c3ccf4b03ab79df279f9c60c5e82d5e8bec7ca26ac11/python_slugify-8.0.4-py2.py3-none-any.whl'
};
const TEXT_UNIDECODE: PythonWheel = {
  name: 'text-unidecode',
  version: '1.3',
  sha256: '1311f10e8b895935241623731c2ba64f4c455287888b18189350b67134a822e8',
  url: 'https://files.pythonhosted.org/packages/a6/a5/c0b6468d3824fe3fde30dbb5e1f687b291608f9473681bbf7dabbf5a87d7/text_unidecode-1.3-py2.py3-none-any.whl'
};
const WRONG_HASH = '0'.repeat(64);
const sdkPinSchema = v.object({name: v.string(), version: v.string(), sha256: v.string()});

function environment(
  wheels: readonly PythonWheel[],
  modules: PythonPackageEnvironment['modules']
): PythonPackageEnvironment {
  return {wheels, modules, pyodide: []};
}

function readSdkPin(python: Pyodide): PythonNamedPin {
  const value = python.runPython(`
import json
from pyodide_js._api import lockfile_packages
_sdk_six = lockfile_packages.as_py_json()['six']
json.dumps({'name': 'six', 'version': _sdk_six['version'], 'sha256': _sdk_six['sha256']})
`);
  const text = v.safeParse(v.string(), value);
  if (!text.success) {
    throw new Error('The native SDK fixture did not return JSON.');
  }
  const parsed = v.safeParse(sdkPinSchema, JSON.parse(text.output));
  if (!parsed.success) {
    throw new Error('The native SDK fixture did not return a package pin.');
  }
  return parsed.output;
}

function checkNoStagingArchives(python: Pyodide): void {
  expect(python.runPython("not list(__import__('pathlib').Path('/tmp').glob('typerion-wheels-*'))")).toBe(
    true
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dispose of disposers.splice(0)) {
    dispose();
  }
});

test(
  'admits the interpreter entry namespace without looking for an installable package',
  async () => {
    const python = await loadPyodide();
    const source = 'import __main__, sys\nentry_namespace = __main__ is sys.modules["__main__"]';

    await installPythonPackages(python, source, undefined);
    python.runPython(source);

    expect(python.runPython('entry_namespace')).toBe(true);
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test.each([
  ['names a web address', 'address = "https://example.com/stars.csv"', true],
  ['imports urllib', 'import urllib.request', true],
  ['imports requests', 'import requests', true],
  ['imports pandas', 'import pandas', true],
  ['reads no web', 'import json\nstars = json.loads("[]")', false]
] as const)(
  'gives a cell that %s the browser-backed HTTP package only when it may read a URL',
  async (_case, source, shouldLoad) => {
    const python = await loadPyodide();

    await installPythonPackages(python, source, undefined);

    expect(python.runPython("__import__('importlib.util').util.find_spec('pyodide_http') is not None")).toBe(
      shouldLoad
    );
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test.each(['success', 'failure'] as const)(
  'joins installer-owned tasks after %s while preserving author tasks and their new descendants',
  async outcome => {
    const python = await loadPyodide();
    await python.loadPackage('micropip', {checkIntegrity: true});
    python.globals.set('_milo_install_fails', outcome === 'failure');
    await python.runPythonAsync(`
import asyncio
import micropip

_milo_original_install = micropip.install
_milo_author_started = asyncio.Event()
_milo_install_started = asyncio.Event()
_milo_descendant_started = asyncio.Event()
_milo_owned_started = asyncio.Event()
_milo_owned_cleaned = asyncio.Event()
_milo_never = asyncio.Event()
_milo_owned_task = None
_milo_author_child = None

async def _milo_author_descendant():
    _milo_descendant_started.set()
    await _milo_never.wait()

async def _milo_author_body():
    global _milo_author_child
    _milo_author_started.set()
    await _milo_install_started.wait()
    _milo_author_child = asyncio.create_task(_milo_author_descendant())
    await _milo_never.wait()

async def _milo_owned_work():
    _milo_owned_started.set()
    try:
        await _milo_never.wait()
    finally:
        _milo_owned_cleaned.set()

async def _milo_observed_install(*args, **kwargs):
    global _milo_owned_task
    result = await _milo_original_install(*args, **kwargs)
    _milo_owned_task = asyncio.create_task(_milo_owned_work())
    _milo_install_started.set()
    await _milo_owned_started.wait()
    await _milo_descendant_started.wait()
    if _milo_install_fails:
        raise RuntimeError('Interrupted SDK installation fixture.')
    return result

_milo_author_task = asyncio.create_task(_milo_author_body())
await _milo_author_started.wait()
micropip.install = _milo_observed_install
`);
    try {
      const installing = installPythonPackages(
        python,
        'import dacite',
        environment([DACITE], [{module: 'dacite', packageName: 'dacite'}])
      );
      if (outcome === 'failure') {
        await expect(installing).rejects.toThrow('Interrupted SDK installation fixture.');
      } else {
        await installing;
      }

      expect(python.runPython('_milo_author_started.is_set() and _milo_descendant_started.is_set()')).toBe(
        true
      );
      expect(python.runPython('_milo_author_task.done() or _milo_author_child.done()')).toBe(false);
      expect(python.runPython('_milo_owned_task.cancelled() and _milo_owned_cleaned.is_set()')).toBe(true);
      checkNoStagingArchives(python);
    } finally {
      await python.runPythonAsync(`
micropip.install = _milo_original_install
_milo_tasks = [
    task for task in (_milo_author_task, _milo_author_child, _milo_owned_task)
    if task is not None
]
for task in _milo_tasks:
    task.cancel()
await asyncio.gather(*_milo_tasks, return_exceptions=True)
`);
    }
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'uses native import discovery without disguising syntax errors, checks SDK hashes against this interpreter, and prints nothing as it loads',
  async () => {
    const python = await loadPyodide();
    await expect(
      installPythonPackages(python, 'import json\nfrom cell.other import value\nimport typerion', undefined)
    ).resolves.toBeUndefined();
    await expect(
      installPythonPackages(python, 'import package_that_is_not_locked.submodule', undefined)
    ).rejects.toMatchObject({
      code: 'unlocked',
      moduleName: 'package_that_is_not_locked.submodule'
    });
    expect(checkHasBrokenPythonPackages(python)).toBe(false);
    await expect(
      installPythonPackages(python, 'import package_that_is_not_locked\nif :', undefined)
    ).resolves.toBeUndefined();
    expect(() => python.runPython('import package_that_is_not_locked\nif :')).toThrow('SyntaxError');
    await expect(
      installPythonPackages(python, 'from .other import value', undefined)
    ).resolves.toBeUndefined();

    const pin = readSdkPin(python);
    const printed: string[] = [];
    python.setStdout({batched: text => printed.push(text)});
    await installPythonPackages(python, 'import six', {
      wheels: [],
      modules: [{module: 'six', packageName: 'six'}],
      pyodide: [pin]
    });
    expect(python.runPython('import six\nsix.PY3')).toBe(true);
    // Pyodide's progress lines would print as the running cell's own output.
    expect(printed).toEqual([]);
    await expect(
      installPythonPackages(python, 'pass', {
        wheels: [],
        modules: [],
        pyodide: [{...pin, sha256: WRONG_HASH}]
      })
    ).rejects.toMatchObject({code: 'version-conflict', message: expect.stringContaining('six')});
    expect(checkHasBrokenPythonPackages(python)).toBe(true);
    checkNoStagingArchives(python);
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'tells a cell whose SDK package download fails on the network to check the connection and run it again',
  async () => {
    const python = await loadPyodide();
    const pin = readSdkPin(python);
    const networkFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url, globalThis.location.href).pathname.endsWith('.whl')) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return networkFetch(input, init);
    });

    const failure = installPythonPackages(python, 'import six', {
      wheels: [],
      modules: [{module: 'six', packageName: 'six'}],
      pyodide: [pin]
    });

    await expect(failure).rejects.toMatchObject({
      message: expect.stringMatching(/Failed to fetch[\s\S]*Check the connection, then run the cell again\.$/)
    });
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'hashes real wheel bytes before installation, preserves native markers, and never reinstalls or admits installed leftovers',
  async () => {
    const python = await loadPyodide();
    const admitted = environment([DACITE], [{module: 'dacite', packageName: 'dacite'}]);
    await expect(
      installPythonPackages(python, 'import dacite', {
        ...admitted,
        wheels: [{...DACITE, sha256: WRONG_HASH}]
      })
    ).rejects.toMatchObject({code: 'integrity'});
    expect(
      python.runPython("__import__('importlib.util', fromlist=['find_spec']).find_spec('dacite') is None")
    ).toBe(true);
    expect(checkHasBrokenPythonPackages(python)).toBe(false);
    checkNoStagingArchives(python);

    const networkFetch = globalThis.fetch;
    const requests = new Map<number, string>();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      requests.set(requests.size, url);
      return networkFetch(input, init);
    });
    const phases: unknown[] = [];
    await installPythonPackages(python, 'from dacite import from_dict', admitted, phase =>
      phases.push(phase)
    );
    expect(phases).toEqual([
      {phase: 'wheel-download', name: 'dacite', completed: 0, total: 1},
      {phase: 'wheel-download', name: 'dacite', completed: 1, total: 1},
      {phase: 'wheel-install', name: 'dacite', completed: 0, total: 1},
      {phase: 'wheel-install', name: 'dacite', completed: 1, total: 1}
    ]);
    expect(
      python.runPython(`
from dataclasses import dataclass
from dacite import from_dict
@dataclass
class PackageFixture:
    count: int
from_dict(PackageFixture, {'count': 3}).count
`)
    ).toBe(3);
    const requestCount = requests.size;
    expect([...requests.values()]).toEqual([DACITE.url]);
    const repeated: unknown[] = [];
    await installPythonPackages(python, 'import dacite', admitted, phase => repeated.push(phase));
    expect(repeated).toEqual([]);
    expect(requests.size).toBe(requestCount);
    await expect(installPythonPackages(python, 'import dacite', undefined)).rejects.toMatchObject({
      code: 'unlocked'
    });
    expect(checkHasBrokenPythonPackages(python)).toBe(false);
    checkNoStagingArchives(python);

    await expect(
      installPythonPackages(python, 'import dacite', {
        ...admitted,
        wheels: [{...DACITE, sha256: WRONG_HASH}]
      })
    ).rejects.toMatchObject({code: 'version-conflict'});
    expect(checkHasBrokenPythonPackages(python)).toBe(true);
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'rejects incomplete native dependency closure even when that dependency was installed by an earlier environment',
  async () => {
    const python = await loadPyodide();
    await installPythonPackages(
      python,
      'import text_unidecode',
      environment([TEXT_UNIDECODE], [{module: 'text_unidecode', packageName: 'text-unidecode'}])
    );
    const direct = environment([SLUGIFY], [{module: 'slugify', packageName: 'python-slugify'}]);
    const incomplete = installPythonPackages(python, 'import slugify', direct);
    await expect(incomplete).rejects.toMatchObject({
      code: 'unlocked',
      message: expect.stringContaining('text-unidecode')
    });
    await expect(incomplete).rejects.not.toHaveProperty('moduleName');
    expect(
      python.runPython("__import__('importlib.util', fromlist=['find_spec']).find_spec('slugify') is None")
    ).toBe(true);
    expect(checkHasBrokenPythonPackages(python)).toBe(false);
    checkNoStagingArchives(python);

    const complete = {...direct, wheels: [TEXT_UNIDECODE, SLUGIFY]};
    const phases: unknown[] = [];
    await installPythonPackages(python, 'from slugify import slugify', complete, phase => phases.push(phase));
    expect(phases).toEqual([
      {phase: 'wheel-download', name: 'python-slugify', completed: 0, total: 1},
      {phase: 'wheel-download', name: 'python-slugify', completed: 1, total: 1},
      {phase: 'wheel-install', name: 'python-slugify', completed: 0, total: 1},
      {phase: 'wheel-install', name: 'python-slugify', completed: 1, total: 1}
    ]);
    expect(python.runPython("from slugify import slugify\nslugify('déjà vu')")).toBe('deja-vu');
    await expect(
      installPythonPackages(python, 'import wrong_root', {
        ...complete,
        modules: [{module: 'wrong_root', packageName: 'python-slugify'}]
      })
    ).rejects.toMatchObject({code: 'module-mismatch', moduleName: 'wrong_root'});
    expect(checkHasBrokenPythonPackages(python)).toBe(false);
    checkNoStagingArchives(python);
  },
  PYODIDE_TEST_TIMEOUT_MS
);

test(
  'PyPI public host: preserves ordinary Python state but retires it with a changed wheel environment',
  async () => {
    const runtime = startRuntime();
    const packages = environment(
      [SLUGIFY, TEXT_UNIDECODE],
      [
        {module: 'slugify', packageName: 'python-slugify'},
        {module: 'text_unidecode', packageName: 'text-unidecode'}
      ]
    );
    const source = `import builtins
from slugify import slugify
builtins._package_fixture_runs = getattr(builtins, '_package_fixture_runs', 0) + 1
answer = slugify('déjà vu')
runs = builtins._package_fixture_runs
__all__ = ['answer', 'runs']`;
    for (const expectedRuns of [1, 2]) {
      const runId = runtime.host.run([
        {name: 'package', language: 'python', source, packages},
        {
          name: 'use',
          javascript: `import {answer, runs} from 'cell:package';
export const matched = answer === 'deja-vu' && runs === ${expectedRuns};`
        }
      ]);
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const values = runtime.messages
        .filter(message => 'runId' in message && message.runId === runId)
        .flatMap(message => readExport(message, 'use', 'matched') ?? []);
      expect(values).toEqual(['true']);
    }
    const runId = runtime.host.run([
      {
        name: 'package',
        language: 'python',
        packages: environment([DACITE], [{module: 'dacite', packageName: 'dacite'}]),
        source: `import builtins
import importlib.util
from dataclasses import dataclass
from dacite import from_dict
@dataclass
class Count:
    value: int
answer = from_dict(Count, {'value': 3}).value
stale_package = importlib.util.find_spec('slugify') is not None
stale_object = hasattr(builtins, '_package_fixture_runs')
__all__ = ['answer', 'stale_package', 'stale_object']`
      },
      {
        name: 'use',
        javascript: `import {answer, stale_package, stale_object} from 'cell:package';
export const matched = answer === 3 && !stale_package && !stale_object;`
      }
    ]);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const values = runtime.messages
      .filter(message => 'runId' in message && message.runId === runId)
      .flatMap(message => readExport(message, 'use', 'matched') ?? []);
    expect(values).toEqual(['true']);
  },
  PYODIDE_TEST_TIMEOUT_MS
);
