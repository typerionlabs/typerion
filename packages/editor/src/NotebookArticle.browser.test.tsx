import '#/index.css';
import type {Cell} from '@typerionlabs/format';
import {parseBibtex} from '@typerionlabs/format/references';
import {computePointAlong, emulateTouchScreen, swipeFinger} from '@typerionlabs/ui/testing/pointer';
import {createRef} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {FILE_WAIT_WORDS} from '#/lib/fileWait.ts';
import {NotebookArticle} from '#/NotebookArticle.tsx';
import {computeNotebookText} from '#/notebookText.ts';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {computeTextMarkId, computeTextNoteReferenceId} from '#/textAnchors.ts';
import {renderTextTemplate} from '#/textRendering.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';
import type {ArticleCell, ArticleProblems, ArticleText, ReaderRuntime} from '#/types/reader.ts';

const REFERENCE = '@misc{paper, title={A measured result}, licence={CC BY 4.0}}';
const CITATION_MISS_PX = 4;

// The real store stays idle. These cases exercise presentation and admission, not execution.
function idleRuntime(): ReaderRuntime {
  return {
    runs: createRunStore(),
    sandboxOrigin: `http://article.localhost:${SANDBOX_PORT}`,
    runtimeKey: 0,
    runId: 0,
    onReachCell: vi.fn(),
    onRunCell: vi.fn(),
    onStopCell: vi.fn(),
    onControlChange: vi.fn(),
    onQueryTable: vi.fn(async () => undefined),
    onPickRows: vi.fn<ReaderRuntime['onPickRows']>(() => 'refused'),
    onMatchRows: vi.fn<ReaderRuntime['onMatchRows']>(() => 'refused'),
    onRetry: vi.fn()
  };
}

test.each(['click', 'keyboard', 'near touch'] as const)(
  'returns from a cited source to the actual second citation after %s activation',
  async activation => {
    const cells = [
      entry('first', '## Opening\n\nFirst [@paper].'),
      entry('second', '## Findings\n\nSecond [@paper].')
    ];
    const prepared = await prepare(cells, REFERENCE);
    const screen = await render(
      <NotebookArticle
        cells={cells}
        {...prepared}
        runtime={idleRuntime()}
        listRef={createRef<HTMLOListElement>()}
      />
    );
    await expect.element(screen.getByRole('heading', {name: 'Findings'})).toBeVisible();
    const citations = screen.getByRole('link', {name: 'Source 1', exact: true});
    const citation = citations.nth(1);
    const originalUrl = location.href;
    const originalHistory = history.length;
    if (activation === 'keyboard') {
      citation.element().focus();
      await userEvent.keyboard('{Enter}');
    } else if (activation === 'near touch') {
      await emulateTouchScreen();
      citation.element().scrollIntoView({block: 'center'});
      const center = computePointAlong(citation.element(), 0.5);
      const point = {...center, y: citation.element().getBoundingClientRect().top - CITATION_MISS_PX};
      await swipeFinger(point, point);
    } else {
      await userEvent.click(citation);
    }
    const source = document.getElementById(
      computeTextMarkId('source', 1, prepared.text.notebook.marks.idPrefix)
    );
    await expect.poll(() => document.activeElement).toBe(source);
    expect(source?.textContent).toContain('CC BY 4.0');
    await userEvent.click(screen.getByRole('button', {name: 'Back to where the text cites source 1'}));
    await expect.element(citation).toHaveFocus();
    expect(location.href).toBe(originalUrl);
    expect(history.length).toBe(originalHistory);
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
  const errors = screen.getByRole('list', {name: 'Cell problems'});
  await expect.element(errors).toBeVisible();
  expect(errors.element().textContent).toContain('absent');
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

function entry(
  name: string,
  source: string,
  fields: Partial<Pick<Cell, 'read' | 'shell'>> & {readonly language?: 'md' | 'ts'} = {}
): ArticleCell {
  return {
    id: `stable-${name}`,
    cell: {
      name,
      source,
      language: 'md',
      ...fields
    }
  };
}

async function prepare(
  cells: readonly ArticleCell[],
  references = ''
): Promise<{
  readonly text: ArticleText;
  readonly problems: ArticleProblems;
}> {
  const templates = new Map<string, PreparedTextTemplate>(
    await Promise.all(
      cells
        .filter(({cell}) => cell.language === 'md')
        .map(async ({id, cell}) => [id, await renderTextTemplate(cell.source)] as const)
    )
  );
  const notebook = computeNotebookText({
    cells: cells.flatMap(({id}) => {
      const template = templates.get(id);
      return template === undefined ? [] : [{id, anchorPrefix: id, ...template}];
    }),
    references: {source: references, parsed: parseBibtex(references)},
    idPrefix: 'article-test'
  });
  const problems = new Map(
    cells.map(({id, cell}) => [cell.name, notebook.cells.get(id)?.problems ?? []] as const)
  );
  return {text: {templates, notebook}, problems};
}
