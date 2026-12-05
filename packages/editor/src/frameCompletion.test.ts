import type {CellCompletions} from '@typerionlabs/compiler';
import {expect, test} from 'vitest';

import {
  computeFrameCompletions,
  mergeFrameCompletions,
  readFrameBinding,
  readFrameContext
} from '#/frameCompletion.ts';

/*
 * Tests.
 */

test.each([
  ['r', 'df$ma', 'df'],
  ['r', 'df[["ma', 'df'],
  ['r', 'cell.frames::df[["ma', 'cell.frames::df'],
  ['r', 'df %>% select(ma', 'df'],
  ['r', 'df |> dplyr::filter(mass > 0, ma', 'df'],
  ['r', 'df %>% filter(mass > 0) %>% tidyr::pivot_longer(cols = c(ma', 'df'],
  ['r', 'mutate(df, x = mean(ma', 'df'],
  ['r', 'select(.data = df, ma', 'df'],
  ['py', 'df["ma', 'df'],
  ['py', 'df[["ma', 'df'],
  ['py', 'df.ma', 'df'],
  ['py', 'df.sort_values(by="ma', 'df'],
  ['py', 'df.groupby(["ma', 'df'],
  ['py', 'df.select(pl.col("ma', 'df'],
  ['py', 'df.with_columns(pl.col("ma', 'df'],
  ['py', 'df.loc[:, "ma', 'df'],
  ['lua', 'rows[1].ma', 'rows'],
  ['lua', 'data.rows[index].ma', 'data.rows'],
  ['lua', 'rows[getIndex(choices[2])]["ma', 'rows'],
  ['lua', 'local n = #rows; rows[1].ma', 'rows'],
  ['lua', '--[=[ignore rows[1].wrong]=]\nrows[1].ma', 'rows']
] as const)('%s columns resolve in %s', (language, source, target) => {
  expect(readFrameContext(source, source.length, language)?.target).toBe(target);
});

test.each([
  ['r', '# df %>% select(ma'],
  ['r', '"df %>% select(ma'],
  ['r', 'df %>% select(r"(ma'],
  ['py', 'df.select("""ma'],
  ['r', 'other(ma'],
  ['py', '# df["ma'],
  ['py', 'print("df.ma'],
  ['py', 'df.select(other("ma'],
  ['py', 'df.method("ma'],
  ['lua', 'rows.ma'],
  ['lua', 'rows["ma'],
  ['lua', '-- rows[1].ma'],
  ['lua', '--[=[ rows[1].ma'],
  ['lua', 'local text = [==[rows[1].ma'],
  ['lua', 'print("rows[1].ma']
] as const)('unrelated or opaque %s source keeps native completion: %s', (language, source) => {
  expect(readFrameContext(source, source.length, language)).toBeUndefined();
});

test('R nonsyntactic columns use backticks and quoted edits preserve the surrounding code', () => {
  const source = 'df$to';
  const context = readFrameContext(source, source.length, 'r')!;
  const columns = {names: ['total mass', 'if', 'total mass'], isStale: true};
  const result = computeFrameCompletions(source, source.length, 'r', context, columns)!;
  expect(result.items.map(item => item.edit.insert)).toEqual(['`total mass`', '`if`']);
  expect(result.items[0].detail).toContain('source changed');
  const quoted = 'df[["to"]]; print("keep")';
  const offset = quoted.indexOf('to') + 2;
  const item = computeFrameCompletions(quoted, offset, 'r', readFrameContext(quoted, offset, 'r')!, {
    names: ['total "mass"'],
    isStale: false
  })!.items[0];
  expect(quoted.slice(0, item.edit.from) + item.edit.insert + quoted.slice(item.edit.to)).toBe(
    'df[["total \\"mass\\""]]; print("keep")'
  );
});

test('Python attribute access omits invalid names while string access escapes them', () => {
  const names = ['mass', 'total mass', 'class', 'quote"'];
  const attribute = 'df.ma';
  expect(
    computeFrameCompletions(
      attribute,
      attribute.length,
      'py',
      readFrameContext(attribute, attribute.length, 'py')!,
      {names, isStale: false}
    )?.items.map(item => item.label)
  ).toEqual(['mass']);
  const string = 'df["qu';
  expect(
    computeFrameCompletions(string, string.length, 'py', readFrameContext(string, string.length, 'py')!, {
      names: ['quote"'],
      isStale: false
    })?.items[0].edit.insert
  ).toBe('quote\\"');
});

test('Lua dot columns accept Lua identifiers, not Python keywords or arbitrary string keys', () => {
  const source = 'rows[1].';
  const columns = {names: ['mass', 'class', 'end', 'total mass'], isStale: false};
  expect(
    computeFrameCompletions(
      source,
      source.length,
      'lua',
      readFrameContext(source, source.length, 'lua')!,
      columns
    )?.items.map(item => item.label)
  ).toEqual(['mass', 'class']);
  const quoted = 'rows[1]["';
  expect(
    computeFrameCompletions(
      quoted,
      quoted.length,
      'lua',
      readFrameContext(quoted, quoted.length, 'lua')!,
      columns
    )?.items.map(item => item.label)
  ).toEqual(columns.names);
});

test.each([
  ['local rows = require("cell.frame-data").rows', 'rows', 'frame-data', 'rows'],
  ['local frames = require "cell.frame-data"', 'frames.rows', 'frame-data', 'rows'],
  [
    'local frames = require("cell.frame-data")\nlocal rows = frames["data set"]',
    'rows',
    'frame-data',
    'data set'
  ],
  ['local rows = require("cell.frames").rows\nrows = {}', 'rows', 'current', 'rows'],
  [
    'local require = function() return {} end\nlocal rows = require("cell.frames").rows',
    'rows',
    'current',
    'rows'
  ]
])(
  'Lua resolves the selected table, not a replaced or shadowed import: %s',
  async (source, target, cellName, exportName) => {
    expect(await readFrameBinding(source, target, 'lua', 'current')).toEqual({cellName, exportName});
  }
);

test('sibling bindings honor explicit namespaces and Python import aliases', () => {
  expect(readFrameBinding('', 'cell.frame_data::rows', 'r', 'current')).toEqual({
    cellName: 'frame-data',
    exportName: 'rows'
  });
  expect(readFrameBinding('from cell.frame_data import rows as df', 'df', 'py', 'current')).toEqual({
    cellName: 'frame-data',
    exportName: 'rows'
  });
  expect(readFrameBinding('import cell.frame_data as frames', 'frames.rows', 'py', 'current')).toEqual({
    cellName: 'frame-data',
    exportName: 'rows'
  });
  expect(readFrameBinding('text = "from cell.fake import df"', 'df', 'py', 'current')).toEqual({
    cellName: 'current',
    exportName: 'df'
  });
});

test('column completion keeps native methods, deduplicates labels and refuses mismatched edit ranges', () => {
  const source = 'df.ma';
  const columns = computeFrameCompletions(
    source,
    source.length,
    'py',
    readFrameContext(source, source.length, 'py')!,
    {names: ['mass'], isStale: false}
  )!;
  const native: CellCompletions = {
    ...columns,
    items: ['mass', 'max'].map(label => ({
      ...columns.items[0],
      label,
      edit: {from: columns.from, to: source.length, insert: label}
    }))
  };
  expect(mergeFrameCompletions(columns, native)?.items.map(item => item.label)).toEqual(['mass', 'max']);
  expect(mergeFrameCompletions(columns, {...native, from: 0})?.items.map(item => item.label)).toEqual([
    'mass'
  ]);
});
