import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it, vi} from 'vite-plus/test';

import {createCompileTools, readCompilers} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {computeBaseFiles} from '#/notebookProgram.ts';
import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import type {TypeScriptChecker} from '#/types/compile.ts';
import type {TypeScriptStubs} from '#/types/python.ts';

/*
 * Constants.
 */

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

const UNUSED_CHECKER: TypeScriptChecker = {
  startSession: () => {
    throw new Error('Expected no TypeScript session.');
  }
};

const LIB_RESPONSES = {
  'HEAD https://esm.sh/lib?target=es2022': {headers: {'x-esm-path': '/lib@2.0.0/es2022/lib.mjs'}},
  'HEAD https://esm.sh/lib@1.0.0?target=es2022': {}
};

/*
 * Tests.
 */

describe('checkTypeScript', () => {
  it('refreshes transitive import faces from current source rather than the previous check', async () => {
    const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
    const startSession = vi.fn(checker.startSession);
    const compilers = readCompilers(createCompileTools({startSession}, createFakeFetch({})));
    const base = computeBaseFiles({packages: new Map(), declarationFiles: new Map(), revision: ''});
    const files = new Map([['/notebook/cells/source.ts', 'export const data = {old:1};']]);
    try {
      expect((await compilers.checkTypeScript(base, files)).diagnostics).toEqual([]);
      files.set(
        '/notebook/cells/forward.ts',
        "import {data} from 'cell:source'; export const derived = data;"
      );
      files.set('/notebook/cells/reader.ts', "import {derived} from 'cell:forward'; derived.old = 2;");
      expect(
        (await compilers.checkTypeScript(base, files)).diagnostics.map(diagnostic => diagnostic.code)
      ).toEqual([2540]);
      files.set('/notebook/cells/source.ts', 'export const data = {next:{n:1}};');
      files.set('/notebook/cells/reader.ts', "import {derived} from 'cell:forward'; derived.next.n = 2;");
      const checked = await compilers.checkTypeScript(base, files);
      expect(checked.diagnostics.map(diagnostic => diagnostic.code)).toEqual([2540]);
      expect(checked.diagnostics[0]?.fileName).toBe('/notebook/cells/reader.ts');
    } finally {
      for (const result of startSession.mock.results) {
        if (result.type === 'return') {
          result.value.dispose();
        }
      }
    }
  });
});

describe('checkImportDiscovery', () => {
  it('keeps language requests on the checked notebook while discovery reads another program', async () => {
    const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
    const startSession = vi.fn(checker.startSession);
    const fetchFile = vi.fn(createFakeFetch({}));
    const compilers = readCompilers(createCompileTools({startSession}, fetchFile));
    const path = '/notebook/cells/current.tsx';
    const libraryPath = '/notebook/cells/library.ts';
    const source = "import {total} from 'cell:library';\nexport const doubled = total * 2;";
    const files = new Map([
      [path, source],
      [libraryPath, 'export const total = 2;']
    ]);
    const base = computeBaseFiles({packages: new Map(), declarationFiles: new Map(), revision: ''});
    const position = {line: 1, character: 'export const doubled = '.length + 1};
    const readLanguage = () =>
      compilers.askTypeScript(
        open => open,
        (session, open) => ({
          files: new Map(open),
          hover: session.hover(path, position),
          definitions: session.definition(path, position)
        })
      );

    await compilers.checkTypeScript(base, files);
    const before = readLanguage();
    const discoveryFiles = new Map([
      [path, "import type {ReactNode} from 'typerion:react';\nexport const box = <div>Hi</div>;"]
    ]);

    const discovery = await compilers.checkImportDiscovery(discoveryFiles);
    const during = readLanguage();
    await compilers.checkImportDiscovery(discoveryFiles);
    await compilers.checkTypeScript(base, files);

    expect(before.hover?.contents.value).toContain('total');
    expect(before.definitions.map(location => location.path)).toEqual([libraryPath]);
    expect(during).toEqual(before);
    expect(readLanguage()).toEqual(before);
    expect(
      discovery.diagnostics.some(
        diagnostic => diagnostic.code === 2307 && diagnostic.text.includes("'typerion:react'")
      )
    ).toBe(true);
    expect(discovery.emitted.get('/notebook/out/cells/current.js')).toContain('react/jsx-runtime');
    expect(fetchFile).not.toHaveBeenCalled();
    for (const result of startSession.mock.results) {
      if (result.type === 'return') {
        result.value.dispose();
      }
    }
  });

  it('closes previous discovery files without changing the reusable discovery session', async () => {
    const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
    const startSession = vi.fn(checker.startSession);
    const compilers = readCompilers(createCompileTools({startSession}, createFakeFetch({})));
    const library = '/notebook/cells/library.ts';
    await compilers.checkImportDiscovery(new Map([[library, 'export const total = 2;']]));

    const check = await compilers.checkImportDiscovery(
      new Map([
        [
          '/notebook/cells/current.tsx',
          "import {total} from 'cell:library';\nexport const box = <div>{total}</div>;"
        ]
      ])
    );

    expect(startSession).toHaveBeenCalledTimes(1);
    expect(
      check.diagnostics.some(
        diagnostic => diagnostic.code === 2307 && diagnostic.text.includes("'cell:library'")
      )
    ).toBe(true);
    for (const result of startSession.mock.results) {
      if (result.type === 'return') {
        result.value.dispose();
      }
    }
  });

  it('keeps discovery after a request failure, but disposes and recreates it after a crash', async () => {
    const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
    const startSession = vi.fn(checker.startSession);
    const compilers = readCompilers(createCompileTools({startSession}, createFakeFetch({})));
    const files = new Map([['/notebook/cells/current.tsx', 'export const value = 1;']]);
    await compilers.checkImportDiscovery(files);
    const first = startSession.mock.results[0];
    if (first.type !== 'return') {
      throw new Error('Expected a discovery session.');
    }
    const check = vi.spyOn(first.value, 'check');
    check.mockRejectedValueOnce(new Error('Request failed'));

    await expect(compilers.checkImportDiscovery(files)).rejects.toThrow('Request failed');
    await compilers.checkImportDiscovery(files);
    expect(startSession).toHaveBeenCalledTimes(1);

    const dispose = vi.spyOn(first.value, 'dispose');
    vi.spyOn(first.value, 'readHasCrashed').mockReturnValue(true);
    check.mockRejectedValueOnce(new Error('Session crashed'));

    await expect(compilers.checkImportDiscovery(files)).rejects.toThrow('Session crashed');
    expect(dispose).toHaveBeenCalledTimes(1);
    const recovered = await compilers.checkImportDiscovery(files);
    expect(recovered.diagnostics).toEqual([]);
    expect(recovered.emitted.get('/notebook/out/cells/current.js')).toContain('value');
    expect(startSession).toHaveBeenCalledTimes(2);
    const replacement = startSession.mock.results[1];
    if (replacement.type === 'return') {
      replacement.value.dispose();
    }
  });
});

describe('readTypeAcquisition', () => {
  it('starts over when the lock moves a version already acquired, so two versions never meet', async () => {
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(LIB_RESPONSES))
    );
    const unlocked = readTypeAcquisition(new Map(), []);
    await unlocked.acquire(['lib']);

    const locked = readTypeAcquisition(new Map([['lib', '1.0.0']]), []);
    await locked.acquire(['lib']);

    expect(unlocked.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@2.0.0?target=es2022');
    expect(locked.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@1.0.0?target=es2022');
  });

  it("gives a notebook without a lock the newest version, after another notebook's lock pinned one", async () => {
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(LIB_RESPONSES))
    );
    await readTypeAcquisition(new Map([['lib', '1.0.0']]), []).acquire(['lib']);

    const unlocked = readTypeAcquisition(new Map(), []);
    await unlocked.acquire(['lib']);

    expect(unlocked.getPackages().get('lib')?.moduleUrl).toBe('https://esm.sh/lib@2.0.0?target=es2022');
  });

  it('starts over for a notebook that writes a package a full acquisition lacks, and only then', async () => {
    const names = Array.from({length: 9}, (_, index) => `big${index}`);
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(computeLargePackages(names)))
    );
    const full = readTypeAcquisition(new Map(), names);
    await full.acquire(names);

    expect(readTypeAcquisition(new Map(), names)).toBe(full);
    expect(readTypeAcquisition(new Map(), ['other'])).not.toBe(full);
  });

  it('keeps what it acquired while the lock agrees', async () => {
    const {readTypeAcquisition} = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch(LIB_RESPONSES))
    );
    const first = readTypeAcquisition(new Map(), []);
    await first.acquire(['lib']);

    expect(readTypeAcquisition(new Map([['lib', '2.0.0']]), [])).toBe(first);
  });
});

describe('Python package ownership', () => {
  it('does not load Python compilers or resolve packages for TypeScript and Markdown drafts', async () => {
    const fetchFile = vi.fn(createFakeFetch({}));
    const loadPython = vi.fn(async () => {
      throw new Error('Expected no Python checker.');
    });
    const loadResolver = vi.fn(async () => {
      throw new Error('Expected no Python package resolver.');
    });
    const compilers = readCompilers(createCompileTools(UNUSED_CHECKER, fetchFile, loadPython, loadResolver));
    const notebook = readNotebook('```ts {#code}\nexport const value = 1;\n```\n\nA note.\n');

    await compilers.preparePythonPackages(notebook);
    await compilers.checkPython(notebook);
    expect(fetchFile).not.toHaveBeenCalled();
    expect(loadPython).not.toHaveBeenCalled();
    expect(loadResolver).not.toHaveBeenCalled();
  });

  it('owns wheel source contents and both Python lock tables before reusing inferred types', async () => {
    const checker = await loadPythonChecker(await readFile(new URL('./vendor/ty/ty.wasm', import.meta.url)));
    const check = vi.fn(checker.check);
    const compilers = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch({}), async () => ({...checker, check}))
    );
    const draft = readNotebook(
      '```py {#producer}\nfrom captions import caption\nvalue = caption()\n__all__ = ["value"]\n```\n'
    );
    const pin = {version: '1.0.0', sha256: 'a'.repeat(64)};
    const notebook: Notebook = {
      ...draft,
      lock: {...draft.lock, packages: {pypi: {captions: pin}}, resolved: {pypi: {captions: pin}}}
    };
    const sources = new Map([['captions.py', 'def caption() -> str:\n    return "hello"\n']]);

    const original = await compilers.checkPython(notebook, sources);
    expect(original.get('producer')?.get('value')).toBe('string');
    await compilers.checkPython(notebook, new Map(sources));
    expect(check).toHaveBeenCalledTimes(1);

    sources.set('captions.py', 'def caption() -> bool:\n    return True\n');
    const changed = await compilers.checkPython(notebook, sources);
    expect(changed.get('producer')?.get('value')).toBe('boolean');
    expect(check).toHaveBeenCalledTimes(2);

    for (const table of ['packages', 'resolved'] as const) {
      const edited: Notebook = {
        ...notebook,
        lock: {
          ...notebook.lock,
          [table]: {pypi: {captions: {...pin, sha256: 'b'.repeat(64)}}}
        }
      };
      expect(compilers.readPythonTypes(edited)).toBeUndefined();
    }
    const editedCell: Notebook = {
      ...notebook,
      cells: notebook.cells.map(cell => ({...cell, source: `${cell.source}\nvalue = False`}))
    };
    expect(compilers.readPythonTypes(editedCell)).toBeUndefined();

    sources.clear();
    expect((await compilers.checkPython(notebook, sources)).get('producer')?.get('value')).toBeUndefined();
    expect(check).toHaveBeenCalledTimes(3);
    expect(original.get('producer')?.get('value')).toBe('string');
  });

  it("keeps a check with TypeScript's stubs beside one without, and checks again only when a stub changes", async () => {
    const checker = await loadPythonChecker(await readFile(new URL('./vendor/ty/ty.wasm', import.meta.url)));
    const check = vi.fn(checker.check);
    const compilers = readCompilers(
      createCompileTools(UNUSED_CHECKER, createFakeFetch({}), async () => ({...checker, check}))
    );
    const notebook = readNotebook(
      '```ts {#readings}\nexport const peak = 1;\n```\n\n```py {#use}\nfrom cell.readings import peak\nvalue = peak\n__all__ = ["value"]\n```\n'
    );
    const sources = new Map<string, string>();
    const stubs = (type: string): TypeScriptStubs =>
      new Map([['cell.readings', {stub: `peak: ${type}\n`, code: []}]]);

    await compilers.checkPython(notebook, sources);
    const stubbed = await compilers.checkPython(notebook, sources, new Map(), stubs('float'));
    await compilers.checkPython(notebook, sources);
    await compilers.checkPython(notebook, sources, new Map(), stubs('float'));
    expect(check).toHaveBeenCalledTimes(2);
    expect(stubbed.get('use')?.get('value')).toBe('number');

    const changed = await compilers.checkPython(notebook, sources, new Map(), stubs('str'));
    expect(check).toHaveBeenCalledTimes(3);
    expect(changed.get('use')?.get('value')).toBe('string');
  });
});

/*
 * Helpers.
 */

/** Packages whose one declaration file is nearly as large as a file may be, so nine pass all ceilings. */
function computeLargePackages(names: readonly string[]): Record<string, FakeResponse> {
  const text = 'x'.repeat(7_900_000);
  return Object.fromEntries(
    names.flatMap(name => [
      [
        `HEAD https://esm.sh/${name}?target=es2022`,
        {
          headers: {
            'x-esm-path': `/${name}@1.0.0/es2022/${name}.mjs`,
            'x-typescript-types': `https://esm.sh/${name}@1.0.0/index.d.ts`
          }
        }
      ],
      [`GET https://esm.sh/${name}@1.0.0/index.d.ts`, {text}]
    ])
  );
}

function readNotebook(body: string): Notebook {
  const read = readNotebookFile(`---\ntyperion: 1\n---\n${body}`);
  if (read.notebook === undefined) {
    throw new Error('Expected a valid notebook fixture.');
  }
  return read.notebook;
}
