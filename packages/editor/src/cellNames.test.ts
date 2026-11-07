import type {Cell, CellLanguage} from '@typerionlabs/format';
import {expect, test} from 'vitest';

import {
  computeCellRenameEdits,
  computeNextCellName,
  normalizeCellNameInput,
  validateCellName
} from '#/cellNames.ts';

/*
 * Constants.
 */

const RENAME_IMPORTS =
  "import {speed as velocity} from 'cell:old-name';\nconst load = () => import('cell:old-name');\n";

const RENAMED_IMPORTS =
  "import {speed as velocity} from 'cell:fresh';\nconst load = () => import('cell:fresh');\n";

const RENAME_JSX = '\nexport const element = <p>{velocity}</p>;';

/*
 * Tests.
 */

test("a rename rewrites each language's reads of the cell, and leaves strings, comments and lookalikes", () => {
  const cases: readonly (readonly [CellLanguage, string, string])[] = [
    [
      'ts',
      "import {a} from 'cell:old-name';\nconst note = 'cell:old-name';\nimport('cell:old-name-2');",
      "import {a} from 'cell:fresh';\nconst note = 'cell:old-name';\nimport('cell:old-name-2');"
    ],
    [
      'py',
      'from cell.old_name import a\n# from cell.old_name import b',
      'from cell.fresh import a\n# from cell.old_name import b'
    ],
    [
      'r',
      "x <- cell.old_name::a # cell.old_name::c\n'cell.old_name::b'",
      "x <- cell.fresh::a # cell.old_name::c\n'cell.old_name::b'"
    ],
    [
      'sql',
      'select * from cell.old_name.rows where v > $cell.old_name.limit -- cell.old_name',
      'select * from cell.fresh.rows where v > $cell.fresh.limit -- cell.old_name'
    ],
    [
      'md',
      'Speed is ${cell.oldName.speed}, as cell.oldName says.',
      'Speed is ${cell.fresh.speed}, as cell.oldName says.'
    ]
  ];

  for (const [language, before, after] of cases) {
    const cell = {name: 'reader', language, source: before} as Cell;

    expect(applyEdits(before, computeCellRenameEdits(cell, 'old-name', 'fresh')), language).toBe(after);
  }
});

test.each([
  "import {a} from 'cell:old-name';\nexport const element = <p>{a}</p>;",
  "import {a} from 'cell:old-name';\nconst unfinished = `still typing"
])('a rename keeps imports connected even when the lexer cannot parse the reader: %s', source => {
  const cell = {name: 'reader', language: 'ts', source} as Cell;
  expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(
    source.replace('cell:old-name', 'cell:fresh')
  );
});

test.each([
  ['JavaScript string', `const note = "from 'cell:old-name'";`],
  ['line comment', "// from 'cell:old-name'\n"],
  ['block comment', "/* import('cell:old-name') */"],
  ['regular expression', "const pattern = /from 'cell:old-name'/;"],
  ['template text', "const note = `from 'cell:old-name'`;"],
  ['JSX attribute', `<p title="from 'cell:old-name'">{velocity}</p>;`],
  ['JSX text', "<p>from 'cell:old-name' {velocity}</p>;"],
  ['JSX expression string', `<p>{"from 'cell:old-name'"}{velocity}</p>;`],
  ['default export value', "export default 'cell:old-name';"],
  ['namespace export name', 'export * as "cell:old-name" from "cell:other";']
])('a recovery-mode rename preserves authored %s while updating genuine imports', (_name, data) => {
  const source = RENAME_IMPORTS + data + RENAME_JSX;
  const cell = {name: 'reader', language: 'ts', source} as Cell;
  expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(
    RENAMED_IMPORTS + data + RENAME_JSX
  );
});

test.each([
  [
    RENAME_IMPORTS + "const unfinished = `from 'cell:old-name'",
    RENAMED_IMPORTS + "const unfinished = `from 'cell:old-name'"
  ],
  [
    "const unfinished = `still typing\nimport {speed as velocity} from 'cell:old-name';",
    "const unfinished = `still typing\nimport {speed as velocity} from 'cell:old-name';"
  ],
  [
    "const unfinished = `value ${import('cell:old-name')}",
    "const unfinished = `value ${import('cell:fresh')}"
  ]
])(
  'a recovery-mode rename distinguishes unfinished template text from an actual import expression',
  (source, expected) => {
    expect(
      applyEdits(source, computeCellRenameEdits({language: 'ts', source} as Cell, 'old-name', 'fresh'))
    ).toBe(expected);
  }
);

test.each([
  "import 'cell:old-name';",
  "import type {Shape as Model} from 'cell:old-name';",
  "export {speed as velocity} from 'cell:old-name';",
  "export type {Shape as Model} from 'cell:old-name';",
  "export * as named from 'cell:old-name';",
  "export type * from 'cell:old-name';",
  "export /* types */ type /* shared */ * from 'cell:old-name';",
  "export type * as named from 'cell:old-name';",
  "export /* types */ type /* shared */ * as named from 'cell:old-name';",
  "type Model = import('cell:old-name').Model;",
  "const load = () => import(('cell:old-name'));",
  "const view = <p>{import('cell:old-name')}</p>;",
  "import {broken from 'cell:old-name';"
])('a recovery-mode rename follows the real specifier in %s', declaration => {
  const source = declaration + RENAME_JSX;
  const cell = {name: 'reader', language: 'ts', source} as Cell;
  expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(
    declaration.replace('cell:old-name', 'cell:fresh') + RENAME_JSX
  );
});

test.each([
  [String.raw`const loading = import('cell:old\u002dname');`, "const loading = import('cell:fresh');"],
  [String.raw`const loading = import("\u0063ell:old-name");`, 'const loading = import("cell:fresh");'],
  [
    String.raw`import {speed as velocity} from "cell:old\u002dname";`,
    'import {speed as velocity} from "cell:fresh";'
  ],
  [String.raw`import '\u0063ell:old-name';`, "import 'cell:fresh';"],
  [
    String.raw`export type {Row as Model} from "\u0063ell:old-name";`,
    'export type {Row as Model} from "cell:fresh";'
  ],
  [
    String.raw`export type * as named from 'cell:old\u002dname';`,
    "export type * as named from 'cell:fresh';"
  ],
  ['const loading = import(`cell:old-name`);', 'const loading = import(`cell:fresh`);'],
  ['const loading = import(`cell:old\\u002dname`);', 'const loading = import(`cell:fresh`);'],
  [String.raw`type Model = import('cell:old\u002dname').Model;`, "type Model = import('cell:fresh').Model;"],
  ["type Model = import('cell:old-name').Model;", "type Model = import('cell:fresh').Model;"],
  ['const loading = import((`cell:old-name`));', 'const loading = import((`cell:fresh`));'],
  ['const loading = import((`cell:old\\u002dname`));', 'const loading = import((`cell:fresh`));'],
  ["const loading = import('cell:old\\\r\n-name');", "const loading = import('cell:fresh');"],
  ['import {speed} from "cell:old\\\r\n-name";', 'import {speed} from "cell:fresh";'],
  ["const loading = import('cell:old\\\n-name');", "const loading = import('cell:fresh');"]
])('a rename decodes the entire specifier and preserves its quotes in %s', (declaration, renamed) => {
  for (const suffix of ['', RENAME_JSX]) {
    const source = declaration + suffix;
    const cell = {name: 'reader', language: 'ts', source} as Cell;
    expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(renamed + suffix);
  }
});

test.each([
  'const loading = import(`cell:${name}`);',
  'const loading = import(`cell:old-name${suffix}`);',
  "const loading = import(`cell:${'old-name'}`);",
  'const note = `cell:old-name`;'
])('a rename preserves computed imports and authored template data in %s', declaration => {
  for (const suffix of ['', RENAME_JSX]) {
    const source = RENAME_IMPORTS + declaration + suffix;
    const cell = {name: 'reader', language: 'ts', source} as Cell;
    expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(
      RENAMED_IMPORTS + declaration + suffix
    );
  }
});

test.each([
  [
    'py',
    'import cell.a, cell.old_name\nnote = """\nfrom cell.old_name import x\n"""',
    'import cell.a, cell.fresh\nnote = """\nfrom cell.old_name import x\n"""'
  ],
  [
    'r',
    'x <- cell.old_name::a\nr"(a " cell.old_name::b)"\nmy.cell.old_name::c',
    'x <- cell.fresh::a\nr"(a " cell.old_name::b)"\nmy.cell.old_name::c'
  ],
  [
    'md',
    '${cell.oldName.a + x.cell.oldName.a + "cell.oldName.a"}',
    '${cell.fresh.a + x.cell.oldName.a + "cell.oldName.a"}'
  ],
  [
    'sql',
    'SELECT * FROM CELL.OLD_NAME.rows WHERE value > $CELL.OLD_NAME.limit',
    'SELECT * FROM CELL.fresh.rows WHERE value > $CELL.fresh.limit'
  ]
] as const)('a %s rename leaves non-cell mentions intact', (language, source, expected) => {
  expect(applyEdits(source, computeCellRenameEdits({language, source} as Cell, 'old-name', 'fresh'))).toBe(
    expected
  );
});

test.each(['\n', '\r\n'])(
  'a Python rename preserves a backslash-continued string with %j line endings',
  newline => {
    const continued = `note = 'first\\${newline}from cell.old_name import a\\${newline}last'`;
    const source = `${continued}${newline}from cell.old_name import actual`;
    const cell = {language: 'py', source} as Cell;
    expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(
      `${continued}${newline}from cell.fresh import actual`
    );
  }
);

test.each([
  '"from cell.old_name"',
  '"join cell.old_name"',
  '"$cell.old_name.limit"',
  '"--from cell.old_name"',
  '"value ""from cell.old_name"""'
])('a SQL rename preserves quoted identifier %s while rewriting real reads', identifier => {
  const source = `select value as ${identifier}, '"' as quote from cell.old_name.rows where value > $cell.old_name.limit`;
  const cell = {language: 'sql', source} as Cell;
  expect(applyEdits(source, computeCellRenameEdits(cell, 'old-name', 'fresh'))).toBe(
    `select value as ${identifier}, '"' as quote from cell.fresh.rows where value > $cell.fresh.limit`
  );
});

test("a new cell's default name counts past every name in use and every one given, so none comes back", () => {
  expect(computeNextCellName(['cell-1', 'intro', 'cell-3'], '0')).toBe('cell-4');
  expect(computeNextCellName(['cell-1'], '5')).toBe('cell-6');
  expect(computeNextCellName([], '0')).toBe('cell-1');
});

test('default names increment exactly beyond the largest safe JavaScript number', () => {
  expect(computeNextCellName(['cell-9007199254740992'], '0')).toBe('cell-9007199254740993');
  expect(computeNextCellName([], '9007199254740993')).toBe('cell-9007199254740994');
});

test('default naming reaches the last valid name without emitting an invalid successor', () => {
  const nameLimit = 64;
  const digits = nameLimit - 'cell-'.length;
  const highest = '9'.repeat(digits);
  const penultimate = `${'9'.repeat(digits - 1)}8`;
  const lastName = `cell-${highest}`;
  expect(computeNextCellName([`cell-${penultimate}`], '0')).toBe(lastName);
  expect(validateCellName(lastName, [], undefined)).toBeUndefined();
  expect(computeNextCellName([lastName], '0')).toBeUndefined();
  expect(computeNextCellName([], highest)).toBeUndefined();
});

test('a typed name keeps to what a name holds, and what that leaves wrong is said', () => {
  expect(normalizeCellNameInput('Per Planet_Data!')).toBe('per-planet-data');
  expect(validateCellName('2nd', [], undefined)).toMatch(/starting with a letter/);
  expect(validateCellName('taken', ['taken'], 'mine')).toBe('Another cell is already named taken.');
  expect(validateCellName('mine', ['mine'], 'mine')).toBeUndefined();
  expect(validateCellName('a'.repeat(65), [], undefined)).toMatch(/at most 64/);
});

/*
 * Helpers.
 */

function applyEdits(source: string, edits: readonly {from: number; to: number; insert: string}[]): string {
  return edits
    .toSorted((a, b) => b.from - a.from)
    .reduce((text, edit) => `${text.slice(0, edit.from)}${edit.insert}${text.slice(edit.to)}`, source);
}
