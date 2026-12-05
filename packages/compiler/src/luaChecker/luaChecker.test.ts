import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {analyzeLua, loadLuaAnalyzer, luaSharedTypes} from '#/luaChecker/luaChecker.ts';
import {computeLuaCrossTypeStub} from '#/luaChecker/luaCrossTypes.ts';
import {askLua} from '#/luaChecker/luaLanguage.ts';
import {loadCompileTools} from '#/node.ts';

function notebook(source: string): Notebook {
  const result = readNotebookFile(`---\ntyperion: 1\n---\n\n\`\`\`lua {#producer}\n${source}\n\`\`\`\n`);
  if (result.notebook === undefined) {
    throw new Error('Notebook fixture did not parse.');
  }
  return result.notebook;
}

async function analyzer() {
  return loadLuaAnalyzer(await readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url)));
}

it('checks data imports in both directions across Lua and TypeScript', async () => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`ts {#producer}
export const count = 3;
\`\`\`
\`\`\`lua {#lua}
local producer = require("cell.producer")
---@type string
local wrong = producer.count
return {value = 3}
\`\`\`
\`\`\`ts {#consumer}
import {value} from "cell:lua";
export const wrong: string = value;
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('Notebook fixture did not parse.');
  }
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const result = await buildNotebook(tools, read.notebook, async () => ({kind: 'missing'}));
  expect(
    result.problems.some(
      problem => problem.kind === 'cell' && problem.cell === 'lua' && problem.severity === 'error'
    )
  ).toBe(true);
  expect(
    result.problems.some(
      problem => problem.kind === 'cell' && problem.cell === 'consumer' && problem.severity === 'error'
    )
  ).toBe(true);
});

it.each([
  [
    'string-or-bytes',
    'return {raw = string.char(255)}',
    'raw.toUpperCase()',
    'typeof raw === "string" ? raw.length : raw.byteLength'
  ],
  [
    'number-or-bigint',
    '---@return number\nlocal function read() return 9223372036854775807 end\nreturn {raw = read()}',
    'raw.toFixed(0)',
    'typeof raw === "number" ? raw.toFixed(0) : raw.toString()'
  ]
] as const)('requires %s narrowing for Lua primitive consumers', async (_kind, source, unsafe, narrowed) => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#producer}
${source}
\`\`\`
\`\`\`ts {#unsafe}
import {raw} from "cell:producer";
export const value = ${unsafe};
\`\`\`
\`\`\`ts {#narrowed}
import {raw} from "cell:producer";
export const value = ${narrowed};
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('Notebook fixture did not parse.');
  }
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const result = await buildNotebook(tools, read.notebook, async () => ({kind: 'missing'}));
  expect(
    result.problems.some(
      problem => problem.kind === 'cell' && problem.cell === 'unsafe' && problem.severity === 'error'
    )
  ).toBe(true);
  expect(
    result.problems.filter(
      problem => problem.kind === 'cell' && problem.cell !== 'unsafe' && problem.severity === 'error'
    )
  ).toEqual([]);
});

it('checks Lua data imported by Python', async () => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#source}
return {value=3}
\`\`\`
\`\`\`py {#consumer}
from cell.source import value
text: str = value
__all__ = ["text"]
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('Notebook fixture did not parse.');
  }
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const result = await buildNotebook(tools, read.notebook, async () => ({kind: 'missing'}));
  expect(
    result.problems.some(
      problem => problem.kind === 'cell' && problem.cell === 'consumer' && problem.severity === 'error'
    )
  ).toBe(true);
});

it('uses checked Lua exports rather than shadowed or unreachable source fields', async () => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#shadow}
local M={count=1}
local function private(M) M.hidden=2 end
return M
\`\`\`
\`\`\`lua {#branch}
if true then return {count=1} end
return {fallback=2}
\`\`\`
\`\`\`ts {#consumer}
import {count as first, hidden} from "cell:shadow";
import {count as second, fallback} from "cell:branch";
export const all = [first, second, hidden, fallback];
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('Notebook fixture did not parse.');
  }
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const result = await buildNotebook(tools, read.notebook, async () => ({kind: 'missing'}));
  expect(result.built?.valueExportsByCell.get('shadow')?.names).toEqual(['count']);
  expect(result.built?.valueExportsByCell.get('branch')?.names).toEqual(['count']);
  const messages = result.problems
    .filter(problem => problem.kind === 'cell' && problem.cell === 'consumer')
    .map(problem => problem.message)
    .join('\n');
  expect(messages).toContain('hidden');
  expect(messages).toContain('fallback');
});

describe('Lua analyzer integration', () => {
  it('maps inferred record fields into declarations', async () => {
    const source = 'return {count = 3, ratio = 1.5, title = "ready"}';
    const result = analyzeLua(await analyzer(), notebook(source));
    const fields = luaSharedTypes(result).get('producer');
    expect(fields?.get('count')).toBe('number');
    expect(fields?.get('ratio')).toBe('number');
    expect(fields?.get('title')).toBe('string | Uint8Array');
  });

  it('preserves unknown callable alternatives without losing known return types', async () => {
    const source = `
---@param f (fun(): nil)|unknown
local function dynamic(f)
  return f()
end
---@param f (fun(): string)|(fun(): number)
local function known(f)
  return f()
end
local function no_value()
  return nil
end
---@type string
local wrong = no_value()
return {
  dynamic = dynamic(no_value),
  known = known(function() return "value" end),
  empty = no_value()
}
`;
    const result = analyzeLua(await analyzer(), notebook(source));
    const fields = luaSharedTypes(result).get('producer');
    expect(fields?.get('dynamic')).toBe('unknown');
    expect(fields?.get('empty')).toBe('null');
    expect(fields?.get('known')).toContain('string');
    expect(fields?.get('known')).toContain('number');
    expect(result.cells[0]?.diagnostics.some(diagnostic => diagnostic.code === 'assign-type-mismatch')).toBe(
      true
    );
  });

  it('keeps optional, union, array and generic LuaCATS data while leaving functions Lua-only', async () => {
    const source =
      '---@class Box<T>\n---@field value T\n---@class Data\n---@field maybe? number\n---@field choice string|number\n---@field values number[]\n---@field box Box<string>\n---@type Data\nlocal data={choice="x",values={1,2},box={value="x"}}\nreturn {data=data,make=function() return data end}';
    const fields = luaSharedTypes(analyzeLua(await analyzer(), notebook(source))).get('producer');
    expect(fields?.get('data')).toContain('"maybe"?:');
    expect(fields?.get('data')).toContain('string | Uint8Array | number');
    expect(fields?.get('data')).toContain('number | bigint | null');
    expect(fields?.get('data')).toContain('"value": string | Uint8Array');
    expect(fields?.get('make')).toBe('R');
  });

  it('maps trusted value wrapper identities to cross-language data types', async () => {
    const source =
      'local value = require("typerion.value")\nreturn {date=value.date(0), bytes=value.bytes("x"), rows=value.rows({}, {})}';
    const fields = luaSharedTypes(analyzeLua(await analyzer(), notebook(source))).get('producer');
    expect(fields?.get('date')).toBe('Date | null');
    expect(fields?.get('bytes')).toBe('Uint8Array');
    expect(fields?.get('rows')).toBe('Record<string, unknown>[]');
  });

  it('maps a definition after a non-BMP character to UTF-16', async () => {
    const source = '-- 🌙\nlocal amount = 3\nreturn {amount = amount}';
    const book = notebook(source);
    const cell = book.cells[0]!;
    const answer = askLua(
      await analyzer(),
      {feature: 'definition', notebook: book, cell: cell.name, offset: cell.source.lastIndexOf('amount')},
      []
    );
    expect(answer.feature).toBe('definition');
    if (answer.feature === 'definition') {
      expect(answer.value).toContainEqual({
        kind: 'cell',
        cell: cell.name,
        from: cell.source.indexOf('amount'),
        to: cell.source.indexOf('amount') + 'amount'.length
      });
    }
  });
  it('keeps byte ranges correct across CRLF and a non-BMP prefix', async () => {
    const original = notebook('return {}');
    const source = '-- 🌙\r\nlocal count = 3\r\nreturn {count = count}';
    const first = original.cells[0]!;
    const book = {...original, cells: [{...first, source}]};
    const answer = askLua(
      await analyzer(),
      {
        feature: 'definition',
        notebook: book,
        cell: first.name,
        offset: source.lastIndexOf('count')
      },
      []
    );
    expect(answer).toMatchObject({
      feature: 'definition',
      value: [
        {kind: 'cell', cell: first.name, from: source.indexOf('count'), to: source.indexOf('count') + 5}
      ]
    });
  });

  it('renames static quoted and computed keys without touching unrelated strings', async () => {
    const source =
      'local m = {count = 3}\nlocal key = "count"\nlocal a = m["count"]\nlocal b = m[key]\nlocal other = "count"\nreturn m';
    const book = notebook(source);
    const cell = book.cells[0]!;
    const answer = askLua(
      await analyzer(),
      {
        feature: 'rename',
        notebook: book,
        cell: cell.name,
        offset: cell.source.indexOf('count'),
        newName: 'total'
      },
      []
    );
    expect(answer.feature).toBe('rename');
    if (answer.feature !== 'rename' || answer.value.kind !== 'renamed') {
      throw new Error('Expected the semantic rename to succeed.');
    }
    const change = answer.value.changes.find(item => item.cell === cell.name)!;
    const renamed = change.edits
      .toReversed()
      .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), change.source);
    expect(renamed).toContain('{total = 3}');
    expect(renamed.match(/m\["total"\]/g)).toHaveLength(2);
    expect(renamed).toContain('local other = "count"');
  });

  it('refuses captured locals and dynamic member keys atomically', async () => {
    const checker = await analyzer();
    for (const source of [
      'local count = 3\nlocal total = 7\nreturn {count = count, total = total}',
      'local m = {count = 3}\nlocal key = io.read()\nreturn m[key]'
    ]) {
      const book = notebook(source);
      const cell = book.cells[0]!;
      const answer = askLua(
        checker,
        {
          feature: 'rename',
          notebook: book,
          cell: cell.name,
          offset: cell.source.indexOf('count'),
          newName: 'total'
        },
        []
      );
      expect(answer).toMatchObject({feature: 'rename', value: {kind: 'refused'}});
    }
  });

  it('resolves control and view helpers with native hover and definitions', async () => {
    const source =
      'local input = require("typerion.input")\nlocal view = require("typerion.view")\nlocal amount = input.slider({min=0,max=10,value=5})\nview.svg("<svg></svg>")\nreturn {amount=amount}';
    const book = notebook(source);
    const cell = book.cells[0]!;
    const checker = await analyzer();
    const result = analyzeLua(checker, book);
    expect(result.cells.flatMap(item => item.diagnostics)).toEqual([]);
    const offset = cell.source.indexOf('slider');
    const hover = askLua(checker, {feature: 'hover', notebook: book, cell: cell.name, offset}, []);
    expect(hover.feature === 'hover' && hover.value?.markdown).toContain('options');
    const definition = askLua(checker, {feature: 'definition', notebook: book, cell: cell.name, offset}, []);
    expect(definition).toMatchObject({
      feature: 'definition',
      value: [{kind: 'declaration', path: '/workspace/typerion/input.lua'}]
    });
    const completion = askLua(
      checker,
      {feature: 'complete', notebook: book, cell: cell.name, offset, triggerCharacter: undefined},
      []
    );
    expect(
      completion.feature === 'complete' && completion.value?.items.some(item => item.label === 'slider')
    ).toBe(true);
  });

  it('completes a partially typed member imported from another Lua cell', async () => {
    const read = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#values}
local stats={total=3}
return stats
\`\`\`
\`\`\`lua {#reader}
local stats=require("cell.values")
return {result = stats.t}
\`\`\`
`);
    if (read.notebook === undefined) {
      throw new Error('Notebook fixture did not parse.');
    }
    const reader = read.notebook.cells.find(cell => cell.name === 'reader')!;
    const offset = reader.source.indexOf('stats.t') + 'stats.t'.length;
    const answer = askLua(
      await analyzer(),
      {
        feature: 'complete',
        notebook: read.notebook,
        cell: reader.name,
        offset,
        triggerCharacter: undefined
      },
      []
    );
    expect(answer.feature).toBe('complete');
    if (answer.feature !== 'complete') {
      throw new Error('Expected a completion answer.');
    }
    expect(answer.value?.from).toBe(offset - 1);
    expect(answer.value?.items.find(item => item.label === 'total')?.edit).toEqual({
      from: offset - 1,
      to: offset,
      insert: 'total'
    });
  });

  it('types single and multiple file choices and narrows optional records with nil', async () => {
    const source =
      'local input=require("typerion.input")\nlocal selected=input.file({accept={".txt"}})\nlocal many=input.file({multiple=true})\nif selected then print(selected.path) end\nfor _, file in ipairs(many) do print(file.path) end\nlocal mirror=require("cell.mirror")\nif mirror.file ~= nil then print(mirror.file.path) end\nreturn {selected=selected}';
    const stub = {
      name: 'cell.mirror',
      source: '---@type TyperionFile|nil\nlocal file\nreturn {file=file}'
    };
    const result = analyzeLua(await analyzer(), notebook(source), [], [stub]);
    expect(result.cells.flatMap(cell => cell.diagnostics)).toEqual([]);
    const selected = luaSharedTypes(result).get('producer')?.get('selected');
    expect(selected).toContain('File');
    expect(selected).toContain('null');
  });

  it('checks nullable record fields and array markers from cross-language declarations', async () => {
    const source = [
      'local values = require("typerion.value")',
      'local data = require("cell.data")',
      'if data.row.note ~= nil then print(data.row.note:upper()) end',
      'if not data.row.note then print("missing") end',
      'for _, item in ipairs(data.items) do',
      '  if item ~= values.null then print(item + 1) end',
      'end',
      'return {row = data.row, items = data.items}'
    ].join('\n');
    const stub = computeLuaCrossTypeStub(
      'export declare const row: {note?: string | null}; export declare const items: (number | null)[];',
      () => undefined
    );
    const result = analyzeLua(
      await analyzer(),
      notebook(source),
      [],
      [{name: 'cell.data', source: stub.source}]
    );
    expect(result.cells.flatMap(cell => cell.diagnostics)).toEqual([]);
    const fields = luaSharedTypes(result).get('producer');
    expect(fields?.get('row')).toContain('string');
    expect(fields?.get('items')).toContain('number');
    expect(fields?.get('items')).toContain('null');
  });
});
