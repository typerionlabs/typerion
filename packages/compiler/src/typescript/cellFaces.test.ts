import type {Cell} from '@typerionlabs/format';
import {expect, test} from 'vite-plus/test';

import {computeSecondFaceProblems} from '#/typescript/cellFaces.ts';

/*
 * Tests.
 */

test('a second face in one cell is an error at its call, named as the runtime names it', () => {
  const source =
    "import {chart, svg as drawing} from 'typerion:view';\nchart(a);\nchart(b);\ndrawing('<svg/>');";
  const problems = computeSecondFaceProblems([tsCell('plots', source)]);

  const second = source.lastIndexOf('chart(');
  const drawing = source.lastIndexOf('drawing(');
  expect(problems.map(({span, message}) => ({span, message}))).toEqual([
    {
      span: {from: second, to: second + 'chart'.length},
      message: 'This cell already shows a chart. Put the second chart in its own cell.'
    },
    {
      span: {from: drawing, to: drawing + 'drawing'.length},
      message: 'This cell already shows a chart. Put the SVG in its own cell.'
    }
  ]);
});

test('one face, a repeated mount, a namespace call and calls in text each read as they show', () => {
  const problems = computeSecondFaceProblems([
    tsCell(
      'one',
      "import {table} from 'typerion:view';\n// table(old)\nconst note = 'table(x)';\ntable(rows);"
    ),
    tsCell('react', "import {mount} from 'typerion:react';\nmount(a, createRoot);\nmount(b, createRoot);"),
    tsCell('spaced', "import * as view from 'typerion:view';\nview.svg(a);\nview.table(b);")
  ]);

  expect(problems.map(({cell, message}) => ({cell, message}))).toEqual([
    {cell: 'spaced', message: 'This cell already shows an SVG. Put the table in its own cell.'}
  ]);
});

/*
 * Helpers.
 */

function tsCell(name: string, source: string): Cell {
  return {name, language: 'ts', source} as Cell;
}
