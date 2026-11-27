import {readNotebookFile} from '@typerionlabs/format';
import {expect, test} from 'vite-plus/test';

import {buildNotebook} from '#/buildNotebook.ts';
import {loadCompileTools} from '#/node.ts';
import {describeObservableSlider} from '#/observableSlider.ts';

/*
 * Tests.
 */

test('explains the comparer’s two-argument slider and applies a checkable options-object fix', async () => {
  const notebook = readNotebookFile(`---
typerion: 1
---
\`\`\`ts {#multiplier}
import {slider} from 'typerion:input';
export const multiplier = slider([0, 3], {value: 1, step: 0.1, label: 'Multiplier'});
\`\`\`
`).notebook!;
  const tools = await loadCompileTools();
  const resolve = async () => ({kind: 'missing'}) as const;
  const before = await buildNotebook(tools, notebook, resolve);
  const problem = before.problems.find(problem => problem.code === 'ts2554');
  expect(problem?.message).toBe(
    'Typerion’s `slider` takes one options object, as in `slider({min: 0, max: 100, value: 50})`, not Observable’s two arguments.'
  );
  const fix = problem?.fixes?.[0];
  expect(fix?.title).toBe('Use slider options object');
  if (fix?.kind !== 'edit') {
    throw new Error('Expected a mechanical slider rewrite.');
  }
  const cell = notebook.cells[0]!;
  const source = fix.edits
    .toSorted((left, right) => right.from - left.from)
    .reduce((source, edit) => source.slice(0, edit.from) + edit.insert + source.slice(edit.to), cell.source);
  expect(source).toContain("slider({min: 0, max: 3, value: 1, step: 0.1, label: 'Multiplier'})");
  expect((await buildNotebook(tools, {...notebook, cells: [{...cell, source}]}, resolve)).problems).toEqual(
    []
  );
});

test.each([
  ["import {slider as range} from 'typerion:input';", 'range([low(), high()], /*here*/{value: 3})'],
  ["import * as inputs from 'typerion:input';", 'inputs.slider([0, 10], /*here*/{value: 3})'],
  [
    "import {slider} from 'typerion:input';",
    'slider([0, 10], /*here*/{value: 3, label: "https://example.com"})'
  ]
])('recognizes the built-in through its imported binding: %s', (imports, call) => {
  const guidance = readGuidance(`${imports}\n${call}`);
  expect(guidance?.fixes).toMatchObject([{kind: 'edit'}]);
});

test.each([
  'function slider(value: number) {}\nslider(0, /*here*/100)',
  "import {slider} from 'some-package';\nslider(0, /*here*/100)",
  "import {slider} from 'typerion:input';\nfunction draw(slider: (value: number) => void) { slider(0, /*here*/100); }",
  "import type {slider} from 'typerion:input';\nslider(0, /*here*/100)",
  "import {number as slider} from 'typerion:input';\nslider(0, /*here*/100)"
])('leaves an unrelated or ambiguous binding to TypeScript: %s', source => {
  expect(readGuidance(source)).toBeUndefined();
});

test.each([
  'slider(0, /*here*/100)',
  'slider([0, 100], /*here*/{step: 1})',
  'slider([0, 100], /*here*/{value: 50, ...options})',
  'slider([0,, 100], /*here*/{value: 50})',
  'slider([...bounds, 100], /*here*/{value: 50})',
  'slider([0, 100], /*here*/{value: 50, min: 10})',
  'slider([0, 100], /*here*/{value: 50 /* keep this note */})'
])('explains the mismatch without guessing a value or dropping source: %s', call => {
  expect(readGuidance(`import {slider} from 'typerion:input';\n${call}`)?.fixes).toEqual([]);
});

/*
 * Helpers.
 */

function readGuidance(marked: string) {
  const pos = marked.indexOf('/*here*/');
  const source = marked.replace('/*here*/', '');
  return describeObservableSlider(
    {
      fileName: 'cell.ts',
      pos,
      end: source.length,
      code: 2554,
      category: 1,
      text: 'Expected 1 arguments, but got 2.'
    },
    source
  );
}
