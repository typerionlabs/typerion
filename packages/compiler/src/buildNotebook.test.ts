import {readdirSync, readFileSync} from 'node:fs';
import {readFile} from 'node:fs/promises';

import {mapCellSourceRange, readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {CellPosition, LockEntry, Notebook} from '@typerionlabs/format';
import {beforeAll, describe, expect, it, vi} from 'vite-plus/test';
import type {Mock} from 'vite-plus/test';

import {buildNotebook, listStoppedCells} from '#/buildNotebook.ts';
import {createCompileTools} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import type {FakeResponse} from '#/fakeFetch.fixture.ts';
import {answerLanguageQuestion} from '#/languageService.ts';
import {loadCompileTools} from '#/node.ts';
import {publishImportNotebook, readImportNotebook} from '#/notebookImports.fixture.ts';
import {loadPythonChecker} from '#/pythonChecker/pythonChecker.ts';
import {computePythonClosureDigest} from '#/pythonLock.ts';
import {checkStopsPublish} from '#/runProblems.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';
import type {BuildResult, DependencyResolution, DependencyResolver} from '#/types/compile.ts';
import type {PythonChecker} from '#/types/python.ts';

vi.mock('@typerionlabs/python/distribution', () => ({
  readPyodideDistribution: vi.fn().mockResolvedValue({
    lock: {},
    packages: new Map(),
    modules: new Set()
  })
}));

/*
 * Types.
 */

type Expected = {
  readonly problems: readonly unknown[];
  readonly packages?: {
    readonly moduleUrls: Readonly<Record<string, string>> | undefined;
    readonly lockAdditions: unknown;
    readonly failures: readonly unknown[];
  };
};

/*
 * Constants.
 */

const FIXTURES = new URL('../fixtures/', import.meta.url);

const FILE_SUFFIX = '.typerion.md';

const CASES = readdirSync(FIXTURES)
  .filter(name => name.endsWith(FILE_SUFFIX))
  .map(name => name.slice(0, -FILE_SUFFIX.length));

/** The nodes the fixtures import, as the library would resolve them. */
const NODES: ReadonlyMap<string, DependencyResolution> = new Map([
  ['typerion:constants/physics', {kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'}],
  ['typerion:physics/broken', {kind: 'found', source: "export const g: number = '9.8';\n"}],
  ['typerion:physics/offline', {kind: 'failed', reason: 'the library is out of reach.'}]
]);

/**
 * Recorded esm.sh responses beside synthetic React declarations and an outage, so builds never depend
 * on the network.
 */
const ESM_SH_RESPONSES: Readonly<Record<string, FakeResponse>> = {
  ...(JSON.parse(readFileSync(new URL('esm-sh.responses.json', FIXTURES), 'utf8')) as Record<
    string,
    FakeResponse
  >),
  'HEAD https://esm.sh/registry-down?target=es2022': {status: 503}
};

const PYTHON_WHEEL_URL = 'https://packages.example/milo_typed-1.0.0-py3-none-any.whl';
const PYTHON_WHEEL_FIXTURES: Readonly<
  Record<'valid' | 'wrongModule', {readonly bytes: string; readonly sha256: string}>
> = JSON.parse(readFileSync(new URL('python-wheels.json', FIXTURES), 'utf8'));

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);
const TY_WASM_URL = new URL('./vendor/ty/ty.wasm', import.meta.url);

/** Past the ceiling on one declaration file's size. */
const TOO_LARGE_BYTES = 8_000_001;

/**
 * The fixtures no cell of which can run: one imports a notebook that failed to load, and one a package
 * that did. Every other fixture's errors are its cells' own, which stop only those cells.
 */
const REFUSED_CASES: ReadonlySet<string> = new Set(['constants-import', 'npm-package-problems']);

const resolveNode: DependencyResolver = specifier =>
  Promise.resolve(NODES.get(specifier) ?? {kind: 'missing'});

/*
 * Tests.
 */

// Shuffled, since the cases share one compiler as a run of `check` does, and no case may depend on
// what an earlier one left in it.
describe.shuffle('buildNotebook', () => {
  // `let` because the compiler loads once, and the cases share its session, as a run of `check` does.
  let tools: CompileTools;

  beforeAll(async () => {
    tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
  });

  it('words a Lua read of a cell below, or of itself, as it words a TypeScript import', async () => {
    const notebook = readFencedNotebook([
      '```lua {#trace}\nlocal angle = require("cell.paint").angle\nlocal same = require("cell.trace")\nreturn {doubled = angle * 2, same = same}\n```',
      "```ts {#paint}\nimport {doubled} from 'cell:trace';\nexport const angle = 30 + doubled;\n```"
    ]);

    const {problems} = await buildNotebook(tools, notebook, resolveNode);

    expect(problems.map(({message}) => message)).toEqual([
      'Cell `paint` is below this one. A cell imports only the cells above it.',
      "A cell can't import itself."
    ]);
  });

  it('checks R data-frame readers against retained columns after reopening the notebook', async () => {
    const notebook = readFencedNotebook([
      "```r {#planets}\n#' @export\nrows <- data.frame(name = c('Mars', 'Venus'), mass = c(0.107, 0.815))\n```",
      "```ts {#reader}\nimport {rows} from 'cell:planets';\nconst names: readonly string[] = rows.map(row => row.name);\nconst masses: readonly string[] = rows.map(row => row.mass);\n```"
    ]);
    const before = await buildNotebook(tools, notebook, resolveNode);
    expect(before.problems.some(problem => problem.message.includes('unknown'))).toBe(true);
    const retained = {
      ...notebook,
      cells: notebook.cells.map(cell => {
        if (cell.language !== 'r') {
          return cell;
        }
        return {...cell, shares: [{name: 'rows', type: '{"name":string;"mass":number}[]'}]};
      })
    };
    const reopened = readNotebookFile(writeNotebookFile(retained)).notebook;
    if (reopened === undefined) {
      throw new Error('The retained R declaration did not reopen.');
    }
    const after = await buildNotebook(tools, reopened, resolveNode);
    expect(after.problems).toMatchObject([{cell: 'reader', code: 'ts2322'}]);
    expect(after.problems[0].message).toContain('number[]');
    expect(listStoppedCells(after.problems)).toEqual(new Set());
  });

  it('rechecks Python imports when an R run supplies vector types without changing the source', async () => {
    const notebook = readFencedNotebook([
      "```r {#scores}\n#' @export\nscores <- c(1.5, 2.5)\n```",
      '```python {#reader}\nfrom cell.scores import scores\nlabel: str = scores\n```'
    ]);
    const before = await buildNotebook(tools, notebook, resolveNode);
    expect(before.problems).toEqual([]);
    const typed = {
      ...notebook,
      cells: notebook.cells.map(cell => {
        if (cell.language !== 'r') {
          return cell;
        }
        return {...cell, shares: [{name: 'scores', type: '(number)[]'}]};
      })
    };
    const after = await buildNotebook(tools, typed, resolveNode);
    expect(after.problems).toMatchObject([{cell: 'reader', severity: 'error'}]);
    expect(after.problems[0].message).toContain('list[float]');
  });

  it("words an R read of an unshared name as the run does, leaving out a TypeScript function R can't read", async () => {
    const read = readNotebookFile(
      [
        '---\ntyperion: 1\n---\n',
        '```ts {#source}\nexport const value = 1;\nexport function describe() {\n  return value;\n}\n```\n',
        '```r {#reader}\nx <- cell.source::hidden\n```\n'
      ].join('\n')
    );
    if (read.notebook === undefined) {
      throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
    }

    const result = await buildNotebook(tools, read.notebook, resolveNode);

    expect(result.problems.filter(problem => problem.code === 'r-unshared')).toMatchObject([
      {cell: 'reader', message: 'cell.source shares value. Export a name from that cell to share it.'}
    ]);
  });

  it('says why a TypeScript cell cannot import a Python or R function, and offers no fix that would share it', async () => {
    const build = async (owner: string, reader: string) => {
      const read = readNotebookFile(
        `---\ntyperion: 1\n---\n\n${owner}\n\n\`\`\`ts {#cell-3}\n${reader}\n\`\`\`\n`
      );
      if (read.notebook === undefined) {
        throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
      }
      return (await buildNotebook(tools, read.notebook, resolveNode)).problems;
    };
    const python = (definition: string) =>
      `\`\`\`py {#cell-1}\n${definition}\nfactor = 3\n__all__ = ['scale', 'factor']\n\`\`\``;
    const pythonSentence =
      '`scale` in cell-1 is Python code, such as a function or a class, and only data crosses between Python and TypeScript cells. Share what it computes instead.';
    const reader = "import {scale, factor} from 'cell:cell-1';\nconsole.log(scale, factor);";

    for (const definition of ['scale = lambda x: x * 2', 'def scale(x):\n    return x * 2']) {
      const problems = await build(python(definition), reader);
      expect(problems).toMatchObject([{cell: 'cell-3', severity: 'error', message: pythonSentence}]);
      expect(problems[0]).not.toHaveProperty('fixes');
    }
    expect(
      await build(
        '```r {#cell-1 shares="double_it:R"}\n#\' @export\ndouble_it <- function(x) x * 2\n```',
        "import {double_it} from 'cell:cell-1';\nconsole.log(double_it);"
      )
    ).toMatchObject([
      {
        cell: 'cell-3',
        severity: 'error',
        message:
          '`double_it` in cell-1 is R code or an R object, such as a function or a model, and only data crosses between R and other cells. Share what it computes instead.'
      }
    ]);
  });

  it("notes an R read of a name a cell above shares but this cell doesn't import", async () => {
    const notebook = readFencedNotebook([
      "```r {#setup}\n#' @export\npenguins <- data.frame(mass = 1)\n```",
      '```r {#plot}\nplot(penguins$mass)\n```'
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems).toMatchObject([
      {
        cell: 'plot',
        severity: 'warning',
        code: 'r-unimported',
        message: 'Each cell imports what it uses, so add `penguins <- cell.setup::penguins` in this cell.',
        fixes: [{kind: 'edit', title: 'Import penguins'}]
      }
    ]);
  });

  it("reads a data cell's byName from R as it reads byKey, and names both where a read misses", async () => {
    const notebook = readFencedNotebook([
      '```csv {#planets key=name}\nname,moons\nMercury,0\nSaturn,146\n```',
      '```r {#reader}\nkeyed <- cell.planets::byKey\nnamed <- cell.planets::byName\nmissed <- cell.planets::byNam\n```'
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems.filter(problem => problem.code === 'r-unshared')).toMatchObject([
      {
        cell: 'reader',
        message: 'cell.planets shares byKey, byName, rows. Export a name from that cell to share it.'
      }
    ]);
  });

  it('builds an empty notebook with no emitted cells or problems', async () => {
    const read = readNotebookFile('---\ntyperion: 1\n---\n');
    if (read.notebook === undefined) {
      throw new Error(`Expected an empty notebook to read, not ${read.problems[0].code}.`);
    }
    const result = await buildNotebook(tools, read.notebook, resolveNode);

    expect(result).toMatchObject({problems: [], lockAdditions: {}, packageFailures: []});
    expect(result.built?.javascriptByCell).toEqual(new Map());
    expect(result.built?.moduleUrlByPackage).toEqual(new Map());
    expect(result.built?.definitionPositionsByCell).toEqual(new Map());
    expect(result.built?.valueExportsByCell).toEqual(new Map());
  });

  it('PyPI: checks a full locked wheel without an interpreter or package resolution', async () => {
    const fresh = await loadCompileTools({fetch: createPythonWheelFetch('valid')});
    const notebook = await readLockedPythonWheelNotebook();

    const result = await buildNotebook(fresh, notebook, resolveNode);

    expect(result.problems).toEqual([]);
    expect(result.built?.javascriptByCell.get('use')).toBeDefined();
  });

  it('PyPI: saves a prototype-like authored distribution name without inventing an unsafe key', async () => {
    const source = await readLockedPythonWheelNotebook();
    const pin = source.lock.packages.pypi!['milo-typed']!;
    const root: LockEntry = {...pin, isRoot: true};
    const closureSha256 = await computePythonClosureDigest([['Constructor', root]]);
    const notebook: Notebook = {
      ...source,
      lock: {
        ...source.lock,
        packages: {pypi: {Constructor: pin}},
        resolved: {pypi: {Constructor: {...root, closureSha256}}}
      }
    };
    const fresh = await loadCompileTools({fetch: createPythonWheelFetch('valid', 'constructor')});
    const result = await buildNotebook(fresh, notebook, resolveNode);
    expect(result.problems).toEqual([]);
    expect(result.packageFailures).toEqual([]);

    const saved = writeNotebookFile({
      ...notebook,
      lock: {
        ...notebook.lock,
        packages: {...notebook.lock.packages, ...result.lockUpdates?.packages},
        resolved: {...notebook.lock.resolved, ...result.lockUpdates?.resolved}
      }
    });
    const reopened = readNotebookFile(saved);
    expect(reopened.problems).toEqual([]);
    expect(reopened.notebook?.lock).toEqual(notebook.lock);
  });

  it('PyPI: lists a pin no cell imports, and leaves the list out when the build stops before checking packages', async () => {
    const pinned = await readLockedPythonWheelNotebook();
    const idle = readPythonNotebook([['values', 'import os\n__all__ = []']], 'export const answer = 1;');
    const stopped = readPythonNotebook(
      [['values', 'import os\n__all__ = []']],
      'import {x} from "cell:1bad";\nexport const answer = x;'
    );
    const fresh = await loadCompileTools({fetch: createPythonWheelFetch('valid')});

    const listed = await buildNotebook(fresh, {...idle, lock: pinned.lock}, resolveNode);
    const unchecked = await buildNotebook(fresh, {...stopped, lock: pinned.lock}, resolveNode);

    expect(listed.unimportedPins).toEqual({npm: [], cran: [], pypi: ['milo-typed']});
    expect(unchecked.problems).not.toEqual([]);
    expect(unchecked.unimportedPins).toBeUndefined();
  });

  it('PyPI: lists every pin for a notebook without Python cells, and leaves the list out when the check stops', async () => {
    const pinned = await readLockedPythonWheelNotebook();
    const noPython = readNotebookFile(
      [
        '---',
        'typerion: 1',
        'title: Pins',
        '---',
        '',
        '```ts {#answer}',
        'export const answer = 1;',
        '```',
        ''
      ].join('\n')
    ).notebook;
    if (noPython === undefined) {
      throw new Error('Expected the notebook without Python cells to read.');
    }
    const fresh = await loadCompileTools({fetch: createPythonWheelFetch('valid')});
    const refused = await loadCompileTools({fetch: createPythonWheelFetch('wrongModule')});

    const listed = await buildNotebook(fresh, {...noPython, lock: pinned.lock}, resolveNode);
    const stopped = await buildNotebook(refused, pinned, resolveNode);

    expect(listed.unimportedPins).toEqual({npm: [], cran: [], pypi: ['milo-typed']});
    expect(stopped.packageFailures).not.toEqual([]);
    expect(stopped.unimportedPins).toEqual({npm: [], cran: []});
  });

  it('PyPI: removes a resolved closure after its final authored root is removed', async () => {
    const previous = await readLockedPythonWheelNotebook();
    const source = readPythonNotebook([['values', 'import os\n__all__ = []']], 'export const answer = 1;');
    const notebook: Notebook = {
      ...source,
      lock: {...previous.lock, packages: {pypi: {}}}
    };
    const fresh = await loadCompileTools({fetch: createPythonWheelFetch('valid')});
    const result = await buildNotebook(fresh, notebook, resolveNode);

    expect(result.problems).toEqual([]);
    expect(result.lockUpdates).toEqual({packages: {pypi: {}}, resolved: {pypi: {}}});
  });

  it.each(['wrongModule', 'substituted'] as const)(
    'PyPI: refuses the %s wheel before granting its shared export a type',
    async variant => {
      const fresh = await loadCompileTools({fetch: createPythonWheelFetch(variant)});
      const result = await buildNotebook(fresh, await readLockedPythonWheelNotebook(variant), resolveNode);

      expect(result.built).toBeUndefined();
      const failure = result.packageFailures.find(packageFailure => packageFailure.ecosystem === 'pypi');
      expect(failure?.name).toBe('milo-typed');
      expect(failure?.reason).toContain(variant === 'wrongModule' ? 'milo_typed' : 'SHA-256');
    }
  );

  it.each(['values', 'class'])(
    'Python typed exports: checks source-inferred data in %s without running the cell',
    async cellName => {
      const read = readNotebookFile(
        [
          '---',
          'typerion: 1',
          '---',
          '```py {#' + cellName + '}',
          'def twice(value: int) -> int:',
          '    return value * 2',
          'answer = twice(21)',
          'names = ["milo", "luna"]',
          'lookup = {"milo": 42}',
          'maybe: int | None = None',
          '__all__ = ["answer", "names", "lookup", "maybe"]',
          '```',
          '```ts {#use}',
          `import {answer, names, lookup, maybe} from 'cell:${cellName}';`,
          'export const formatted = answer.toFixed(1);',
          'export const upper = names.map(name => name.toUpperCase());',
          'export const found: number = lookup.milo!;',
          'export const optional: number | null = maybe;',
          'export const doubled = answer * 2;',
          '// @ts-expect-error Python integers cross as numeric values, not text.',
          'const text: string = answer;',
          '// @ts-expect-error The inferred sequence contains text, not numbers.',
          'const numeric: number[] = names;',
          '```'
        ].join('\n')
      );
      if (read.notebook === undefined) {
        throw new Error(`Expected the Python notebook to read, not ${read.problems[0].code}.`);
      }

      const result = await buildNotebook(tools, read.notebook, resolveNode);

      expect(result.problems).toEqual([]);
    }
  );

  it.each([
    "from cell.a import a; b: int = a + 1; __all__ = ['b']",
    "from cell.a import a; b: int = a + 1; __all__ = []; __all__.append('b')",
    "from cell.a import a; b: int = a + 1; __all__ = []; __all__ += ['b']"
  ])('checks a TypeScript reader of Python statements on one line: %s', async source => {
    const notebook = readFencedNotebook([
      '```ts {#a}\nexport const a = 1;\n```',
      `\`\`\`py {#b}\n${source}\n\`\`\``,
      "```ts {#x}\nimport {b} from 'cell:b'; export const x: number = b * 2;\n```"
    ]);
    const result = await buildNotebook(tools, notebook, resolveNode);
    expect(result.problems).toEqual([]);
    expect(result.built?.valueExportsByCell.get('b')).toEqual({names: ['b'], completeness: 'complete'});
  });

  it('explains computed Python exports without proposing a duplicate export', async () => {
    const notebook = readPythonNotebook(
      [['producer', 'b = 2\nnames = ["b"]\n__all__ = names']],
      "import {b} from 'cell:producer'; export const x = b * 2;"
    );
    const result = await buildNotebook(tools, notebook, resolveNode);
    const missing = result.problems.find(problem => problem.kind === 'cell' && problem.cell === 'use');
    expect(missing).toMatchObject({
      kind: 'cell',
      severity: 'error',
      code: expect.stringMatching(/^ts(?:2305|2459)$/)
    });
    expect(missing?.fixes).toBeUndefined();
  });

  it.each(['select 2 as b;', 'SELECT\n2 AS "b"', "select 'a;b' as b"])(
    'checks the fixed rows export for SQL layout: %s',
    async query => {
      const notebook = readFencedNotebook([
        `\`\`\`sql {#query}\n${query}\n\`\`\``,
        "```ts {#use}\nimport {rows} from 'cell:query'; export const count = rows.length;\n```"
      ]);
      expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);
    }
  );

  it('builds every cell beside a cell whose own errors stop it, and names only the stopped cells', async () => {
    const notebook = readFencedNotebook([
      "```ts {#broken}\nexport const count: number = 'many';\n```",
      "```ts {#reads-broken}\nimport {count} from 'cell:broken';\nexport const twice = count * 2;\n```",
      '```csv {#stars types="mass:number"}\nname,mass\nRigel,heavy\n```',
      "```ts {#reads-stars}\nimport {rows} from 'cell:stars';\nexport const total = rows.length;\n```",
      '```sql {#query}\nselect * from cell.mising\n```',
      '```ts {#apart}\nexport const apart = 1;\n```'
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(listStoppedCells(result.problems)).toEqual(new Set(['stars', 'query']));
    expect([...(result.built?.javascriptByCell.keys() ?? [])]).toEqual([
      'broken',
      'reads-broken',
      'stars',
      'reads-stars',
      'query',
      'apart'
    ]);
  });

  it('runs a cell whose only problems are type findings: an options type that refuses a documented property, and an unknown import', async () => {
    const notebook = readFencedNotebook([
      [
        '```ts {#plot}',
        '// Stands in for a chart library whose own options type omits a channel its docs use.',
        'export type BinOptions = {readonly thresholds?: number};',
        'export function binX(outputs: {readonly y: string}, options: BinOptions) {',
        '  return {...outputs, ...options};',
        '}',
        '```'
      ].join('\n'),
      "```ts {#histogram}\nimport {binX} from 'cell:plot';\nexport const mark = binX({y: 'count'}, {thresholds: 20, fill: 'sex'});\n```",
      "```r {#fit}\n#' @export\ncount <- 3\n```",
      "```ts {#doubled}\nimport {count} from 'cell:fit';\nexport const doubled = count * 2;\n```"
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems.map(problem => problem.code)).toEqual(['ts2353', 'ts18046']);
    expect(listStoppedCells(result.problems)).toEqual(new Set());
    expect([...(result.built?.javascriptByCell.keys() ?? [])]).toEqual(['plot', 'histogram', 'doubled']);
    expect(result.problems.every(checkStopsPublish)).toBe(true);
  });

  it("names a value a query reads as a table that isn't one, and reads every list of rows", async () => {
    const notebook = readFencedNotebook([
      [
        '```ts {#planets}',
        "import {signal} from 'typerion:signal';",
        'export const scale = 2;',
        "export const names = ['Mars'];",
        'export const level = signal(1);',
        "export const distances = [{name: 'Mars', au: 1.52}];",
        "export const later = signal([{name: 'Mars'}]);",
        'export const opaque: unknown = [];',
        '```'
      ].join('\n'),
      [
        '```sql {#query}',
        'select * from cell.planets.scale, cell.Planets.names, cell.planets.level,',
        '  cell.planets.distances, cell.planets.later, cell.planets.opaque, cell.planets.scale',
        '```'
      ].join('\n')
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems).toEqual(
      [
        [1, 28],
        [1, 48],
        [1, 68],
        [2, 81]
      ].map(([line, column]) =>
        expect.objectContaining({
          cell: 'query',
          range: expect.objectContaining({line, column}),
          code: 'sql-table'
        })
      )
    );
  });

  it('keeps the independent build when a syntax error leaves one cell without readable emitted JavaScript', async () => {
    const notebook = readFencedNotebook([
      '```ts {#broken}\nexport const broken = ;\n```',
      '```ts {#apart}\nexport const apart = 1;\n```'
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(listStoppedCells(result.problems)).toEqual(new Set(['broken']));
    expect([...(result.built?.javascriptByCell.keys() ?? [])]).toEqual(['apart']);
  });

  it("builds a notebook whose Python cell has a type error, so it runs, but stops a cell that reads a name another doesn't share", async () => {
    const source = (shared: string) =>
      [
        '---',
        'typerion: 1',
        '---',
        '```py {#base-values}',
        'base = 21.0',
        `__all__ = [${shared}]`,
        '```',
        '```py {#derived}',
        'from cell.base_values import base',
        'label: int = "twice"',
        '```'
      ].join('\n');
    const typed = readNotebookFile(source('"base"')).notebook;
    const unshared = readNotebookFile(source('')).notebook;
    if (typed === undefined || unshared === undefined) {
      throw new Error('Expected both Python notebooks to read.');
    }

    const built = await buildNotebook(tools, typed, resolveNode);
    expect(built.problems).toMatchObject([
      {cell: 'derived', severity: 'error', code: 'ty-invalid-assignment'}
    ]);
    expect(listStoppedCells(built.problems)).toEqual(new Set());
    expect(listStoppedCells((await buildNotebook(tools, unshared, resolveNode)).problems)).toEqual(
      new Set(['derived'])
    );
  });

  it('Python typed exports: follows Python imports and replaces types after a source edit', async () => {
    const read = readNotebookFile(
      [
        '---',
        'typerion: 1',
        '---',
        '```py {#base-values}',
        'base = 21.0',
        '__all__ = ["base"]',
        '```',
        '```py {#derived}',
        'from cell.base_values import base',
        'answer = base * 2',
        '__all__ = ["answer"]',
        '```',
        '```ts {#use}',
        "import {answer} from 'cell:derived';",
        'export const shown = answer.toFixed(1);',
        '```'
      ].join('\n')
    );
    if (read.notebook === undefined) {
      throw new Error(`Expected the imported Python notebook to read, not ${read.problems[0].code}.`);
    }
    expect((await buildNotebook(tools, read.notebook, resolveNode)).problems).toEqual([]);

    const edited: Notebook = {
      ...read.notebook,
      cells: read.notebook.cells.map(cell =>
        cell.name === 'base-values' ? {...cell, source: 'base = "milo"\n__all__ = ["base"]\n'} : cell
      )
    };
    const changed = await buildNotebook(tools, edited, resolveNode);

    expect(changed.problems).toMatchObject([{cell: 'use', severity: 'error'}]);
    expect(listStoppedCells(changed.problems)).toEqual(new Set());
    const repaired: Notebook = {
      ...edited,
      cells: edited.cells.map(cell =>
        cell.name === 'use'
          ? {
              ...cell,
              source: "import {answer} from 'cell:derived';\nexport const shown = answer.toUpperCase();"
            }
          : cell
      )
    };
    expect((await buildNotebook(tools, repaired, resolveNode)).problems).toEqual([]);
    const retired: Notebook = {
      ...repaired,
      cells: repaired.cells.filter(cell => cell.name !== 'base-values')
    };
    const missing = await buildNotebook(tools, retired, resolveNode);
    expect(
      missing.problems.some(
        problem => problem.kind === 'cell' && problem.cell === 'use' && problem.severity === 'error'
      )
    ).toBe(true);
    expect(listStoppedCells(missing.problems)).toEqual(new Set());
  });

  it('Python review: keeps inferred types with their owners when keyword cell names swap', async () => {
    const initial = readPythonNotebook(
      [
        ['class', 'value = 42.0\n__all__ = ["value"]'],
        ['return', 'value = "milo"\n__all__ = ["value"]']
      ],
      "import {value} from 'cell:class';\nexport const shown = value.toFixed(1);"
    );
    expect((await buildNotebook(tools, initial, resolveNode)).problems).toEqual([]);
    const renamed: Notebook = {
      ...initial,
      cells: initial.cells.map(cell => {
        if (cell.name === 'class') {
          return {...cell, name: 'return'};
        }
        if (cell.name === 'return') {
          return {...cell, name: 'class'};
        }
        return {...cell, source: cell.source.replace('toFixed(1)', 'toUpperCase()')};
      })
    };

    expect((await buildNotebook(tools, renamed, resolveNode)).problems).toEqual([]);
  });

  it('Python review: preserves explicitly shared underscore names through wildcard imports', async () => {
    const notebook = readPythonNotebook(
      [
        ['producer', '_value = 21.0\n__all__ = ["_value"]'],
        ['consumer', 'from cell.producer import *\nvalue = _value * 2\n__all__ = ["value"]']
      ],
      "import {value} from 'cell:consumer';\nexport const shown = value.toFixed(1);"
    );

    expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);
  });

  it('Python diagnostic placement: preserves authored UTF-16 positions across mixed line endings', async () => {
    const source =
      '# 😀\r\nlabel = "before"\n# before import\rprefix = "😀"; from cell.fetch_users import helper\r\n__all__ = []\n';
    const parsed = readPythonNotebook(
      [
        ['fetch-users', 'helper = 1\n__all__ = []\n'],
        ['consumer', '']
      ],
      'export const ready = true;'
    );
    const notebook: Notebook = {
      ...parsed,
      cells: parsed.cells.map(cell => (cell.name === 'consumer' ? {...cell, source} : cell))
    };

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(notebook.cells.find(cell => cell.name === 'consumer')?.source).toBe(source);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatchObject({
      kind: 'cell',
      cell: 'consumer',
      severity: 'error',
      code: expect.stringMatching(/^py-/)
    });
    expect(result.problems[0]).toMatchObject({
      range: {line: 4, column: 45, endLine: 4, endColumn: 51}
    });
  });

  it.each([
    {
      label: 'abstract sequences',
      python: 'from typing import Sequence\ndef make() -> Sequence[str]:\n    return "milo"\nvalue = make()',
      unsafe: 'value.map(item => item.toUpperCase())',
      safe: 'typeof value === "string" ? value.toUpperCase() : String(value)'
    },
    {
      label: 'abstract mappings',
      python:
        'from typing import Mapping\nfrom types import MappingProxyType\ndef make() -> Mapping[str, float]:\n    return MappingProxyType({"milo": 42.0})\nvalue = make()',
      unsafe: 'value.milo!.toFixed(1)',
      safe: 'String(value)'
    }
  ])(
    'Python review: refuses unsupported number or container assumptions for $label',
    async ({python, unsafe, safe}) => {
      const notebook = readPythonNotebook(
        [['producer', `${python}\n__all__ = ["value"]`]],
        `import {value} from 'cell:producer';\nexport const shown = ${unsafe};`
      );
      const rejected = await buildNotebook(tools, notebook, resolveNode);
      expect(rejected.problems).toEqual(
        expect.arrayContaining([expect.objectContaining({cell: 'use', severity: 'error'})])
      );
      expect(listStoppedCells(rejected.problems)).toEqual(new Set());

      const guarded: Notebook = {
        ...notebook,
        cells: notebook.cells.map(cell =>
          cell.name === 'use' ? {...cell, source: cell.source.replace(unsafe, safe)} : cell
        )
      };
      expect((await buildNotebook(tools, guarded, resolveNode)).problems).toEqual([]);
    }
  );

  it('Python review: types a choice share as the union of its options', async () => {
    const notebook = readPythonNotebook(
      [
        [
          'producer',
          [
            'from typerion.input import choice, multiselect',
            "DAYS = ['Mon', 'Tue']",
            "method = choice(options=['Transit', 'Radial Velocity'], value='Transit')",
            "rest = multiselect(options=DAYS, value=['Mon'])",
            "__all__ = ['method', 'rest']"
          ].join('\n')
        ]
      ],
      [
        "import {method, rest} from 'cell:producer';",
        "export const kinds: readonly ('Transit' | 'Radial Velocity')[] = [method];",
        "export const days: readonly ('Mon' | 'Tue')[] = rest;"
      ].join('\n')
    );

    expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);
  });

  it('Python review: reads an int share as a number, as an author does arithmetic on it', async () => {
    const notebook = readPythonNotebook(
      [
        [
          'producer',
          'order: int = 4\ndef make() -> int:\n    return 2\nsize = make()\n__all__ = ["order", "size"]'
        ]
      ],
      "import {order, size} from 'cell:producer';\nexport const doubled: number = order * 2 + size;"
    );

    expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);
  });

  it('Python review: types a large integer literal as the bigint that crosses the native boundary', async () => {
    const notebook = readPythonNotebook(
      [['producer', 'value = 9007199254740993\n__all__ = ["value"]']],
      "import {value} from 'cell:producer';\nexport const copied: bigint = value;"
    );

    expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);
  });

  it.each([
    {
      label: 'an authored class named date',
      python: 'class date:\n    pass\nvalue = date()',
      unsafe: 'value.getTime()'
    },
    {
      label: 'an authored class named str',
      python: 'class str:\n    pass\nvalue = str()',
      unsafe: 'value.toUpperCase()'
    },
    {
      label: 'a list containing an authored class named date',
      python: 'class date:\n    pass\nvalue = [date()]',
      unsafe: 'value[0]!.getTime()'
    },
    {
      label: 'a dictionary containing an authored class named date',
      python: 'class date:\n    pass\nvalue = {"milo": date()}',
      unsafe: 'value.milo!.getTime()'
    }
  ])('Python identity: refuses false JavaScript guarantees for $label', async ({python, unsafe}) => {
    const notebook = readPythonNotebook(
      [['producer', `${python}\n__all__ = ["value"]`]],
      `import {value} from 'cell:producer';\nexport const shown = ${unsafe};`
    );
    const rejected = await buildNotebook(tools, notebook, resolveNode);

    expect(rejected.problems).toEqual(
      expect.arrayContaining([expect.objectContaining({cell: 'use', severity: 'error'})])
    );
    expect(listStoppedCells(rejected.problems)).toEqual(new Set());
  });

  it('Python identity: preserves actual standard-library dates through containers', async () => {
    const notebook = readPythonNotebook(
      [
        [
          'producer',
          'from datetime import date\nvalue = date(2000, 1, 1)\nvalues = [value]\nlookup = {"milo": value}\n__all__ = ["value", "values", "lookup"]'
        ]
      ],
      "import {value, values, lookup} from 'cell:producer';\nexport const times = [value.getTime(), values[0]!.getTime(), lookup.milo!.getTime()];"
    );

    expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);
  });

  it('Python TypedDict: types a shared value by its fields, reserved names included, and refuses a wrong read', async () => {
    const producer = [
      'from typing import TypedDict',
      'class Planet(TypedDict):',
      '    name: str',
      '    default: str',
      '    delete: bool',
      'earth: Planet = {"name": "Earth", "default": "home", "delete": False}',
      '__all__ = ["Planet", "earth"]'
    ].join('\n');
    const typed = readPythonNotebook(
      [['planets', producer]],
      "import {earth} from 'cell:planets';\nexport const label: string = earth.default.toUpperCase();\nexport const gone: boolean = earth.delete;"
    );
    expect((await buildNotebook(tools, typed, resolveNode)).problems).toEqual([]);

    const wrong = readPythonNotebook(
      [['planets', producer]],
      "import {earth} from 'cell:planets';\nexport const wrong: number = earth.name;"
    );
    const rejected = await buildNotebook(tools, wrong, resolveNode);
    expect(rejected.problems).toMatchObject([{cell: 'use', severity: 'error'}]);
    expect(listStoppedCells(rejected.problems)).toEqual(new Set());
  });

  it('Python TypedDict: replaces a field type after a source edit, without a run', async () => {
    const producer = (annotation: string, value: string): string =>
      [
        'from typing import TypedDict',
        'class Planet(TypedDict):',
        `    name: ${annotation}`,
        `earth: Planet = {"name": ${value}}`,
        '__all__ = ["Planet", "earth"]'
      ].join('\n');
    const notebook = readPythonNotebook(
      [['planets', producer('str', '"Earth"')]],
      "import {earth} from 'cell:planets';\nexport const shown = earth.name.toUpperCase();"
    );
    expect((await buildNotebook(tools, notebook, resolveNode)).problems).toEqual([]);

    const edited: Notebook = {
      ...notebook,
      cells: notebook.cells.map(cell =>
        cell.name === 'planets' ? {...cell, source: producer('list[str]', '["Earth"]')} : cell
      )
    };
    const changed = await buildNotebook(tools, edited, resolveNode);
    expect(changed.problems).toMatchObject([{cell: 'use', severity: 'error'}]);
    expect(listStoppedCells(changed.problems)).toEqual(new Set());
  });

  it('uses Row indexed access, byKey and the names a key or set column derives, without erased blank types', async () => {
    const read = readNotebookFile(
      [
        '---',
        'typerion: 1',
        '---',
        '',
        '```csv {#table key=name set=kind types="weird%20name:number"}',
        'name,kind,"weird name",checked,when',
        'milo,rocky,,yes,2024-01-01',
        'luna,giant,2,,2024-02-29',
        '```',
        '',
        '```csv {#unkeyed}',
        'name,value',
        'milo,1',
        '```',
        '',
        '```csv {#empty key=name set=kind}',
        'name,kind',
        '```',
        '',
        '```csv {#blank-set set=kind}',
        'kind,value',
        ',1',
        '```',
        '',
        '```csv {#clash key=record set="date readonly row"}',
        'record,date,readonly,row,when',
        'milo,x,y,z,2024-01-01',
        '```',
        '',
        '```ts {#use}',
        "import {byKey, rows} from 'cell:table';",
        "import type {Row} from 'cell:table';",
        "import {byKey as emptyByKey} from 'cell:empty';",
        "import type {Row as EmptyRow} from 'cell:empty';",
        "import type {Row as BlankRow} from 'cell:blank-set';",
        '// @ts-expect-error Column types use ordinary Row indexed access.',
        "import type {ColumnTypes} from 'cell:table';",
        "import type {Kind, Name} from 'cell:table';",
        "import {byName} from 'cell:table';",
        '// @ts-expect-error A table without a key has no lookup export.',
        "import {byKey as noKey} from 'cell:unkeyed';",
        '// @ts-expect-error A table without a key has no derived lookup either.',
        "import {byName as noName} from 'cell:unkeyed';",
        "import {byRecord} from 'cell:clash';",
        '// @ts-expect-error A derived name that would shadow a library type the module reads is left out.',
        "import type {Record as ClashRecord} from 'cell:clash';",
        '// @ts-expect-error A derived name that would shadow a library type the module reads is left out.',
        "import type {Date as ClashDate} from 'cell:clash';",
        'const chosen: Row = byKey.milo;',
        "const key: Row['name'] = 'luna';",
        "const kind: Row['kind'] = 'rocky';",
        "const named: Name = 'luna';",
        'const lookedUp: Row = byName.luna;',
        "const kindNamed: Kind = 'giant';",
        'const clashWhen: Date = byRecord.milo.when;',
        "const blank: Row['weird name'] = null;",
        'const checked: boolean = rows[1]!.checked;',
        'const when: Date = rows[0]!.when;',
        '// @ts-expect-error The key keeps its actual value union.',
        "const wrongKey: Row['name'] = 'missing';",
        '// @ts-expect-error The lookup accepts only actual key values.',
        'const wrongLookup: Row = byKey.missing;',
        '// @ts-expect-error The fixed set keeps its actual value union.',
        "const wrongKind: Row['kind'] = 'other';",
        '// @ts-expect-error The derived key type keeps the same union.',
        "const wrongName: Name = 'missing';",
        '// @ts-expect-error The derived set type keeps the same union.',
        "const wrongKindNamed: Kind = 'other';",
        '// @ts-expect-error A numeric column does not accept its source spelling as text.',
        "const wrongNumber: Row['weird name'] = '2';",
        '// @ts-expect-error A blank ordinary value must be handled as `null`.',
        "const required: number = rows[0]!['weird name'];",
        '// @ts-expect-error An empty key domain contains no values.',
        "const emptyKey: EmptyRow['name'] = 'milo';",
        '// @ts-expect-error An empty lookup has no invented keys.',
        'const emptyLookup = emptyByKey.milo;',
        '// @ts-expect-error An empty fixed-set domain contains no values.',
        "const emptySet: EmptyRow['kind'] = 'rocky';",
        "const blankSet: BlankRow['kind'] = null;",
        '// @ts-expect-error A blank fixed set does not widen to arbitrary text.',
        "const inventedSet: BlankRow['kind'] = 'rocky';",
        'export const typed = {chosen, key, kind, named, lookedUp, kindNamed, clashWhen, blank, checked, when, blankSet};',
        '```',
        ''
      ].join('\n')
    );
    if (read.notebook === undefined) {
      throw new Error(`Expected the data API notebook to read, not ${read.problems[0].code}.`);
    }
    const result = await buildNotebook(tools, read.notebook, resolveNode);

    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
  });

  it.each(CASES)('%s', async caseName => {
    const text = readFileSync(new URL(`${caseName}${FILE_SUFFIX}`, FIXTURES), 'utf8');
    const read = readNotebookFile(text);
    if (read.notebook === undefined) {
      throw new Error(`Expected ${caseName} to read, not ${read.problems[0].code}.`);
    }
    const result = await buildNotebook(tools, read.notebook, resolveNode);
    const expected = JSON.parse(
      readFileSync(new URL(`${caseName}.expected.json`, FIXTURES), 'utf8')
    ) as Expected;
    expect(placeInFile(result, read.positions)).toEqual(expected);
    expect(result.built === undefined).toBe(REFUSED_CASES.has(caseName));
  });

  it.each([
    {type: 'number', codes: []},
    {type: 'string', codes: ['ts2322']}
  ])('checks a JSX cell against a resolved node export as $type', async ({type, codes}) => {
    const notebook = readNotebook(
      [
        "import {speedOfLight} from 'typerion:constants/physics';",
        `export const light: ${type} = speedOfLight;`,
        'export const box = <div>{light}</div>;'
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems.map(problem => problem.code)).toEqual(codes);
    if (codes.length === 0) {
      expect(result.built?.javascriptByCell.get('cell-1')).toContain('typerion:constants/physics');
    }
  });

  it.each([
    {value: '42', codes: []},
    {value: "'wrong'", codes: ['ts2322']}
  ])('checks erased JSX node imports with value $value', async ({value, codes}) => {
    const resolve: DependencyResolver = async () => ({
      kind: 'found',
      source: 'export type Quantity = {value: number};'
    });
    const notebook = readNotebook(
      [
        "import type {Quantity} from 'typerion:physics/types';",
        "export type {Quantity} from 'typerion:physics/types';",
        `export const measurement: Quantity = {value: ${value}};`,
        'export const box = <div>{measurement.value}</div>;'
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolve);

    expect(result.problems.map(problem => problem.code)).toEqual(codes);
    if (codes.length === 0) {
      const javascript = result.built?.javascriptByCell.get('cell-1');
      expect(javascript).toBeDefined();
      expect(javascript).not.toContain('typerion:physics/types');
    }
  });

  it('resolves a JSX node re-export and dynamic literal import only once', async () => {
    const resolve = vi.fn(resolveNode);
    const notebook = readNotebook(
      [
        "export {speedOfLight} from 'typerion:constants/physics';",
        "export const load = () => import('typerion:constants/physics');",
        "export const box = <div>{'Ready'}</div>;"
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolve);

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(result.problems).toEqual([]);
    expect(result.built?.javascriptByCell.get('cell-1')).toContain('typerion:constants/physics');
  });

  it('resolves a literal template dynamic import in lexer-unreadable JSX', async () => {
    const notebook = readNotebook(
      [
        'export const load = () => import(`typerion:constants/physics`);',
        "export const box = <div>{'Ready'}</div>;"
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
  });

  it.each([
    "import {moonMass} from 'typerion:physics/offline';",
    "import type {Quantity} from 'typerion:physics/offline';",
    "export {moonMass} from 'typerion:physics/offline';",
    "export type {Quantity} from 'typerion:physics/offline';",
    "export const load = () => import('typerion:physics/offline');"
  ])('positions a failed JSX dependency in %s instead of ts2307', async statement => {
    const notebook = readNotebook(`${statement}\nexport const box = <div>{'Ready'}</div>;`);
    const column = statement.indexOf("'typerion:physics/offline'") + 1;

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.built).toBeUndefined();
    // An import the box doesn't read is also faded, which is apart from where its failure sits.
    expect(result.problems.filter(problem => problem.severity !== 'unused')).toMatchObject([
      {
        kind: 'cell',
        cell: 'cell-1',
        range: {line: 1, column, endLine: 1, endColumn: column + "'typerion:physics/offline'".length},
        severity: 'error',
        code: 'dependency-failed'
      }
    ]);
  });

  it("names a removed import at the import, in its own words, while a mistyped one keeps TypeScript's", async () => {
    const removed = "import {peak} from 'typerion:lab/gone';\nexport const twice = peak * 2;";
    const column = removed.indexOf("'typerion:lab/gone'") + 1;
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/gone' ? {kind: 'removed'} : {kind: 'missing'};

    const gone = await buildNotebook(tools, readNotebook(removed), resolve);
    const typo = await buildNotebook(
      tools,
      readNotebook("import {peak} from 'typerion:lab/gonne';\nexport const twice = peak * 2;"),
      resolve
    );

    expect(gone.problems).toEqual([
      {
        kind: 'cell',
        cell: 'cell-1',
        range: {line: 1, column, endLine: 1, endColumn: column + "'typerion:lab/gone'".length},
        severity: 'error',
        code: 'notebook-import-removed',
        message: 'typerion:lab/gone is no longer available. Remove this import or import another notebook.'
      }
    ]);
    expect(typo.problems).toMatchObject([{code: 'ts2307'}]);
  });

  it("names a Python or R notebook import that isn't there, or is gone, in the cell's own spelling, and says nothing of one that is", async () => {
    const core = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```ts {#base}\nexport const peak = 500;\n```\n'
    );
    const resolve: DependencyResolver = async specifier => {
      if (specifier === 'typerion:lab/core') {
        return {kind: 'notebook', snapshot: core};
      }
      return specifier === 'typerion:lab/gone' ? {kind: 'removed'} : {kind: 'missing'};
    };
    const notebook = readNotebookFile(
      [
        '---\ntyperion: 1\n---\n',
        '```python {#fits}\nfrom typerion.lab.missing import x\nfrom typerion.lab.gone import y\nfrom typerion.lab.core import peak\n```',
        '```r {#plots}\nz <- typerion.handle.milo.nowhere::readings\nw <- typerion.lab.core::peak\n```\n'
      ].join('\n')
    ).notebook;
    if (notebook === undefined) {
      throw new Error('The fixture must read.');
    }

    const result = await buildNotebook(tools, notebook, resolve);

    expect(
      result.problems.map(problem =>
        problem.kind === 'cell'
          ? [problem.cell, problem.range?.line, problem.range?.column, problem.message]
          : [problem.message]
      )
    ).toEqual([
      ['fits', 1, 6, "typerion.lab.missing isn't a notebook you can import."],
      [
        'fits',
        2,
        6,
        'typerion.lab.gone is no longer available. Remove this import or import another notebook.'
      ],
      ['plots', 1, 6, "typerion.handle.milo.nowhere isn't a notebook you can import."]
    ]);
  });

  it("types a Python cell's notebook import by the notebook's Python exports, and flags a wrong use", async () => {
    const fits = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```python {#fits}\npeak = 500.0\nlabel = "milo"\n__all__ = ["peak", "label"]\n```\n'
    );
    const reading = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```python {#base}\nx = 1\n__all__ = ["x"]\n```\n\n```python {#fits}\nfrom cell.base import x\npeak = x\n__all__ = ["peak"]\n```\n'
    );
    const resolve: DependencyResolver = async specifier => {
      if (specifier === 'typerion:@milo/fits') {
        return {kind: 'notebook', snapshot: fits};
      }
      return specifier === 'typerion:lab/reading' ? {kind: 'notebook', snapshot: reading} : {kind: 'missing'};
    };
    const python = async (source: string) => {
      const notebook = readNotebookFile(
        `---\ntyperion: 1\n---\n\n\`\`\`python {#use}\n${source}\n\`\`\`\n`
      ).notebook;
      if (notebook === undefined) {
        throw new Error('The fixture must read.');
      }
      const result = await buildNotebook(tools, notebook, resolve);
      return result.problems.flatMap(problem => (problem.code.startsWith('ty-') ? [problem.message] : []));
    };

    expect(
      await python(
        'import typerion.handle.milo.fits as fits\ntotal = fits.peak + 1\nshout = fits.label.upper()'
      )
    ).toEqual([]);
    expect(await python('from typerion.handle.milo.fits import peak\nshout = peak.upper()')).toEqual([
      expect.stringMatching(/^Object of type `float\*?` has no attribute `upper`/)
    ]);
    expect(await python('from typerion.handle.milo.fits import nope')).toEqual([
      'Module `typerion.handle.milo.fits` has no member `nope` (unresolved-import)'
    ]);
    // Its `cell` imports would name this notebook's cells, so it stays untyped rather than wrong.
    expect(await python('from typerion.lab.reading import peak\nshout = peak.upper()')).toEqual([]);
  });

  it("types a TypeScript cell's import of a notebook whose exports cell is Python", async () => {
    const fits = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```python {#fits}\npeak = 500.0\nlabel = "milo"\n__all__ = ["peak", "label"]\n```\n'
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/fits' ? {kind: 'notebook', snapshot: fits} : {kind: 'missing'};
    const typescript = async (source: string) => {
      const notebook = readNotebookFile(
        `---\ntyperion: 1\n---\n\n\`\`\`ts {#use}\n${source}\n\`\`\`\n`
      ).notebook;
      if (notebook === undefined) {
        throw new Error('The fixture must read.');
      }
      return (await buildNotebook(tools, notebook, resolve)).problems;
    };

    expect(
      await typescript("import {label} from 'typerion:lab/fits';\nexport const shout = label.toUpperCase();")
    ).toEqual([]);
    expect(
      await typescript("import {peak} from 'typerion:lab/fits';\nexport const shout = peak.toUpperCase();")
    ).toMatchObject([{cell: 'use', code: 'ts2339'}]);
  });

  it('preserves a published private TypedDict value through Python re-exports', async () => {
    const source = [
      '---\ntyperion: 1\n---\n',
      '```python {#zone}',
      'from typing import TypedDict',
      'class System(TypedDict):',
      '    host: str',
      '    inner_au: float',
      '    outer_au: float',
      "systems: list[System] = [{'host': 'Sun', 'inner_au': 0.95, 'outer_au': 1.67}]",
      'def warm_distance_au(luminosity: float, kelvin: float) -> float:',
      '    return luminosity / kelvin',
      "__all__ = ['systems', 'warm_distance_au']",
      '```',
      '',
      '```python {#exports}',
      'from cell.zone import systems, warm_distance_au',
      "__all__ = ['warm_distance_au', 'systems']",
      '```'
    ].join('\n');
    const published = await publishImportNotebook(source);
    const consumer = readImportNotebook(
      [
        '---\ntyperion: 1\n---\n',
        '```ts {#reader}',
        "import {systems} from 'typerion:examples/exoplanets';",
        'export const hosts: string[] = systems.slice(0, 1).map(system => system.host);',
        '```'
      ].join('\n')
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:examples/exoplanets'
        ? {kind: 'notebook', snapshot: published}
        : {kind: 'missing'};
    const result = await buildNotebook(tools, consumer, resolve, {imports: 'update'});
    expect(result.problems).toEqual([]);
    const article = readImportNotebook(
      [
        '---\ntyperion: 1\n---\n',
        '```ts {#planet-systems}',
        "import {systems} from 'typerion:examples/exoplanets';",
        'export const planets = systems.slice(0, 5).map(system => ({',
        '  inner_au: Number(system.inner_au.toFixed(3)),',
        '  outer_au: Number(system.outer_au.toFixed(3))',
        '}));',
        '```'
      ].join('\n')
    );
    expect((await buildNotebook(tools, article, resolve, {imports: 'update'})).problems).toEqual([]);
    const wrongField = readImportNotebook(
      "---\ntyperion: 1\n---\n\n```ts {#reader}\nimport {systems} from 'typerion:examples/exoplanets';\nexport const missing = systems.map(system => system.missing);\n```\n"
    );
    expect((await buildNotebook(tools, wrongField, resolve, {imports: 'update'})).problems).toMatchObject([
      {cell: 'reader', code: 'ts2339'}
    ]);
    const pythonCode = readImportNotebook(
      "---\ntyperion: 1\n---\n\n```ts {#reader}\nimport {warm_distance_au} from 'typerion:examples/exoplanets';\nexport const warm = warm_distance_au;\n```\n"
    );
    expect((await buildNotebook(tools, pythonCode, resolve, {imports: 'update'})).problems).toMatchObject([
      {
        cell: 'reader',
        code: 'ts2305',
        message:
          '`warm_distance_au` in typerion:examples/exoplanets is Python code, such as a function or a class, and only data crosses between Python and TypeScript. Import a value it shares instead, or call it from a Python cell.'
      }
    ]);
    const pythonReader = readImportNotebook(
      "---\ntyperion: 1\n---\n\n```python {#reader}\nfrom typerion.examples.exoplanets import warm_distance_au\nwarm = warm_distance_au(1.0, 2.0)\n__all__ = ['warm']\n```\n"
    );
    expect((await buildNotebook(tools, pythonReader, resolve, {imports: 'update'})).problems).toEqual([]);
  });

  it("names an R notebook's code a TypeScript cell imports, and where it can be called", async () => {
    const published = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```r {#fit shares="slope:number fit_line:R"}\n#\' @export\nslope <- 2\n#\' @export\nfit_line <- function(x) x * slope\n```\n'
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/fits' ? {kind: 'notebook', snapshot: published} : {kind: 'missing'};
    const reader = readImportNotebook(
      "---\ntyperion: 1\n---\n\n```ts {#reader}\nimport {fit_line} from 'typerion:lab/fits';\nexport const fit = fit_line;\n```\n"
    );

    expect((await buildNotebook(tools, reader, resolve, {imports: 'update'})).problems).toMatchObject([
      {
        cell: 'reader',
        code: 'ts2305',
        message:
          '`fit_line` in typerion:lab/fits is R code or an R object, such as a function or a model, and only data crosses between R and TypeScript. Import a value it shares instead, or call it from an R cell.'
      }
    ]);
  });

  it("leaves TypeScript's own words for a Python notebook's data it can't import, which is no code", async () => {
    const published = await publishImportNotebook(
      "---\ntyperion: 1\n---\n\n```python {#exports}\ndelete = 1\n__all__ = ['delete']\n```\n"
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/marks' ? {kind: 'notebook', snapshot: published} : {kind: 'missing'};
    const reader = readImportNotebook(
      "---\ntyperion: 1\n---\n\n```ts {#reader}\nimport {delete as removed} from 'typerion:lab/marks';\nexport const mark = removed;\n```\n"
    );

    const {problems} = await buildNotebook(tools, reader, resolve, {imports: 'update'});

    expect(problems.find(problem => problem.code === 'ts2305')?.message).toBe(
      "Module '\"typerion:lab/marks\"' has no exported member 'delete'."
    );
  });

  it('keeps a re-exported value with its defining private class through aliases', async () => {
    const published = await publishImportNotebook(
      [
        '---\ntyperion: 1\n---\n',
        '```python {#zone}',
        'from typing import TypedDict',
        'class System(TypedDict):',
        '    host: str',
        "systems: list[System] = [{'host': 'Sun'}]",
        "__all__ = ['systems']",
        '```',
        '',
        '```python {#relay}',
        'from cell.zone import systems as shared_systems',
        "__all__ = ['shared_systems']",
        '```',
        '',
        '```python {#exports}',
        'from typing import TypedDict',
        'class System(TypedDict):',
        '    count: int',
        'from cell.relay import shared_systems as systems',
        "__all__ = ['systems']",
        '```'
      ].join('\n')
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:examples/exoplanets'
        ? {kind: 'notebook', snapshot: published}
        : {kind: 'missing'};
    const check = async (member: string) =>
      (
        await buildNotebook(
          tools,
          readImportNotebook(
            `---\ntyperion: 1\n---\n\n\`\`\`ts {#reader}\nimport {systems} from 'typerion:examples/exoplanets';\nexport const hosts = systems.map(system => system.${member});\n\`\`\`\n`
          ),
          resolve,
          {imports: 'update'}
        )
      ).problems;
    expect(await check('host')).toEqual([]);
    expect(await check('count')).toMatchObject([{cell: 'reader', code: 'ts2339'}]);
  });

  it("refuses TypeScript code a Python or R cell imports, by the checker's types, and leaves data and the undecided to the run", async () => {
    const peaks = await publishImportNotebook(
      [
        '---\ntyperion: 1\n---\n',
        '```ts {#helpers}\nexport function helper() {\n  return 1;\n}\n```',
        [
          '```ts {#exports}',
          "export * from 'cell:helpers';",
          'export const peak = 500;',
          'export const rows = [{a: 1}];',
          'export const anything: any = 1;',
          'export const unsure: unknown = 1;',
          'export const maybe: number | (() => number) = 1;',
          'export const when = new Date(0);',
          'export const record = {f: () => 1};',
          'export function scale(x: number) {',
          '  return x * 2;',
          '}',
          'export const arrow = (x: number) => x;',
          'export class Model {}',
          '```\n'
        ].join('\n')
      ].join('\n')
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/peaks' ? {kind: 'notebook', snapshot: peaks} : {kind: 'missing'};
    const python =
      'from typerion.lab.peaks import peak, rows, anything, unsure, maybe, when, record, scale, arrow, Model, helper, missing';
    const notebook = readNotebookFile(
      [
        '---\ntyperion: 1\n---\n',
        `\`\`\`python {#reader}\n${python}\n\`\`\``,
        '```r {#plot}\nx <- typerion.lab.peaks::peak + typerion.lab.peaks::scale(2)\n```\n'
      ].join('\n')
    ).notebook;
    if (notebook === undefined) {
      throw new Error('The fixture must read.');
    }

    const result = await buildNotebook(tools, notebook, resolve);
    const code = result.problems.flatMap(problem =>
      problem.kind === 'cell' && problem.code === 'typescript-code-import'
        ? [[problem.cell, problem.range?.column, problem.message]]
        : []
    );

    expect(code).toEqual([
      ...['scale', 'arrow', 'Model', 'helper'].map(name => [
        'reader',
        python.indexOf(` ${name}`) + 2,
        `\`${name}\` in typerion:lab/peaks is TypeScript code, such as a function or a class, and only data crosses between Python and TypeScript. Import a value it shares instead, or call it from a TypeScript cell.`
      ]),
      [
        'plot',
        'x <- typerion.lab.peaks::peak + typerion.lab.peaks::'.length + 1,
        '`scale` in typerion:lab/peaks is TypeScript code, such as a function or a class, and only data crosses between R and TypeScript. Import a value it shares instead, or call it from a TypeScript cell.'
      ]
    ]);
    expect(listStoppedCells(result.problems)).toEqual(new Set(['reader', 'plot']));
  });

  it("types a Python cell's import of a TypeScript cell's number and record, and flags a wrong use", async () => {
    const notebook = readFencedNotebook([
      "```ts {#readings}\nexport const peak: number = 500.5;\nexport const site = {city: 'Oslo', count: 3};\n```",
      [
        '```python {#use}',
        'from cell.readings import peak, site',
        'total = peak + site["count"]',
        'city = site["city"].upper()',
        'shout = peak.upper()',
        'missing = site["nope"]',
        '```'
      ].join('\n')
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(
      result.problems.map(problem =>
        problem.kind === 'cell' ? [problem.cell, problem.range?.line, problem.code] : [problem.code]
      )
    ).toEqual([
      ['use', 4, 'ty-unresolved-attribute'],
      ['use', 5, 'ty-invalid-key']
    ]);
    expect(result.problems[0]?.message).toMatch(/^Object of type `float` has no attribute `upper`/);
  });

  it("types a data cell's byName as its byKey, so a misspelled key is an error in TypeScript", async () => {
    const notebook = readFencedNotebook([
      '```csv {#planets key=name}\nname,kelvin\nBetelgeuse,3600\nRigel,12100\n```',
      [
        '```ts {#use}',
        "import {byName, type Name} from 'cell:planets';",
        "export const star: Name = 'Rigel';",
        'export const kelvin: number = byName.Rigel.kelvin;',
        'export const typo = byName.Rigell;',
        '```'
      ].join('\n')
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(
      result.problems.map(problem => [
        problem.kind === 'cell' ? problem.range?.line : undefined,
        problem.code
      ])
    ).toEqual([[4, 'ts2551']]);
    expect(result.problems[0]?.message).toContain("Did you mean 'Rigel'?");
  });

  it.each(['byKey', 'byName'])(
    "types a data cell's %s as a typed dict of its keys in Python, so a misspelled key is an error",
    async lookup => {
      const notebook = readFencedNotebook([
        '```csv {#planets key=name}\nname,kelvin\nBetelgeuse,3600\nRigel,12100\n```',
        [
          '```python {#use}',
          `from cell.planets import ${lookup}`,
          `kelvin = ${lookup}['Rigel']['kelvin'] + 1`,
          `typo = ${lookup}['Rigell']`,
          '__all__ = []',
          '```'
        ].join('\n')
      ]);

      const result = await buildNotebook(tools, notebook, resolveNode);

      expect(
        result.problems.map(problem => [
          problem.kind === 'cell' ? problem.range?.line : undefined,
          problem.code
        ])
      ).toEqual([[3, 'ty-invalid-key']]);
      expect(result.problems[0]?.message).toContain('"Rigel"');
    }
  );

  it('refuses a function a Python cell imports from a TypeScript cell once, at its name, and still builds the notebook to run', async () => {
    const python = 'from cell.helpers import scale, peak\ntwice = peak * 2';
    const notebook = readFencedNotebook([
      '```ts {#helpers}\nexport function scale(x: number) {\n  return x * 2;\n}\nexport const peak = 500;\n```',
      `\`\`\`python {#use}\n${python}\n\`\`\``
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems).toEqual([
      {
        kind: 'cell',
        cell: 'use',
        range: {
          line: 1,
          column: python.indexOf('scale') + 1,
          endLine: 1,
          endColumn: python.indexOf('scale') + 1 + 'scale'.length
        },
        severity: 'error',
        code: 'typescript-cell-code-import',
        message:
          '`scale` in cell:helpers is TypeScript code, such as a function or a class, and only data crosses between Python and TypeScript. Import a value it shares instead, or call it from a TypeScript cell.'
      }
    ]);
    expect([...(result.built?.javascriptByCell.keys() ?? [])]).toEqual(['helpers']);
  });

  it("types a Python cell's import of a TypeScript-exports notebook through its stub, and refuses its code once", async () => {
    const peaks = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```ts {#exports}\nexport const peak: number = 500.5;\nexport function scale(x: number) {\n  return x * 2;\n}\n```\n'
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/peaks' ? {kind: 'notebook', snapshot: peaks} : {kind: 'missing'};
    const notebook = readFencedNotebook([
      '```python {#use}\nfrom typerion.lab.peaks import peak, scale\nshout = peak.upper()\n```'
    ]);

    const result = await buildNotebook(tools, notebook, resolve);

    expect(
      result.problems.map(problem =>
        problem.kind === 'cell' ? [problem.range?.line, problem.code] : [problem.code]
      )
    ).toEqual([
      [1, 'typescript-code-import'],
      [2, 'ty-unresolved-attribute']
    ]);
    expect(result.problems[1]?.message).toMatch(/^Object of type `float` has no attribute `upper`/);
  });

  it("says an imported notebook's malformed PyPI pin for its importer, never with its owner's remedy", async () => {
    const fits = await publishImportNotebook(
      '---\ntyperion: 1\n---\n\n```python {#exports}\nimport milo_typed\npeak = 1\n__all__ = ["peak"]\n```\n\n```toml {.lock}\n[pypi]\nmilo-typed = "not a version"\n```\n'
    );
    const resolve: DependencyResolver = async specifier =>
      specifier === 'typerion:lab/fits' ? {kind: 'notebook', snapshot: fits} : {kind: 'missing'};
    const notebook = readNotebookFile(
      "---\ntyperion: 1\n---\n\n```ts {#reader}\nimport {peak} from 'typerion:lab/fits';\nexport const twice = Number(peak) * 2;\n```\n"
    ).notebook;
    if (notebook === undefined) {
      throw new Error('The fixture must read.');
    }

    const result = await buildNotebook(tools, notebook, resolve);

    expect(result.problems).toMatchObject([
      {
        kind: 'notebook',
        code: 'pypi-invalid-pin',
        message:
          "`typerion:lab/fits`: The lock's PyPI version for `milo-typed`, `not a version`, isn't a version, so its Python cells can't run here. Its author needs to fix its lock. Import it again once they have."
      }
    ]);
    expect(result.built).toBeUndefined();
  });

  it("keeps the Python checker's own error for a typerion path that names no notebook", async () => {
    const notebook = readNotebookFile(
      '---\ntyperion: 1\n---\n\n```python {#fits}\nfrom typerion.Lab.core import peak\n```\n'
    ).notebook;
    if (notebook === undefined) {
      throw new Error('The fixture must read.');
    }

    const result = await buildNotebook(tools, notebook, async () => ({kind: 'missing'}));

    expect(result.problems).toMatchObject([{kind: 'cell', cell: 'fits', code: 'ty-unresolved-import'}]);
  });

  it('keeps the positioned missing-node error in a JSX cell', async () => {
    const statement = "export {missing} from 'typerion:physics/unknown';";
    const notebook = readNotebook(`${statement}\nexport const box = <div>{'Ready'}</div>;`);
    const column = statement.indexOf("'typerion:physics/unknown'") + 1;

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(listStoppedCells(result.problems)).toEqual(new Set(['cell-1']));
    expect(result.problems).toMatchObject([
      {
        kind: 'cell',
        cell: 'cell-1',
        range: {line: 1, column, endLine: 1, endColumn: column + "'typerion:physics/unknown'".length},
        severity: 'error',
        code: 'ts2307'
      }
    ]);
  });

  it.each(['@ts-ignore', '@ts-nocheck'])(
    'resolves a runtime JSX node import hidden from diagnostics by %s',
    async directive => {
      const notebook = readNotebook(
        [
          `// ${directive}`,
          "import {speedOfLight} from 'typerion:constants/physics';",
          'export const box = <div>{speedOfLight}</div>;'
        ].join('\n')
      );

      const result = await buildNotebook(tools, notebook, resolveNode);

      expect(result.problems).toEqual([]);
      expect(result.built?.javascriptByCell.get('cell-1')).toContain('typerion:constants/physics');
    }
  );

  it('reports a suppressed runtime JSX dependency failure', async () => {
    const statement = "import {moonMass} from 'typerion:physics/offline';";
    const notebook = readNotebook(
      ['// @ts-nocheck', statement, 'export const box = <div>{moonMass}</div>;'].join('\n')
    );
    const column = statement.indexOf("'typerion:physics/offline'") + 1;

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.built).toBeUndefined();
    expect(result.problems).toMatchObject([
      {
        kind: 'cell',
        cell: 'cell-1',
        range: {line: 2, column, endLine: 2, endColumn: column + "'typerion:physics/offline'".length},
        severity: 'error',
        code: 'dependency-failed'
      }
    ]);
  });

  it('never resolves import lookalikes in JSX text, attributes, strings or comments', async () => {
    const resolve = vi.fn(resolveNode);
    const notebook = readNotebook(
      [
        'export const text = "import fake from \'typerion:physics/string\'";',
        "// import fake from 'typerion:physics/comment'",
        "export const box = <div title=\"import fake from 'typerion:physics/attribute'\">import fake from 'typerion:physics/text'</div>;"
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolve);

    expect(resolve).not.toHaveBeenCalled();
    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
  });

  it.each(['\n', '\r\n'])(
    'diagnoses a missing live name after tilde code, not the literal missing name inside it (%j)',
    async newline => {
      const source = ['~~~text', '[^hidden]: ${insideMissing}', '~~~', 'Live ${outsideMissing}'].join(
        newline
      );
      const result = await buildNotebook(tools, readTextNotebook(source), resolveNode);
      expect(result.problems).toMatchObject([
        {
          kind: 'cell',
          cell: 'caption',
          code: 'ts2304',
          range: {line: 4, column: 8, endLine: 4, endColumn: 22}
        }
      ]);
      expect(result.problems[0].message).toContain('outsideMissing');
    }
  );

  it.each([
    {name: 'list paragraph', source: '- item\n\n    Live ${value}', active: 'value', line: 3, column: 12},
    {
      name: 'list-indented code',
      source: '- item\n\n      ${insideMissing}\n\nLive ${outsideMissing}',
      active: 'outsideMissing',
      line: 5,
      column: 8
    },
    {
      name: 'list fence',
      source: '- ~~~text\n  ${insideMissing}\n  ~~~\n\nLive ${outsideMissing}',
      active: 'outsideMissing',
      line: 5,
      column: 8
    },
    {
      name: 'nested list fence',
      source: '- outer\n  - ~~~text\n    ${insideMissing}\n    ~~~\n\nLive ${outsideMissing}',
      active: 'outsideMissing',
      line: 6,
      column: 8
    },
    {
      name: 'blockquote fence',
      source: '> ~~~text\n> ${insideMissing}\n> ~~~\n\nLive ${outsideMissing}',
      active: 'outsideMissing',
      line: 5,
      column: 8
    },
    {
      name: 'quoted indented code',
      source: '>     ${insideMissing}\n>\nLive ${outsideMissing}',
      active: 'outsideMissing',
      line: 3,
      column: 8
    },
    {
      name: 'note continuation',
      source:
        'See [^n].\n\n[^n]: Winning ${insideMissing}\n    Continued ${alsoInside}\n\nLive ${outsideMissing}',
      active: 'outsideMissing',
      line: 6,
      column: 8
    }
  ])('diagnoses only the active expression in $name', async ({source, active, line, column}) => {
    const result = await buildNotebook(tools, readTextNotebook(source), resolveNode);
    expect(result.problems).toMatchObject([
      {
        kind: 'cell',
        cell: 'caption',
        code: 'ts2304',
        range: {line, column, endLine: line, endColumn: column + active.length}
      }
    ]);
    expect(result.problems[0].message).toContain(`'${active}'`);
  });

  it.each(['~~~text', '```text'])('checks live prose after a note-local fence (%s)', async marker => {
    const source = ['[^n]: note', marker, '', 'Live ${outsideMissing}'].join('\n');
    const result = await buildNotebook(tools, readTextNotebook(source), resolveNode);
    expect(result.problems).toMatchObject([
      {
        kind: 'cell',
        cell: 'caption',
        code: 'ts2304',
        range: {line: 4, column: 8, endLine: 4, endColumn: 22}
      }
    ]);
  });

  it('checks both live names around a new outer fence after a static note', async () => {
    const source = [
      '[^n]: note',
      '~~~text',
      '',
      'Live ${beforeMissing}',
      '~~~',
      '${insideMissing}',
      '~~~',
      '',
      'Live ${afterMissing}'
    ].join('\n');
    const result = await buildNotebook(tools, readTextNotebook(source), resolveNode);
    expect(result.problems).toMatchObject([
      {kind: 'cell', cell: 'caption', code: 'ts2304', range: {line: 4, column: 8, endLine: 4, endColumn: 21}},
      {kind: 'cell', cell: 'caption', code: 'ts2304', range: {line: 9, column: 8, endLine: 9, endColumn: 20}}
    ]);
  });

  it.each(['\n', '\r\n'])(
    'checks live prose after a note-looking line inside an expression (%j)',
    async newline => {
      const expression = ['`start', '[^n]: note', '~~~text', '', '~~~', '`'].join(newline);
      const source = `\${${expression}}${newline}Live \${outsideMissing}`;
      const result = await buildNotebook(tools, readTextNotebook(source), resolveNode);
      expect(result.problems).toMatchObject([
        {
          kind: 'cell',
          cell: 'caption',
          code: 'ts2304',
          range: {line: 7, column: 8, endLine: 7, endColumn: 22}
        }
      ]);
    }
  );
  it.each(['\n', '\r\n'])(
    'checks live prose after a rolled-back reference title and genuine note (%j)',
    async newline => {
      const source = [
        '[ref]: /url',
        '    "${`',
        '[^n]: note',
        '~~~text',
        '',
        'Live ${outsideMissing}',
        '`} .'
      ].join(newline);
      const result = await buildNotebook(tools, readTextNotebook(source), resolveNode);
      expect(result.problems).toMatchObject([
        {
          kind: 'cell',
          cell: 'caption',
          code: 'ts2304',
          range: {line: 6, column: 8, endLine: 6, endColumn: 22}
        }
      ]);
    }
  );
  it('explains Observable viewof without accepting its syntax', async () => {
    const notebook = readFencedNotebook(['```ts {#slider}\nviewof multiplier = 1;\n```']);
    const result = await buildNotebook(tools, notebook, resolveNode);
    expect(result.problems.find(problem => problem.code === 'ts2304')?.message).toBe(
      "Observable’s `viewof` syntax isn’t TypeScript. Add `import {slider} from 'typerion:input'` and read the slider’s value with `.get()`."
    );
    expect(listStoppedCells(result.problems)).toEqual(new Set(['slider']));
  });
});

describe('buildNotebook implicit packages', () => {
  it('uses a hand pin made before any import for both execution and type checking', async () => {
    const tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
    const idle = readFencedNotebook([
      '```ts {#classes}\nexport const value = 1;\n```',
      '```toml {.lock}\n[npm]\nclsx = "2.1.0"\n```'
    ]);
    const before = await buildNotebook(tools, idle, resolveNode);
    expect(before.problems).toEqual([]);
    expect(before.lockAdditions).toEqual({});
    const imported: Notebook = {
      ...idle,
      cells: idle.cells.map(cell => ({
        ...cell,
        source: "import {clsx} from 'clsx';\nexport const value = clsx(1n);"
      }))
    };
    const after = await buildNotebook(tools, imported, resolveNode);
    expect(after.built?.moduleUrlByPackage.get('clsx')).toBe('https://esm.sh/clsx@2.1.0?target=es2022');
    expect(after.problems).toMatchObject([{cell: 'classes', code: 'ts2345'}]);
    expect(after.lockAdditions).toEqual({});
  });

  it('names an unresolved side-effect import at its cell and in the package failure list', async () => {
    const tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
    const result = await buildNotebook(
      tools,
      readNotebook("import 'no-such-package-typerion-zz';"),
      resolveNode
    );
    expect(result.problems).toMatchObject([{cell: 'cell-1', code: 'package-missing', severity: 'error'}]);
    expect(result.packageFailures).toMatchObject([
      {ecosystem: 'npm', name: 'no-such-package-typerion-zz', reason: expect.stringContaining('npm')}
    ]);
    expect(result.built).toBeUndefined();
    expect(result.dependencies?.packages).toMatchObject([
      {
        source: 'npm',
        name: 'no-such-package-typerion-zz',
        cellNames: ['cell-1']
      }
    ]);
  });

  it.each([
    {kind: 'plain', node: "'Hello'", status: 404},
    {kind: 'plain', node: "'Hello'", status: 503},
    {kind: 'JSX', node: "<div>{'Hello'}</div>", status: 404},
    {kind: 'JSX', node: "<div>{'Hello'}</div>", status: 503}
  ])('blocks $kind mount when the renderer responds $status', async ({node, status}) => {
    const tools = await loadCompileTools({
      fetch: createFakeFetch({
        ...ESM_SH_RESPONSES,
        'HEAD https://esm.sh/react-dom/client?target=es2022': {status}
      })
    });
    const statement = "import {mount} from 'typerion:react';";
    const parsed = readNotebook(`${statement}\nmount(${node});`);
    const notebook = {
      ...parsed,
      cells: parsed.cells.map(cell => ({...cell, shell: {html: '<div data-view></div>', css: ''}}))
    };
    const column = statement.indexOf("'typerion:react'") + 1;

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.built).toBeUndefined();
    expect(result.problems).toMatchObject([
      {
        kind: 'cell',
        cell: 'cell-1',
        range: {line: 1, column, endLine: 1, endColumn: column + "'typerion:react'".length},
        severity: 'error',
        code: status === 404 ? 'package-missing' : 'package-unreachable'
      }
    ]);
    expect(result.packageFailures).toMatchObject([{ecosystem: 'npm', name: 'react-dom'}]);
  });

  it.each([
    {node: "'Ready'", codes: []},
    {node: "{label: 'invalid'}", codes: ['ts2353']}
  ])('types an erased JSX built-in import with node $node in fresh tools', async ({node, codes}) => {
    const tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
    const notebook = readNotebook(
      [
        "import type {mount} from 'typerion:react';",
        'export function check(node: Parameters<typeof mount>[0]) { return node; }',
        `check(${node});`,
        "export const box = <div>{check('Ready')}</div>;"
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems.map(problem => problem.code)).toEqual(codes);
    expect(result.lockAdditions).toEqual({
      npm: {
        react: {version: '19.3.1', sha256: undefined},
        'react-dom': {version: '19.3.1', sha256: undefined}
      }
    });
    if (codes.length === 0) {
      expect(result.built?.moduleUrlByPackage.get('react')).toBe('https://esm.sh/react@19.3.1?target=es2022');
    } else {
      expect(listStoppedCells(result.problems)).toEqual(new Set());
    }
  });

  it('does not fetch packages for other built-ins or import-shaped strings and comments', async () => {
    const fetch = vi.fn(createFakeFetch(ESM_SH_RESPONSES));
    const tools = await loadCompileTools({fetch});
    const notebook = readNotebook(
      [
        "import {signal} from 'typerion:signal';",
        'export const count = signal(1);',
        `export const quoted = "import {mount} from 'typerion:react'";`,
        "// import 'not-a-package'"
      ].join('\n')
    );

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems).toEqual([]);
    expect(result.built).toBeDefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('buildNotebook across builds', () => {
  it('keeps checked node types available while a repeated JSX build waits for its resolver', async () => {
    const tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
    const source = [
      "import {speedOfLight} from 'typerion:constants/physics';",
      'export const box = <div>{speedOfLight}</div>;'
    ].join('\n');
    const notebook = readNotebook(source);
    const initial = await buildNotebook(tools, notebook, resolveNode);
    expect(initial.problems).toEqual([]);
    const question = {
      feature: 'hover' as const,
      notebook,
      cell: 'cell-1',
      offset: source.lastIndexOf('speedOfLight') + 1
    };
    const checked = await answerLanguageQuestion(tools, question);
    expect(checked).toMatchObject({
      feature: 'hover',
      value: {markdown: expect.stringContaining('299792458')}
    });
    const entered = createDeferred<void>();
    const released = createDeferred<DependencyResolution>();
    const rebuilding = buildNotebook(tools, notebook, () => {
      entered.resolve();
      return released.promise;
    });
    await entered.promise;

    try {
      expect(await answerLanguageQuestion(tools, question)).toEqual(checked);
    } finally {
      released.resolve({kind: 'found', source: 'export const speedOfLight = 299_792_458;\n'});
      await rebuilding;
    }
  });

  it('asks again, once online, for a JSX runtime that only the check found missing', async () => {
    const isOnline = {value: false};
    const answer = createFakeFetch(ESM_SH_RESPONSES);
    const offlineThenOnline = (async (input: string | URL | Request, init?: RequestInit) => {
      if (!isOnline.value) {
        throw new TypeError('Failed to fetch');
      }
      return answer(input, init);
    }) as typeof fetch;
    const tools = await loadCompileTools({fetch: offlineThenOnline});
    const notebook = readNotebook('export const box = <div className="card">Hi</div>;');

    const offline = await buildNotebook(tools, notebook, resolveNode);
    isOnline.value = true;
    const online = await buildNotebook(tools, notebook, resolveNode);

    expect(offline.problems.map(problem => problem.code)).toContain('package-unreachable');
    expect(online.problems).toEqual([]);
  });

  it.each([403, 503])(
    'keeps a resolved runtime import runnable when its declarations answer %s',
    async status => {
      const requests: string[] = [];
      const isOnline = {value: false};
      const responses = createFakeFetch(
        {
          'HEAD https://esm.sh/lib?target=es2022': {
            headers: {
              'x-esm-path': '/lib@1.0.0/es2022/lib.mjs',
              'x-typescript-types': 'https://esm.sh/lib@1.0.0/index.d.ts'
            }
          },
          'HEAD https://esm.sh/lib@1.0.0?target=es2022': {
            headers: {
              'x-esm-path': '/lib@1.0.0/es2022/lib.mjs',
              'x-typescript-types': 'https://esm.sh/lib@1.0.0/index.d.ts'
            }
          },
          'GET https://esm.sh/lib@1.0.0/index.d.ts': {text: 'export declare function read(): number[];'}
        },
        requests
      );
      const tools = await loadCompileTools({
        fetch: (async (input: Request) =>
          !isOnline.value && input.method === 'GET'
            ? new Response(undefined, {status})
            : responses(input)) as typeof fetch
      });
      const notebook = readNotebook(
        "import {read} from 'lib';\nexport const values = read().map(value => value + 1);"
      );
      const offline = await buildNotebook(tools, notebook, resolveNode);
      expect(offline.problems.map(({severity, code}) => ({severity, code}))).toEqual([
        {severity: 'warning', code: 'package-unreachable'}
      ]);
      expect(offline.packageFailures).toEqual([]);
      expect(offline.built?.moduleUrlByPackage.get('lib')).toBe('https://esm.sh/lib@1.0.0?target=es2022');
      expect(offline.built?.javascriptByCell.get('cell-1')).toContain('read');
      isOnline.value = true;
      const online = await buildNotebook(tools, notebook, resolveNode);
      expect(online.problems).toEqual([]);
      expect(requests).toContain('GET https://esm.sh/lib@1.0.0/index.d.ts');
    }
  );

  it('types a package too large to read as `any` with a warning, never an error', async () => {
    const tools = await loadCompileTools({
      fetch: createFakeFetch({
        'HEAD https://esm.sh/big?target=es2022': {
          headers: {
            'x-esm-path': '/big@1.0.0/es2022/big.mjs',
            'x-typescript-types': 'https://esm.sh/big@1.0.0/index.d.ts'
          }
        },
        'GET https://esm.sh/big@1.0.0/index.d.ts': {
          headers: {'content-length': String(TOO_LARGE_BYTES)}
        }
      })
    });
    const notebook = readNotebook("import {big} from 'big';\n\nexport const value: number = big;");

    const result = await buildNotebook(tools, notebook, resolveNode);

    expect(result.problems.map(problem => `${problem.severity} ${problem.code}`)).toEqual([
      'warning package-types-truncated'
    ]);
    expect(result.built).toBeDefined();
  });

  it('propagates rechecked Python exports through later language crossings and cached questions', async () => {
    const tools = await loadCompileTools({fetch: createFakeFetch(ESM_SH_RESPONSES)});
    const notebook = readFencedNotebook([
      '```csv {#days}\nhigh\n12.5\n```',
      '```py {#cloud}\nfrom cell.days import rows\npoints = [{"high": row["high"]} for row in rows]\n__all__ = ["points"]\n```',
      "```ts {#peak}\nimport {points} from 'cell:cloud';\nexport const high = points[0]!.high;\n```",
      '```py {#scaled}\nfrom cell.peak import high\ndoubled = high * 2\n__all__ = ["doubled"]\n```',
      "```ts {#reader}\nimport {doubled} from 'cell:scaled';\nexport const good: number = doubled;\nexport const bad: string = doubled;\n```"
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);
    expect(result.problems).toMatchObject([{cell: 'reader', code: 'ts2322'}]);
    const reader = notebook.cells.find(cell => cell.name === 'reader')!;
    expect(
      await answerLanguageQuestion(tools, {
        feature: 'hover',
        notebook,
        cell: reader.name,
        offset: reader.source.lastIndexOf('doubled') + 1
      })
    ).toMatchObject({feature: 'hover', value: {markdown: expect.stringContaining('number')}});
  });

  it('checks Python once when no Python cell imports TypeScript', async () => {
    const {tools, check} = await loadCountedCompileTools();
    const notebook = readFencedNotebook([
      '```ts {#readings}\nexport const peak: number = 500.5;\n```',
      '```python {#use}\ntotal = 1 + 1\n```'
    ]);

    await buildNotebook(tools, notebook, resolveNode);

    expect(check).toHaveBeenCalledTimes(1);
  });

  it('checks Python again with the stubs it imports, never on an unchanged rebuild, and anew after a TypeScript edit', async () => {
    const {tools, check} = await loadCountedCompileTools();
    const notebook = readFencedNotebook([
      '```ts {#readings}\nexport const peak: number = 500.5;\n```',
      '```python {#use}\nfrom cell.readings import peak\nshout = peak.upper()\n```'
    ]);
    const edited: Notebook = {
      ...notebook,
      cells: notebook.cells.map(cell =>
        cell.name === 'readings' ? {...cell, source: "export const peak: string = 'milo';"} : cell
      )
    };

    const first = await buildNotebook(tools, notebook, resolveNode);
    expect(check).toHaveBeenCalledTimes(2);
    await buildNotebook(tools, notebook, resolveNode);
    expect(check).toHaveBeenCalledTimes(2);
    const changed = await buildNotebook(tools, edited, resolveNode);

    // The edit changes the draft, so both passes check it again.
    expect(check).toHaveBeenCalledTimes(4);
    expect(first.problems.map(problem => problem.code)).toEqual(['ty-unresolved-attribute']);
    expect(changed.problems).toEqual([]);
  });

  it("leaves out of a TypeScript cell's stub exactly the names the check refuses as code", async () => {
    const {tools, check} = await loadCountedCompileTools();
    const names = ['peak', 'scale', 'Model', 'maybe', 'pending', 'record'];
    const notebook = readFencedNotebook([
      [
        '```ts {#exports}',
        'export const peak = 500;',
        'export function scale(x: number) {',
        '  return x * 2;',
        '}',
        'export class Model {}',
        'export const maybe: number | (() => number) = 1;',
        'export const pending = Promise.resolve(1);',
        'export const record = {f: () => 1};',
        '```'
      ].join('\n'),
      `\`\`\`python {#use}\nfrom cell.exports import ${names.join(', ')}\n\`\`\``
    ]);

    const result = await buildNotebook(tools, notebook, resolveNode);
    const refused = result.problems.flatMap(problem =>
      problem.code === 'typescript-cell-code-import'
        ? [names.find(name => problem.message.startsWith(`\`${name}\``))]
        : []
    );
    const stubs = check.mock.calls.at(-1)?.[3];

    expect(refused).toEqual(['scale', 'Model']);
    expect(stubs?.get('cell.exports')?.code).toEqual(refused);
  });
});

/*
 * Helpers.
 */

/**
 * Compile tools as `node.ts` loads them, with the Python checker's `check` counted.
 * @sideEffect Reads and compiles tsrs's and ty's WebAssembly from disk.
 */
async function loadCountedCompileTools(): Promise<{
  readonly tools: CompileTools;
  readonly check: Mock<PythonChecker['check']>;
}> {
  const checker = await loadPythonChecker(await readFile(TY_WASM_URL));
  const check = vi.fn(checker.check);
  const tools = createCompileTools(
    await loadTsrsChecker(await readFile(TSRS_WASM_URL)),
    createFakeFetch(ESM_SH_RESPONSES),
    async () => ({...checker, check})
  );
  return {tools, check};
}

/** The package's ES2023 type surface has no `Promise.withResolvers`. */
function createDeferred<T>(): {readonly promise: Promise<T>; readonly resolve: (value: T) => void} {
  const pending: {resolve?: (value: T) => void} = {};
  const promise = new Promise<T>(resolve => {
    pending.resolve = resolve;
  });
  const {resolve} = pending;
  if (resolve === undefined) {
    throw new Error('The promise did not provide its resolver.');
  }
  return {promise, resolve};
}

function readTextNotebook(source: string): Notebook {
  const read = readNotebookFile(
    `---\ntyperion: 1\ntitle: 'One text cell'\nsummary: ''\n---\n\n<!-- cell caption -->\n${source}\n`
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

/** A notebook of the fenced cells `blocks`, in order. */
function readFencedNotebook(blocks: readonly string[]): Notebook {
  const read = readNotebookFile(`---\ntyperion: 1\n---\n\n${blocks.join('\n\n')}\n`);
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

/** A notebook of one TypeScript cell. */
function readNotebook(source: string): Notebook {
  const read = readNotebookFile(
    `---\ntyperion: 1\ntitle: 'One cell'\nsummary: ''\n---\n\n\`\`\`ts {#cell-1}\n${source}\n\`\`\`\n`
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

/** Fixtures retain diagnostic codes and source ranges, independent of compiler display wording. */
function placeInFile(result: BuildResult, positions: readonly CellPosition[]): Expected {
  const problems = result.problems.map(problem => {
    const {severity, code} = problem;
    if (problem.kind === 'notebook') {
      return {severity, code};
    }
    const {cell, range} = problem;
    if (range === undefined) {
      return {cell, severity, code};
    }
    const position = positions.find(entry => entry.name === cell);
    if (position === undefined) {
      throw new Error(`No file position for cell "${cell}".`);
    }
    return {cell, ...mapCellSourceRange(position, range), severity, code};
  });
  const packages = describePackages(result);
  return packages === undefined ? {problems} : {problems, packages};
}

/** What the build resolved of npm, or `undefined` for a notebook that imports no package. */
function describePackages(result: BuildResult): Expected['packages'] {
  const moduleUrls =
    result.built === undefined ? undefined : Object.fromEntries(result.built.moduleUrlByPackage);
  const isEmpty =
    Object.keys(moduleUrls ?? {}).length === 0 &&
    Object.keys(result.lockAdditions).length === 0 &&
    result.packageFailures.length === 0;
  if (isEmpty) {
    return undefined;
  }
  return {
    moduleUrls,
    lockAdditions: result.lockAdditions,
    failures: result.packageFailures.map(({ecosystem, name}) => ({ecosystem, name}))
  };
}

function readPythonNotebook(
  pythonCells: readonly (readonly [name: string, source: string])[],
  consumer: string
): Notebook {
  const read = readNotebookFile(
    [
      '---',
      'typerion: 1',
      '---',
      ...pythonCells.flatMap(([name, source]) => ['```py {#' + name + '}', source, '```']),
      '```ts {#use}',
      consumer,
      '```'
    ].join('\n')
  );
  if (read.notebook === undefined) {
    throw new Error(`Expected the Python notebook to read, not ${read.problems[0].code}.`);
  }
  return read.notebook;
}

async function readLockedPythonWheelNotebook(
  variant: 'valid' | 'wrongModule' | 'substituted' = 'valid'
): Promise<Notebook> {
  const notebook = readPythonNotebook(
    [['values', 'from milo_typed import label\ncaption = label(7)\n__all__ = ["caption"]']],
    'import {caption} from "cell:values";\nexport const upper = caption.toUpperCase();'
  );
  const pin = {
    version: '1.0.0',
    sha256: PYTHON_WHEEL_FIXTURES[variant === 'wrongModule' ? 'wrongModule' : 'valid'].sha256
  };
  const root: LockEntry = {...pin, isRoot: true};
  const closureSha256 = await computePythonClosureDigest([['milo-typed', root]]);
  return {
    ...notebook,
    lock: {
      ...notebook.lock,
      packages: {pypi: {'milo-typed': pin}},
      resolved: {pypi: {'milo-typed': {...root, closureSha256}}}
    }
  };
}

function createPythonWheelFetch(
  variant: 'valid' | 'wrongModule' | 'substituted',
  projectName = 'milo-typed'
): typeof fetch {
  const selected = PYTHON_WHEEL_FIXTURES[variant === 'wrongModule' ? 'wrongModule' : 'valid'];
  return async input => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === `https://pypi.org/pypi/${projectName}/1.0.0/json`) {
      return new Response(
        JSON.stringify({
          info: {version: '1.0.0'},
          urls: [
            {
              filename: 'milo_typed-1.0.0-py3-none-any.whl',
              url: PYTHON_WHEEL_URL,
              packagetype: 'bdist_wheel',
              digests: {sha256: selected.sha256}
            }
          ]
        }),
        {headers: {'Content-Type': 'application/json'}}
      );
    }
    if (url === PYTHON_WHEEL_URL) {
      const bytes = variant === 'substituted' ? PYTHON_WHEEL_FIXTURES.wrongModule.bytes : selected.bytes;
      return new Response(Uint8Array.from(atob(bytes), character => character.charCodeAt(0)));
    }
    throw new Error(`This full-lock check must not load an interpreter or resolve packages: ${url}.`);
  };
}
