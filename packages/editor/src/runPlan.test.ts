import type {CompileProblem} from '@typerionlabs/compiler';
import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {listCellsEditedSince, planRun} from '#/runPlan.ts';

/*
 * Types.
 */

type CranCase = {
  readonly name: string;
  readonly pins: NonNullable<Notebook['lock']['packages']['cran']>;
  readonly refusal: string;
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

const SQL_SHELL = {html: '<output></output>', css: 'output { display: block; }'};

const EXCESS_CRAN_PIN_COUNT = 2001;

const INVALID_CRAN_CASES: readonly CranCase[] = [
  {
    name: 'an unresolved version',
    pins: {cli: {version: 'latest', sha256: undefined}},
    refusal:
      "The lock's CRAN version for `cli`, `latest`, isn't a version. Write digits joined by dots or dashes, such as `1.8.0`."
  },
  {
    name: 'an invalid package name',
    pins: {bad_name: {version: '1.0.0', sha256: undefined}},
    refusal:
      "The lock's CRAN package `bad_name` isn't a package name. Start with a letter, then use letters, digits and dots, such as `data.table`."
  },
  {
    name: 'an oversized package map',
    pins: Object.fromEntries(
      Array.from({length: EXCESS_CRAN_PIN_COUNT}, (_, index) => [
        `pkg${index}`,
        {version: '1.0.0', sha256: undefined}
      ])
    ),
    refusal: 'A run can pin at most 2,000 CRAN packages. Remove the ones no R cell loads.'
  }
];

/*
 * Tests.
 */

test('a Run sends Python cells from their source, in the notebook’s order among the TypeScript ones', () => {
  const plan = planRun(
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
    'captured'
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

test('a Run retains R source and pins, compiled SQL mode and views, and notebook order', () => {
  const plan = planRun(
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
    'captured'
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

for (const {name, pins, refusal} of INVALID_CRAN_CASES) {
  test(`a Run refuses ${name} before sending any R cell`, () => {
    const plan = planRun(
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
      'captured'
    );
    expect(plan.kind).toBe('blocked');
    if (plan.kind === 'blocked') {
      expect(plan.reason).toBe(refusal);
    }
  });
}

test('a Run leaves unused CRAN metadata alone when there is no R source', () => {
  const plan = planRun(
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
    'captured'
  );
  expect(plan.kind).toBe('run');
});

test('a Run refuses an unbuilt notebook or a crashed check', () => {
  const blocked = planRun(
    {
      kind: 'checked',
      result: {problems: [], built: undefined, lockAdditions: {}, packageFailures: []}
    },
    MIXED,
    'captured'
  );
  const crashed = planRun({kind: 'crashed', message: 'The checker stopped.'}, NOTEBOOK, 'captured');

  expect(blocked).toMatchObject({kind: 'blocked'});
  expect(crashed).toMatchObject({kind: 'blocked'});
});

test("a Run refuses a check the checker never answered in the checker's own words, and an error it answered as one that couldn't be checked", () => {
  const unanswered = planRun(
    {kind: 'unanswered', message: 'The checker stopped unexpectedly.'},
    NOTEBOOK,
    'captured'
  );
  const crashed = planRun({kind: 'crashed', message: 'tsrs.wasm answered 503.'}, NOTEBOOK, 'captured');

  expect(unanswered).toEqual({kind: 'blocked', reason: 'The checker stopped unexpectedly.'});
  expect(crashed).toEqual({
    kind: 'blocked',
    reason: 'The notebook couldn’t be checked, so it can’t run: tsrs.wasm answered 503.'
  });
});

test('an unbuilt notebook says type errors only when a type checker found every error that stopped it', () => {
  const typeError = {
    kind: 'cell',
    cell: 'a',
    range: undefined,
    severity: 'error',
    code: 'ts2322',
    message: ''
  } as const;
  const importError = {...typeError, code: 'import-from-below'};

  expect(planBlocked([typeError])).toEqual({
    kind: 'blocked',
    reason: 'The notebook has type errors. Fix them to run it.'
  });
  expect(planBlocked([typeError, importError])).toEqual({
    kind: 'blocked',
    reason: 'The notebook has errors. Fix them to run it.'
  });
});

test('the cells edited after a run started waiting stay marked, and the rest clear', () => {
  const lastEditByCell = new Map([
    ['before', 2],
    ['during', 5]
  ]);

  expect(listCellsEditedSince(lastEditByCell, 3)).toEqual(['during']);
});

/*
 * Helpers.
 */

function planBlocked(problems: readonly CompileProblem[]): ReturnType<typeof planRun> {
  return planRun(
    {kind: 'checked', result: {problems, built: undefined, lockAdditions: {}, packageFailures: []}},
    NOTEBOOK,
    'captured'
  );
}
