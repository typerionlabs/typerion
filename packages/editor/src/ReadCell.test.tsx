import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {idleRuntime} from '#/notebookArticle.fixture.tsx';
import {ReadCell} from '#/ReadCell.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import type {ReaderCell, ReaderProblem} from '#/types/reader.ts';

/*
 * Constants.
 */

const LANGUAGES: readonly ReaderCell['language'][] = ['ts', 'py', 'r', 'sql', 'md', 'data'];
const PROBLEMS: readonly ReaderProblem[] = [
  {from: 0, line: 1, column: 1, message: `Cannot resolve '${'package-name'.repeat(80)}'.`}
];

const CONTROL: CellRun['controls'][number] = {
  kind: 'text',
  id: 0,
  label: 'Chart title',
  value: 'Daily highs',
  lines: 1,
  placeholder: undefined,
  defaultValue: 'Daily highs'
};
const FIGURE: CellRun['display'] = {
  kind: 'svg',
  markup: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="3"/></svg>'
};
const OUTPUTS: readonly {
  readonly name: string;
  readonly language: ReaderCell['language'];
  readonly result: Partial<CellRun>;
}[] = [
  {name: 'values', language: 'ts', result: {exports: [{name: 'pickedDays', preview: '365'}]}},
  {
    name: 'table',
    language: 'sql',
    result: {
      display: {
        kind: 'table',
        columns: [{name: 'days', align: 'end'}],
        rows: [['365']],
        rowCount: 1,
        tableId: 0
      }
    }
  },
  {name: 'chart', language: 'ts', result: {display: FIGURE}},
  {name: 'input', language: 'ts', result: {controls: [CONTROL]}},
  {name: 'input and chart', language: 'ts', result: {controls: [CONTROL], display: FIGURE}}
];

/*
 * Tests.
 */

test.each(OUTPUTS)(
  'fresh reader $name has an accessible output name without a caption against its code',
  async ({name, language, result}) => {
    const runtime = idleRuntime();
    runtime.runs.update(run => ({
      ...run,
      cells: new Map([['plot', {...IDLE_RUN, status: 'finished', completedRevision: 1, ...result}]])
    }));
    const screen = await render(
      <ol>
        <ReadCell
          entry={{
            id: 'plot',
            cell: {name: 'plot', language, source: name, read: ['code', 'output']}
          }}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
    );
    const output = screen.getByRole('region', {name: 'Output of cell plot'}).element();
    await expect.poll(() => output.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(output.querySelector('[data-output-label]')).toBeNull();
    const code = screen.getByRole('listitem', {name: 'Cell plot'}).element().firstElementChild!;
    expect(output.getBoundingClientRect().top).toBeGreaterThanOrEqual(code.getBoundingClientRect().bottom);
  }
);

test.each([
  {language: 'ts', source: ''},
  {language: 'ts', source: 'void 0;'},
  {language: 'py', source: 'pass'},
  {language: 'r', source: 'invisible()'},
  {language: 'sql', source: ''}
] as const)(
  'an empty $language reader output from "$source" has no label, flag or height throughout a run',
  async ({language, source}) => {
    const runtime = idleRuntime();
    const screen = await render(
      <ol>
        <ReadCell
          entry={{id: 'empty', cell: {name: 'empty', language, source}}}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
    );
    const states: readonly CellRun[] = [
      IDLE_RUN,
      {...IDLE_RUN, status: 'running'},
      {...IDLE_RUN, status: 'finished', completedRevision: 1},
      {...IDLE_RUN, status: 'finished', completedRevision: 1, outdated: 'code'},
      {...IDLE_RUN, status: 'running', completedRevision: 1}
    ];
    for (const state of states) {
      runtime.runs.update(run => ({...run, cells: new Map([['empty', state]])}));
      await expect.poll(() => screen.container.textContent).toBe('');
      expect(screen.container.querySelector('[data-output-label]')).toBeNull();
      expect(screen.container.querySelector('[aria-describedby]')).toBeNull();
      expect(screen.container.querySelector('ol')!.getBoundingClientRect().height).toBe(0);
    }
  }
);

test('a blank query keeps an earlier result until its empty source has run, then leaves no output', async () => {
  const runtime = idleRuntime();
  const result = {
    ...IDLE_RUN,
    status: 'finished' as const,
    completedRevision: 1,
    outdated: 'code' as const,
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

test.each([
  {problem: 'stored', severity: undefined, description: undefined},
  {problem: 'warning', severity: 'warning', description: undefined},
  {problem: 'error', severity: 'error', description: 'Fix this cell’s errors to run again.'}
] as const)(
  'a $problem problem marks a finished run as earlier only when it stops runs',
  async ({severity, description}) => {
    const runtime = idleRuntime();
    const finished = {...IDLE_RUN, status: 'finished' as const, completedRevision: 1};
    const result = {...finished, exports: [{name: 'coin', preview: '{}'}]};
    runtime.runs.update(run => ({...run, cells: new Map([['sound', result]])}));
    const problem: ReaderProblem = {from: 0, line: 1, column: 1, message: 'Missing types.', severity};
    const screen = await render(
      <ol>
        <ReadCell
          entry={{
            id: 'sound',
            cell: {name: 'sound', language: 'ts', source: 'export const coin = {};', read: ['code', 'output']}
          }}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[problem]}
          runtime={runtime}
        />
      </ol>
    );
    const output = screen.getByRole('region', {name: 'Output of cell sound'});
    await expect.element(screen.getByRole('treegrid', {name: 'Values of cell sound'})).toBeVisible();
    if (description === undefined) {
      await expect.element(output).not.toHaveAccessibleDescription();
    } else {
      await expect.element(output).toHaveAccessibleDescription(`${description} This is the previous output.`);
    }
  }
);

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

test.each([1280, 820, 390])(
  'at %i px every cell is one card, its code, controls and result sections sharing its edges',
  async width => {
    const runtime = idleRuntime();
    const shapes = [
      {name: 'code', read: ['code'], result: {}},
      {name: 'controls', read: ['code', 'output'], result: {controls: [CONTROL]}},
      {name: 'figure', read: ['code', 'output'], result: {controls: [CONTROL], display: FIGURE}},
      {
        name: 'table',
        read: ['code', 'output'],
        result: {controls: [CONTROL], display: OUTPUTS[1]!.result.display}
      },
      {name: 'hidden', read: ['output'], result: {controls: [CONTROL], display: FIGURE}}
    ] as const;
    runtime.runs.update(run => ({
      ...run,
      cells: new Map(
        shapes.map(({name, result}) => [
          name,
          {...IDLE_RUN, status: 'finished', completedRevision: 1, ...result}
        ])
      )
    }));
    const screen = await render(
      <div style={{width, containerName: 'article', containerType: 'inline-size'}}>
        <ol>
          {shapes.map(({name, read}) => (
            <ReadCell
              key={name}
              entry={{id: name, cell: {name, language: 'ts', source: 'draw();', read: [...read]}}}
              prepared={undefined}
              marks={{citations: new Map(), notes: new Map()}}
              problems={[]}
              runtime={runtime}
            />
          ))}
        </ol>
      </div>
    );
    await expect.element(screen.getByRole('table')).toBeVisible();
    for (const {name} of shapes) {
      const cell = screen.getByRole('listitem', {name: `Cell ${name}`, exact: true}).element();
      const card = cell.getBoundingClientRect();
      const style = getComputedStyle(cell);
      expect(Number.parseFloat(style.borderTopWidth)).toBeGreaterThan(0);
      expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThan(0);
      expect(card.width).toBeLessThanOrEqual(Math.min(width, readSplitColumnPx()));
      const sections = [...cell.querySelectorAll<HTMLElement>('[data-card-section]')];
      const inner = card.left + Number.parseFloat(style.borderLeftWidth);
      for (const [index, section] of sections.entries()) {
        const box = section.getBoundingClientRect();
        expect(box.left).toBe(inner);
        expect(box.right).toBe(card.right - Number.parseFloat(style.borderRightWidth));
        // Only a hairline between two sections, and no box of its own inside the card.
        expect(readBorderedDescendants(section)).toEqual([]);
        expect(Number.parseFloat(getComputedStyle(section).borderTopWidth) > 0).toBe(index > 0);
      }
      const order = sections.map(section => readSectionKind(section));
      const expected = {
        code: ['code'],
        controls: ['code', 'controls'],
        figure: ['code', 'controls', 'result'],
        table: ['code', 'controls', 'result'],
        hidden: ['controls', 'result']
      }[name];
      expect(order).toEqual(expected);
    }
  }
);

test.each([1280, 390])(
  'code text, a control name and a table start at one left edge at %i px',
  async width => {
    const runtime = idleRuntime();
    runtime.runs.update(run => ({
      ...run,
      cells: new Map([
        [
          'week',
          {
            ...IDLE_RUN,
            status: 'finished',
            completedRevision: 1,
            controls: [CONTROL],
            display: OUTPUTS[1]!.result.display
          }
        ]
      ])
    }));
    const screen = await render(
      <ol style={{width}}>
        <ReadCell
          entry={{
            id: 'week',
            cell: {name: 'week', language: 'sql', source: 'select 1', read: ['code', 'output']}
          }}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
    );
    const table = screen.getByRole('table');
    await expect.element(table).toBeVisible();
    const cell = screen.getByRole('listitem', {name: 'Cell week', exact: true}).element();
    const code = cell.querySelector('pre')!;
    const codeText =
      code.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(code).paddingLeft);
    const name = screen.getByText('Chart title').element().getBoundingClientRect().left;
    expect(name).toBeCloseTo(codeText, 0);
    expect(
      table.element().closest('[data-card-section]')!.firstElementChild!.getBoundingClientRect().left
    ).toBeCloseTo(codeText, 0);
  }
);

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

/*
 * Helpers.
 */

/** The split column's width in pixels, as the design system sets it. */
function readSplitColumnPx(): number {
  const probe = document.createElement('div');
  probe.style.width = 'var(--ty-sizes-split-column)';
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

/**
 * The section's own wrappers, and its figure's or controls', that draw a box edge of their own, which a
 * card's section never holds. A field's box is the control's, not a card.
 */
function readBorderedDescendants(section: HTMLElement): string[] {
  const wrappers = 'figure, [data-output-card], [data-cell-controls], [data-cell-controls] > li';
  return [section, ...section.querySelectorAll<HTMLElement>(wrappers)]
    .filter(element => {
      const style = getComputedStyle(element);
      const hasEdge = ['Top', 'Right', 'Bottom', 'Left'].every(
        side => Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
      );
      return hasEdge || (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0);
    })
    .map(element => element.className);
}

function readSectionKind(section: HTMLElement): string {
  if (section.querySelector('pre') !== null && section.closest('[aria-label^="Output of"]') === null) {
    return 'code';
  }
  return section.querySelector('[data-cell-controls]') === null ? 'result' : 'controls';
}
