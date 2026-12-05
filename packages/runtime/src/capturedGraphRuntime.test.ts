import {PYODIDE_URL} from '@typerionlabs/python/distribution';
import {computeSha256} from '@typerionlabs/python/hash';
import * as v from 'valibot';
import {afterEach, describe, expect, inject, test} from 'vite-plus/test';

import type {FileAnswer} from '#/createRuntimeHost.ts';
import {computeFrameUrl, computeViewFrameName, FRAME_SANDBOX} from '#/frames.ts';
import {
  disposers,
  readCapturedGraphFixture,
  readExport,
  runCapturedGraph,
  SANDBOX_ORIGIN,
  startRuntime
} from '#/runtimeHost.fixture.ts';
import type {Runtime} from '#/runtimeHost.fixture.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import type {RunCell, RuntimeMessage} from '#/schemas/messages.ts';

/** An imported TypeScript notebook's exports cell: a value, and a function only TypeScript can call. */
const OWNER_JAVASCRIPT = 'export const peak = 500;\nexport function scale(value) {\n  return value * 2;\n}';

/** Pyodide and webR each load on a lane's first cell, which takes far longer than a JavaScript cell. */
const NATIVE_TIMEOUT_MS = 180_000;

const LUNAJSON_PACKAGES: NonNullable<RunDependencies['notebooks'][number]['luaPackages']> = [
  {
    name: 'lunajson',
    version: '1.2.4-1',
    sha256: 'f19f1de80f6ea34a2dbbb3deccf88f02fb348ccfca204bc0d7c219fe4f57e325',
    lua: {
      modules: {
        lunajson: 'lunajson/src/lunajson.lua',
        'lunajson.decoder': 'lunajson/src/lunajson/decoder.lua',
        'lunajson.encoder': 'lunajson/src/lunajson/encoder.lua',
        'lunajson.sax': 'lunajson/src/lunajson/sax.lua'
      },
      files: {
        'lunajson/src/lunajson.lua': '86dad283b5d0e038244ec28e4329f9a9e8d9a3ead2c80d2bc72d2b089a6da309',
        'lunajson/src/lunajson/decoder.lua':
          '713406e5bf8d4824200ff5b1d0004e756e2db7ec71edd910ad548f7eec01145b',
        'lunajson/src/lunajson/encoder.lua':
          'acc7dd060e98f875784abde5520ddd562a8f4c5325cb581b87e11bd031bd0480',
        'lunajson/src/lunajson/sax.lua': '3706e7f8f7abb3b24e43e96d967334696bdd4bb61f0e9071056acd5ee17c24a8'
      }
    }
  }
];

afterEach(() => {
  for (const dispose of disposers) {
    dispose();
  }
  disposers.length = 0;
});

describe('captured notebook imports', () => {
  test('a control an imported function makes belongs to the running cell that called it, even after an await', async () => {
    const {messages} = await runControlGraph();

    const afterAwait = readFinished(messages, 'after-await');
    expect(afterAwait?.controls.map(control => control.label)).toEqual(['Amount']);
    expect(messages.flatMap(message => readExport(message, 'after-await', 'seen') ?? [])).toEqual(['5']);
    expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
  });

  test("a root cell's own control made from its callback still refuses while another cell's body is open", async () => {
    const {runtime} = await runControlGraph();

    const log = await waitForLog(runtime, 'late-root');

    expect(log).toContain('cell:late-root has finished. Make it at the top of the cell.');
  });

  test('an imported function called from a callback with no cell running refuses, naming the import as written', async () => {
    const {runtime} = await runControlGraph();

    const log = await waitForLog(runtime, 'late-import');

    expect(log).toBe(
      'Error: A control is made as a cell runs, and no cell is running now. Call the function from typerion:@runtime/a while a cell runs, not from a callback.'
    );
    expect(log).not.toMatch(/_\/|[0-9a-f]{12}/);
  });

  // Known: code still running for a cell that finished or was stopped, such as its callback, that calls
  // an imported function while another cell's body awaits makes the control in that body, since the
  // browser can't tell which cell's code is calling.
  test("known: an imported function called from a finished cell's callback lands in the body that is open", async () => {
    const {messages} = await runControlGraph();

    expect(readFinished(messages, 'slow')?.controls.map(control => control.label)).toEqual(['Amount']);
  });

  test('runs transitive pinned publications with shared function identity', async () => {
    const runtime = startRuntime();
    const messages = await runCapturedGraph(runtime);
    const fixture = readCapturedGraphFixture();
    expect(
      messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(messages.flatMap(message => readExport(message, 'root', 'answer') ?? [])).toEqual(['42']);
    expect(messages.flatMap(message => readExport(message, 'root', 'sameNamed') ?? [])).toEqual(['true']);
    expect(messages.flatMap(message => readExport(message, 'root', 'sameDefault') ?? [])).toEqual(['true']);
    const starts = messages.flatMap(message => (message.type === 'cell-started' ? [message.name] : []));
    const entries = fixture.dependencies.notebooks.map(owner => owner.entryModule);
    expect(starts.filter(name => entries.includes(name))).toEqual([]);
  });

  test.each(['chain', 'fan-in'] as const)('runs a %s of published notebook owners', async shape => {
    const runtime = startRuntime();
    const count = shape === 'chain' ? 30 : 20;
    const address = (index: number) => `typerion:stress/node-${index}`;
    const module = (index: number) => `typerion:_/${'d'.repeat(64)}/stress/node-${index}/exports`;
    const entry = (index: number) => `typerion:_/${'d'.repeat(64)}/stress/node-${index}/_exports`;
    const indices = Array.from({length: count}, (_, index) => index + 1);
    const roots = shape === 'chain' ? [1] : indices;
    const dependencies: RunDependencies = {
      imports: Object.fromEntries(roots.map(index => [address(index), entry(index)])),
      importsByCell: {reader: roots.map(address)},
      modules: indices.flatMap(index => {
        const children = shape === 'chain' && index < count ? [index + 1] : [];
        const leafValue = shape === 'chain' ? 1 : index;
        const javascript =
          children.length === 0
            ? `export const value = ${leafValue};`
            : `import {value as child} from '${entry(index + 1)}'; export const value = child + 1;`;
        return [
          {specifier: module(index), javascript, imports: children.map(entry)},
          {
            specifier: entry(index),
            javascript: `export * from '${module(index)}';`,
            imports: [module(index)]
          }
        ];
      }),
      notebooks: indices.toReversed().map(index => ({
        specifier: address(index),
        sha256: 'd'.repeat(64),
        entryModule: entry(index),
        cells: [{module: module(index), cell: {name: 'exports'}}],
        imports: shape === 'chain' && index < count ? {[address(index + 1)]: entry(index + 1)} : {},
        moduleUrlByPackage: {}
      }))
    };
    const javascript =
      roots.map(index => `import {value as v${index}} from '${address(index)}';`).join('\n') +
      `\nexport const total = ${roots.map(index => `v${index}`).join(' + ')};`;
    const runId = runtime.host.run([{name: 'reader', javascript}], new Map(), {dependencies});
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);

    expect(
      runtime.messages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
    expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'total') ?? [])).toEqual([
      shape === 'chain' ? '30' : '210'
    ]);
  });

  test.each([
    {
      reads: 'a Python cell beside it',
      language: 'python',
      specifier: 'typerion:lab/fits',
      baseJavascript: undefined,
      base: 'base = 250\n__all__ = ["base"]\n',
      fits: 'from cell.base import base\npeak = base * 2\n__all__ = ["peak"]\n',
      reader: 'from typerion.lab.fits import peak\ntwice = peak * 2\n__all__ = ["twice"]\n',
      own: 'base = 1\n__all__ = ["base"]\n',
      both: 'from typerion.lab.fits import peak\nfrom cell.base import base\ntotal = peak + base\n__all__ = ["total"]\n'
    },
    {
      reads: 'an R cell beside it',
      language: 'r',
      specifier: 'typerion:lab/rfits',
      baseJavascript: undefined,
      base: "#' @export\nbase <- 250\n",
      fits: "#' @export\npeak <- cell.base::base * 2\n",
      reader: "#' @export\ntwice <- typerion.lab.rfits::peak * 2\n",
      own: "#' @export\nbase <- 1\n",
      both: "#' @export\ntotal <- typerion.lab.rfits::peak + cell.base::base\n"
    },
    {
      reads: 'a TypeScript cell beside it',
      language: 'r',
      specifier: 'typerion:lab/tsfits',
      baseJavascript: 'export const base = 250;',
      base: '',
      fits: "#' @export\npeak <- cell.base::base * 2\n",
      reader: "#' @export\ntwice <- typerion.lab.tsfits::peak * 2\n",
      own: "#' @export\nbase <- 1\n",
      both: "#' @export\ntotal <- typerion.lab.tsfits::peak + cell.base::base\n"
    },
    {
      reads: 'a Lua cell beside it',
      language: 'lua',
      specifier: 'typerion:lab/lua-fits',
      baseJavascript: undefined,
      base: 'return {base=250}',
      fits: 'return {peak=require("cell.base").base * 2}',
      reader: 'return {twice=require("typerion.lab.lua-fits").peak * 2}',
      own: 'return {base=1}',
      both: 'return {total=require("typerion.lab.lua-fits").peak + require("cell.base").base}'
    }
  ] as const)(
    "a $language cell reads an imported notebook's $language exports cell, which reads $reads named as one of its own, and loses it once the import is gone",
    async ({language, specifier, baseJavascript, base, fits, reader, own, both}) => {
      const runtime = startRuntime();
      const prefix = `typerion:_/${'b'.repeat(64)}/${specifier.slice('typerion:'.length)}`;
      const baseModules = readBaseModules(`${prefix}/base`, baseJavascript);
      const baseCell = readBaseCell(`${prefix}/base`, baseJavascript, language, base);
      const dependencies: RunDependencies = {
        imports: {[specifier]: `${prefix}/_exports`},
        importsByCell: {reader: [specifier], base: [], both: ['cell:base', specifier]},
        modules: [
          {
            specifier: `${prefix}/_exports`,
            javascript: `export * from '${prefix}/fits';`,
            imports: [`${prefix}/fits`]
          },
          ...baseModules
        ],
        notebooks: [
          {
            specifier,
            sha256: 'b'.repeat(64),
            entryModule: `${prefix}/_exports`,
            cells: [
              baseCell,
              {module: `${prefix}/fits`, cell: {name: 'fits'}, language, source: fits, imports: ['cell:base']}
            ],
            imports: {},
            moduleUrlByPackage: {}
          }
        ]
      };
      const boundary = runtime.messages.length;
      // This notebook's own `base` runs first, so the imported cell's `cell.base` meets it.
      const cells = [
        {name: 'base', language, source: own},
        {name: 'reader', language, source: reader},
        {name: 'both', language, source: both}
      ];
      const runId = runtime.host.run(cells, new Map(), {dependencies});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(messages.flatMap(message => readExport(message, 'reader', 'twice') ?? [])).toEqual(['1000']);
      expect(messages.flatMap(message => readExport(message, 'both', 'total') ?? [])).toEqual(['501']);

      const dropped = runtime.host.run([{name: 'reader', language, source: reader}], new Map());
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === dropped);
      const after = runtime.messages.filter(message => 'runId' in message && message.runId === dropped);
      expect(after.filter(message => message.type === 'cell-failed').map(message => message.name)).toEqual([
        'reader'
      ]);
    },
    NATIVE_TIMEOUT_MS
  );

  test.each(
    (['typescript', 'python', 'r'] as const).flatMap(importer =>
      (['typescript', 'python', 'r'] as const).map(owner => ({importer, owner}))
    )
  )(
    'a $importer cell reads a value from a notebook whose exports cell is $owner',
    async ({importer, owner}) => {
      const runtime = startRuntime();
      const {cells, dependencies} = computePairing(importer, owner);
      const boundary = runtime.messages.length;
      const runId = runtime.host.run(cells, new Map(), {dependencies});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(messages.flatMap(message => readExport(message, 'reader', 'twice') ?? [])).toEqual(['1000']);
    },
    NATIVE_TIMEOUT_MS
  );

  test.each(['python', 'r'] as const)(
    "a %s cell that imports a TypeScript function fails in the runtime's words, and the other cells still run",
    async importer => {
      const runtime = startRuntime();
      const {cells, dependencies} = computePairing(importer, 'typescript', 'function');
      const boundary = runtime.messages.length;
      const runId = runtime.host.run(
        [...cells, {name: 'beside', javascript: 'export const ran = true;'}],
        new Map(),
        {dependencies: {...dependencies, importsByCell: {...dependencies.importsByCell, beside: []}}}
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      const failed = messages.flatMap(message => (message.type === 'cell-failed' ? [message] : []));
      expect(failed.map(message => message.name)).toEqual(['reader']);
      expect(failed[0]?.error).toContain(
        "typerion.lab.typescript's scale is a function, which only TypeScript cells can import."
      );
      expect(messages.flatMap(message => readExport(message, 'beside', 'ran') ?? [])).toEqual(['true']);
    },
    NATIVE_TIMEOUT_MS
  );

  test(
    "an imported notebook's Python and R cells install the packages its own lock pins, which its importer's doesn't",
    async () => {
      const runtime = startRuntime();
      const glue = await readServedGluePin(runtime);
      const six = await readPyodideSixPin();
      const python = `typerion:_/${'d'.repeat(64)}/lab/py`;
      const r = `typerion:_/${'e'.repeat(64)}/lab/r`;
      const dependencies: RunDependencies = {
        imports: {'typerion:lab/py': `${python}/_exports`, 'typerion:lab/r': `${r}/_exports`},
        importsByCell: {reader: ['typerion:lab/py'], rreader: ['typerion:lab/r']},
        modules: [
          {
            specifier: `${python}/_exports`,
            javascript: `export * from '${python}/exports';`,
            imports: [`${python}/exports`]
          },
          {specifier: `${r}/_exports`, javascript: `export * from '${r}/exports';`, imports: [`${r}/exports`]}
        ],
        notebooks: [
          {
            specifier: 'typerion:lab/py',
            sha256: 'd'.repeat(64),
            entryModule: `${python}/_exports`,
            cells: [
              {
                module: `${python}/exports`,
                cell: {name: 'exports'},
                language: 'python',
                source: 'import six\nok = six.PY3\n__all__ = ["ok"]\n',
                imports: []
              }
            ],
            imports: {},
            moduleUrlByPackage: {},
            pythonPackages: {wheels: [], modules: [{module: 'six', packageName: 'six'}], pyodide: [six]}
          },
          {
            specifier: 'typerion:lab/r',
            sha256: 'e'.repeat(64),
            entryModule: `${r}/_exports`,
            cells: [
              {
                module: `${r}/exports`,
                cell: {name: 'exports'},
                language: 'r',
                source: "library(glue)\n#' @export\ngreeting <- glue('Hello from {\"R\"}')\n",
                imports: []
              }
            ],
            imports: {},
            moduleUrlByPackage: {},
            cranPins: {glue}
          }
        ]
      };
      const cells: readonly RunCell[] = [
        {
          name: 'reader',
          language: 'python',
          source: 'from typerion.lab.py import ok\nseen = ok\n__all__ = ["seen"]\n'
        },
        {name: 'rreader', language: 'r', source: "#' @export\nheard <- typerion.lab.r::greeting\n"}
      ];
      const boundary = runtime.messages.length;
      const runId = runtime.host.run(cells, new Map(), {dependencies});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(messages.flatMap(message => readExport(message, 'reader', 'seen') ?? [])).toEqual(['true']);
      expect(messages.flatMap(message => readExport(message, 'rreader', 'heard') ?? [])).toEqual([
        '"Hello from R"'
      ]);
    },
    NATIVE_TIMEOUT_MS
  );

  test(
    'identical Lua pins have separate module state in each captured notebook owner',
    async () => {
      const runtime = startRuntime();
      const left = `typerion:_/${'a'.repeat(64)}/lab/left`;
      const right = `typerion:_/${'b'.repeat(64)}/lab/right`;
      const dependencies: RunDependencies = {
        imports: {'typerion:lab/right': `${right}/_exports`},
        importsByCell: {reader: ['typerion:lab/right']},
        modules: [left, right].map(prefix => ({
          specifier: `${prefix}/_exports`,
          javascript: `export * from '${prefix}/exports';`,
          imports: [`${prefix}/exports`]
        })),
        notebooks: [
          {
            specifier: 'typerion:lab/left',
            sha256: 'a'.repeat(64),
            entryModule: `${left}/_exports`,
            cells: [
              {
                module: `${left}/exports`,
                cell: {name: 'exports'},
                language: 'lua',
                source:
                  'local json=require("lunajson");json.ownerCount=41;return {read=function() return require("lunajson").ownerCount end}',
                imports: []
              }
            ],
            imports: {},
            moduleUrlByPackage: {},
            luaPackages: LUNAJSON_PACKAGES
          },
          {
            specifier: 'typerion:lab/right',
            sha256: 'b'.repeat(64),
            entryModule: `${right}/_exports`,
            cells: [
              {
                module: `${right}/exports`,
                cell: {name: 'exports'},
                language: 'lua',
                source:
                  'local left=require("typerion.lab.left");local json=require("lunajson");return {seen=left.read(),own=json.ownerCount or 0}',
                imports: ['typerion:lab/left']
              }
            ],
            imports: {'typerion:lab/left': `${left}/_exports`},
            moduleUrlByPackage: {},
            luaPackages: LUNAJSON_PACKAGES
          }
        ]
      };
      const runId = runtime.host.run(
        [
          {
            name: 'reader',
            language: 'lua',
            source: 'local right=require("typerion.lab.right");return {left=right.seen,right=right.own}'
          }
        ],
        new Map(),
        {dependencies}
      );
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'left') ?? [])).toEqual([
        '41'
      ]);
      expect(runtime.messages.flatMap(message => readExport(message, 'reader', 'right') ?? [])).toEqual([
        '0'
      ]);
    },
    NATIVE_TIMEOUT_MS
  );

  test(
    'a TypeScript cell reads a Python notebook that reads an R notebook that reads a TypeScript one',
    async () => {
      const runtime = startRuntime();
      const prefixOf = (name: string) => `typerion:_/${'f'.repeat(64)}/lab/${name}`;
      const owner = (name: string, imports: Readonly<Record<string, string>>) => ({
        specifier: `typerion:lab/${name}`,
        sha256: 'f'.repeat(64),
        entryModule: `${prefixOf(name)}/_exports`,
        imports,
        moduleUrlByPackage: {}
      });
      const entry = (name: string) => ({
        specifier: `${prefixOf(name)}/_exports`,
        javascript: `export * from '${prefixOf(name)}/exports';`,
        imports: [`${prefixOf(name)}/exports`]
      });
      const dependencies: RunDependencies = {
        imports: {'typerion:lab/py': entry('py').specifier},
        importsByCell: {reader: ['typerion:lab/py']},
        modules: [
          entry('py'),
          entry('r'),
          entry('ts'),
          {specifier: `${prefixOf('ts')}/exports`, javascript: 'export const base = 125;', imports: []}
        ],
        notebooks: [
          {...owner('ts', {}), cells: [{module: `${prefixOf('ts')}/exports`, cell: {name: 'exports'}}]},
          {
            ...owner('r', {'typerion:lab/ts': entry('ts').specifier}),
            cells: [
              {
                module: `${prefixOf('r')}/exports`,
                cell: {name: 'exports'},
                language: 'r',
                source: "#' @export\nmid <- typerion.lab.ts::base * 2\n",
                imports: ['typerion:lab/ts']
              }
            ]
          },
          {
            ...owner('py', {'typerion:lab/r': entry('r').specifier}),
            cells: [
              {
                module: `${prefixOf('py')}/exports`,
                cell: {name: 'exports'},
                language: 'python',
                source: 'from typerion.lab.r import mid\npeak = mid * 2\n__all__ = ["peak"]\n',
                imports: ['typerion:lab/r']
              }
            ]
          }
        ]
      };
      const reader = {
        name: 'reader',
        javascript: "import {peak} from 'typerion:lab/py';\nexport const twice = peak * 2;"
      };
      const boundary = runtime.messages.length;
      const runId = runtime.host.run([reader], new Map(), {dependencies});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(messages.flatMap(message => readExport(message, 'reader', 'twice') ?? [])).toEqual(['1000']);
    },
    NATIVE_TIMEOUT_MS
  );

  test('separates equal cell names and replaces only the pinned snapshot', async () => {
    const runtime = startRuntime();
    const fixtures = inject('replacementGraphFixtures');
    const [before, after] = fixtures;
    const boundary = runtime.messages.length;
    const first = runtime.host.run(before.cells, new Map(Object.entries(before.packages)), {
      dependencies: before.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === first);
    const firstMessages = runtime.messages.slice(boundary);
    expect(firstMessages.flatMap(message => readExport(message, 'root', 'total') ?? [])).toEqual(['13']);
    const ids = before.dependencies.notebooks.flatMap(owner => owner.cells.map(cell => cell.module));
    expect(
      firstMessages.filter(message => message.type === 'cell-started' && ids.includes(message.name))
    ).toHaveLength(2);

    const nextBoundary = runtime.messages.length;
    const second = runtime.host.run(after.cells, new Map(Object.entries(after.packages)), {
      dependencies: after.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === second);
    const secondMessages = runtime.messages.slice(nextBoundary);
    expect(secondMessages.flatMap(message => readExport(message, 'root', 'total') ?? [])).toEqual(['23']);
    expect(
      secondMessages.filter(message => message.type === 'cell-failed' || message.type === 'cell-skipped')
    ).toEqual([]);
  });

  test('starts a held shared dependency once for two separately requested roots', async () => {
    const runtime = startRuntime();
    const [fixture] = inject('replacementGraphFixtures');
    const sharedOwner = fixture.dependencies.notebooks.find(
      owner => owner.specifier === 'typerion:@runtime/a'
    );
    expect(sharedOwner).toBeDefined();
    const shared = sharedOwner?.cells[0]?.module;
    expect(shared).toBeDefined();
    const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies,
      heldCells: ['root', 'left', 'right']
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const boundary = runtime.messages.length;
    runtime.host.startCells(['left']);
    await runtime.waitFor(
      message => message.type === 'cell-finished' && message.runId === runId && message.name === 'left'
    );
    runtime.host.startCells(['right']);
    await runtime.waitFor(
      message => message.type === 'cell-finished' && message.runId === runId && message.name === 'right'
    );
    const started = runtime.messages
      .slice(boundary)
      .flatMap(message => (message.type === 'cell-started' && message.runId === runId ? [message.name] : []));
    expect(started.filter(name => name === shared)).toHaveLength(1);
    expect(
      runtime.messages.slice(boundary).flatMap(message => readExport(message, 'right', 'right') ?? [])
    ).toEqual(['10']);
  });

  test('reruns a publication SQL query when its real input changes', async () => {
    const runtime = startRuntime();
    const fixture = inject('sqlGraphFixture');
    const child = fixture.dependencies.notebooks.find(owner => owner.specifier === 'typerion:@runtime/a');
    const stable = fixture.dependencies.notebooks.find(owner => owner.specifier === 'typerion:@runtime/b');
    const control = child?.cells.find(cell => cell.cell.name === 'controls')?.module;
    const stableCell = stable?.cells.find(cell => cell.cell.name === 'stable')?.module;
    if (control === undefined || stableCell === undefined) {
      throw new Error('The compiled SQL fixture omitted a dependency cell.');
    }
    const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'values') ?? [])).toEqual([
      '"1,3"'
    ]);
    const boundary = runtime.messages.length;
    runtime.host.setControl(control, 0, 2);
    await runtime.waitFor(
      message =>
        'runId' in message && message.runId === runId && readExport(message, 'root', 'values') === '"3"'
    );
    const rerun = runtime.messages.slice(boundary);
    expect(rerun.flatMap(message => readExport(message, 'root', 'same') ?? [])).toEqual(['true']);
    expect(rerun.filter(message => message.type === 'cell-started' && message.name === stableCell)).toEqual(
      []
    );
  });

  test('uses each React owner and rejects a missing child prerequisite', async () => {
    const fixture = inject('reactGraphFixture');
    const child = fixture.dependencies.notebooks[0]?.cells.find(cell => cell.cell.name === 'child')?.module;
    if (child === undefined) {
      throw new Error('The compiled React fixture omitted its child cell.');
    }
    const childVersion = await readPinnedReactVersion(
      fixture.dependencies.notebooks[0]?.moduleUrlByPackage.react
    );
    const rootVersion = await readPinnedReactVersion(fixture.packages.react);
    for (const name of ['root', child]) {
      const frame = document.createElement('iframe');
      frame.name = computeViewFrameName(name);
      frame.setAttribute('sandbox', FRAME_SANDBOX);
      frame.src = computeFrameUrl('view', SANDBOX_ORIGIN, {
        appOrigin: window.location.origin,
        theme: 'light'
      });
      const loaded = new Promise(resolve => frame.addEventListener('load', resolve, {once: true}));
      document.body.append(frame);
      disposers.push(() => frame.remove());
      await loaded;
    }
    const runtime = startRuntime();
    const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies
    });
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'childVersion') ?? [])).toEqual([
      JSON.stringify(childVersion)
    ]);
    expect(runtime.messages.flatMap(message => readExport(message, 'root', 'rootVersion') ?? [])).toEqual([
      JSON.stringify(rootVersion)
    ]);
    await runtime.waitFor(
      message =>
        message.type === 'cell-log' &&
        message.name === child &&
        message.entries.some(entry => entry.text === `child hook ${childVersion}`)
    );
    await runtime.waitFor(
      message =>
        message.type === 'cell-log' &&
        message.name === 'root' &&
        message.entries.some(entry => entry.text === `root hook ${rootVersion}`)
    );

    const missing = {
      ...fixture.dependencies,
      notebooks: fixture.dependencies.notebooks.map(owner => ({
        ...owner,
        moduleUrlByPackage: Object.fromEntries(
          Object.entries(owner.moduleUrlByPackage).filter(([name]) => name !== 'react-dom/client')
        )
      }))
    };
    const second = startRuntime();
    const failedRun = second.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: missing
    });
    await second.waitFor(message => message.type === 'run-finished' && message.runId === failedRun);
    expect(
      second.messages.some(
        message => message.type === 'cell-failed' && message.runId === failedRun && message.name === child
      )
    ).toBe(true);
  }, 60_000);

  test('retires queued starts and ignores a late publication result after replacement', async () => {
    const runtime = startRuntime();
    const [fixture, replacement] = inject('replacementGraphFixtures');
    const queued = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
      dependencies: fixture.dependencies,
      heldCells: ['root', 'left', 'right']
    });
    runtime.host.startCells(['left']);
    runtime.host.dropCells(['left']);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === queued);
    expect(
      runtime.messages.some(
        message => message.type === 'cell-started' && message.runId === queued && message.name === 'left'
      )
    ).toBe(false);

    const delayed = inject('asyncGraphFixture');
    const waiting = new Promise<void>(resolve => {
      const receive = (event: MessageEvent): void => {
        if (
          event.source === runtime.frame.contentWindow &&
          event.origin === SANDBOX_ORIGIN &&
          event.data === 'captured-fixture-waiting'
        ) {
          window.removeEventListener('message', receive);
          resolve();
        }
      };
      window.addEventListener('message', receive);
      disposers.push(() => window.removeEventListener('message', receive));
    });
    const old = runtime.host.run(delayed.cells, new Map(Object.entries(delayed.packages)), {
      dependencies: delayed.dependencies
    });
    await waiting;
    runtime.host.dropCells(['root']);
    const boundary = runtime.messages.length;
    const next = runtime.host.run(replacement.cells, new Map(Object.entries(replacement.packages)), {
      dependencies: replacement.dependencies
    });
    runtime.frame.contentWindow?.postMessage('release-captured-fixture', SANDBOX_ORIGIN);
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === next);
    const later = runtime.messages.slice(boundary);
    expect(later.some(message => message.type === 'cell-finished' && message.runId === old)).toBe(false);
    expect(later.flatMap(message => readExport(message, 'root', 'total') ?? [])).toEqual(['23']);
  });

  test('captured review: releases standalone constants only after their last consumer drops', async () => {
    const runtime = startRuntime();
    const specifier = 'typerion:milo/constants';
    const source = `import {url} from '${specifier}'; export {url};`;
    const cells = [
      {name: 'left', javascript: source},
      {name: 'right', javascript: source},
      {
        name: 'probe',
        javascript: `
globalThis.addEventListener('message', async event => {
  if (event.data?.kind !== 'probe-captured-blob') { return; }
  const port = event.ports[0];
  try {
    const response = await fetch(event.data.url);
    port.postMessage(response.ok);
  } catch {
    port.postMessage(false);
  } finally {
    port.close();
  }
});
`
      }
    ];
    const dependencies: RunDependencies = {
      imports: {[specifier]: specifier},
      importsByCell: {left: [specifier], right: [specifier], probe: []},
      modules: [{specifier, javascript: 'export const url = import.meta.url;', imports: []}],
      notebooks: []
    };
    const runId = runtime.host.run(cells, undefined, {dependencies});
    await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
    const url = readModuleUrl(runtime, 'left');
    expect(readModuleUrl(runtime, 'right')).toBe(url);
    expect(await checkCapturedBlob(runtime, url)).toBe(true);

    runtime.host.dropCells(['left']);
    expect(await checkCapturedBlob(runtime, url)).toBe(true);
    runtime.host.dropCells(['right']);
    expect(await checkCapturedBlob(runtime, url)).toBe(false);
  });

  test.each([
    {
      language: 'python',
      opener: "text = open('data/stars.csv').read()\n__all__ = ['text']\n",
      fits: [
        'import os',
        'where = os.getcwd()',
        "held = os.path.exists('/notebook/data/stars.csv')",
        'def read(path):',
        '    try:',
        '        return open(path).read()',
        '    except FileNotFoundError:',
        "        return 'none'",
        "text = read('data/stars.csv')",
        "rooted = read('/data/stars.csv')",
        "__all__ = ['where', 'held', 'text', 'rooted']",
        ''
      ].join('\n'),
      reader:
        "from typerion.lab.fits import where, held, text, rooted\n__all__ = ['where', 'held', 'text', 'rooted']\n",
      after:
        "from typerion.lab.fits import where\nrooted = open('/data/stars.csv').read()\n__all__ = ['rooted']\n"
    },
    {
      language: 'r',
      opener: "#' @export\ntext <- readLines('data/stars.csv')\n",
      fits: [
        "read <- function(path) tryCatch(paste0(readLines(path), '\\n', collapse = ''), warning = function(w) 'none')",
        "#' @export",
        'where <- getwd()',
        "#' @export",
        "held <- file.exists('/notebook/data/stars.csv')",
        "#' @export",
        "text <- read('data/stars.csv')",
        "#' @export",
        "rooted <- read('/data/stars.csv')",
        ''
      ].join('\n'),
      reader: ['where', 'held', 'text', 'rooted']
        .map(name => `#' @export\n${name} <- typerion.lab.fits::${name}\n`)
        .join(''),
      after:
        "invisible(typerion.lab.fits::where)\n#' @export\nrooted <- paste0(readLines('/data/stars.csv'), '\\n', collapse = '')\n"
    }
  ] as const)(
    "an imported notebook's $language cell runs in an empty folder of its own, where the root's file of the same path isn't, by either spelling, and the root's next cell reads its own",
    async ({language, opener, fits, reader, after}) => {
      const bytes = new TextEncoder().encode('name\nVega\n');
      const sha256 = await computeSha256(bytes.slice(), 'hex');
      const runtime = startRuntime(SANDBOX_ORIGIN, 'light', {
        readDataFile: () => Promise.resolve<FileAnswer>({kind: 'file', bytes: bytes.slice()})
      });
      const files = {'data/stars.csv': sha256};
      const openerCell = {name: 'opener', language, source: opener};
      const specifier = 'typerion:lab/fits';
      const prefix = `typerion:_/${'e'.repeat(64)}/lab/fits`;
      const dependencies: RunDependencies = {
        imports: {[specifier]: `${prefix}/_exports`},
        importsByCell: {opener: [], reader: [specifier]},
        modules: [
          {
            specifier: `${prefix}/_exports`,
            javascript: `export * from '${prefix}/fits';`,
            imports: [`${prefix}/fits`]
          }
        ],
        notebooks: [
          {
            specifier,
            sha256: 'e'.repeat(64),
            entryModule: `${prefix}/_exports`,
            cells: [{module: `${prefix}/fits`, cell: {name: 'fits'}, language, source: fits, imports: []}],
            imports: {},
            moduleUrlByPackage: {}
          }
        ]
      };
      // The root's cell runs first on its own, so the language holds the root's file when the import runs.
      const opened = runtime.host.run([openerCell], new Map(), {files});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === opened);
      const boundary = runtime.messages.length;
      const readerCell = {name: 'reader', language, source: reader};
      const runId = runtime.host.run([openerCell, readerCell], new Map(), {dependencies, files});
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
      const messages = runtime.messages.slice(boundary);

      expect(messages.filter(message => message.type === 'cell-failed')).toEqual([]);
      expect(
        ['where', 'held', 'text', 'rooted'].map(name =>
          messages.flatMap(message => readExport(message, 'reader', name) ?? [])
        )
      ).toEqual([['"/notebooks/typerion/lab/fits"'], ['true'], ['"none"'], ['"none"']]);

      // The imported cell runs just before the root's cell that imports it, and its /data link is the
      // lane's own, so the root's cell gets the root's file.
      const afterCell = {name: 'after', language, source: after};
      const later = runtime.host.run([openerCell, afterCell], new Map(), {
        dependencies: {...dependencies, importsByCell: {opener: [], after: [specifier]}},
        files
      });
      await runtime.waitFor(message => message.type === 'run-finished' && message.runId === later);
      expect(runtime.messages.flatMap(message => readExport(message, 'after', 'rooted') ?? [])).toEqual([
        '"name\\nVega\\n"'
      ]);
    },
    NATIVE_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/** @sideEffect Starts a runtime and runs the control graph to its end. */
async function runControlGraph(): Promise<{
  readonly runtime: Runtime;
  readonly messages: readonly RuntimeMessage[];
}> {
  const runtime = startRuntime();
  const fixture = inject('controlGraphFixture');
  const runId = runtime.host.run(fixture.cells, new Map(Object.entries(fixture.packages)), {
    dependencies: fixture.dependencies
  });
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  return {runtime, messages: runtime.messages};
}

function readFinished(
  messages: readonly RuntimeMessage[],
  cellName: string
): Extract<RuntimeMessage, {type: 'cell-finished'}> | undefined {
  return messages.findLast(
    (message): message is Extract<RuntimeMessage, {type: 'cell-finished'}> =>
      message.type === 'cell-finished' && message.name === cellName
  );
}

/** @sideEffect Waits for the cell's log, which its callback writes after its run. */
async function waitForLog(runtime: Runtime, cellName: string): Promise<string | undefined> {
  const message = await runtime.waitFor(
    candidate => candidate.type === 'cell-log' && candidate.name === cellName
  );
  return message.type === 'cell-log' ? message.entries.map(entry => entry.text).join('\n') : undefined;
}

/** @sideEffect Loads the exact pinned provider so its internal version wording is not a test contract. */
async function readPinnedReactVersion(url: string | undefined): Promise<string> {
  if (url === undefined) {
    throw new Error('The compiled fixture has no pinned React provider.');
  }
  const namespace = await import(/* @vite-ignore */ url);
  const version: unknown = namespace.version;
  if (typeof version !== 'string') {
    throw new Error('The pinned React provider does not export its version.');
  }
  return version;
}

function readModuleUrl(runtime: Runtime, cellName: string): string {
  const preview = runtime.messages.flatMap(message => readExport(message, cellName, 'url') ?? [])[0];
  if (preview === undefined) {
    throw new Error(`Cell ${cellName} did not expose its imported module's URL.`);
  }
  const url: unknown = JSON.parse(preview);
  if (typeof url !== 'string') {
    throw new Error(`Cell ${cellName} did not expose a string module URL.`);
  }
  return url;
}

/** @sideEffect Asks an independent notebook cell to fetch a real sandbox-owned Blob URL. */
async function checkCapturedBlob(runtime: Runtime, url: string): Promise<boolean> {
  const channel = new MessageChannel();
  try {
    const result = new Promise<boolean>((resolve, reject) => {
      channel.port1.onmessage = event => {
        if (typeof event.data !== 'boolean') {
          reject(new Error('The notebook probe did not return a fetch result.'));
          return;
        }
        resolve(event.data);
      };
      channel.port1.onmessageerror = () => reject(new Error('The notebook probe response was unreadable.'));
    });
    const target = runtime.frame.contentWindow;
    if (target === null) {
      throw new Error('The notebook runtime frame has no window.');
    }
    target.postMessage({kind: 'probe-captured-blob', url}, SANDBOX_ORIGIN, [channel.port2]);
    return await result;
  } finally {
    channel.port1.close();
    channel.port2.close();
  }
}

/** The imported notebook's `base` as a compiled module, when it's a TypeScript cell. */
function readBaseModules(module: string, javascript: string | undefined): RunDependencies['modules'] {
  if (javascript === undefined) {
    return [];
  }
  return [{specifier: module, javascript, imports: []}];
}

/** The imported notebook's `base`: a TypeScript cell, or a cell in `language` that runs `source`. */
function readBaseCell(
  module: string,
  javascript: string | undefined,
  language: 'python' | 'r' | 'lua',
  source: string
): RunDependencies['notebooks'][number]['cells'][number] {
  if (javascript !== undefined) {
    return {module, cell: {name: 'base'}};
  }
  return {module, cell: {name: 'base'}, language, source, imports: []};
}

/**
 * A root cell in `importer` reading `peak` from an imported notebook whose exports cell is in `owner`,
 * or, with `reads: 'function'`, reading a TypeScript function from it.
 */
function computePairing(
  importer: 'typescript' | 'python' | 'r',
  owner: 'typescript' | 'python' | 'r',
  reads: 'value' | 'function' = 'value'
): {readonly cells: readonly RunCell[]; readonly dependencies: RunDependencies} {
  const specifier = `typerion:lab/${owner}`;
  const path = `typerion.lab.${owner}`;
  const prefix = `typerion:_/${'c'.repeat(64)}/lab/${owner}`;
  const exportsModule = `${prefix}/exports`;
  const entry = {
    specifier: `${prefix}/_exports`,
    javascript: `export * from '${exportsModule}';`,
    imports: [exportsModule]
  };
  const exportsCell = readExportsCell(owner, exportsModule);
  const modules = [entry, ...readOwnerModules(owner, exportsModule)];
  const reader = readPairingReader(importer, specifier, path, reads);
  return {
    cells: [reader],
    dependencies: {
      imports: {[specifier]: entry.specifier},
      importsByCell: {reader: [specifier]},
      modules,
      notebooks: [
        {
          specifier,
          sha256: 'c'.repeat(64),
          entryModule: entry.specifier,
          cells: [exportsCell],
          imports: {},
          moduleUrlByPackage: {}
        }
      ]
    }
  };
}

function readExportsCell(
  owner: 'typescript' | 'python' | 'r',
  module: string
): RunDependencies['notebooks'][number]['cells'][number] {
  if (owner === 'typescript') {
    return {module, cell: {name: 'exports'}};
  }
  const source = owner === 'python' ? 'peak = 500\n__all__ = ["peak"]\n' : "#' @export\npeak <- 500\n";
  return {module, cell: {name: 'exports'}, language: owner, source, imports: []};
}

function readPairingReader(
  importer: 'typescript' | 'python' | 'r',
  specifier: string,
  path: string,
  reads: 'value' | 'function'
): RunCell {
  if (importer === 'typescript') {
    return {name: 'reader', javascript: `import {peak} from '${specifier}';\nexport const twice = peak * 2;`};
  }
  if (importer === 'python') {
    const read = reads === 'value' ? 'peak\ntwice = peak * 2' : 'scale\ntwice = scale(500)';
    return {name: 'reader', language: 'python', source: `from ${path} import ${read}\n__all__ = ["twice"]\n`};
  }
  const read = reads === 'value' ? `${path}::peak * 2` : `${path}::scale(500)`;
  return {name: 'reader', language: 'r', source: `#' @export\ntwice <- ${read}\n`};
}

/** glue as webR's build of CRAN serves it now, which an author's first run would pin. */
async function readServedGluePin(
  runtime: Runtime
): Promise<{readonly version: string; readonly sha256: string}> {
  const boundary = runtime.messages.length;
  const runId = runtime.host.run(
    [{name: 'probe', language: 'r', source: "library(glue)\n#' @export\nprobed <- 1\n"}],
    new Map()
  );
  await runtime.waitFor(message => message.type === 'run-finished' && message.runId === runId);
  const glue = runtime.messages
    .slice(boundary)
    .flatMap(message => (message.type === 'cell-packages' ? [message.packages.glue] : []))[0];
  if (glue === undefined) {
    throw new Error('webR reported no pin for glue.');
  }
  return glue;
}

/** six as Pyodide's own lock pins it. */
async function readPyodideSixPin(): Promise<{
  readonly name: string;
  readonly version: string;
  readonly sha256: string;
}> {
  const response = await fetch(`${PYODIDE_URL}pyodide-lock.json`);
  const lock: unknown = await response.json();
  const parsed = v.safeParse(
    v.object({packages: v.object({six: v.object({version: v.string(), sha256: v.string()})})}),
    lock
  );
  if (!parsed.success) {
    throw new Error("Pyodide's lock has no pin for six.");
  }
  return {name: 'six', ...parsed.output.packages.six};
}

/** An imported TypeScript notebook's exports cell is a compiled module, and a Python or R one isn't. */
function readOwnerModules(owner: 'typescript' | 'python' | 'r', module: string): RunDependencies['modules'] {
  if (owner !== 'typescript') {
    return [];
  }
  return [{specifier: module, javascript: OWNER_JAVASCRIPT, imports: []}];
}
