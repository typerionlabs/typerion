import type {BuiltNotebook, CompileProblem} from '@typerionlabs/compiler';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {holdFrozenRuns} from '#/runHolds.ts';
import {listCellsEditedSince, planRun} from '#/runPlan.ts';
import type {RunPlan} from '#/runPlan.ts';

/*
 * Types.
 */

type CranCase = {
  readonly name: string;
  readonly pins: NonNullable<Notebook['lock']['packages']['cran']>;
};

/*
 * Constants.
 */

const NOTEBOOK = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n```ts {#a}\nexport const a = 1;\n```\n"
).notebook!;

const MIXED = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n```ts {#a}\nexport const a = 1;\n```\n\n" +
    "```py {#b}\nfrom cell.a import a\nb = a\n__all__ = ['b']\n```\n\n```ts {#c}\nexport const c = 2;\n```\n"
).notebook!;

const RESOLVED_SHA256 = 'a'.repeat(64);

const NATIVE_AND_SQL = readNotebookFile(`---
typerion: 1
title: Native and SQL
summary: Mixed execution with locked packages.
---

\`\`\`ts {#first}
export const first = 1;
\`\`\`

\`\`\`r {#native}
answer <- 42
\`\`\`

\`\`\`sql {#rows}
SELECT 42 AS answer;
\`\`\`

\`\`\`ts {#last}
export const last = 2;
\`\`\`

\`\`\`toml {.lock}
[cran]
cli = "3.6.6"

[resolved.cran]
cli = {version = "3.6.5", sha256 = "${RESOLVED_SHA256}"}
digest = {version = "0.6.39", sha256 = "${RESOLVED_SHA256}"}
\`\`\`
`).notebook!;

/**
 * Each cell reads the one above but `apart`, and `reads-stars` reads the data cell `stars`. A Run
 * targets cells within this chain.
 */
const CHAIN = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n" +
    ['top', 'upper', 'edited', 'down', 'apart'].map(name => `\`\`\`ts {#${name}}\n\n\`\`\`\n`).join('\n') +
    '\n```csv {#stars}\nname\nRigel\n```\n\n```ts {#reads-stars}\n\n```\n'
).notebook!;

const CHAIN_JAVASCRIPT: ReadonlyMap<string, string> = new Map([
  ['top', 'export const top = 1;'],
  ['upper', "import {top} from 'cell:top';\nexport const upper = top + 1;"],
  ['edited', "import {upper} from 'cell:upper';\nexport const edited = upper + 1;"],
  ['down', "import {edited} from 'cell:edited';\nexport const down = edited + 1;"],
  ['apart', 'export const apart = 1;'],
  ['stars', 'export const rows = [];'],
  ['reads-stars', "import {rows} from 'cell:stars';\nexport const count = rows.length;"]
]);

const D3_7_9_0: ReadonlyMap<string, string> = new Map([['d3', 'https://esm.sh/d3@7.9.0?target=es2022']]);

const D3_7_9_1: ReadonlyMap<string, string> = new Map([['d3', 'https://esm.sh/d3@7.9.1?target=es2022']]);

const NATIVE_SIGNATURE_NOTEBOOK = readNotebookFile(`---
typerion: 1
title: Native packages
summary: ''
---

\`\`\`py {#python}
import demo
import numpy
value = 1
__all__ = ['value']
\`\`\`

\`\`\`ts {#python-reader}
import {value} from 'cell:python';
export const answer = value;
\`\`\`

\`\`\`r {#r}
library(glue)
value <- 1
\`\`\`

\`\`\`ts {#r-reader}
import {value} from 'cell:r';
export const answer = value;
\`\`\`

\`\`\`ts {#apart}
export const apart = 1;
\`\`\`
`).notebook!;

const NATIVE_SIGNATURE_JAVASCRIPT: ReadonlyMap<string, string> = new Map(
  NATIVE_SIGNATURE_NOTEBOOK.cells.filter(cell => cell.language === 'ts').map(cell => [cell.name, cell.source])
);

const PYTHON_ENVIRONMENT: NonNullable<BuiltNotebook['pythonPackages']> = {
  wheels: [
    {
      name: 'demo',
      version: '1.0.0',
      sha256: RESOLVED_SHA256,
      url: 'https://packages.example/demo-1.0.0-py3-none-any.whl'
    }
  ],
  pyodide: [{name: 'numpy', version: '2.4.0', sha256: RESOLVED_SHA256}],
  modules: [
    {module: 'demo', packageName: 'demo'},
    {module: 'numpy', packageName: 'numpy'}
  ]
};

const REPINNED_SHA256 = 'b'.repeat(64);

/** `c` reads `a` before `b`, though `b` sits nearer it, `d` reads only `c`, and `e` reads nothing. */
const TWO_ERRORS = readNotebookFile(
  "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n" +
    ['a', 'b', 'c', 'd', 'e'].map(name => `\`\`\`ts {#${name}}\n\n\`\`\`\n`).join('\n')
).notebook!;

const TWO_ERRORS_JAVASCRIPT: ReadonlyMap<string, string> = new Map([
  ['a', 'export const a = 1;'],
  ['b', 'export const b = 2;'],
  ['c', "import {a} from 'cell:a';\nimport {b} from 'cell:b';\nexport const c = a + b;"],
  ['d', "import {c} from 'cell:c';\nexport const d = c;"],
  ['e', 'export const e = 5;']
]);

const SQL_SHELL = {html: '<output></output>', css: 'output { display: block; }'};

const EXCESS_CRAN_PIN_COUNT = 2001;

const INVALID_CRAN_CASES: readonly CranCase[] = [
  {
    name: 'an unresolved version',
    pins: {cli: {version: 'latest', sha256: undefined}}
  },
  {
    name: 'an invalid package name',
    pins: {bad_name: {version: '1.0.0', sha256: undefined}}
  },
  {
    name: 'an oversized package map',
    pins: Object.fromEntries(
      Array.from({length: EXCESS_CRAN_PIN_COUNT}, (_, index) => [
        `pkg${index}`,
        {version: '1.0.0', sha256: undefined}
      ])
    )
  }
];

/*
 * Tests.
 */

test('a Run sends Python cells from their source, in the notebook’s order among the TypeScript ones', async () => {
  const plan = await planRun(
    {
      kind: 'checked',
      result: {
        problems: [],
        built: {
          javascriptByCell: new Map([
            ['a', 'export const a = 1;'],
            ['c', 'export const c = 2;']
          ]),
          moduleUrlByPackage: new Map(),
          definitionPositionsByCell: new Map(),
          valueExportsByCell: new Map()
        },
        lockAdditions: {},
        packageFailures: []
      }
    },
    MIXED,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({
    kind: 'run',
    cells: [
      {name: 'a', javascript: 'export const a = 1;'},
      {name: 'b', language: 'python', source: "from cell.a import a\nb = a\n__all__ = ['b']"},
      {name: 'c', javascript: 'export const c = 2;'}
    ]
  });
});

test('a Run sends Lua cells from their source', async () => {
  const notebook = readNotebookFile(
    '---\ntyperion: 1\ntitle: Lua\nsummary: Lua\n---\n\n```lua {#answer}\nreturn {answer = 42}\n```\n'
  ).notebook!;
  const plan = await planRun(
    {
      kind: 'checked',
      result: {
        problems: [],
        built: {
          javascriptByCell: new Map(),
          moduleUrlByPackage: new Map(),
          definitionPositionsByCell: new Map(),
          valueExportsByCell: new Map()
        },
        lockAdditions: {},
        packageFailures: []
      }
    },
    notebook,
    'captured',
    'every cell'
  );
  expect(plan).toMatchObject({
    kind: 'run',
    cells: [{name: 'answer', language: 'lua', source: 'return {answer = 42}'}]
  });
});

test('a Run retains R source and pins, compiled SQL mode and views, and notebook order', async () => {
  const plan = await planRun(
    {
      kind: 'checked',
      result: {
        problems: [],
        built: {
          javascriptByCell: new Map([
            ['first', 'export const first = 1;'],
            [
              'rows',
              "import {query} from 'typerion:sql'; export const rows = await query('SELECT 42 AS answer');"
            ],
            ['last', 'export const last = 2;']
          ]),
          moduleUrlByPackage: new Map(),
          definitionPositionsByCell: new Map(),
          valueExportsByCell: new Map()
        },
        lockAdditions: {},
        packageFailures: []
      }
    },
    {
      ...NATIVE_AND_SQL,
      cells: NATIVE_AND_SQL.cells.map(cell => (cell.language === 'sql' ? {...cell, shell: SQL_SHELL} : cell))
    },
    'captured',
    'every cell'
  );
  expect(plan).toEqual(
    expect.objectContaining({
      kind: 'run',
      cells: [
        expect.objectContaining({name: 'first', javascript: expect.any(String)}),
        {
          name: 'native',
          language: 'r',
          source: 'answer <- 42',
          packages: {
            cli: {version: '3.6.6'},
            digest: {version: '0.6.39', sha256: RESOLVED_SHA256}
          }
        },
        expect.objectContaining({name: 'rows', language: 'sql', viewShell: SQL_SHELL}),
        expect.objectContaining({name: 'last', javascript: expect.any(String)})
      ]
    })
  );
});

for (const {name, pins} of INVALID_CRAN_CASES) {
  test(`a Run refuses ${name} before sending any R cell`, async () => {
    const plan = await planRun(
      {
        kind: 'checked',
        result: {
          problems: [],
          built: {
            javascriptByCell: new Map(),
            moduleUrlByPackage: new Map(),
            definitionPositionsByCell: new Map(),
            valueExportsByCell: new Map()
          },
          lockAdditions: {},
          packageFailures: []
        }
      },
      {
        ...NATIVE_AND_SQL,
        cells: NATIVE_AND_SQL.cells.filter(cell => cell.language === 'r'),
        lock: {...NATIVE_AND_SQL.lock, packages: {cran: pins}, resolved: {}}
      },
      'captured',
      'every cell'
    );
    expect(plan.kind).toBe('blocked');
  });
}

test('a Run leaves unused CRAN metadata alone when there is no R source', async () => {
  const plan = await planRun(
    {
      kind: 'checked',
      result: {
        problems: [],
        built: {
          javascriptByCell: new Map([['a', 'export const a = 1;']]),
          moduleUrlByPackage: new Map(),
          definitionPositionsByCell: new Map(),
          valueExportsByCell: new Map()
        },
        lockAdditions: {},
        packageFailures: []
      }
    },
    {
      ...NOTEBOOK,
      lock: {...NOTEBOOK.lock, packages: {cran: {cli: {version: 'latest', sha256: undefined}}}}
    },
    'captured',
    'every cell'
  );
  expect(plan.kind).toBe('run');
});

test('a Run refuses an unbuilt notebook or a crashed check', async () => {
  const blocked = await planRun(
    {
      kind: 'checked',
      result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
    },
    MIXED,
    'captured',
    'every cell'
  );
  const crashed = await planRun(
    {kind: 'crashed', message: 'The checker stopped.'},
    NOTEBOOK,
    'captured',
    'every cell'
  );

  expect(blocked).toMatchObject({kind: 'blocked'});
  expect(crashed).toMatchObject({kind: 'blocked'});
});

test("a Run refuses a check the checker never answered in the checker's own words, and an error it answered as one that couldn't be checked", async () => {
  const unanswered = await planRun(
    {kind: 'unanswered', message: 'The checker stopped unexpectedly.'},
    NOTEBOOK,
    'captured',
    'every cell'
  );
  const crashed = await planRun(
    {kind: 'crashed', message: 'tsrs.wasm answered 503.'},
    NOTEBOOK,
    'captured',
    'every cell'
  );

  expect(unanswered).toEqual({kind: 'blocked', reason: 'The checker stopped unexpectedly.'});
  expect(crashed).toEqual({
    kind: 'blocked',
    reason: 'The notebook couldn’t be checked, so it can’t run: tsrs.wasm answered 503.'
  });
});

test('an unbuilt notebook says type errors only when a type checker found every error that stopped it', async () => {
  const typeError = {
    kind: 'cell',
    cell: 'a',
    range: undefined,
    severity: 'error',
    code: 'ts2322',
    message: ''
  } as const;
  const importError = {...typeError, code: 'import-from-below' as const};

  expect(await planBlocked([typeError])).toEqual({
    kind: 'blocked',
    reason: 'The notebook has type errors. Fix them to run it.'
  });
  expect(await planBlocked([typeError, importError])).toEqual({
    kind: 'blocked',
    reason: 'The notebook has errors. Fix them to run it.'
  });
});

test('a Run of every cell with no errors runs every built cell and holds none', async () => {
  const plan = await planRun(checkWith(CHAIN_JAVASCRIPT, []), CHAIN, 'captured', 'every cell');

  expect(plan).toMatchObject({
    kind: 'run',
    executed: ['top', 'upper', 'edited', 'down', 'apart', 'stars', 'reads-stars'],
    satOut: [],
    waitingOnByCell: new Map()
  });
});

test('static prose has no executable owner and does not hold back code beside it', async () => {
  const notebook = readNotebookFile(
    '---\ntyperion: 1\n---\n\n<!-- cell intro -->\nPlain prose.\n\n```ts {#a}\nexport const a = 1;\n```\n'
  ).notebook!;
  const plan = await planRun(
    checkWith(new Map([['a', 'export const a = 1;']]), []),
    notebook,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({
    kind: 'run',
    cells: [{name: 'a', javascript: 'export const a = 1;'}],
    executed: ['a'],
    satOut: []
  });
});

test('a Run in a cell after an edit above it plans exactly the edited cell, the target and what reads them', async () => {
  const lastRunSignatureByCell = readSignatures(
    await planRun(checkWith(CHAIN_JAVASCRIPT, []), CHAIN, 'captured', 'every cell')
  );
  const editedAbove = new Map(CHAIN_JAVASCRIPT).set(
    'upper',
    "import {top} from 'cell:top';\nexport const upper = top + 2;"
  );

  const plan = await planRun(checkWith(editedAbove, []), CHAIN, 'captured', {
    cells: ['edited'],
    lastRunSignatureByCell
  });

  expect(plan).toMatchObject({kind: 'run', executed: ['upper', 'edited', 'down']});
});

test('a package resolved to another version makes the cell importing it, above a Run, run again', async () => {
  const withPackage = new Map(CHAIN_JAVASCRIPT).set(
    'top',
    "import {max} from 'd3';\nexport const top = max([1]);"
  );
  const lastRunSignatureByCell = readSignatures(
    await planRun(checkWith(withPackage, [], D3_7_9_0), CHAIN, 'captured', 'every cell')
  );

  const plan = await planRun(checkWith(withPackage, [], D3_7_9_1), CHAIN, 'captured', {
    cells: ['edited'],
    lastRunSignatureByCell
  });

  expect(plan).toMatchObject({kind: 'run', executed: ['top', 'upper', 'edited', 'down']});
});

test('new wheel bytes and interpreter package pins invalidate an unchanged Python input, not an unrelated target', async () => {
  const initial = await planRun(
    checkWith(NATIVE_SIGNATURE_JAVASCRIPT, [], undefined, PYTHON_ENVIRONMENT),
    NATIVE_SIGNATURE_NOTEBOOK,
    'captured',
    'every cell'
  );
  const lastRunSignatureByCell = readSignatures(initial);
  const newWheel = {
    ...PYTHON_ENVIRONMENT,
    wheels: PYTHON_ENVIRONMENT.wheels.map(wheel => ({...wheel, sha256: REPINNED_SHA256}))
  };
  const wheelCheck = checkWith(NATIVE_SIGNATURE_JAVASCRIPT, [], undefined, newWheel);
  const wheelPlan = await planRun(wheelCheck, NATIVE_SIGNATURE_NOTEBOOK, 'captured', {
    cells: ['python-reader'],
    lastRunSignatureByCell
  });

  expect(wheelPlan).toMatchObject({kind: 'run', executed: ['python', 'python-reader']});
  expect(
    await planRun(wheelCheck, NATIVE_SIGNATURE_NOTEBOOK, 'captured', {
      cells: ['apart'],
      lastRunSignatureByCell
    })
  ).toMatchObject({kind: 'run', executed: ['apart']});

  const newInterpreterPin = {
    ...newWheel,
    pyodide: newWheel.pyodide.map(pin => ({...pin, sha256: REPINNED_SHA256}))
  };
  const interpreterPlan = await planRun(
    checkWith(NATIVE_SIGNATURE_JAVASCRIPT, [], undefined, newInterpreterPin),
    NATIVE_SIGNATURE_NOTEBOOK,
    'captured',
    {cells: ['python-reader'], lastRunSignatureByCell: readSignatures(wheelPlan)}
  );

  expect(interpreterPlan).toMatchObject({kind: 'run', executed: ['python', 'python-reader']});
});

test('a changed CRAN archive pin invalidates an unchanged R input before its reader runs', async () => {
  const notebook = {
    ...NATIVE_SIGNATURE_NOTEBOOK,
    lock: {
      ...NATIVE_SIGNATURE_NOTEBOOK.lock,
      packages: {cran: {glue: {version: '1.8.0', sha256: RESOLVED_SHA256}}},
      resolved: {}
    }
  };
  const check = checkWith(NATIVE_SIGNATURE_JAVASCRIPT, [], undefined, PYTHON_ENVIRONMENT);
  const initial = await planRun(check, notebook, 'captured', 'every cell');
  const repinned = {
    ...notebook,
    lock: {
      ...notebook.lock,
      packages: {cran: {glue: {version: '1.8.0', sha256: REPINNED_SHA256}}}
    }
  };
  const plan = await planRun(check, repinned, 'captured', {
    cells: ['r-reader'],
    lastRunSignatureByCell: readSignatures(initial)
  });

  expect(plan).toMatchObject({kind: 'run', executed: ['r', 'r-reader']});
});

test('a Run of a cell nothing else reads, with every cell as it last ran, plans that cell alone', async () => {
  const lastRunSignatureByCell = readSignatures(
    await planRun(checkWith(CHAIN_JAVASCRIPT, []), CHAIN, 'captured', 'every cell')
  );

  const plan = await planRun(checkWith(CHAIN_JAVASCRIPT, []), CHAIN, 'captured', {
    cells: ['apart'],
    lastRunSignatureByCell
  });

  expect(plan).toMatchObject({kind: 'run', executed: ['apart']});
});

test('an unfinished cell and its transitive readers sit out while independent cells run', async () => {
  const plan = await planRun(checkWith(CHAIN_JAVASCRIPT, []), CHAIN, 'captured', 'every cell');
  if (plan.kind !== 'run') {
    throw new Error('The complete fixture must build.');
  }
  const held = await holdFrozenRuns(plan, new Set(['upper', 'removed']));
  expect(held.executed).toEqual(['top', 'apart', 'stars', 'reads-stars']);
  expect(held.satOut).toEqual(['upper', 'edited', 'down']);
  expect(held.waitingOnByCell).toEqual(
    new Map([
      ['edited', 'upper'],
      ['down', 'upper']
    ])
  );
});

test('frozen holds preserve error holds and permit a complete zero-body admission', async () => {
  const plan = await planRun(
    checkWith(CHAIN_JAVASCRIPT, [describeError('stars', 'data-misfit')]),
    CHAIN,
    'captured',
    'every cell'
  );
  if (plan.kind !== 'run') {
    throw new Error('Independent cells must remain runnable.');
  }
  const held = await holdFrozenRuns(plan, new Set(['top', 'apart']));
  expect(held.executed).toEqual([]);
  expect(held.satOut).toEqual(CHAIN.cells.map(cell => cell.name));
  expect(held.waitingOnByCell.get('reads-stars')).toBe('stars');
});

test('a cell with a syntax error and a data cell with misfit values sit out with their readers, which wait on them', async () => {
  const problems = [describeError('upper', 'ts1109'), describeError('stars', 'data-misfit')];

  const plan = await planRun(checkWith(CHAIN_JAVASCRIPT, problems), CHAIN, 'captured', 'every cell');

  expect(plan).toMatchObject({
    kind: 'run',
    executed: ['top', 'apart'],
    satOut: ['upper', 'edited', 'down', 'stars', 'reads-stars'],
    waitingOnByCell: new Map([
      ['edited', 'upper'],
      ['down', 'upper'],
      ['reads-stars', 'stars']
    ])
  });
});

test('a cell with a type error runs, and so do the cells that read it', async () => {
  const plan = await planRun(
    checkWith(CHAIN_JAVASCRIPT, [describeError('upper', 'ts2353'), describeError('down', 'ts18046')]),
    CHAIN,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({kind: 'run', executed: CHAIN.cells.map(cell => cell.name), satOut: []});
});

test('an unreadable cell keeps its manifest ownership while its readers sit out and independent cells run', async () => {
  const javascript = new Map(CHAIN_JAVASCRIPT);
  javascript.delete('upper');

  const plan = await planRun(
    checkWith(javascript, [describeError('upper', 'ts1109')]),
    CHAIN,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({
    kind: 'run',
    executed: ['top', 'apart', 'stars', 'reads-stars'],
    satOut: ['upper', 'edited', 'down'],
    waitingOnByCell: new Map([
      ['edited', 'upper'],
      ['down', 'upper']
    ])
  });
  if (plan.kind !== 'run') {
    throw new Error('An unreadable cell must not block independent cells.');
  }
  expect(plan.cells.map(cell => cell.name)).toEqual(CHAIN.cells.map(cell => cell.name));
});

test('a Run in a cell reading an erring cell holds it back, though the erring cell is as it last ran', async () => {
  const lastRunSignatureByCell = readSignatures(
    await planRun(checkWith(CHAIN_JAVASCRIPT, []), CHAIN, 'captured', 'every cell')
  );

  const plan = await planRun(
    checkWith(CHAIN_JAVASCRIPT, [describeError('upper', 'ts1109')]),
    CHAIN,
    'captured',
    {
      cells: ['edited'],
      lastRunSignatureByCell
    }
  );

  expect(plan).toMatchObject({
    kind: 'blocked',
    reason: 'Fix the type errors in cell upper first.',
    cause: {kind: 'type-errors', cellNames: ['upper']},
    admission: {
      executed: [],
      satOut: ['upper', 'edited', 'down'],
      waitingOnByCell: new Map([
        ['edited', 'upper'],
        ['down', 'upper']
      ])
    }
  });
});

test('a cell reading two erring cells waits on the one nearer above it, and so does a cell reading it', async () => {
  const problems = [describeError('a', 'ts1109'), describeError('b', 'ts1109')];

  const plan = await planRun(
    checkWith(TWO_ERRORS_JAVASCRIPT, problems),
    TWO_ERRORS,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({
    kind: 'run',
    executed: ['e'],
    waitingOnByCell: new Map([
      ['c', 'b'],
      ['d', 'b']
    ])
  });
});

test("a held run names every cell at fault, and says errors once one is not a type checker's", async () => {
  const plan = await planRun(
    checkWith(TWO_ERRORS_JAVASCRIPT, [describeError('a', 'ts1109'), describeError('b', 'reserved-name')]),
    TWO_ERRORS,
    'captured',
    {cells: ['d'], lastRunSignatureByCell: new Map()}
  );

  expect(plan).toMatchObject({
    kind: 'blocked',
    reason: 'Fix the errors in cells a, b first.',
    countReason: 'Fix errors in 2 cells to run'
  });
});

test('an all-held data draft stays blocked while carrying a complete zero-body admission', async () => {
  const notebook = readNotebookFile(
    "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n" +
      '```csv {#data types="amount:number"}\nname,amount\nfirst,heavy\n```\n\n' +
      "```ts {#reader}\nimport {rows} from 'cell:data';\nexport const count = rows.length;\n```\n"
  ).notebook!;
  const javascript = new Map([
    ['data', "export const rows = [{name: 'first', amount: 'heavy'}];"],
    ['reader', "import {rows} from 'cell:data'; export const count = rows.length;"]
  ]);
  const plan = await planRun(
    checkWith(javascript, [describeError('data', 'data-misfit')]),
    notebook,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({
    kind: 'blocked',
    reason: 'Fix the values that don’t fit in cell data first.',
    countReason: 'Fix values that don’t fit in 1 cell to run',
    cause: {kind: 'type-errors', cellNames: ['data']},
    admission: {
      executed: [],
      satOut: ['data', 'reader'],
      waitingOnByCell: new Map([['reader', 'data']])
    }
  });
  if (plan.kind === 'blocked') {
    expect(plan.admission?.cells.map(cell => cell.name)).toEqual(['data', 'reader']);
  }
});

test('an import from below refuses admission even when an independent body could run', async () => {
  const notebook = readNotebookFile(
    "---\ntyperion: 1\ntitle: ''\nsummary: ''\n---\n\n" +
      "```ts {#reader}\nimport {value} from 'cell:below';\nexport {value};\n```\n\n" +
      '```ts {#below}\nexport const value = 1;\n```\n'
  ).notebook!;
  const javascript = new Map([
    ['reader', "import {value} from 'cell:below'; export {value};"],
    ['below', 'export const value = 1;']
  ]);
  const plan = await planRun(
    checkWith(javascript, [describeError('reader', 'import-from-below')]),
    notebook,
    'captured',
    'every cell'
  );

  expect(plan).toMatchObject({
    kind: 'blocked',
    reason: 'Cells can only import cells above them. Check cell reader.',
    countReason: '1 cell imports a cell below',
    cause: {kind: 'import-order', cellNames: ['reader']}
  });
  if (plan.kind === 'blocked') {
    expect(plan.admission).toBeUndefined();
  }
});

test('the cells edited after a run started waiting stay marked, and the rest clear', async () => {
  const lastEditByCell = new Map([
    ['before', 2],
    ['during', 5]
  ]);

  expect(listCellsEditedSince(lastEditByCell, 3)).toEqual(['during']);
});

/*
 * Helpers.
 */

/** A check that built `javascriptByCell` beside `problems`, as the compiler builds a cell that errs. */
function checkWith(
  javascriptByCell: ReadonlyMap<string, string>,
  problems: readonly CompileProblem[],
  moduleUrlByPackage: ReadonlyMap<string, string> = new Map(),
  pythonPackages?: BuiltNotebook['pythonPackages']
): CheckOutcome {
  return {
    kind: 'checked',
    result: {
      problems,
      built: {
        javascriptByCell,
        moduleUrlByPackage,
        definitionPositionsByCell: new Map(),
        valueExportsByCell: new Map(),
        pythonPackages
      },
      lockAdditions: {},
      packageFailures: []
    }
  };
}

function describeError(cell: string, code: CompileProblem['code']): CompileProblem {
  return {kind: 'cell', cell, range: undefined, severity: 'error', code, message: ''};
}

function readSignatures(plan: RunPlan): ReadonlyMap<string, string> {
  if (plan.kind !== 'run') {
    throw new Error(`Expected a run, not: ${plan.reason}`);
  }
  return plan.signatureByCell;
}

function planBlocked(problems: readonly CompileProblem[]): Promise<RunPlan> {
  return planRun(
    {kind: 'checked', result: {problems, built: undefined, lockAdditions: {}, packageFailures: []}},
    NOTEBOOK,
    'captured',
    'every cell'
  );
}
