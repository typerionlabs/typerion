import type {Cell} from '@typerionlabs/format';
import {expect, test} from 'vite-plus/test';

import {computeMissingViewProblems} from '#/typescript/viewProblems.ts';

/*
 * Tests.
 */

test('a DOM view import offers the missing HTML view and accepts its completed notebook form', () => {
  const source = "import {view as root} from 'typerion:view';\nroot.append(document.createElement('div'));";
  const cell = {name: 'plot', language: 'ts', source, shell: undefined} as Cell;
  const problems = computeMissingViewProblems([cell]);
  expect(problems).toMatchObject([
    {cell: 'plot', severity: 'error', code: 'missing-html-view', fixes: [{kind: 'view'}]}
  ]);
  expect(source.slice(problems[0]!.span!.from, problems[0]!.span!.to)).toBe('view');
  expect(computeMissingViewProblems([{...cell, shell: {html: '<div data-view></div>', css: ''}}])).toEqual(
    []
  );
});

test.each([
  ['typerion:view', 'canvas'],
  ['typerion:view', 'legend'],
  ['typerion:view', 'caption'],
  ['typerion:view', 'readout'],
  ['typerion:view', 'size'],
  ['typerion:react', 'mount']
])('%s %s requires the same cell’s shell even through an alias', (module, helper) => {
  const cell = {
    name: 'comparison',
    language: 'ts',
    source: `import {${helper} as draw} from '${module}';\ndraw('Monthly difference');`,
    shell: undefined
  } as Cell;
  expect(computeMissingViewProblems([cell])).toMatchObject([
    {cell: 'comparison', code: 'missing-html-view', message: expect.stringContaining(helper)}
  ]);
  expect(computeMissingViewProblems([{...cell, shell: {html: '<div data-view></div>', css: ''}}])).toEqual(
    []
  );
});

test.each(['output.readout(1)', "output['readout'](1)"])(
  'a namespace helper use requires the same HTML view: %s',
  expression => {
    const cell = {
      name: 'comparison',
      language: 'ts',
      source: `import * as output from 'typerion:view';\n${expression};`,
      shell: undefined
    } as Cell;
    expect(computeMissingViewProblems([cell])).toMatchObject([
      {cell: 'comparison', code: 'missing-html-view', message: expect.stringContaining('readout')}
    ]);
  }
);

test('charts, type imports, other modules and quoted import text need no DOM view', () => {
  const sources = [
    "import {chart} from 'typerion:view';\nchart({mark: 'bar'});",
    "import * as output from 'typerion:view';\noutput.chart({mark: 'bar'});",
    "import type * as output from 'typerion:view';",
    "import type {view} from 'typerion:view';",
    "import {type view} from 'typerion:view';",
    `const note = "import {view} from 'typerion:view'";`,
    "import {view} from 'another-package';",
    "import {view} from '__proto__';",
    "import {view} from 'constructor';",
    "import {view} from 'toString';"
  ];
  expect(
    computeMissingViewProblems(
      sources.map(
        (source, index) =>
          ({
            name: `cell-${index}`,
            language: 'ts',
            source,
            shell: undefined
          }) as Cell
      )
    )
  ).toEqual([]);
});
