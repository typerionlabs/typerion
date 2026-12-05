import {readFile} from 'node:fs/promises';

import {readNotebookFile} from '@typerionlabs/format';
import {describe, expect, it} from 'vite-plus/test';

import {analyzeLua, loadLuaAnalyzer, luaSharedTypes} from '#/luaChecker/luaChecker.ts';
import {formatLuaDataType} from '#/luaChecker/luaTypes.ts';
import type {LuaType} from '#/luaChecker/luaTypes.ts';

describe('Lua checked data types', () => {
  it('exposes tuple elements and holes to consumers', async () => {
    const read = readNotebookFile(`---
typerion: 1
---

\`\`\`lua {#producer}
---@type [number, string, boolean?]
local values = {1, "two"}
---@type [number, string]|boolean
local choice = values
return {values = values, choice = choice}
\`\`\`
`);
    if (read.notebook === undefined) {
      throw new Error('Notebook fixture did not parse.');
    }
    const wasm = await readFile(new URL('../vendor/emmylua/checker_bg.wasm', import.meta.url));
    const fields = luaSharedTypes(analyzeLua(await loadLuaAnalyzer(wasm), read.notebook)).get('producer');
    expect(fields?.get('values')).toContain('number');
    expect(fields?.get('values')).toContain('string');
    expect(fields?.get('values')).toContain('boolean');
    expect(fields?.get('values')).toContain('null');
    expect(fields?.get('values')).toContain('[]');
    expect(fields?.get('choice')).toContain('number');
    expect(fields?.get('choice')).toContain('string');
    expect(fields?.get('choice')).toContain('boolean');
    expect(fields?.get('choice')).not.toBe('unknown');
  });

  it('formats unions, nullable fields, arrays, and resolved generic records', () => {
    const type: LuaType = {
      kind: 'record',
      fields: [
        {name: 'maybe', optional: true, type: {kind: 'union', members: [{kind: 'number'}, {kind: 'nil'}]}},
        {
          name: 'choice',
          type: {kind: 'union', members: [{kind: 'string'}, {kind: 'number'}, {kind: 'string'}]}
        },
        {name: 'values', type: {kind: 'array', element: {kind: 'number'}}},
        {name: 'box', type: {kind: 'record', fields: [{name: 'value', type: {kind: 'string'}}]}},
        {name: 'quoted-key', type: {kind: 'boolean'}}
      ]
    };
    expect(formatLuaDataType(type)).toBe(
      '{"maybe"?: number; "choice": string | Uint8Array | number; "values": (number | null)[]; "box": {"value": string | Uint8Array}; "quoted-key": boolean}'
    );
  });

  it.each([
    [{kind: 'codec', name: 'null'}, 'null'],
    [{kind: 'codec', name: 'date'}, 'Date | null'],
    [{kind: 'codec', name: 'calendar'}, '(Date & Readonly<{__typerionCalendarDate: true}>)'],
    [{kind: 'codec', name: 'bytes'}, 'Uint8Array'],
    [{kind: 'codec', name: 'rows'}, 'Record<string, unknown>[]'],
    [{kind: 'integer'}, 'number | bigint'],
    [{kind: 'bigint'}, 'bigint'],
    [{kind: 'function'}, 'unknown']
  ] as const)('maps %s to %s', (type, expected) => {
    expect(formatLuaDataType(type)).toBe(expected);
  });

  it('breaks cycles without discarding nonrecursive fields or shared types', () => {
    const fields: {name: string; type: LuaType}[] = [];
    const node: LuaType = {kind: 'record', fields};
    fields.push({name: 'next', type: node}, {name: 'value', type: {kind: 'number'}});
    expect(
      formatLuaDataType({
        kind: 'record',
        fields: [
          {name: 'first', type: node},
          {name: 'second', type: node}
        ]
      })
    ).toBe('{"first": {"next": unknown; "value": number}; "second": {"next": unknown; "value": number}}');
  });

  it('preserves nested nullable array element types', () => {
    expect(
      formatLuaDataType({
        kind: 'array',
        element: {
          kind: 'record',
          fields: [{name: 'value', type: {kind: 'union', members: [{kind: 'number'}, {kind: 'nil'}]}}]
        }
      })
    ).toBe('({"value"?: number} | null)[]');
  });
});
