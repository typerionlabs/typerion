import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {loadLuaAnalyzer} from '#/luaChecker/luaChecker.ts';
import {findLuaImporters, renameLuaImporters, resolveLuaSharedSymbol} from '#/luaChecker/luaCrossSymbols.ts';

const FIELDS = {read: undefined, classes: [], attributes: [], shell: undefined} as const;

function notebookOf(cells: readonly Cell[]): Notebook {
  const parsed = readNotebookFile('---\ntyperion: 1\n---\n');
  if (parsed.notebook === undefined) {
    throw new Error('Expected an empty notebook.');
  }
  return {...parsed.notebook, cells};
}

function cell(name: string, source: string, language: 'lua' | 'ts'): Cell {
  return {...FIELDS, name, source, language};
}

async function analyzer() {
  return loadLuaAnalyzer(await readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url)));
}

describe('Lua shared symbols', () => {
  it('follows semantic imports without collecting unrelated names or strings', async () => {
    const analyze = await analyzer();
    const source = 'local m = require("cell.owner")\nlocal count = 9\nprint("count", count, m.count)\n';
    const notebook = notebookOf([
      cell('owner', 'export const count = 3;', 'ts'),
      cell('reader', source, 'lua')
    ]);
    const symbol = {cell: 'owner', name: 'count'};
    const at = source.lastIndexOf('count');
    expect(resolveLuaSharedSymbol(analyze, notebook, 'reader', at, [symbol])).toEqual(symbol);
    expect(
      resolveLuaSharedSymbol(analyze, notebook, 'reader', source.indexOf('count'), [symbol])
    ).toBeUndefined();
    expect(findLuaImporters(analyze, notebook, symbol)).toEqual([
      {cell: 'reader', source, spans: [{from: at, to: at + 'count'.length}]}
    ]);
  });

  it('keeps UTF-16 positions when a Lua reader contains non-BMP text', async () => {
    const analyze = await analyzer();
    const source = 'local label = "🌙"\nlocal m = require("cell.owner")\nreturn m.count\n';
    const notebook = notebookOf([
      cell('owner', 'export const count = 3;', 'ts'),
      cell('reader', source, 'lua')
    ]);
    const offset = source.lastIndexOf('count');
    expect(findLuaImporters(analyze, notebook, {cell: 'owner', name: 'count'})).toEqual([
      {cell: 'reader', source, spans: [{from: offset, to: offset + 5}]}
    ]);
  });

  it('renames only a resolved importer and leaves an unrelated member unchanged', async () => {
    const analyze = await analyzer();
    const source =
      'local m = require("cell.owner")\nlocal other = {count = 1}\nreturn m.count + other.count\n';
    const notebook = notebookOf([
      cell('owner', 'export const count = 3;', 'ts'),
      cell('reader', source, 'lua')
    ]);
    const result = renameLuaImporters(analyze, notebook, {cell: 'owner', name: 'count'}, 'total');
    expect(result.kind).toBe('renamed');
    if (result.kind !== 'renamed') {
      throw new Error(result.reason);
    }
    const change = result.changes.find(item => item.cell === 'reader');
    expect(
      change?.edits
        .toReversed()
        .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source)
    ).toBe('local m = require("cell.owner")\nlocal other = {count = 1}\nreturn m.total + other.count\n');
  });

  it.each(['end', 'not-valid'])(
    'resolves and renames the quoted export %s without touching unrelated members',
    async name => {
      const analyze = await analyzer();
      const source =
        `local m = require("cell.owner")\nlocal other = {["${name}"] = 1}\n` +
        `return m["${name}"] + other["${name}"]\n`;
      const notebook = notebookOf([
        cell('owner', `const value = 3; export {value as "${name}"};`, 'ts'),
        cell('reader', source, 'lua')
      ]);
      const symbol = {cell: 'owner', name};
      const at = source.indexOf(`"${name}"`, source.indexOf('return m'));
      expect(resolveLuaSharedSymbol(analyze, notebook, 'reader', at + 1, [symbol])).toEqual(symbol);
      expect(findLuaImporters(analyze, notebook, symbol)).toEqual([
        {cell: 'reader', source, spans: [{from: at, to: at + name.length + 2}]}
      ]);
      const result = renameLuaImporters(analyze, notebook, symbol, 'total');
      expect(result.kind).toBe('renamed');
      if (result.kind !== 'renamed') {
        throw new Error(result.reason);
      }
      const change = result.changes.find(item => item.cell === 'reader');
      expect(
        change?.edits
          .toReversed()
          .reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source)
      ).toBe(source.slice(0, at) + '"total"' + source.slice(at + name.length + 2));
    }
  );

  it('distinguishes quoted exports with the same name from different owners', async () => {
    const analyze = await analyzer();
    const source =
      'local a = require("cell.first")\nlocal b = require("cell.second")\nreturn a["end"] + b["end"]\n';
    const notebook = notebookOf([
      cell('first', 'const value = 1; export {value as "end"};', 'ts'),
      cell('second', 'const value = 2; export {value as "end"};', 'ts'),
      cell('reader', source, 'lua')
    ]);
    const symbols = [
      {cell: 'first', name: 'end'},
      {cell: 'second', name: 'end'}
    ];
    const first = source.indexOf('"end"');
    const second = source.lastIndexOf('"end"');
    expect(resolveLuaSharedSymbol(analyze, notebook, 'reader', first + 1, symbols)).toEqual(symbols[0]);
    expect(resolveLuaSharedSymbol(analyze, notebook, 'reader', second + 1, symbols)).toEqual(symbols[1]);
    expect(findLuaImporters(analyze, notebook, symbols[0]!)).toEqual([
      {cell: 'reader', source, spans: [{from: first, to: first + 5}]}
    ]);
  });

  it('refuses a quoted export rename when a dynamic key may refer to it', async () => {
    const analyze = await analyzer();
    const source =
      'local m = require("cell.owner")\nlocal function read(key)\nreturn m["end"], m[key]\nend\n';
    const notebook = notebookOf([
      cell('owner', 'const value = 3; export {value as "end"};', 'ts'),
      cell('reader', source, 'lua')
    ]);
    expect(renameLuaImporters(analyze, notebook, {cell: 'owner', name: 'end'}, 'total').kind).toBe('refused');
  });
});
