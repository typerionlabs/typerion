import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {idleRuntime} from '#/notebookArticle.fixture.tsx';
import {ReadCell} from '#/ReadCell.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import type {ReaderCell, ReaderProblem} from '#/types/reader.ts';

/*
 * Constants.
 */

const LANGUAGES: readonly ReaderCell['language'][] = ['ts', 'py', 'r', 'sql', 'md', 'data'];
const PROBLEMS: readonly ReaderProblem[] = [
  {from: 0, line: 1, column: 1, message: `Cannot resolve '${'package-name'.repeat(80)}'.`}
];

/*
 * Tests.
 */

test('a blank query keeps an earlier result until its empty source has run, then leaves no output', async () => {
  const runtime = idleRuntime();
  const result = {
    ...IDLE_RUN,
    status: 'finished' as const,
    completedRevision: 1,
    outdated: 'Source changed since this ran',
    exports: [{name: 'rows', preview: '[]'}]
  };
  runtime.runs.update(run => ({...run, cells: new Map([['query', result]])}));
  const screen = await render(
    <ol>
      <ReadCell
        entry={{id: 'query', cell: {name: 'query', language: 'sql', source: ' \n\t'}}}
        prepared={undefined}
        marks={{citations: new Map(), notes: new Map()}}
        problems={[]}
        runtime={runtime}
      />
    </ol>
  );
  await expect.element(screen.getByRole('treegrid', {name: 'Values of cell query'})).toBeVisible();
  runtime.runs.update(run => ({
    ...run,
    cells: new Map([['query', {...result, completedRevision: 2, outdated: undefined}]])
  }));
  await expect.poll(() => screen.container.textContent).toBe('');
  expect(screen.container.querySelector('ol')!.getBoundingClientRect().height).toBe(0);
});

test.each([1600, 390])('every reader cell wraps problems inside its code column at %i px', async width => {
  const runtime = idleRuntime();
  const screen = await render(
    <ol style={{width}}>
      {LANGUAGES.map(language => (
        <ReadCell
          key={language}
          entry={{id: language, cell: {name: language, language, source: '', read: ['code']}}}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={PROBLEMS}
          runtime={runtime}
        />
      ))}
    </ol>
  );
  for (const language of LANGUAGES) {
    const cell = screen.getByRole('listitem', {name: `Cell ${language}`, exact: true}).element();
    const code = cell.firstElementChild!.getBoundingClientRect();
    const problems = cell.querySelector<HTMLElement>('[aria-label="Cell problems"]')!;
    const box = problems.getBoundingClientRect();
    expect(box.left).toBe(code.left);
    expect(box.right).toBe(code.right);
    expect(problems.scrollWidth).toBeLessThanOrEqual(problems.clientWidth);
  }
});

test.each([1280, 390])('reader value and console cards share the code edges at %i px', async width => {
  const runtime = idleRuntime();
  runtime.runs.update(run => ({
    ...run,
    cells: new Map([
      [
        'answer',
        {
          ...IDLE_RUN,
          status: 'finished',
          completedRevision: 1,
          exports: [{name: 'answer', preview: '{value: 42}', isExpandable: true}],
          logs: [{level: 'info', text: 'Computed answer'}]
        }
      ]
    ])
  }));
  const screen = await render(
    <ol style={{width}}>
      <ReadCell
        entry={{
          id: 'answer',
          cell: {
            name: 'answer',
            language: 'ts',
            source: 'export const answer = {value: 42};',
            read: ['code', 'output']
          }
        }}
        prepared={undefined}
        marks={{citations: new Map(), notes: new Map()}}
        problems={PROBLEMS}
        runtime={runtime}
      />
    </ol>
  );
  const cell = screen.getByRole('listitem', {name: 'Cell answer', exact: true}).element();
  const code = cell.firstElementChild!.getBoundingClientRect();
  const values = screen.getByRole('treegrid', {name: 'Values of cell answer'});
  const consoleOutput = screen.getByRole('list', {name: 'Console output'});
  await expect.element(values).toBeVisible();
  await expect.element(consoleOutput).toBeVisible();
  const output = screen.getByRole('region', {name: 'Output of cell answer'}).element();
  for (const content of [values, consoleOutput]) {
    const card = [...output.children].find(candidate => candidate.contains(content.element()))!;
    const box = card.getBoundingClientRect();
    expect(box.left).toBe(code.left);
    expect(box.right).toBe(code.right);
  }
  runtime.runs.update(run => ({
    ...run,
    cells: new Map([['answer', {...IDLE_RUN, status: 'failed', error: 'The computation failed.'}]])
  }));
  const error = screen.getByRole('group', {name: 'Error of cell answer', exact: true});
  await expect.element(error).toBeVisible();
  const errorBox = error.element().getBoundingClientRect();
  expect(errorBox.left).toBe(code.left);
  expect(errorBox.right).toBe(code.right);
});
