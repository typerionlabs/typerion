import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {expect, test} from 'vite-plus/test';

import {analyzeLua, loadLuaAnalyzer} from '#/luaChecker/luaChecker.ts';
import type {LuaAnalyzer, LuaStub} from '#/luaChecker/luaChecker.ts';
import {askLua} from '#/luaChecker/luaLanguage.ts';
import type {CellCompletion} from '#/types/language.ts';

const analyzer = readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url)).then(
  loadLuaAnalyzer
);

function notebook(consumer: string, producer = 'return {total=42}'): Notebook {
  const parsed = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#producer}
${producer}
\`\`\`
\`\`\`lua {#consumer}
${consumer}
\`\`\`
\`\`\`lua {#later}
return {tomorrow=1}
\`\`\`
`).notebook;
  if (parsed === undefined) {
    throw new Error('The auto-import notebook must parse.');
  }
  return parsed;
}

function complete(checker: LuaAnalyzer, book: Notebook, stubs: readonly LuaStub[] = []) {
  const source = book.cells.find(cell => cell.name === 'consumer')!.source;
  const offset = source.lastIndexOf('tot') + 3;
  const answer = askLua(
    checker,
    {
      feature: 'complete',
      notebook: book,
      cell: 'consumer',
      offset,
      triggerCharacter: undefined
    },
    stubs
  );
  if (answer.feature !== 'complete' || answer.value === undefined) {
    throw new Error('Expected Lua completions.');
  }
  return answer.value;
}

function resolve(checker: LuaAnalyzer, book: Notebook, completion: CellCompletion) {
  const answer = askLua(
    checker,
    {
      feature: 'resolveCompletion',
      notebook: book,
      cell: 'consumer',
      item: structuredClone(completion.item)
    },
    []
  );
  if (answer.feature !== 'resolveCompletion') {
    throw new Error('Expected resolved Lua completion.');
  }
  return answer.value;
}

test('accepting a shared name inserts a require and checks the completed code', async () => {
  const checker = await analyzer;
  const book = notebook('-- 🌙\nreturn {answer=tot}');
  const offers = complete(checker, book);
  const total = offers.items.find(item => item.label === 'total' && item.source === 'cell.producer');
  expect(total).toBeDefined();
  const resolved = resolve(checker, book, total!);
  const edits = [...resolved.additionalEdits, total!.edit].toSorted((a, b) => b.from - a.from);
  const source = edits.reduce(
    (text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to),
    offers.cellSource
  );
  const checked = analyzeLua(checker, notebook(source));
  expect(source).toContain('local total = require("cell.producer").total');
  expect(checked.cells.flatMap(cell => cell.diagnostics)).toEqual([]);
  expect(offers.isIncomplete).toBe(true);
  expect(offers.items.some(item => item.source === 'cell.later')).toBe(false);
});

test.each([
  'local total=1\nreturn {answer=tot}',
  'local function f(total) return tot end',
  'local require=function() end\nreturn {answer=tot}',
  'local _ENV={}\nreturn {answer=tot}',
  'return {total=1}',
  '-- tot',
  'return {text="tot"}',
  'local row={}\nreturn {answer=row.tot}'
])('does not auto-import over bindings or outside a bare expression: %s', async source => {
  const offers = complete(await analyzer, notebook(source));
  expect(offers.items.filter(item => item.source !== undefined)).toEqual([]);
});

test('expires an import when its exporting owner changes even if the consumer does not', async () => {
  const checker = await analyzer;
  const book = notebook('return {answer=tot}');
  const total = complete(checker, book).items.find(item => item.source === 'cell.producer')!;
  const changed = notebook('return {answer=tot}', 'return {total="changed"}');
  expect(resolve(checker, changed, total).additionalEdits).toEqual([]);
});

test('keeps same-named exports pinned to the selected cell', async () => {
  const checker = await analyzer;
  const first = notebook('return {answer=tot}');
  const producer = first.cells[0]!;
  const book = {
    ...first,
    cells: [producer, {...producer, name: 'other', source: 'return {total=7}'}, ...first.cells.slice(1)]
  };
  const totals = complete(checker, book).items.filter(item => item.label === 'total');
  expect(totals.map(item => item.source).toSorted((a, b) => (a ?? '').localeCompare(b ?? ''))).toEqual([
    'cell.other',
    'cell.producer'
  ]);
  for (const total of totals) {
    expect(resolve(checker, book, total).additionalEdits).toEqual([
      {from: 0, to: 0, insert: `local total = require("${total.source}").total\n`}
    ]);
  }
});

test('offers checked foreign data without exposing non-identifier fields', async () => {
  const checker = await analyzer;
  const book = notebook('return {answer=tot}');
  const foreign = {
    ...book,
    cells: book.cells.map(cell =>
      cell.name === 'producer' ? {...cell, language: 'ts' as const, source: 'export const total=42;'} : cell
    )
  };
  const offers = complete(checker, foreign, [
    {name: 'cell.producer', source: 'return {total=42, ["total mass"]=1}'}
  ]);
  expect(offers.items.filter(item => item.source === 'cell.producer').map(item => item.label)).toEqual([
    'total'
  ]);
});
