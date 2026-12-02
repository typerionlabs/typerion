import {readNotebookFile} from '@typerionlabs/format';
import {expect, it} from 'vite-plus/test';

import {describeRenameCollision} from '#/renameCollisions.ts';

/*
 * Tests.
 */

it.each([
  {language: 'ts', source: 'const records = 1; console.log(rows);'},
  {language: 'ts', source: 'function f(records: number) { return rows; }'},
  {language: 'ts', source: 'if (true) { var records = 1; } console.log(rows);'},
  {language: 'ts', source: 'const {records} = other; console.log(rows);'},
  {language: 'py', source: 'records = 1\nprint(rows)'},
  {language: 'py', source: 'def f(records):\n    return rows'},
  {language: 'py', source: 'records, other = [1, 2]\nprint(rows)'},
  {language: 'py', source: 'from other import records\nprint(rows)'},
  {language: 'py', source: 'with resource() as records:\n    print(rows)'},
  {language: 'py', source: 'try:\n    pass\nexcept Exception as records:\n    print(rows)'},
  {language: 'py', source: 'print(records := 1, rows)'},
  {language: 'py', source: 'def f():\n    global records\n    records = 1\nf()\nprint(rows)'},
  {language: 'py', source: 'items = [records := value for value in [1]]\nprint(rows)'},
  {language: 'py', source: 'items = [rows for records in [1]]'}
] as const)('$language refuses a captured binding in $source', ({language, source}) => {
  const refusal = findCollision(language, source);
  expect(refusal).toContain('`reader`');
  expect(refusal).toContain('`records`');
});

it.each([
  {language: 'ts', source: 'function f() { const records = 1; return records; } console.log(rows);'},
  {
    language: 'ts',
    source: "import {rows as local} from 'cell:owner'; const records = 1; console.log(local);"
  },
  {language: 'ts', source: 'const other = {records: 1}; console.log(rows);'},
  {language: 'ts', source: 'const records = 1; export {records as rows};'},
  {language: 'py', source: 'def f():\n    records = 1\n    return records\nprint(rows)'},
  {language: 'py', source: 'from cell.owner import rows as local\nrecords = 1\nprint(local)'},
  {language: 'py', source: 'records = 1\nprint(cell.owner.rows)'},
  {language: 'py', source: 'items = [records for records in [1]]\nprint(rows)'},
  {language: 'py', source: 'other.records = 1\nprint(rows)'}
] as const)('$language preserves independent bindings in $source', ({language, source}) => {
  expect(findCollision(language, source)).toBeUndefined();
});

/*
 * Helpers.
 */

function findCollision(language: 'ts' | 'py', source: string): string | undefined {
  const notebook = readNotebookFile(
    `---\ntyperion: 1\n---\n\n\`\`\`${language} {#reader}\n${source}\n\`\`\`\n`
  ).notebook;
  if (notebook === undefined) {
    throw new Error('The collision fixture must parse.');
  }
  const edits = [...source.matchAll(/\brows\b/g)].map(match => ({
    from: match.index,
    to: match.index + 4,
    insert: 'records'
  }));
  return describeRenameCollision(notebook, [{cell: 'reader', source, edits}], 'records');
}
