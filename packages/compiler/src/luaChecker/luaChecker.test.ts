import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {buildNotebook, listStoppedCells} from '#/buildNotebook.ts';
import {CHECK_UNAVAILABLE} from '#/checkUnavailable.ts';
import {createFakeFetch} from '#/fakeFetch.fixture.ts';
import {analyzeLua, loadLuaAnalyzer, luaProblems, luaSharedTypes} from '#/luaChecker/luaChecker.ts';
import type {LuaAnalyzer} from '#/luaChecker/luaChecker.ts';
import {resolveLuaSharedSymbol} from '#/luaChecker/luaCrossSymbols.ts';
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

/** An analyzer that answers each cell with `cell` and each query with `query`, as a broken build might. */
function answering(parts: {readonly cell?: object; readonly query?: object}): LuaAnalyzer {
  return input => {
    const request = JSON.parse(input) as {
      readonly cells: readonly {readonly name: string}[];
      readonly queries: readonly {readonly name: string}[];
    };
    return JSON.stringify({
      cells: request.cells.map(cell => ({name: cell.name, diagnostics: [], typeGraph: null, ...parts.cell})),
      queries: request.queries.map(query => ({name: query.name, ...parts.query}))
    });
  };
}

async function analyzer() {
  return loadLuaAnalyzer(await readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url)));
}

it('shows a Lua analyzer finding on valid Lua without stopping its cell, as Python does', async () => {
  const source = `local function counter()
  local counts, order = {}, {}
  return function(key)
    if key == nil then return counts, order end
    order[#order + 1] = key
  end
end
local count = counter()
count("x")
local _, keys = count()
for _, key in ipairs(keys) do print(key) end
return {}`;
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const result = await buildNotebook(tools, notebook(source), async () => ({kind: 'missing'}));
  expect(result.problems).toContainEqual(
    expect.objectContaining({cell: 'producer', severity: 'error', code: 'lua-param-type-mismatch'})
  );
  expect(result.built).toBeDefined();
  expect(listStoppedCells(result.problems)).toEqual(new Set());
});

it('lists each Lua finding once, without the trailing space the analyzer leaves', async () => {
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const syntax = await buildNotebook(tools, notebook('local x = = 1\nreturn {x = x}'), async () => ({
    kind: 'missing'
  }));
  const placed = syntax.problems.map(problem => JSON.stringify(problem));
  expect(placed.length).toBeGreaterThan(0);
  expect(new Set(placed).size).toBe(placed.length);
  const typed = await buildNotebook(
    tools,
    notebook('---@type number\nlocal n = "four"\nreturn {n = n}'),
    async () => ({kind: 'missing'})
  );
  const messages = typed.problems.map(problem => problem.message);
  expect(messages).toContain('Cannot assign `string` to `number`.');
  expect(messages.filter(message => message !== message.trim())).toEqual([]);
});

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
  ['text', 'return {raw = "ready"}', 'raw.toUpperCase()'],
  ['number', '---@return number\nlocal function read() return 3 end\nreturn {raw = read()}', 'raw + 1'],
  ['integer', '---@return integer\nlocal function read() return 3 end\nreturn {raw = read()}', 'raw + 1'],
  ['bytes', 'return {raw = require("typerion.value").bytes("ready")}', 'raw.byteLength']
] as const)('supports ordinary %s operations across Lua and TypeScript', async (_kind, source, operation) => {
  const read = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#producer}
${source}
\`\`\`
\`\`\`ts {#consumer}
import {raw} from "cell:producer";
export const value = ${operation};
\`\`\`
`);
  if (read.notebook === undefined) {
    throw new Error('Notebook fixture did not parse.');
  }
  const tools = await loadCompileTools({fetch: createFakeFetch({})});
  const result = await buildNotebook(tools, read.notebook, async () => ({kind: 'missing'}));
  expect(result.problems.filter(problem => problem.severity === 'error')).toEqual([]);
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
    expect(fields?.get('title')).toBe('string');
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
    expect(fields?.get('data')).toContain('string | number');
    expect(fields?.get('data')).toContain('number | null');
    expect(fields?.get('data')).toContain('"value": string');
    expect(fields?.get('make')).toBe('R');
  });

  it('leaves a table that holds functions, such as a class, Lua-only', async () => {
    const source =
      'local Point = {}\nPoint.__index = Point\nfunction Point.new(x) return setmetatable({x=x}, Point) end\nreturn {Point=Point, tools={scale=function(n) return n end}, data={x=1}}';
    const fields = luaSharedTypes(analyzeLua(await analyzer(), notebook(source))).get('producer');
    expect(fields?.get('Point')).toBe('R');
    expect(fields?.get('tools')).toBe('R');
    expect(fields?.get('data')).toContain('"x": number');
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

  it('answers hover and definition anywhere in a cell, even where the analyzer finds no token', async () => {
    const read = readNotebookFile(`---
typerion: 1
---
\`\`\`lua {#values}
return {total = 3}
\`\`\`
\`\`\`lua {#reader}
local stats = require("cell.values")
return {result = stats.t}
\`\`\`
`);
    if (read.notebook === undefined) {
      throw new Error('Notebook fixture did not parse.');
    }
    const checker = await analyzer();
    const reader = read.notebook.cells.find(cell => cell.name === 'reader')!;
    for (let offset = 0; offset <= reader.source.length; offset += 1) {
      for (const feature of ['hover', 'definition'] as const) {
        const answer = askLua(checker, {feature, notebook: read.notebook, cell: reader.name, offset}, []);
        expect(answer.feature).toBe(feature);
      }
    }
  });

  it('offers named Lua members, never computed keys or invalid dot identifiers', async () => {
    const source = `local key = tostring(1)
local row = {[key] = 1, mass = 2, ["total mass"] = 3, ["end"] = 4}
local value = row.ma`;
    const answer = askLua(
      await analyzer(),
      {
        feature: 'complete',
        notebook: notebook(source),
        cell: 'producer',
        offset: source.length,
        triggerCharacter: undefined
      },
      []
    );
    expect(answer.feature === 'complete' && answer.value?.items.map(item => item.label)).toEqual(['mass']);
  });

  it('resolves LuaCATS completion documentation and rejects a stale source', async () => {
    const source = `local stats = {}
---Scale an observed **value**.
---@param value number
---@param factor number
---@return number
function stats.scale(value, factor) return value * factor end
return {result = stats.sc}`;
    const book = notebook(source);
    const checker = await analyzer();
    const completion = askLua(
      checker,
      {
        feature: 'complete',
        notebook: book,
        cell: 'producer',
        offset: source.lastIndexOf('stats.sc') + 'stats.sc'.length,
        triggerCharacter: undefined
      },
      []
    );
    if (completion.feature !== 'complete') {
      throw new Error('Expected completions.');
    }
    const item = completion.value?.items.find(item => item.label === 'scale')?.item;
    if (item === undefined) {
      throw new Error('Expected scale completion.');
    }
    const resolved = askLua(
      checker,
      {feature: 'resolveCompletion', notebook: book, cell: 'producer', item},
      []
    );
    expect(resolved).toMatchObject({
      feature: 'resolveCompletion',
      value: {
        cellSource: source,
        documentation: expect.stringContaining('Scale an observed **value**.')
      }
    });
    const stale = askLua(
      checker,
      {feature: 'resolveCompletion', notebook: notebook(`${source}\n`), cell: 'producer', item},
      []
    );
    expect(stale).toMatchObject({
      feature: 'resolveCompletion',
      value: {documentation: undefined, additionalEdits: []}
    });
  });

  it.each([
    {call: 'stats.scale(1, ', active: 'factor'},
    {call: 'stats.scale((1 + 2), ', active: 'factor'},
    {call: 'stats.scale(stats.scale(1, ', active: 'factor'}
  ])('provides native signatures at $call', async ({call, active}) => {
    const source = `-- 🌙
local stats = {}
---Scale an observed value.
---@param value number
---@param factor number
---@return number
function stats.scale(value, factor) return value * factor end
${call}`;
    const answer = askLua(
      await analyzer(),
      {
        feature: 'signatureHelp',
        notebook: notebook(source),
        cell: 'producer',
        offset: source.length,
        triggerCharacter: ','
      },
      []
    );
    if (answer.feature !== 'signatureHelp' || answer.value === undefined) {
      throw new Error('Expected native Lua signature help.');
    }
    const signature = answer.value.signatures[answer.value.activeSignature]!;
    const span = signature.parameters[signature.activeParameter!]!;
    expect(signature.label.slice(span.from, span.to)).toContain(active);
    expect(signature.documentation).toContain('Scale an observed value.');
  });

  it.each(['stats:scale(1, ', 'stats.scale(stats, 1, '])('accounts for the receiver at %s', async call => {
    const source = `local stats = {}
---@param value number
---@param factor number
function stats:scale(value, factor) return value * factor end
${call}`;
    const answer = askLua(
      await analyzer(),
      {
        feature: 'signatureHelp',
        notebook: notebook(source),
        cell: 'producer',
        offset: source.length,
        triggerCharacter: ','
      },
      []
    );
    if (answer.feature !== 'signatureHelp' || answer.value === undefined) {
      throw new Error('Expected a method signature.');
    }
    const signature = answer.value.signatures[answer.value.activeSignature]!;
    const span = signature.parameters[signature.activeParameter!]!;
    expect(signature.label.slice(span.from, span.to)).toBe('factor: number');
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

describe('a malformed analyzer answer', () => {
  const source = 'local total = 3\nreturn {total = total}';
  const at = {notebook: notebook(source), cell: 'producer', offset: 7} as const;
  const unavailable = {
    cell: 'producer',
    severity: 'info',
    code: 'lua-check-unavailable',
    message: CHECK_UNAVAILABLE
  };

  it('reads diagnostics the analyzer left null as none', () => {
    const result = analyzeLua(answering({cell: {diagnostics: null}}), at.notebook);
    expect(luaProblems(at.notebook, result)).toEqual([]);
  });

  it.each([
    ['a diagnostic with no range', {diagnostics: [{message: 'x'}]}],
    [
      'a diagnostic whose message is a number',
      {diagnostics: [{message: 5, range: {start: {line: 0, character: 0}, end: {line: 0, character: 1}}}]}
    ],
    ['a type graph whose record has no fields list', {typeGraph: {kind: 'record', fields: null}}]
  ])('marks the cell unavailable for %s, rather than throwing', (_, cell) => {
    const result = analyzeLua(answering({cell}), at.notebook);
    expect(luaProblems(at.notebook, result)).toEqual([expect.objectContaining(unavailable)]);
    expect(luaSharedTypes(result)).toEqual(new Map());
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['null', 'null']
  ])('marks every Lua cell unavailable and answers no question for %s', (_, text) => {
    const broken: LuaAnalyzer = () => text;
    expect(luaProblems(at.notebook, analyzeLua(broken, at.notebook))).toEqual([
      expect.objectContaining(unavailable)
    ]);
    expect(askLua(broken, {...at, feature: 'hover'}, [])).toEqual({feature: 'hover', value: undefined});
  });

  it('answers no hover for a hover with no display text', () => {
    const query = {
      token: 'total',
      token_range: {uri: 'file:///workspace/cell/producer.lua', from: 6, to: 11},
      hover: {display: 5}
    };
    expect(askLua(answering({query}), {...at, feature: 'hover'}, [])).toEqual({
      feature: 'hover',
      value: undefined
    });
  });

  it('answers no completion for a member with no type', () => {
    const query = {completion: [{name: 'total'}], autoImports: []};
    expect(askLua(answering({query}), {...at, feature: 'complete', triggerCharacter: undefined}, [])).toEqual(
      {
        feature: 'complete',
        value: undefined
      }
    );
  });

  it('answers no definition for a location whose address is not a URL', () => {
    const query = {definition: {uri: 5, from: 0, to: 1}};
    expect(askLua(answering({query}), {...at, feature: 'definition'}, [])).toEqual({
      feature: 'definition',
      value: []
    });
  });

  it('answers no signature help for signatures that are not a list', () => {
    const query = {signatureHelp: {signatures: 'total(x)', activeSignature: 0}};
    expect(
      askLua(answering({query}), {...at, feature: 'signatureHelp', triggerCharacter: undefined}, [])
    ).toEqual({
      feature: 'signatureHelp',
      value: undefined
    });
  });

  it('finds no references for a reference with no address', () => {
    const query = {references: [{from: 6, to: 11}]};
    expect(askLua(answering({query}), {...at, feature: 'references'}, [])).toEqual({
      feature: 'references',
      value: {places: [], firstReads: [], unlisted: []}
    });
  });

  it('refuses a rename whose edits carry no replacement', () => {
    const location = {uri: 'file:///workspace/cell/producer.lua', from: 6, to: 11};
    const query = {decl: 'Some(total)', references: [location], rename: [location]};
    const answer = askLua(answering({query}), {...at, feature: 'rename', newName: 'sum'}, []);
    expect(answer).toEqual({feature: 'rename', value: expect.objectContaining({kind: 'refused'})});
  });

  it('resolves no shared symbol when the queries are not a list', () => {
    const broken: LuaAnalyzer = () => JSON.stringify({cells: [], queries: null});
    expect(
      resolveLuaSharedSymbol(broken, at.notebook, 'producer', 7, [{cell: 'other', name: 'total'}])
    ).toBeUndefined();
  });
});
