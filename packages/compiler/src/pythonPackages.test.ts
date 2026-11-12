import {readFileSync} from 'node:fs';

import type {LockEntry, Notebook} from '@typerionlabs/format';
import type {
  PythonBuiltinPackage,
  PythonPackageResolution,
  PythonPackageResolver,
  PythonWheel
} from '@typerionlabs/python';
import {readPyodideDistribution} from '@typerionlabs/python/distribution';
import {PythonPackageError} from '@typerionlabs/python/errors';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';

import {computePythonClosureDigest} from '#/pythonLock.ts';
import {createPythonPackageTools} from '#/pythonPackages.ts';

vi.mock('@typerionlabs/python/distribution', () => ({readPyodideDistribution: vi.fn()}));

const FIXTURES: Record<
  'valid' | 'wrongModule' | 'requiring' | 'shadowing' | 'namespaceA' | 'namespaceB',
  {readonly bytes: string; readonly sha256: string}
> = JSON.parse(readFileSync(new URL('../fixtures/python-wheels.json', import.meta.url), 'utf8'));
const PIN = {version: '1.0.0', sha256: FIXTURES.valid.sha256};
const OTHER_PIN = {version: '1.0.0', sha256: FIXTURES.wrongModule.sha256};
const SDK_PIN = {version: '2.0.0', sha256: 'a'.repeat(64)};
const SDK_PACKAGE: PythonBuiltinPackage = {
  name: 'sdk-package',
  ...SDK_PIN,
  fileName: 'sdk.whl',
  imports: ['sdk_module'],
  depends: []
};
const CLOSURE_WITH_DEPENDENCY_SHA256 = '384ead593615593c59e21eecc9feb2fd74abec945ae38700670098b855823c16';
const INCOMPLETE_LOCKS: readonly {
  readonly name: string;
  readonly roots: Readonly<Record<string, LockEntry>>;
  readonly resolved: Readonly<Record<string, LockEntry>>;
}[] = [
  {name: 'direct-only lock', roots: {'milo-typed': PIN}, resolved: {}},
  {
    name: 'missing direct digest',
    roots: {'milo-typed': {version: '1.0.0', sha256: undefined}},
    resolved: {'milo-typed': PIN}
  },
  {
    name: 'changed direct pin',
    roots: {'milo-typed': {...PIN, version: '2.0.0'}},
    resolved: {'milo-typed': PIN}
  },
  {
    name: 'missing dependency digest',
    roots: {'milo-typed': PIN},
    resolved: {'milo-typed': PIN, dependency: {version: '1.0.0', sha256: undefined}}
  }
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(readPyodideDistribution).mockResolvedValue({
    lock: {},
    packages: new Map([['sdk-package', SDK_PACKAGE]]),
    modules: new Set(['sdk_module'])
  });
});

describe('locked Python package preparation', () => {
  it('reads checked wheel sources and actual providers without loading a resolver', async () => {
    const network = wheelFetch([wheel('different-project')]);
    const loadResolver = vi.fn<() => Promise<PythonPackageResolver>>();
    const result = await createPythonPackageTools(network, loadResolver).prepare(
      await notebook('from milo_typed import label', {'different-project': PIN}, {'different-project': PIN}),
      'locked'
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.sources.get('milo_typed.py')).toContain('def label(value: int) -> str:');
    expect(result.environment?.modules).toEqual([{module: 'milo_typed', packageName: 'different-project'}]);
    expect(result.environment?.wheels).toEqual([wheel('different-project')]);
    expect(result.lockAdditions).toEqual({});
    expect(loadResolver).not.toHaveBeenCalled();
  });

  it.each(['missing', 'modified', 'removed dependency'] as const)(
    'closure witness: refuses %s lock metadata without starting a resolver',
    async variant => {
      const loadResolver = vi.fn<() => Promise<PythonPackageResolver>>();
      const tools = createPythonPackageTools(
        wheelFetch([wheel('milo-typed'), wheel('dependency', 'wrongModule')]),
        loadResolver
      );
      const original = await notebook(
        'import milo_typed',
        {'milo-typed': PIN},
        {'milo-typed': PIN, dependency: OTHER_PIN}
      );
      const signed: Notebook = {
        ...original,
        lock: {
          ...original.lock,
          resolved: {
            pypi: {
              'milo-typed': {...PIN, isRoot: true, closureSha256: CLOSURE_WITH_DEPENDENCY_SHA256},
              dependency: OTHER_PIN
            }
          }
        }
      };
      expect((await tools.prepare(signed)).problems).toEqual([]);
      const root: LockEntry =
        variant === 'missing'
          ? {...PIN, isRoot: true}
          : {
              ...PIN,
              isRoot: true,
              closureSha256: variant === 'modified' ? '0'.repeat(64) : CLOSURE_WITH_DEPENDENCY_SHA256
            };
      const edited: Notebook = {
        ...signed,
        lock: {
          ...signed.lock,
          resolved: {
            pypi:
              variant === 'removed dependency'
                ? {'milo-typed': root}
                : {'milo-typed': root, dependency: OTHER_PIN}
          }
        }
      };
      const refused = await tools.prepare(edited);

      expect(refused.environment).toBeUndefined();
      expect(refused.problems).toContainEqual(expect.objectContaining({code: 'pypi-unlocked'}));
      expect(refused.packageFailures[0]?.reason).toContain('Re-resolve packages');
      expect(loadResolver).not.toHaveBeenCalled();
    }
  );

  it('SDK replacement: refuses a checked locked PyPI wheel with an SDK distribution name', async () => {
    const result = await createPythonPackageTools(wheelFetch([wheel('sdk-package')])).prepare(
      await notebook('import milo_typed', {'sdk-package': PIN}, {'sdk-package': PIN})
    );

    expect(result.packageFailures).toEqual([
      expect.objectContaining({ecosystem: 'pypi', name: 'sdk-package'})
    ]);
    expect(result.environment).toBeUndefined();
    expect(result.sources.size).toBe(0);
  });

  it('finds providers in the entire closure, including a differently named transitive distribution', async () => {
    const result = await createPythonPackageTools(
      wheelFetch([wheel('milo-typed'), wheel('dependency', 'wrongModule')])
    ).prepare(
      await notebook('import other_module', {'milo-typed': PIN}, {'milo-typed': PIN, dependency: OTHER_PIN})
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.sources.has('milo_typed.py')).toBe(true);
    expect(result.sources.has('other_module.py')).toBe(true);
    expect(result.environment?.modules).toContainEqual({module: 'other_module', packageName: 'dependency'});
    expect(result.environment?.wheels).toHaveLength(2);
  });

  it('recognizes exact SDK entries in the locked closure without fetching them from PyPI', async () => {
    const network = wheelFetch([wheel('milo-typed')]);
    const result = await createPythonPackageTools(network).prepare(
      await notebook(
        'import milo_typed, sdk_module',
        {'milo-typed': PIN},
        {'milo-typed': PIN, 'sdk-package': SDK_PIN}
      )
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.environment?.pyodide).toEqual([{name: 'sdk-package', ...SDK_PIN}]);
    expect(result.environment?.modules).toContainEqual({module: 'sdk_module', packageName: 'sdk-package'});
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('recognizes an exact direct SDK root when its digest is not a PyPI artifact digest', async () => {
    const network = wheelFetch([wheel('sdk-package', 'valid', SDK_PIN.version)]);
    const result = await createPythonPackageTools(network).prepare(
      await notebook('import sdk_module', {'sdk-package': SDK_PIN}, {'sdk-package': SDK_PIN})
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.environment?.wheels).toEqual([]);
    expect(result.environment?.pyodide).toEqual([{name: 'sdk-package', ...SDK_PIN}]);
    expect(result.environment?.modules).toEqual([{module: 'sdk_module', packageName: 'sdk-package'}]);
    expect(network).not.toHaveBeenCalled();
  });

  it('refuses a wrong-module wheel at each actual import root span, not comments or strings', async () => {
    const source =
      '# 🐍\r\nfrom milo_typed.deep import label\r\nimport milo_typed as m\r\ntext = "import milo_typed"';
    const result = await createPythonPackageTools(wheelFetch([wheel('milo-typed', 'wrongModule')])).prepare(
      await notebook(source, {'milo-typed': OTHER_PIN}, {'milo-typed': OTHER_PIN})
    );

    expect(result.environment).toBeUndefined();
    expect(result.sources.size).toBe(0);
    expect(result.packageFailures).toEqual([
      {
        ecosystem: 'pypi',
        name: 'milo-typed',
        reason: expect.stringContaining('No package pinned in this notebook provides')
      }
    ]);
    expect(
      result.problems.map(problem => ({cell: problem.cell, span: problem.span, code: problem.code}))
    ).toEqual([
      {cell: 'values', span: {from: 11, to: 21}, code: 'pypi-module-mismatch'},
      {cell: 'values', span: {from: 48, to: 58}, code: 'pypi-module-mismatch'}
    ]);
  });

  it('rejects substituted artifact bytes without exposing their sources', async () => {
    const result = await createPythonPackageTools(wheelFetch([wheel('milo-typed')], 'wrongModule')).prepare(
      await notebook('import milo_typed', {'milo-typed': PIN}, {'milo-typed': PIN})
    );

    expect(result.packageFailures[0]).toMatchObject({
      ecosystem: 'pypi',
      name: 'milo-typed',
      reason: expect.stringContaining('SHA-256')
    });
    expect(result.problems[0]?.code).toBe('pypi-integrity');
    expect(result.environment).toBeUndefined();
    expect(result.sources.size).toBe(0);
  });

  it('rejects release metadata that has no artifact matching the authored digest', async () => {
    const result = await createPythonPackageTools(wheelFetch([wheel('milo-typed', 'wrongModule')])).prepare(
      await notebook('import milo_typed', {'milo-typed': PIN}, {'milo-typed': PIN})
    );

    expect(result.packageFailures[0]?.reason).toContain('matches its locked SHA-256');
    expect(result.problems[0]?.code).toBe('pypi-integrity');
    expect(result.environment).toBeUndefined();
  });

  it.each(INCOMPLETE_LOCKS)(
    'requires browser resolution for $name without a resolver factory',
    async ({roots, resolved}) => {
      const network = wheelFetch([]);
      const result = await createPythonPackageTools(network).prepare(
        await notebook('import milo_typed', roots, resolved)
      );

      expect(result.packageFailures[0]?.reason).toContain('browser');
      expect(result.problems[0]?.code).toBe('pypi-unlocked');
      expect(result.environment).toBeUndefined();
      expect(network).not.toHaveBeenCalled();
    }
  );

  it('refuses a closure with no direct-root witness instead of guessing its prior roots', async () => {
    const source = await notebook('import milo_typed', {'milo-typed': PIN});
    const result = await createPythonPackageTools(wheelFetch([])).prepare({
      ...source,
      lock: {...source.lock, resolved: {pypi: {'milo-typed': PIN}}}
    });

    expect(result.packageFailures[0]?.name).toBe('milo-typed');
    expect(result.problems[0]?.code).toBe('pypi-unlocked');
    expect(result.environment).toBeUndefined();
  });

  it.each([
    [
      {'milo-typed': {version: 'not a version', sha256: undefined}},
      "The lock's PyPI version for `milo-typed`, `not a version`, isn't a version. Write it as PyPI lists it, such as `1.2.0`."
    ],
    [
      {'milo typed': PIN},
      "The lock's PyPI package `milo typed` isn't a package name. Use the name PyPI lists, such as `milo-typed`."
    ]
  ] as const)(
    'refuses a malformed lock pin before asking PyPI anything, and says what passes',
    async (roots, message) => {
      const network = vi.fn<typeof fetch>(async () => {
        throw new Error('A malformed pin reached the network.');
      });
      const source = await notebook('import milo_typed', roots);

      const result = await createPythonPackageTools(network).prepare(source);

      expect(network).not.toHaveBeenCalled();
      expect(result.problems).toMatchObject([{code: 'pypi-invalid-pin', message}]);
    }
  );

  it('leaves a malformed pin no cell imports alone, since nothing would fetch it', async () => {
    const source = await notebook('x = 1', {'milo-typed': {version: 'not a version', sha256: undefined}});

    const result = await createPythonPackageTools(wheelFetch([])).prepare(source);

    expect(result.problems).toEqual([]);
  });

  it('admits the interpreter entry namespace without acquiring a package', async () => {
    const network = wheelFetch([]);
    const result = await createPythonPackageTools(network).prepare(
      await notebook('import __main__\ncaption = __main__.__name__\n__all__ = ["caption"]')
    );

    expect(result.problems).toEqual([]);
    expect(result.packageFailures).toEqual([]);
    expect(readPyodideDistribution).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('prepares an NFKC standard library import without a PyPI pin or resolver', async () => {
    const network = wheelFetch([]);
    const loadResolver = vi.fn<() => Promise<PythonPackageResolver>>();
    const result = await createPythonPackageTools(network, loadResolver).prepare(
      await notebook('import ｊｓｏｎ\nencoded = ｊｓｏｎ.dumps({"answer": 42})')
    );

    expect(result.problems).toEqual([]);
    expect(result.packageFailures).toEqual([]);
    expect(result.lockAdditions).toEqual({});
    expect(readPyodideDistribution).not.toHaveBeenCalled();
    expect(loadResolver).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('does not resolve stdlib, private notebook imports, SDK modules, or text that only resembles imports', async () => {
    const loadResolver = vi.fn<() => Promise<PythonPackageResolver>>();
    const network = wheelFetch([]);
    const tools = createPythonPackageTools(network, loadResolver);
    const standard = await tools.prepare(
      await notebook(
        'import os, xml.etree\nfrom cell.other import answer\nimport js, typerion.input\nfrom pyodide.ffi import JsProxy\nfrom .local import value\ntext = "import imaginary"'
      )
    );
    expect(standard.packageFailures).toEqual([]);
    expect(readPyodideDistribution).not.toHaveBeenCalled();
    const sdk = await tools.prepare(await notebook('import sdk_module'));
    expect(sdk.packageFailures).toEqual([]);
    expect(sdk.lockAdditions).toEqual({});
    expect(loadResolver).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });
});

describe('malformed PyPI lock entries', () => {
  const SCHEMA_LIBRARY_WORDING = /Invalid|Expected|received|\/\^|×|→/;
  const MALFORMED_ENTRIES: readonly {
    readonly field: string;
    readonly roots: Readonly<Record<string, LockEntry>>;
    readonly resolved: Readonly<Record<string, LockEntry>>;
  }[] = [
    {field: 'package name', roots: {'-not a name-': PIN}, resolved: {'-not a name-': PIN}},
    {
      field: 'version',
      roots: {'milo-typed': {...PIN, version: 'not a version'}},
      resolved: {'milo-typed': {...PIN, version: 'not a version'}}
    },
    {
      field: 'sha256 in a locked closure',
      roots: {'milo-typed': PIN},
      resolved: {'milo-typed': PIN, dependency: {version: '1.0.0', sha256: undefined}}
    }
  ];

  it.each(MALFORMED_ENTRIES)("refuses a $field in the compiler's own words", async ({roots, resolved}) => {
    const result = await createPythonPackageTools(wheelFetch([])).prepare(
      await notebook('import milo_typed', roots, resolved),
      'locked'
    );
    const wording = JSON.stringify([result.problems, result.packageFailures]);

    expect(result.problems.length + result.packageFailures.length).toBeGreaterThan(0);
    expect(wording).not.toMatch(SCHEMA_LIBRARY_WORDING);
  });
});

describe('lazy native resolution integration', () => {
  it('refuses a mismatched saved lock without loading the resolver', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const loadResolver = vi.fn(async () => ({resolve}));
    const network = wheelFetch([]);
    const tools = createPythonPackageTools(network, loadResolver);
    const result = await tools.prepare(await notebook('import milo_typed', {'milo-typed': PIN}), 'locked');

    expect(result.problems[0]?.code).toBe('pypi-unlocked');
    expect(result.packageFailures[0]).toMatchObject({
      name: 'milo-typed',
      reason: expect.stringMatching(/re-resolve and save.*before publishing/i)
    });
    expect(result.environment).toBeUndefined();
    expect(loadResolver).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('does not reuse a newly resolved draft environment under locked policy', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const tools = createPythonPackageTools(wheelFetch([]), async () => ({resolve}));
    const draft = await notebook('import milo_typed', {'milo-typed': PIN});

    const author = await tools.prepare(draft, 'resolve');
    expect(author.packageFailures).toEqual([]);
    expect(author.sources.get('milo_typed.py')).toContain('def label');
    expect(resolve).toHaveBeenCalledOnce();

    const published = await tools.prepare(draft, 'locked');
    expect(published.problems[0]?.code).toBe('pypi-unlocked');
    expect(published.environment).toBeUndefined();
    expect(resolve).toHaveBeenCalledOnce();
  });

  it('fills an explicit root digest and records the complete closure with its root witness and SDK packages', async () => {
    const resolution = resolved(
      [wheel('milo-typed'), wheel('dependency', 'wrongModule')],
      [{name: 'sdk-package', ...SDK_PIN}]
    );
    const resolve = vi.fn<PythonPackageResolver['resolve']>().mockResolvedValue(resolution);
    const loadResolver = vi.fn(async () => ({resolve}));
    const network = wheelFetch([]);
    const result = await createPythonPackageTools(network, loadResolver).prepare(
      await notebook('import milo_typed', {'milo-typed': {version: '1.0.0', sha256: undefined}})
    );

    expect(loadResolver).toHaveBeenCalledOnce();
    expect(resolve).toHaveBeenCalledWith(['milo-typed==1.0.0'], []);
    expect(network).not.toHaveBeenCalled();
    expect(result.packageFailures).toEqual([]);
    expect(result.lockAdditions).toEqual({pypi: {'milo-typed': PIN}});
    expect(result.sources.get('milo_typed.py')).toContain('def label');
    expect(result.sources.get('other_module.py')).toContain('def label');
    expect(result.environment?.pyodide).toEqual([{name: 'sdk-package', ...SDK_PIN}]);
  });

  it('regenerates a direct-only lock without treating its authored root as a floating requirement', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_typed', {'milo-typed': PIN})
    );

    expect(resolve).toHaveBeenCalledWith(['milo-typed==1.0.0'], []);
    expect(result.packageFailures).toEqual([]);
    expect(result.lockAdditions).toEqual({});
  });

  it.each(['version', 'sha256'] as const)('never silently replaces an authored %s', async field => {
    const authored = {...PIN, [field]: field === 'version' ? '2.0.0' : 'b'.repeat(64)};
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_typed', {'milo-typed': authored})
    );

    expect(result.packageFailures[0]?.name).toBe('milo-typed');
    expect(result.problems[0]?.code).toBe(field === 'version' ? 'pypi-version-conflict' : 'pypi-integrity');
    expect(result.lockAdditions).toEqual({});
    expect(result.environment).toBeUndefined();
  });

  it('SDK replacement: refuses a fresh resolver wheel with an SDK distribution name', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('sdk-package')]));
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_typed', {'sdk-package': PIN})
    );

    expect(result.packageFailures).toEqual([
      expect.objectContaining({ecosystem: 'pypi', name: 'sdk-package'})
    ]);
    expect(result.environment).toBeUndefined();
    expect(result.sources.size).toBe(0);
  });

  it('does not admit a resolver wheel that fails its claimed digest', async () => {
    const resolution = resolved([wheel('milo-typed')]);
    const corrupted = {
      ...resolution,
      wheels: resolution.wheels.map(entry => ({...entry, bytes: bytes('wrongModule')}))
    };
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({
      resolve: async () => corrupted
    })).prepare(await notebook('import milo_typed', {'milo-typed': PIN}));

    expect(result.problems[0]?.code).toBe('pypi-integrity');
    expect(result.sources.size).toBe(0);
    expect(result.environment).toBeUndefined();
  });

  it('does not admit a selected wheel that lacks the imported runtime module', async () => {
    const resolution = resolved([wheel('milo-typed', 'wrongModule')]);
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({
      resolve: async () => resolution
    })).prepare(await notebook('import milo_typed', {'milo-typed': OTHER_PIN}));

    expect(result.problems[0]?.code).toBe('pypi-module-mismatch');
    expect(result.packageFailures[0]?.name).toBe('milo-typed');
    expect(result.environment).toBeUndefined();
  });

  it('reports native resolution failures at the import rather than returning an empty successful environment', async () => {
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({
      resolve: async () => {
        throw new Error('native dependency conflict');
      }
    })).prepare(await notebook('import milo_typed', {'milo-typed': PIN}));

    expect(result.packageFailures).toEqual([
      {ecosystem: 'pypi', name: 'milo-typed', reason: 'native dependency conflict'}
    ]);
    expect(result.problems[0]).toMatchObject({cell: 'values', span: {from: 7, to: 17}, severity: 'error'});
    expect(result.environment).toBeUndefined();
  });

  it('checks SDK choices against the pinned catalog and refuses an incomplete SDK dependency closure', async () => {
    vi.mocked(readPyodideDistribution).mockResolvedValue({
      lock: {},
      packages: new Map([['sdk-package', {...SDK_PACKAGE, depends: ['missing-sdk-dependency']}]]),
      modules: new Set(['sdk_module'])
    });
    const resolution = resolved([wheel('milo-typed')], [{name: 'sdk-package', ...SDK_PIN}]);
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({
      resolve: async () => resolution
    })).prepare(await notebook('import milo_typed', {'milo-typed': PIN}));

    expect(result.packageFailures[0]).toMatchObject({
      name: 'sdk-package',
      reason: expect.stringContaining('missing-sdk-dependency')
    });
    expect(result.environment).toBeUndefined();
    expect(result.sources.size).toBe(0);
  });

  it('never leaks resolver-owned wheel bytes into the runtime environment', async () => {
    const resolution = resolved([wheel('milo-typed')]);
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({
      resolve: async () => resolution
    })).prepare(await notebook('import milo_typed', {'milo-typed': PIN}));

    expect(result.environment?.wheels).toEqual([wheel('milo-typed')]);
    expect(result.environment?.wheels[0]).not.toHaveProperty('bytes');
  });

  it('refuses an unhashed saved closure without loading the resolver', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed'), wheel('dependency', 'wrongModule')]));
    const loadResolver = vi.fn(async () => ({resolve}));
    const result = await createPythonPackageTools(wheelFetch([]), loadResolver).prepare(
      await notebook(
        'import milo_typed, other_module',
        {'milo-typed': PIN},
        {
          'milo-typed': PIN,
          dependency: {version: '1.0.0', sha256: undefined}
        }
      )
    );

    expect(result.environment).toBeUndefined();
    expect(result.problems).toContainEqual(expect.objectContaining({code: 'pypi-unlocked'}));
    expect(result.packageFailures[0]?.reason).toContain('Re-resolve packages');
    expect(loadResolver).not.toHaveBeenCalled();
  });

  it('resolves a removed direct root afresh instead of retaining its obsolete closure', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const network = wheelFetch([wheel('milo-typed'), wheel('dependency', 'wrongModule')]);
    const input = await notebook(
      'import milo_typed',
      {'milo-typed': PIN},
      {
        'milo-typed': {...PIN, isRoot: true},
        dependency: {...OTHER_PIN, isRoot: true}
      }
    );
    const result = await createPythonPackageTools(network, async () => ({resolve})).prepare(input);

    expect(result.packageFailures).toEqual([]);
    expect(result.environment?.wheels).toEqual([wheel('milo-typed')]);
    expect(result.sources.has('other_module.py')).toBe(false);
    expect(resolve).toHaveBeenCalledWith(['milo-typed==1.0.0'], []);
    expect(network).not.toHaveBeenCalled();
  });

  it('does not retain a failed preparation as a successful current environment', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockRejectedValueOnce(new Error('temporary resolver failure'))
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const tools = createPythonPackageTools(wheelFetch([]), async () => ({resolve}));
    const input = await notebook('import milo_typed', {'milo-typed': PIN});
    expect((await tools.prepare(input)).environment).toBeUndefined();
    const retried = await tools.prepare(input);
    expect(retried.packageFailures).toEqual([]);
    expect(retried.sources.has('milo_typed.py')).toBe(true);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('invalidates the current source environment when a lock changes, and forgets a removed Python import', async () => {
    const network = wheelFetch([wheel('milo-typed'), wheel('milo-typed', 'wrongModule', '2.0.0')]);
    const tools = createPythonPackageTools(network);
    const first = await notebook('import milo_typed', {'milo-typed': PIN}, {'milo-typed': PIN});
    const initial = await tools.prepare(first);
    expect(initial.sources.has('milo_typed.py')).toBe(true);
    expect(await tools.prepare(first)).toBe(initial);
    expect(network).toHaveBeenCalledTimes(2);
    const updatedPin = {...OTHER_PIN, version: '2.0.0'};
    const updated = await tools.prepare(
      await notebook('import milo_typed', {'milo-typed': updatedPin}, {'milo-typed': updatedPin})
    );
    expect(updated.sources.size).toBe(0);
    expect(updated.problems[0]?.code).toBe('pypi-module-mismatch');
    const removed = await tools.prepare(await notebook('import os'));
    expect(removed.sources.size).toBe(0);
    expect(removed.environment).toBeUndefined();
    expect(removed.packageFailures).toEqual([]);
  });

  it('resolves an explicitly pinned alias distribution once, including when its authored digest is missing', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('different-project')]));
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_typed', {'different-project': {version: '1.0.0', sha256: undefined}})
    );

    expect(resolve).toHaveBeenCalledOnce();
    expect(resolve).toHaveBeenCalledWith(['different-project==1.0.0'], []);
    expect(result.packageFailures).toEqual([]);
    expect(result.environment?.modules).toEqual([{module: 'milo_typed', packageName: 'different-project'}]);
    expect(result.lockAdditions).toEqual({pypi: {'different-project': PIN}});
  });

  it.each(['empty', 'complete'] as const)(
    'never guesses a distribution from an unprovided import with an %s lock and no project finder',
    async kind => {
      const resolve = vi.fn<PythonPackageResolver['resolve']>();
      const loadResolver = vi.fn(async () => ({resolve}));
      const pins: Readonly<Record<string, LockEntry>> = kind === 'complete' ? {'different-project': PIN} : {};
      const network = wheelFetch([wheel('different-project')]);
      const result = await createPythonPackageTools(network, loadResolver).prepare(
        await notebook('import jwt', pins, pins)
      );

      expect(result.packageFailures[0]).toMatchObject({
        name: 'jwt',
        reason: expect.stringContaining('No package pinned in this notebook provides')
      });
      expect(result.environment).toBeUndefined();
      expect(result.lockAdditions).toEqual({});
      expect(loadResolver).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();
      expect(network).toHaveBeenCalledTimes(kind === 'complete' ? 2 : 0);
    }
  );
});

describe('finding a project for an unpinned import', () => {
  it('pins the PyPI project an unpinned import names as a new root, at the version the finder chose', async () => {
    const findProject = vi.fn(async () => wheel('milo_typed'));
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const result = await createPythonPackageTools(
      wheelFetch([]),
      async () => ({resolve}),
      findProject
    ).prepare(await notebook('import milo_typed'));

    expect(findProject).toHaveBeenCalledWith('milo_typed');
    expect(resolve).toHaveBeenCalledWith(['milo-typed==1.0.0'], []);
    expect(result.packageFailures).toEqual([]);
    expect(result.lockAdditions).toEqual({pypi: {'milo-typed': PIN}});
    expect(result.runEnvironment?.wheels.map(entry => entry.name)).toEqual(['milo-typed']);
  });

  it('keeps a hand pin made before any import, which decides the version, and asks PyPI for nothing', async () => {
    const findProject = vi.fn(async () => wheel('milo_typed', 'valid', '9.0.0'));
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const result = await createPythonPackageTools(
      wheelFetch([]),
      async () => ({resolve}),
      findProject
    ).prepare(await notebook('import milo_typed', {'milo-typed': {version: '1.0.0', sha256: undefined}}));

    expect(findProject).not.toHaveBeenCalled();
    expect(resolve).toHaveBeenCalledWith(['milo-typed==1.0.0'], []);
    expect(result.lockAdditions).toEqual({pypi: {'milo-typed': PIN}});
  });

  it('never asks for a project under the locked policy a published notebook runs with', async () => {
    const findProject = vi.fn(async () => wheel('milo_typed'));
    const result = await createPythonPackageTools(wheelFetch([]), undefined, findProject).prepare(
      await notebook('import milo_typed'),
      'locked'
    );

    expect(findProject).not.toHaveBeenCalled();
    expect(result.packageFailures[0]).toMatchObject({name: 'milo_typed'});
  });

  it("shows the finder's refusal at the import that named the project", async () => {
    const reason = '`torch` 2.15.0 has no pure-Python wheel on PyPI, so it cannot run in the browser.';
    const findProject = vi.fn(async () => {
      throw new PythonPackageError('unsupported-wheel', reason);
    });
    const source = 'import torch';
    const result = await createPythonPackageTools(wheelFetch([]), undefined, findProject).prepare(
      await notebook(source)
    );

    expect(result.packageFailures).toEqual([{ecosystem: 'pypi', name: 'torch', reason}]);
    expect(result.problems).toEqual([
      expect.objectContaining({span: {from: source.indexOf('torch'), to: source.length}, message: reason})
    ]);
  });

  it('refuses a found project whose wheel lacks the module the import names', async () => {
    const findProject = vi.fn(async () => wheel('other_module', 'valid'));
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('other-module')]));
    const result = await createPythonPackageTools(
      wheelFetch([]),
      async () => ({resolve}),
      findProject
    ).prepare(await notebook('import other_module'));

    expect(result.packageFailures[0]).toMatchObject({
      name: 'other_module',
      reason:
        "The PyPI project `other_module` has no module `other_module`. Pin the project that provides it in the notebook's lock."
    });
  });

  it('keeps a pinned root no cell imports in the lock, lists it as unimported, and leaves it out of the run', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('different-project'), wheel('other-project', 'wrongModule')]));
    const roots = {
      'different-project': {version: '1.0.0', sha256: undefined},
      'other-project': {version: '1.0.0', sha256: undefined}
    };
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_typed', roots)
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.environment?.wheels.map(entry => entry.name)).toEqual([
      'different-project',
      'other-project'
    ]);
    expect(result.runEnvironment?.wheels.map(entry => entry.name)).toEqual(['different-project']);
    expect(result.runEnvironment?.modules).toEqual([
      {module: 'milo_typed', packageName: 'different-project'}
    ]);
    expect(result.unimportedRoots).toEqual(['other-project']);
  });
});

describe('reviewed edges of finding and running packages', () => {
  it('keeps what an imported wheel requires in the run, through a pinned wheel and an SDK package', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(
        resolved(
          [wheel('milo-needs', 'requiring'), wheel('other-project', 'wrongModule')],
          [{name: 'sdk-package', ...SDK_PIN}]
        )
      );
    const roots = {
      'milo-needs': {version: '1.0.0', sha256: undefined},
      'other-project': {version: '1.0.0', sha256: undefined}
    };
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_needs', roots)
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.runEnvironment?.wheels.map(entry => entry.name)).toEqual(['milo-needs', 'other-project']);
    expect(result.runEnvironment?.pyodide.map(pin => pin.name)).toEqual(['sdk-package']);
    expect(result.unimportedRoots).toEqual(['other-project']);
  });

  it("refuses two wheels whose regular modules share a name, so one can't take the other's import", async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed'), wheel('milo-shadow', 'shadowing')]));
    const roots = {
      'milo-typed': {version: '1.0.0', sha256: undefined},
      'milo-shadow': {version: '1.0.0', sha256: undefined}
    };
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_typed', roots)
    );

    expect(result.packageFailures).toEqual([
      {
        ecosystem: 'pypi',
        name: 'milo_typed',
        reason: 'Python packages milo-typed and milo-shadow both provide module milo_typed.'
      }
    ]);
    expect(result.runEnvironment).toBeUndefined();
  });

  it('runs every wheel that shares an imported namespace package, and lists none of them as unimported', async () => {
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(
        resolved([wheel('milo-space-a', 'namespaceA'), wheel('milo-space-b', 'namespaceB')])
      );
    const roots = {
      'milo-space-a': {version: '1.0.0', sha256: undefined},
      'milo-space-b': {version: '1.0.0', sha256: undefined}
    };
    const result = await createPythonPackageTools(wheelFetch([]), async () => ({resolve})).prepare(
      await notebook('import milo_space.alpha\nimport milo_space.beta', roots)
    );

    expect(result.packageFailures).toEqual([]);
    expect(result.runEnvironment?.wheels.map(entry => entry.name).toSorted()).toEqual([
      'milo-space-a',
      'milo-space-b'
    ]);
    expect(result.unimportedRoots).toEqual([]);
  });

  it('pins every project it finds, and shows each refusal at its own import', async () => {
    const findProject = vi.fn(async (module: string) => {
      if (module === 'nump') {
        throw new PythonPackageError('missing-project', '`nump` is not a Pyodide package or a PyPI project.');
      }
      return wheel('milo_typed');
    });
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValue(resolved([wheel('milo-typed')]));
    const source = 'import nump\nimport milo_typed';
    const result = await createPythonPackageTools(
      wheelFetch([]),
      async () => ({resolve}),
      findProject
    ).prepare(await notebook(source));

    expect(result.lockAdditions).toEqual({pypi: {'milo-typed': PIN}});
    expect(result.packageFailures).toEqual([
      {ecosystem: 'pypi', name: 'nump', reason: '`nump` is not a Pyodide package or a PyPI project.'}
    ]);
    expect(result.problems.map(problem => problem.span)).toEqual([
      {from: source.indexOf('nump'), to: source.indexOf('\n')}
    ]);
  });

  it("shows a found project's resolution failure at its own import, not at a hand pin's", async () => {
    const findProject = vi.fn(async () => wheel('other_module', 'wrongModule'));
    const resolve = vi
      .fn<PythonPackageResolver['resolve']>()
      .mockResolvedValueOnce(resolved([wheel('different-project')]))
      .mockRejectedValueOnce(new Error('Requires-Python >=3.99'));
    const source = 'import milo_typed\nimport other_module';
    const result = await createPythonPackageTools(
      wheelFetch([]),
      async () => ({resolve}),
      findProject
    ).prepare(await notebook(source, {'different-project': {version: '1.0.0', sha256: undefined}}));

    expect(result.packageFailures).toEqual([expect.objectContaining({name: 'other_module'})]);
    expect(result.problems.map(problem => problem.span)).toEqual([
      {from: source.indexOf('other_module'), to: source.length}
    ]);
  });

  it.each([
    [
      'the editor, which looks projects up',
      'lookup',
      "No package pinned in this notebook provides Python module `milo_typed`. Pin the project that provides it in the notebook's lock."
    ],
    [
      'a CLI, which looks nothing up',
      'no-lookup',
      "No package pinned in this notebook provides Python module `milo_typed`. Open the notebook in the editor, which finds it on PyPI and pins it, or pin the project that provides it in the notebook's lock."
    ]
  ] as const)(
    'names the remedy %s offers for a hand pin without the module',
    async (_surface, surface, reason) => {
      const lookup = vi.fn(async () => wheel('milo_typed'));
      const findProject = surface === 'lookup' ? lookup : undefined;
      const resolve = vi
        .fn<PythonPackageResolver['resolve']>()
        .mockResolvedValue(resolved([wheel('milo-typed', 'wrongModule')]));
      const result = await createPythonPackageTools(
        wheelFetch([]),
        async () => ({resolve}),
        findProject
      ).prepare(await notebook('import milo_typed', {'milo-typed': {version: '1.0.0', sha256: undefined}}));

      expect(result.packageFailures).toEqual([{ecosystem: 'pypi', name: 'milo-typed', reason}]);
      expect(lookup).not.toHaveBeenCalled();
    }
  );

  it('lists every pin when no cell imports one, and none when a failed check cannot tell', async () => {
    const tools = createPythonPackageTools(wheelFetch([]));
    const idle = await tools.prepare(
      await notebook('x = 1', {'milo-typed': PIN, 'other-project': OTHER_PIN})
    );
    const failed = await tools.prepare(
      await notebook('import milo_typed', {'milo-typed': {version: '1.0.0', sha256: undefined}})
    );

    expect(idle.unimportedRoots).toEqual(['milo-typed', 'other-project']);
    expect(failed.packageFailures).not.toEqual([]);
    expect(failed.unimportedRoots).toBeUndefined();
  });
});

async function notebook(
  source: string,
  roots: Readonly<Record<string, LockEntry>> = {},
  closure: Readonly<Record<string, LockEntry>> = {}
): Promise<Notebook> {
  const resolved: Record<string, LockEntry> = Object.fromEntries(
    Object.entries(closure).map(([name, pin]) => [
      name,
      Object.hasOwn(roots, name) ? {...pin, isRoot: true} : pin
    ])
  );
  if (Object.keys(resolved).length > 0 && Object.values(resolved).every(pin => pin.sha256 !== undefined)) {
    const closureSha256 = await computePythonClosureDigest(new Map(Object.entries(resolved)));
    for (const [name, pin] of Object.entries(resolved)) {
      if (pin.isRoot) {
        resolved[name] = {...pin, closureSha256};
      }
    }
  }
  return {
    title: '',
    summary: '',
    preview: undefined,
    frontMatter: {},
    references: '',
    cells: [
      {name: 'values', language: 'py', source, read: undefined, classes: [], attributes: [], shell: undefined}
    ],
    lock: {
      packages: {pypi: roots},
      resolved: {pypi: resolved},
      kept: {}
    }
  };
}

function bytes(variant: keyof typeof FIXTURES): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(FIXTURES[variant].bytes), character => character.charCodeAt(0));
}

function wheel(name: string, variant: keyof typeof FIXTURES = 'valid', version = '1.0.0'): PythonWheel {
  return {
    name,
    version,
    sha256: FIXTURES[variant].sha256,
    url: `https://files.pythonhosted.org/${name}-${version}-py3-none-any.whl`
  };
}

function resolved(
  wheels: readonly PythonWheel[],
  pyodide: PythonPackageResolution['pyodide'] = []
): PythonPackageResolution {
  return {
    wheels: wheels.map(entry => ({
      ...entry,
      bytes: bytes(readVariant(entry.sha256))
    })),
    pyodide
  };
}

function wheelFetch(wheels: readonly PythonWheel[], substitute?: keyof typeof FIXTURES) {
  return vi.fn<typeof fetch>(async input => {
    const url = input instanceof Request ? input.url : String(input);
    const artifact = wheels.find(entry => entry.url === url);
    if (artifact !== undefined) {
      return new Response(bytes(substitute ?? readVariant(artifact.sha256)));
    }
    const release = wheels.find(entry => url === `https://pypi.org/pypi/${entry.name}/${entry.version}/json`);
    if (release !== undefined) {
      return new Response(
        JSON.stringify({
          info: {version: release.version},
          urls: [
            {
              filename: `${release.name}-${release.version}-py3-none-any.whl`,
              url: release.url,
              packagetype: 'bdist_wheel',
              digests: {sha256: release.sha256}
            }
          ]
        }),
        {headers: {'Content-Type': 'application/json'}}
      );
    }
    throw new Error(`Unexpected network request: ${url}`);
  });
}

function readVariant(sha256: string): keyof typeof FIXTURES {
  const variant = (Object.keys(FIXTURES) as (keyof typeof FIXTURES)[]).find(
    name => FIXTURES[name].sha256 === sha256
  );
  return variant ?? 'wrongModule';
}
