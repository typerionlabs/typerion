import '#/index.css';
import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import {createRef} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {server, userEvent} from 'vitest/browser';

import {FILE_WAIT_WORDS} from '#/lib/fileWait.ts';
import {entry, expectCitationReturn, idleRuntime, prepare, REFERENCE} from '#/notebookArticle.fixture.tsx';
import {NotebookArticle} from '#/NotebookArticle.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';

test('a heading link reaches a repeated heading in another cell without stealing note or cell targets', async () => {
  const original = location.href;
  onTestFinished(() => history.replaceState(history.state, '', original));
  const cells = [
    entry('intro', '## Results\n\n[Later results](#results-1)\n\n[Missing](#absent)'),
    entry('later', '## Results\n\n## cell-intro\n\n[Continue](https://example.test)')
  ];
  const screen = await render(
    <NotebookArticle cells={cells} {...await prepare(cells)} runtime={idleRuntime()} listRef={createRef()} />
  );
  await screen.getByRole('link', {name: 'Later results'}).click();
  const headings = screen.getByRole('heading', {name: 'Results', exact: true}).elements();
  expect(document.activeElement).toBe(headings[1]);
  expect(location.hash).toBe('#results-1');
  expect(screen.getByRole('heading', {name: 'cell-intro'}).element().id).toBe('heading-cell-intro');
  expect(document.getElementById('cell-intro')).not.toBe(
    screen.getByRole('heading', {name: 'cell-intro'}).element()
  );
  await screen.getByRole('link', {name: 'Missing'}).click();
  await expect.element(screen.getByRole('heading', {name: 'cell-intro'})).toBeVisible();
});
test.each([
  {width: 320, read: ['code', 'output'] as const},
  {width: 320, read: ['output'] as const},
  {width: 1280, read: ['code', 'output'] as const},
  {width: 1280, read: ['output'] as const}
])(
  'groups cell parts and binds headings to their following prose at $width px with $read',
  async ({width, read}) => {
    const cells = [
      entry('section', 'Before.\n\n## Section\n\nAfter.\n\n### List\n\n- First item', {read}),
      entry('next', 'Next cell.')
    ];
    const prepared = await prepare(cells);
    const runtime = idleRuntime();
    runtime.runs.update(run => ({
      ...run,
      cells: new Map([
        [
          'section',
          {...IDLE_RUN, status: 'finished', completedRevision: 1, logs: [{level: 'info', text: 'Log'}]}
        ]
      ])
    }));
    const screen = await render(
      <div style={{width}}>
        <NotebookArticle
          cells={cells}
          {...prepared}
          runtime={runtime}
          listRef={createRef<HTMLOListElement>()}
        />
      </div>
    );
    const section = screen.getByRole('listitem', {name: 'Cell section', exact: true}).element();
    const next = screen.getByRole('listitem', {name: 'Cell next', exact: true}).element();
    const output = screen.getByRole('region', {name: 'Output of cell section'}).element();
    const consoleOutput = screen.getByRole('list', {name: 'Console output'});
    await expect.element(consoleOutput).toBeVisible();
    const prose = section.querySelector('[data-text-prose]')!;
    const prosePart = [...output.children].find(child => child.contains(prose))!;
    const logCard = [...output.children].find(child => child.contains(consoleOutput.element()))!;
    const rhythm = {part: 4, cell: 32, headingBefore: 24, headingAfter: 8};
    expect(logCard.getBoundingClientRect().top - prosePart.getBoundingClientRect().bottom).toBe(rhythm.part);
    expect(next.getBoundingClientRect().top - section.getBoundingClientRect().bottom).toBe(rhythm.cell);
    if (read.some(part => part === 'code')) {
      expect(
        output.getBoundingClientRect().top -
          section.querySelector('[data-card-section]')!.getBoundingClientRect().bottom
      ).toBe(rhythm.part);
    }
    for (const heading of prose.querySelectorAll('h2, h3')) {
      const previous = heading.previousElementSibling!;
      const following = heading.nextElementSibling!;
      expect(heading.getBoundingClientRect().top - previous.getBoundingClientRect().bottom).toBe(
        rhythm.headingBefore
      );
      expect(following.getBoundingClientRect().top - heading.getBoundingClientRect().bottom).toBe(
        rhythm.headingAfter
      );
    }
  }
);

test.each(['click', 'keyboard'] as const)(
  'returns from a cited source to the actual second citation after %s activation',
  async activation => {
    await expectCitationReturn(async citation => {
      if (activation === 'keyboard') {
        citation.element().focus();
        await userEvent.keyboard('{Enter}');
        return;
      }
      await userEvent.click(citation);
    });
  }
);

test("shows a cell held by an empty file input as waiting for a file in that input's label, in place of its error", async () => {
  const cells = [
    entry('upload', "export const data = file({label: 'Data'});", {language: 'ts'}),
    entry('summary', "import {data} from 'cell:upload';", {language: 'ts'})
  ];
  const prepared = await prepare(cells);
  const runtime = idleRuntime();
  const empty: CellRun['controls'][number] = {
    kind: 'file',
    id: 0,
    label: 'Data',
    accept: [],
    count: 'one',
    key: 'upload:0',
    revision: 0,
    value: []
  };
  runtime.runs.update(run => ({
    ...run,
    cells: new Map<string, CellRun>([
      [
        'upload',
        {
          ...IDLE_RUN,
          status: 'failed',
          error: 'Error: Data has no file yet.',
          waitingForFile: 'upload',
          controls: [empty]
        }
      ],
      ['summary', {...IDLE_RUN, status: 'skipped', blockedBy: 'upload', waitingForFile: 'upload'}]
    ])
  }));

  const screen = await render(
    <NotebookArticle cells={cells} {...prepared} runtime={runtime} listRef={createRef<HTMLOListElement>()} />
  );

  for (const name of ['upload', 'summary']) {
    const wait = screen.getByRole('listitem', {name: `Cell ${name}`}).getByRole('status');
    await expect.element(wait).toHaveTextContent(FILE_WAIT_WORDS.labelled('Data'));
  }
  expect(screen.container.textContent).not.toContain('Data has no file yet.');
  expect(screen.container.textContent).not.toContain('Skipped because');
});

test('missing notes and unused sources remain author advice, not reader problems', async () => {
  const cells = [entry('notes', 'A visible paragraph.[^missing]')];
  const prepared = await prepare(cells, REFERENCE);
  const screen = await render(
    <NotebookArticle cells={cells} {...prepared} runtime={idleRuntime()} listRef={createRef()} />
  );
  await expect.element(screen.getByText('A visible paragraph.[^missing]')).toBeVisible();
  await expect.element(screen.getByRole('list', {name: 'Cell problems'})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('list', {name: 'Source problems'})).not.toBeInTheDocument();
});

test('keeps output-only, code-only and explicitly hidden choices distinct and uses native shell tabs', async () => {
  const cells = [
    entry('default', 'Default prose.'),
    entry('code', 'Source only.', {read: ['code']}),
    entry('hidden', 'Hidden prose.', {read: []}),
    entry('hiddenError', '[@absent]', {read: []}),
    entry('view', 'export const value = 1;', {
      language: 'ts',
      read: ['code'],
      shell: {html: '<p>Shell HTML</p>', css: 'p { color: inherit; }'}
    })
  ];
  const prepared = await prepare(cells);
  const screen = await render(
    <NotebookArticle
      cells={cells}
      {...prepared}
      runtime={idleRuntime()}
      listRef={createRef<HTMLOListElement>()}
    />
  );
  await expect.element(screen.getByText('Default prose.', {exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('group', {name: 'Markdown source'}))
    .toHaveTextContent('Source only.');
  expect(screen.container.textContent).not.toContain('Hidden prose.');
  await expect.element(screen.getByRole('list', {name: 'Cell problems'})).not.toBeInTheDocument();
  expect(screen.container.querySelector('[data-cell="hidden"]')?.hasAttribute('data-reader-section')).toBe(
    false
  );
  expect(screen.container.querySelector('[data-cell="code"]')?.getAttribute('data-reader-hidden')).toBe(
    'true'
  );
  const frame = screen.getByTitle('View of cell view').element();
  const hiddenFrame = frame.closest<HTMLElement>('[inert][data-reader-hidden="true"]')!;
  expect(getComputedStyle(hiddenFrame).overflow).toBe('hidden');
  expect(hiddenFrame.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  await userEvent.click(screen.getByText('HTML', {exact: true}));
  await expect.element(screen.getByRole('group', {name: 'HTML source'})).toBeVisible();
  await expect
    .element(screen.getByRole('group', {name: 'HTML source'}))
    .toHaveTextContent('<p>Shell HTML</p>');
  await userEvent.click(screen.getByText('CSS', {exact: true}));
  await expect.element(screen.getByRole('group', {name: 'CSS source'})).toBeVisible();
  expect(screen.container.querySelector('.cm-editor')).toBeNull();
});

test('follows visible note references to hidden and code-only Markdown owners without exposing their bodies', async () => {
  const cells = [
    entry(
      'hidden',
      '## Hidden body heading\n\nHidden body stays private [@paper] [^reserved].\n\n[^reserved]: Reserved note.\n\n[^fromHidden]: Hidden-owned **note** cites [@paper].',
      {read: []}
    ),
    entry(
      'code',
      '## Source-only body heading\n\nSource-only body stays in source.\n\n[^fromCode]: Code-owned **note**.',
      {read: ['code']}
    ),
    entry('visible', 'Visible [^fromHidden] and [^fromCode].\n\nAgain [^fromHidden].')
  ];
  const prepared = await prepare(cells, REFERENCE);
  const runtime = idleRuntime();
  const screen = await render(
    <NotebookArticle cells={cells} {...prepared} runtime={runtime} listRef={createRef<HTMLOListElement>()} />
  );
  expect(screen.container.textContent).not.toContain('Hidden body stays private');
  await expect.element(screen.getByRole('heading', {name: 'Hidden body heading'})).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole('heading', {name: 'Source-only body heading'}))
    .not.toBeInTheDocument();
  const source = screen.getByRole('group', {name: 'Markdown source'});
  await expect.element(source).toBeVisible();
  expect(source.element().textContent).toContain('Source-only body stays in source.');
  for (const root of screen.container.querySelectorAll('[data-text-prose]')) {
    expect(root.textContent).not.toContain('Hidden body stays private');
    expect(root.textContent).not.toContain('Source-only body stays in source.');
    expect(root.textContent).not.toContain('Reserved note.');
  }
  const originalUrl = location.href;
  const originalHistory = history.length;
  for (const {number, occurrence, content} of [
    {number: 2, occurrence: 2, content: 'Hidden-owned note cites'},
    {number: 3, occurrence: 1, content: 'Code-owned note.'}
  ]) {
    const reference = screen.getByRole('link', {name: `Note ${number}`, exact: true}).nth(occurrence - 1);
    await expect.element(reference).toBeVisible();
    expect(reference.element().id).toBe(
      computeTextNoteReferenceId('stable-visible', number, occurrence, prepared.text.notebook.marks.idPrefix)
    );
    const targetId = computeTextMarkId('note', number, prepared.text.notebook.marks.idPrefix);
    expect(reference.element().getAttribute('href')).toBe(`#${targetId}`);
    expect(screen.container.querySelectorAll(`[id="${targetId}"]`)).toHaveLength(1);
    const target = document.getElementById(targetId)!;
    await expect.element(target).toBeVisible();
    expect(target.textContent).toContain(content);
    expect(target.querySelector('strong')?.textContent).toBe('note');
    expect(target.closest('ol')?.getAttribute('aria-label')).toBe('Notes');
    expect(target.closest('[aria-hidden="true"], [inert]')).toBeNull();
    await userEvent.click(reference);
    await expect.element(target).toHaveFocus();
    const backlink = screen.getByRole('link', {name: `Back to note ${number}, reference ${occurrence}`});
    expect(backlink.element().getAttribute('href')).toBe(`#${reference.element().id}`);
    await userEvent.click(backlink);
    await expect.element(reference).toHaveFocus();
  }
  const citation = screen.getByRole('link', {name: 'Source 1', exact: true});
  await userEvent.click(citation);
  await expect
    .element(document.getElementById(computeTextMarkId('source', 1, prepared.text.notebook.marks.idPrefix))!)
    .toHaveFocus();
  await userEvent.click(screen.getByRole('button', {name: 'Back to where the text cites source 1'}));
  await expect.element(citation).toHaveFocus();
  expect(location.href).toBe(originalUrl);
  expect(history.length).toBe(originalHistory);
});

test('shows a linked definition once: its hidden code in view, the line marked and focused', async () => {
  const source =
    "const PEAK = 2.9e6;\n\nexport function computeGlowColor(kelvin: number): string {\n  return 'white';\n}\n";
  const cells = [
    entry('intro', `## Opening\n\n${'A long opening paragraph. '.repeat(400)}`),
    entry('light', source, {language: 'ts', read: []})
  ];
  const prepared = await prepare(cells);
  const onShown = vi.fn();

  const screen = await render(
    <NotebookArticle
      cells={cells}
      {...prepared}
      runtime={idleRuntime()}
      listRef={createRef<HTMLOListElement>()}
      linkedDefinition={{name: 'computeGlowColor', place: {cellName: 'light', line: 3}, onShown}}
    />
  );

  const code = screen.getByRole('group', {name: 'TypeScript source, with the definition on line 3'});
  await expect.element(code).toHaveFocus();
  await expect.element(code).toBeInViewport();
  expect(code.element().querySelector('[data-marked-line]')?.getAttribute('data-marked-line')).toBe('3');
  expect(onShown).toHaveBeenCalledExactlyOnceWith('cell-light');
});

test('leaves focus where the reader already put it, and says when the notebook defines no such name', async () => {
  const cells = [entry('light', 'export const PEAK = 1;', {language: 'ts', read: []})];
  const prepared = await prepare(cells);
  const field = document.createElement('input');
  document.body.append(field);
  field.focus();
  const onShown = vi.fn();

  const screen = await render(
    <>
      <NotebookArticle
        cells={cells}
        {...prepared}
        runtime={idleRuntime()}
        listRef={createRef<HTMLOListElement>()}
        linkedDefinition={{name: 'PEAK', place: {cellName: 'light', line: 1}, onShown}}
      />
      <NotebookArticle
        cells={cells}
        {...prepared}
        runtime={idleRuntime()}
        listRef={createRef<HTMLOListElement>()}
        linkedDefinition={{name: 'missing', place: undefined, onShown}}
      />
    </>
  );

  await expect
    .element(screen.getByRole('group', {name: 'TypeScript source, with the definition on line 1'}))
    .toBeVisible();
  await expect.element(screen.getByRole('status')).toHaveTextContent('This notebook doesn’t define missing.');
  expect(document.activeElement).toBe(field);
  expect(onShown.mock.calls).toEqual([['cell-light'], [undefined]]);
  field.remove();
});

// Chromium with scroll anchoring off lays out as WebKit does. WebKit's own run of this suite undoes the
// page's scroll a frame later, with no script asking, so the local app's WebKit run covers WebKit.
test.skipIf(server.browser === 'webkit')(
  'holds a linked definition in place as cells above it grow, until the reader moves the page',
  async () => {
    // As WebKit lays out, with no scroll anchoring to keep the cell in place by itself.
    document.documentElement.style.overflowAnchor = 'none';

    const cells = [
      entry('intro', `## Opening\n\n${'A long opening paragraph. '.repeat(400)}`),
      entry('light', 'export const PEAK = 1;\n', {language: 'ts', read: []}),
      entry('after', `## Closing\n\n${'A long closing paragraph. '.repeat(400)}`)
    ];
    const prepared = await prepare(cells);
    const screen = await render(
      <NotebookArticle
        cells={cells}
        {...prepared}
        runtime={idleRuntime()}
        listRef={createRef<HTMLOListElement>()}
        linkedDefinition={{name: 'PEAK', place: {cellName: 'light', line: 1}}}
      />
    );
    const section = screen.getByRole('listitem', {name: 'Cell light'}).element();
    await expect.element(screen.getByRole('group', {name: /definition on line 1/})).toHaveFocus();
    const top = section.getBoundingClientRect().top;
    const intro = screen.getByRole('listitem', {name: 'Cell intro'}).element();
    const grow = (): void => {
      const block = document.createElement('div');
      block.style.height = '300px';
      intro.prepend(block);
    };

    grow();
    await expect.poll(() => Math.round(section.getBoundingClientRect().top)).toBe(Math.round(top));
    window.dispatchEvent(new WheelEvent('wheel'));
    grow();
    // The added block, and the gap the cell's layout puts before it.
    await expect.poll(() => section.getBoundingClientRect().top).toBeGreaterThan(top + 300);
    document.documentElement.style.overflowAnchor = '';
  }
);
