import '#/index.css';
import {Button, SWEEP_DELAY_MS} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, userEvent} from 'vitest/browser';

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

test.each([
  {scheme: 'light', contrast: 'no-preference', forced: 'none'},
  {scheme: 'dark', contrast: 'no-preference', forced: 'none'},
  {scheme: 'light', contrast: 'more', forced: 'none'},
  {scheme: 'dark', contrast: 'more', forced: 'none'},
  {scheme: 'light', contrast: 'no-preference', forced: 'active'}
])(
  'the $scheme/$contrast/$forced reader chip has room above and joins its frame',
  async ({scheme, contrast, forced}) => {
    const previous = document.documentElement.className;
    document.documentElement.classList.remove('dark', 'light');
    await cdp().send('Emulation.setEmulatedMedia', {
      features: [
        {name: 'prefers-color-scheme', value: scheme},
        {name: 'prefers-contrast', value: contrast},
        {name: 'forced-colors', value: forced}
      ]
    });
    onTestFinished(async () => {
      document.documentElement.className = previous;
      await cdp().send('Emulation.setEmulatedMedia', {features: []});
    });
    const screen = await render(
      <ol style={{display: 'flex', flexDirection: 'column', gap: 32}}>
        <li>Prose above the cell.</li>
        <ReadCell
          entry={{
            id: 'chip',
            cell: {name: 'chip', language: 'ts', source: 'export const value = 1;', read: ['code']}
          }}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={idleRuntime()}
        />
      </ol>
    );
    const cell = screen.getByRole('listitem', {name: 'Cell chip'}).element();
    const badge = cell.querySelector('abbr')!;
    const chip = badge.getBoundingClientRect();
    const frame = getComputedStyle(cell);
    const style = getComputedStyle(badge);
    expect(chip.top - cell.previousElementSibling!.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(24);
    expect(style.borderTopStyle).toBe('solid');
    expect(style.borderTopWidth).toBe(frame.borderTopWidth);
    expect(style.borderLeftWidth).toBe(frame.borderLeftWidth);
    expect(style.borderTopColor).toBe(frame.borderTopColor);
    expect(style.borderBottomWidth).toBe('0px');
    expect(style.borderBottomLeftRadius).toBe('0px');
    expect(style.borderBottomRightRadius).toBe('0px');
    expect(chip.bottom).toBe(cell.getBoundingClientRect().top + parseFloat(frame.borderTopWidth));
  }
);

test.each([
  {name: 'code-visible', read: ['code', 'output'], markedLine: undefined, label: 'shown'},
  {name: 'output-only', read: ['output'], markedLine: undefined, label: 'hidden'},
  {name: 'linked-definition', read: ['output'], markedLine: 1, label: 'shown'}
] as const)('a $name reader shows its language only with its source', async ({read, markedLine, label}) => {
  const runtime = idleRuntime();
  runtime.runs.update(run => ({
    ...run,
    cells: new Map([
      [
        'answer',
        {...IDLE_RUN, status: 'finished', completedRevision: 1, exports: [{name: 'answer', preview: '42'}]}
      ]
    ])
  }));
  const screen = await render(
    <ol>
      <ReadCell
        entry={{
          id: 'answer',
          cell: {name: 'answer', language: 'ts', source: 'export const answer = 42;', read: [...read]}
        }}
        markedLine={markedLine}
        prepared={undefined}
        marks={{citations: new Map(), notes: new Map()}}
        problems={[]}
        runtime={runtime}
      />
    </ol>
  );
  const language = screen.container.querySelector<HTMLElement>('[data-read-language]');
  if (label === 'shown') {
    await expect.element(language).toBeVisible();
    expect(language).toHaveAttribute('aria-hidden', 'true');
    await expect.element(screen.getByRole('group', {name: /^TypeScript source/})).toBeVisible();
  } else {
    expect(language).toBeNull();
  }
});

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
    const code = screen
      .getByRole('listitem', {name: 'Cell plot'})
      .element()
      .querySelector('[data-card-section]')!;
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

test('a cell skipped behind an input with a recorded result keeps its own, or waits, and runs once the input finishes', async () => {
  const runtime = idleRuntime();
  const recorded = {...IDLE_RUN, status: 'finished' as const, hasRecordedResult: true};
  const skipped = {...IDLE_RUN, status: 'skipped' as const, blockedBy: 'c32'};
  const setCells = (cells: readonly (readonly [string, CellRun])[]): void =>
    runtime.runs.update(run => ({...run, cells: new Map(cells)}));
  setCells([
    ['c32', {...recorded, status: 'running'}],
    ['kept', {...skipped, hasRecordedResult: true, exports: [{name: 'total', preview: '365'}]}],
    ['fresh', skipped]
  ]);
  const screen = await render(
    <ol>
      {['kept', 'fresh'].map(name => (
        <ReadCell
          key={name}
          entry={{
            id: name,
            cell: {name, language: 'py', source: 'from cell.c32 import days\ntotal = len(days)'}
          }}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      ))}
    </ol>
  );
  await expect.element(screen.getByRole('treegrid', {name: 'Values of cell kept'})).toBeVisible();
  expect(screen.container.textContent).not.toContain('Skipped because');
  expect(screen.container.textContent).not.toContain('did not finish');
  expect(runtime.onRunCell).not.toHaveBeenCalled();

  setCells([
    ['c32', {...recorded, status: 'failed', error: 'MemoryError'}],
    ['fresh', skipped]
  ]);
  await expect
    .element(screen.getByRole('group', {name: 'Error of cell fresh'}))
    .toHaveTextContent('MemoryError');
  expect(screen.container.textContent).not.toContain('Skipped because');

  setCells([
    ['c32', {...IDLE_RUN, status: 'finished', completedRevision: 1}],
    ['fresh', skipped]
  ]);
  await expect.poll(() => vi.mocked(runtime.onRunCell).mock.calls).toEqual([['fresh']]);
});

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
    if (severity === 'warning') {
      await expect.element(screen.getByRole('list', {name: 'Cell problems'})).not.toBeInTheDocument();
    } else {
      await expect.element(screen.getByRole('list', {name: 'Cell problems'})).toBeVisible();
    }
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
    const code = cell.querySelector('[data-card-section]')!.getBoundingClientRect();
    const problems = cell.querySelector<HTMLElement>('[aria-label="Cell problems"]')!;
    const box = problems.getBoundingClientRect();
    expect(box.left).toBe(code.left);
    expect(box.right).toBe(code.right);
    expect(problems.scrollWidth).toBeLessThanOrEqual(problems.clientWidth);
  }
});

test.each([1280, 820, 390])(
  'at %i px every cell is one card, its code, result and controls sections sharing its edges',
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
        figure: ['code', 'result', 'controls'],
        table: ['code', 'result', 'controls'],
        hidden: ['result', 'controls']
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
  const code = cell.querySelector('[data-card-section]')!.getBoundingClientRect();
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

test.each([
  {kind: 'chart', language: 'ts', shell: undefined, result: {display: FIGURE}},
  {
    kind: 'framed chart',
    language: 'py',
    shell: undefined,
    result: {display: {kind: 'vega-lite', specJson: '{}'}}
  },
  {kind: 'table', language: 'sql', shell: undefined, result: {display: OUTPUTS[1]!.result.display}},
  {kind: 'view', language: 'ts', shell: {html: '<canvas></canvas>', css: ''}, result: {}},
  {kind: 'prose', language: 'md', shell: undefined, result: {}}
] as const)(
  'a $kind result comes before its controls, on the page, to a keyboard and to a screen reader',
  async ({language, shell, result}) => {
    const runtime = idleRuntime();
    runtime.runs.update(run => ({
      ...run,
      cells: new Map([
        ['week', {...IDLE_RUN, status: 'finished', completedRevision: 1, controls: [CONTROL], ...result}]
      ])
    }));
    const screen = await render(
      <ol style={{width: 1280}}>
        <ReadCell
          entry={{
            id: 'week',
            cell: {name: 'week', language, source: 'The week.', shell, read: ['code', 'output']}
          }}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
    );
    const controls = screen.getByRole('list', {name: 'Controls of cell week'});
    await expect.element(controls).toBeVisible();
    const output = screen.getByRole('region', {name: 'Output of cell week'}).element();
    const resultPart = [...output.querySelectorAll('figure, iframe, table, [data-text-prose], p')].find(
      element => !controls.element().contains(element)
    )!;
    expect(
      resultPart.compareDocumentPosition(controls.element()) & Node.DOCUMENT_POSITION_FOLLOWING
    ).not.toBe(0);
    expect(controls.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      resultPart.getBoundingClientRect().bottom
    );
    expect(controls.element().closest('figure')).toBeNull();
  }
);

test.each([
  {state: 'code changed', run: {outdated: 'code'}, flag: 'Output · Code changed'},
  {state: 'input changed', run: {outdated: [{name: 'days', kind: 'changed'}]}, flag: 'Output · days changed'},
  {state: 'failed', run: {status: 'failed', error: 'Failed.'}, flag: 'Output · Previous result'}
] as const)(
  'a $state status sits on the output line at the code edge, clear of the code, and moves nothing',
  async ({run, flag}) => {
    for (const width of [1280, 390]) {
      for (const read of [['code', 'output'], ['output']] as const) {
        const runtime = idleRuntime();
        const finished: CellRun = {
          ...IDLE_RUN,
          status: 'finished',
          completedRevision: 1,
          controls: [CONTROL],
          display: OUTPUTS[1]!.result.display
        };
        runtime.runs.update(current => ({...current, cells: new Map([['week', finished]])}));
        const screen = await render(
          <ol style={{width}}>
            <ReadCell
              entry={{
                id: 'week',
                cell: {name: 'week', language: 'sql', source: 'select day\nfrom days', read: [...read]}
              }}
              prepared={undefined}
              marks={{citations: new Map(), notes: new Map()}}
              problems={[]}
              runtime={runtime}
            />
            <li>After</li>
          </ol>
        );
        await expect.element(screen.getByRole('table')).toBeVisible();
        const cell = screen.getByRole('listitem', {name: 'Cell week', exact: true}).element();
        const table = screen.getByRole('table').element();
        const before = readBoxes([cell, table, screen.getByText('After').element()]);
        runtime.runs.update(current => ({...current, cells: new Map([['week', {...finished, ...run}]])}));
        await expect.poll(() => cell.querySelector('[data-output-label]')?.textContent).toBe(flag);
        const shown = cell.querySelector<HTMLElement>('[data-output-label]')!;
        // A failure adds its error above the output, which is the failure's own news, so only a
        // status that leaves the run's result alone is held to moving nothing.
        if (run.status !== 'failed') {
          expect(readBoxes([cell, table, screen.getByText('After').element()])).toEqual(before);
        }
        const words = shown.getBoundingClientRect();
        const cardStyle = getComputedStyle(cell);
        const card = cell.getBoundingClientRect();
        const contentLeft = card.left + Number.parseFloat(cardStyle.borderLeftWidth) + readOutputPadding();
        const text = document.createRange();
        text.selectNodeContents(shown);
        expect(text.getBoundingClientRect().left).toBeCloseTo(contentLeft, 0);
        expect(words.right).toBeLessThanOrEqual(card.right - readOutputPadding() + 1);
        const output = screen.getByRole('region', {name: 'Output of cell week'}).element();
        // Centred on the line above the output, its own background parting the line around its words.
        expect(words.top + words.height / 2).toBeCloseTo(output.getBoundingClientRect().top, 0);
        expect(getComputedStyle(shown).backgroundColor).toBe(cardStyle.backgroundColor);
        const code = cell.querySelector('pre');
        if (code !== null) {
          const lines = document.createRange();
          lines.selectNodeContents(code);
          expect(words.top).toBeGreaterThanOrEqual(lines.getBoundingClientRect().bottom);
        }
        expect(words.bottom).toBeLessThanOrEqual(table.getBoundingClientRect().top);
        await screen.unmount();
      }
    }
  }
);

test('a running result shows no words, keeps what a screen reader hears, and sweeps only once slow', async () => {
  const runtime = idleRuntime();
  const finished: CellRun = {...IDLE_RUN, status: 'finished', completedRevision: 1, display: FIGURE};
  runtime.runs.update(run => ({...run, cells: new Map([['plot', finished]])}));
  const screen = await render(
    <ol style={{width: 1280}}>
      <ReadCell
        entry={{id: 'plot', cell: {name: 'plot', language: 'py', source: 'plot()', read: ['code', 'output']}}}
        prepared={undefined}
        marks={{citations: new Map(), notes: new Map()}}
        problems={[]}
        runtime={runtime}
      />
    </ol>
  );
  const output = screen.getByRole('region', {name: 'Output of cell plot'});
  await expect.element(output).toBeVisible();
  const line = output.element().querySelector<HTMLElement>('[data-sweep-line]')!;
  const box = output.element().getBoundingClientRect();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const setRun = async (run: CellRun): Promise<void> => {
    runtime.runs.update(current => ({...current, cells: new Map([['plot', run]])}));
    await waitForPaint();
  };
  // An update that ends before the delay shows nothing at all.
  await setRun({...finished, status: 'running'});
  await advanceAndPaint(SWEEP_DELAY_MS - 1);
  expect(line.hasAttribute('data-active')).toBe(false);
  await setRun({...finished, completedRevision: 2});
  await advanceAndPaint(SWEEP_DELAY_MS);
  expect(line.hasAttribute('data-active')).toBe(false);
  expect(getComputedStyle(line).opacity).toBe('0');
  // A slow one sweeps once it outlasts the delay, with no words and the same description as before.
  await setRun({...finished, completedRevision: 2, status: 'running'});
  expect(output.element()).toHaveAccessibleDescription(
    'The previous output stays visible while this cell runs.'
  );
  expect(output.element().textContent).not.toContain('Updating');
  expect(output.element().querySelector('[data-output-label]')).toBeNull();
  await advanceAndPaint(SWEEP_DELAY_MS - 1);
  expect(line.hasAttribute('data-active')).toBe(false);
  await advanceAndPaint(1);
  expect(line.hasAttribute('data-active')).toBe(true);
  expect(getComputedStyle(line).opacity).toBe('1');
  expect(line.getBoundingClientRect().height).toBeLessThanOrEqual(2);
  expect(output.element().getBoundingClientRect()).toEqual(box);
  await setRun({...finished, completedRevision: 3});
  expect(line.hasAttribute('data-active')).toBe(false);
});

test('a reader retry retains focus while pending and after recovery, then leaves normally', async () => {
  const runtime = idleRuntime();
  const failed: CellRun = {...IDLE_RUN, status: 'failed', error: 'Try a different value.'};
  runtime.runs.update(run => ({...run, cells: new Map([['answer', failed]])}));
  const screen = await render(
    <>
      <ol>
        <ReadCell
          entry={{id: 'answer', cell: {name: 'answer', language: 'ts', source: '42', read: ['output']}}}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
      <Button>Next control</Button>
    </>
  );
  const retry = screen.getByRole('button', {name: 'Run again cell answer'});
  await userEvent.click(retry);
  const button = retry.element();
  runtime.runs.update(run => ({...run, cells: new Map([['answer', {...failed, status: 'running'}]])}));
  await expect.element(retry).toHaveAttribute('aria-disabled', 'true');
  await expect.element(retry).toHaveFocus();
  runtime.runs.update(run => ({
    ...run,
    cells: new Map([
      [
        'answer',
        {...IDLE_RUN, status: 'finished', completedRevision: 1, exports: [{name: 'answer', preview: '42'}]}
      ]
    ])
  }));
  await expect.element(retry).toHaveFocus();
  expect(retry.element()).toBe(button);
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'Next control'})).toHaveFocus();
  await expect.element(retry).not.toBeInTheDocument();
});

/*
 * Helpers.
 */

/** The split column's width in pixels, as the design system sets it. */
function readSplitColumnPx(): number {
  return readCssPx('var(--ty-sizes-split-column)');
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

/** Lets React commit what the last change scheduled, and the page paint it. */
async function waitForPaint(): Promise<void> {
  await new Promise(resolve => requestAnimationFrame(resolve));
  await new Promise(resolve => requestAnimationFrame(resolve));
}

/** @sideEffect Moves fake time on by `ms`, then waits for the page to paint. */
async function advanceAndPaint(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await waitForPaint();
}

/** Where each element sits, to the pixel. */
function readBoxes(elements: readonly Element[]): readonly string[] {
  return elements.map(element => {
    const box = element.getBoundingClientRect();
    return `${box.left},${box.top},${box.width},${box.height}`;
  });
}

/** The card's padding, which code, controls and a status's words start from. */
function readOutputPadding(): number {
  return readCssPx('var(--ty-spacing-output)');
}

function readCssPx(value: string): number {
  const probe = document.createElement('div');
  probe.style.width = value;
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}

function readSectionKind(section: HTMLElement): string {
  if (section.querySelector('pre') !== null && section.closest('[aria-label^="Output of"]') === null) {
    return 'code';
  }
  return section.querySelector('[data-cell-controls]') === null ? 'result' : 'controls';
}
