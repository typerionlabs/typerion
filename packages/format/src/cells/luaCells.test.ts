import {expect, it} from 'vite-plus/test';

import {
  listLuaCellImports,
  listLuaExportPositions,
  listLuaImportedNames,
  listLuaImports,
  listLuaNotebookImports,
  readLuaExports,
  renameLuaCellImports
} from '#/cells/luaCells.ts';

/*
 * Tests.
 */

it('reads literal requires without interpreting Lua comments or string contents as code', () => {
  const source = [
    '-- require("cell.comment")',
    '--[=[ require("cell.long-comment") ]=]',
    'local text = [==[ require("cell.text") ]==]',
    'local a = require("cell.first-pass")',
    "local b = require 'cell.second'",
    'local c = require([=[cell.third]=])',
    'local d = require("cell.f\\105rst-pass")',
    'local e = require("typerion.handle.milo.some_data")',
    'local f = obj.require("cell.method")',
    'local g = require("cell.dynamic" .. suffix)'
  ].join('\n');
  expect(listLuaCellImports(source)).toEqual(['first-pass', 'second', 'third']);
  expect(listLuaNotebookImports(source).map(({specifier}) => specifier)).toEqual([
    'typerion:@milo/some-data'
  ]);
  const edits = renameLuaCellImports(source, 'first-pass', 'updated');
  const renamed = edits
    .toReversed()
    .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  expect(listLuaCellImports(renamed)).toEqual(['updated', 'second', 'third']);
  expect(renamed).toContain('-- require("cell.comment")');
  expect(renamed).toContain('obj.require("cell.method")');
});

it('keeps source positions in UTF-16 and decodes Lua module-string escapes', () => {
  const source = 'local moon = "🌙"\r\nlocal data = require("cell.\\x61")';
  const imported = listLuaImports(source)[0];
  expect(imported).toEqual({module: 'cell.a', from: source.indexOf('cell.'), to: source.lastIndexOf('"')});
});

it('finds returned fields without mistaking nested records, functions or delimiter strings for exports', () => {
  const source = [
    'local function private() return {hidden = 1} end',
    'return {',
    '  count = 3, nested = {hidden = 4},',
    '  make = function() if true then return 1, 2 end end,',
    '  ["two words"] = "{", text = ",", ["end"] = "}"',
    '}'
  ].join('\n');
  expect(readLuaExports(source)).toEqual({
    names: ['count', 'nested', 'make', 'two words', 'text', 'end'],
    isDynamic: false
  });
  for (const field of listLuaExportPositions(source)) {
    expect(source.slice(field.from, field.to)).toBe(field.name);
  }
});

it('discovers module-table fields and leaves computed return shapes explicitly dynamic', () => {
  expect(readLuaExports('local M = {first = 1}; M.second = 2; M["third"] = 3; return M')).toEqual({
    names: ['first', 'second', 'third'],
    isDynamic: false
  });
  expect(readLuaExports('return compute()')).toEqual({names: [], isDynamic: true});
  expect(readLuaExports('return {[key] = 3}')).toEqual({names: [], isDynamic: true});
});

it('respects require bindings and concatenation without losing imports from incomplete code', () => {
  const source = [
    'local function lookup(require) return require("cell.shadow") end',
    'local text = "Hello " .. require("cell.config").name',
    'local function hidden() local require = lookup; return require("cell.local") end',
    'local unfinished = require("cell.rows").'
  ].join('\n');
  expect(listLuaCellImports(source)).toEqual(['config', 'rows']);
  expect(renameLuaCellImports(source, 'shadow', 'renamed')).toEqual([]);
  expect(listLuaImportedNames(source)).toEqual([
    {
      specifier: 'cell:config',
      name: 'name',
      from: source.indexOf('.name') + 1,
      to: source.indexOf('.name') + 5
    }
  ]);
});

it('keeps Lua 5.4 local attributes and shadowed module parameters out of export discovery', () => {
  const source = [
    'local M <const> = {count = 1}',
    'local function private(M) M.hidden = 2; return {secret = 3} end',
    'local comparison = M.optional == nil',
    'M.added = 2',
    'return M'
  ].join('\n');
  expect(readLuaExports(source)).toEqual({names: ['count', 'added'], isDynamic: false});
  expect(readLuaExports('if true then return {count = 1} end; return {fallback = 2}')).toEqual({
    names: [],
    isDynamic: true
  });
  expect(readLuaExports('local text = "not a table"; return text')).toEqual({
    names: [],
    isDynamic: true
  });
});

it('decodes escaped UTF-8 bytes as text and refuses malformed byte-string keys', () => {
  const source = 'return {["\\195\\169"] = 1, ["\\xF0\\x9F\\x8C\\x99"] = 2}';
  expect(readLuaExports(source)).toEqual({names: ['é', '🌙'], isDynamic: false});
  expect(readLuaExports('return {["\\255"] = 1}')).toEqual({names: [], isDynamic: true});
  expect(readLuaExports('return {["a\\z b"] = 1, ["line\\\r\nbreak"] = 2}')).toEqual({
    names: ['a b', 'line\nbreak'],
    isDynamic: false
  });
});
