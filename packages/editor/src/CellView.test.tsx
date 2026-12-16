import '#/index.css';
import {writeNotebookFile, type CellLanguage} from '@typerionlabs/format';
import type {LANGUAGES} from '@typerionlabs/format/languages';
import {CELL_LANGUAGES, readLanguageKind} from '@typerionlabs/format/languages';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import type {ControlValue, RuntimeMessage} from '@typerionlabs/runtime';
import {useState} from 'react';
import type {ReactNode} from 'react';
import {renderToString} from 'react-dom/server';
import {Provider} from 'react-redux';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render as renderComponent} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {CellEditor} from '#/CellEditor.tsx';
import type * as EditorModule from '#/cellEditorView.ts';
import {renderTallCell} from '#/cellFill.fixture.tsx';
import {holdViewport, LONG_CELL_NAME, PHONE_PX, RAN_RUN, renderPhoneHeader} from '#/cellHeader.fixture.tsx';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {computeCellProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {CellView} from '#/CellView.tsx';
import {createEditorRegistry} from '#/editorRegistry.ts';
import {FIXABLE_TITLES, FixableCell, IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {FILE_WAIT_WORDS} from '#/lib/fileWait.ts';
import {recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {ReadCell} from '#/ReadCell.tsx';
import {applyRuntimeLoad, applyRuntimeMessage, IDLE_RUN} from '#/runStates.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import {createRunStore, useCellRun} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {RuntimeLoadProvider} from '#/runtimeLoadContext.tsx';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';
import {BUSY_DELAY_MS} from '#/statusSettler.ts';
import {captureTextOutput} from '#/textOutput.fixture.ts';
import type {ArticleCell, ReaderRuntime} from '#/types/reader.ts';
import type {CellEditorLinks, CellSourceView} from '#/types/source.ts';
import {token} from '#styled-system/tokens/index.js';

const editorLoading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return createDeferred<void>();
});

vi.mock('#/cellEditorView.ts', async original => {
  await editorLoading.promise;
  return original<typeof EditorModule>();
});

/*
 * Types.
 */

type WorkerCellLanguage = {
  readonly [Language in CellLanguage]: (typeof LANGUAGES)[Language]['kind'] extends 'worker'
    ? Language
    : never;
}[CellLanguage];

/*
 * Constants.
 */

/** A first run's download, heavy enough for its note to show. */
const PACKAGE_COST: RuntimeMessage = {
  channel: 'typerion-runtime',
  type: 'cell-package-cost',
  name: 'plot',
  ecosystem: 'cran',
  packages: ['dplyr'],
  bytes: 7_200_000
};

/** A Python cell that reads a TypeScript cell's export, and one whose loop never ends. */
const NOTEBOOK = `---
typerion: 1
title: 'Python'
summary: ''
---

\`\`\`ts {#source}
export const count = 21;
\`\`\`

\`\`\`py {#doubled}
from cell.source import count

doubled = count * 2

__all__ = ['doubled']
\`\`\`

\`\`\`py {#spin}
while True:
    pass
\`\`\`
`;

/** An R cell whose loop never ends. */
const R_NOTEBOOK = `---
typerion: 1
title: 'R'
summary: ''
---

\`\`\`r {#spin}
repeat {}
\`\`\`
`;

const VIEW_FRAME_HEIGHT_PX = 120;

const REFERENCE_CODE = 'export const count = 1;';
const REFERENCE_NOTEBOOK = writeNotebookFile({
  title: 'References',
  summary: '',
  preview: undefined,
  frontMatter: {},
  references: '',
  lock: {packages: {}, resolved: {}, kept: {}},
  cells: [
    {
      name: 'code',
      language: 'ts',
      source: REFERENCE_CODE,
      read: undefined,
      classes: [],
      attributes: [],
      shell: undefined
    },
    {
      name: 'text',
      language: 'md',
      source: 'Count ${cell.code.count}',
      read: undefined,
      classes: [],
      attributes: [],
      shell: undefined
    }
  ]
});

/** Pyodide loads live from jsDelivr on the first Python run, which takes a while on a slow network. */
const PYODIDE_TIMEOUT_MS = 60_000;

/** How long a Python cell runs before it offers to stop, and a margin for the offer to draw. */
const STILL_RUNNING_TIMEOUT_MS = 20_000;

/** webR loads live from its CDN on the first R run, which takes a while on a slow network. */
const WEBR_TIMEOUT_MS = 60_000;

const TEST_TIMEOUT_MS = 120_000;

/** How long a cell runs before Stop is offered. */
const STOP_OFFER_MS = 10_000;

/** Languages that run in a Worker, which a Stop ends. */
const WORKER_LANGUAGES = CELL_LANGUAGES.filter(
  (language): language is WorkerCellLanguage => readLanguageKind(language) === 'worker'
);

/** Languages that run on the page itself, which a Stop cannot end. */
const RUNNING_IN_PAGE_LANGUAGES = CELL_LANGUAGES.filter(language => {
  const kind = readLanguageKind(language);
  return kind === 'compiled' || kind === 'query';
});

/** A small button's one-line height, `control.sm`. */
const SMALL_BUTTON_PX = 28;

/** A desktop window, wide enough for every header's full words. */
const DESKTOP_PX = {width: 1280, height: 900};

/** A last run well inside the busy delay, which a control's rerun is expected to repeat. */
const QUICK_RUN_MS = 12;

/** A last run past the busy delay, so the next shows it is busy from its start. */
const SLOW_RUN_MS = 800;

const RERUN_SOURCE = 'import typerion.input as ui\namount = ui.slider(min=0, max=10, value=5, step=1)';

/** A notice, which leaves the cell runnable and names itself in the header. */
const UNTYPED_PACKAGE = computeCellProblems(
  [
    {
      kind: 'cell',
      cell: 'quick',
      range: undefined,
      severity: 'warning',
      code: 'package-untyped',
      message: 'Check this value.'
    }
  ],
  'quick',
  RERUN_SOURCE
)[0]!;

/** Header widths a finished status is walked through, from room for its full form to its short one. */
const HEADER_WIDEST_PX = 560;
const HEADER_NARROWEST_PX = 200;
const HEADER_STEP_PX = 40;

/** Twice ui's tooltip delay, by when a tooltip that would open has. */
const TOOLTIP_WAIT_MS = 400;

/*
 * Tests.
 */

test('a recovered output never keeps the wait from its previous run', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const runs = createRunStore();
  runs.update(run => ({
    ...run,
    cells: new Map([['running', {...RAN_RUN, completedRevision: 1, durationMs: 5, waitingOn: 'source'}]])
  }));
  const screen = await render(<RunningCell language="ts" runs={runs} />);
  await settleRender();
  runs.update(run =>
    applyRuntimeMessage(run, {
      channel: 'typerion-runtime',
      type: 'cell-started',
      runId: 2,
      name: 'running'
    })
  );
  await settleRender();
  runs.update(run =>
    applyRuntimeMessage(run, {
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 2,
      name: 'running',
      durationMs: 7,
      exports: [{name: 'answer', preview: '3'}],
      controls: []
    })
  );
  await settleRender();
  expect(screen.container.querySelector('header [role="status"][title]')?.getAttribute('title')).toBe(
    'Ran in 7 ms'
  );
  expect(screen.getByRole('group', {name: 'Exports'}).element().textContent).toContain('3');
});

test.each(['ts', 'md', 'view'] as const)(
  '%s source fills taller output without growing the cell, and blank space clicks place the cursor at the end',
  async language => {
    editorLoading.resolve();
    await holdViewport(DESKTOP_PX);
    const {article, body, height, source, view} = await renderTallCell(language);
    const bottom = body.getBoundingClientRect().bottom;
    expect(view.dom.getBoundingClientRect().bottom).toBe(bottom);
    expect(view.contentDOM.getBoundingClientRect().bottom).toBe(bottom);
    if (language !== 'md') {
      expect(view.dom.querySelector('.cm-gutters')!.getBoundingClientRect().bottom).toBe(bottom);
    }
    expect(article.getBoundingClientRect().height).toBe(height);
    const line = view.contentDOM.querySelector('.cm-line:last-child')!.getBoundingClientRect();
    const box = view.contentDOM.getBoundingClientRect();
    expect(box.bottom - line.bottom).toBeGreaterThan(100);
    const targets = [view.contentDOM, ...view.dom.querySelectorAll<HTMLElement>('.cm-gutters')];
    for (const target of targets) {
      view.dispatch({selection: {anchor: 0}});
      view.contentDOM.blur();
      await userEvent.click(target, {position: {x: 2, y: target.getBoundingClientRect().height - 12}});
      await expect.element(view.contentDOM).toHaveFocus();
      expect(view.state.selection.main.head).toBe(source.length);
      expect(view.state.selection.main.empty).toBe(true);
      expect(article.getBoundingClientRect().height).toBe(height);
    }
  }
);

test("the problem list offers every fix the underline's tooltip does, by its whole title", async () => {
  editorLoading.resolve();
  const applied: string[] = [];
  const screen = await render(<FixableCell onApplyFix={(_problem, fix) => applied.push(fix.title)} />);
  const list = screen.getByRole('list', {name: 'Type errors'});
  await expect.element(list.getByRole('button', {name: FIXABLE_TITLES[0]})).toBeVisible();
  const underline = await vi.waitFor(() => {
    const range = document.querySelector<HTMLElement>('.cm-lintRange-error');
    expect(range).not.toBeNull();
    return range!;
  });

  await userEvent.hover(underline);
  const tooltipTitles = await vi.waitFor(() => {
    const buttons = [...document.querySelectorAll('.cm-tooltip-lint button')].map(
      button => button.textContent
    );
    expect(buttons.length).toBeGreaterThan(0);
    return buttons;
  });
  const listTitles = [...list.element().querySelectorAll('button')]
    .map(button => button.textContent)
    .filter(title => !title?.match(/^\d+:\d+$/));
  await userEvent.unhover(underline);
  await expect.poll(() => document.querySelector('.cm-tooltip-lint')).toBeNull();
  await userEvent.click(list.getByRole('button', {name: FIXABLE_TITLES[1]}));

  expect(tooltipTitles).toEqual([...FIXABLE_TITLES]);
  expect(listTitles).toEqual([...FIXABLE_TITLES]);
  expect(applied).toEqual([FIXABLE_TITLES[1]]);
});

test.each([
  {code: 'ty-invalid-assignment', severity: 'error', notice: '1 notice'},
  {code: 'package-untyped', severity: 'warning', notice: '1 notice'},
  {code: 'ts2322', severity: 'error', notice: '1 type error'}
] as const)(
  '$code keeps its diagnostic visible with the appropriate notice',
  async ({code, severity, notice}) => {
    editorLoading.resolve();
    const [problem] = computeCellProblems(
      [{kind: 'cell', cell: 'fixable', range: undefined, severity, code, message: 'Check this value.'}],
      'fixable',
      'export const total = PLACES;'
    );
    const screen = await render(<FixableCell onApplyFix={() => undefined} problem={problem} />);
    await expect
      .poll(() => screen.container.querySelector('header [role="status"]')?.getAttribute('title'))
      .toBe(notice);
    await expect
      .element(screen.getByRole('list', {name: 'Type errors'}))
      .toMatchTextContent(/Check this value\./);
    const status = screen.container.querySelector('header [role="status"]')!;
    const expectedColor = token.var(
      severity === 'error' && code === 'ts2322' ? 'colors.danger' : 'colors.text.muted'
    );
    const probe = document.createElement('span');
    probe.style.color = expectedColor;
    document.body.append(probe);
    expect(getComputedStyle(status).color).toBe(getComputedStyle(probe).color);
    probe.remove();
  }
);

test('an unused import is faded in the code, without an underline or a place in the problem list', async () => {
  editorLoading.resolve();
  const unused: CellProblem = {
    from: 13,
    to: 18,
    line: 1,
    column: 14,
    severity: 'unused',
    message: "'total' is declared but its value is never read.",
    code: 'TS6133',
    isTypeError: true
  };
  const screen = await render(<FixableCell onApplyFix={() => undefined} problem={unused} />);

  const faded = await vi.waitFor(() => {
    const range = document.querySelector<HTMLElement>('.cm-lintRange-hint.cm-typerion-unused');
    expect(range).not.toBeNull();
    return range!;
  });

  expect(faded.textContent).toBe('total');
  expect(Number(getComputedStyle(faded).opacity)).toBeLessThan(1);
  expect(getComputedStyle(faded).backgroundImage).toBe('none');
  expect(screen.container.querySelector('[aria-label="Type errors"]')).toBeNull();
});

test('opening prose source cannot steal a newer deferred editor focus', async () => {
  onTestFinished(() => editorLoading.resolve());
  const registry = createEditorRegistry();
  const code = 'export const value = 1;';
  const proseLinks = {
    ...IDLE_LINKS,
    onFocusRequested: () => registry.focusOnLoad('text'),
    onViewChange: (view: CellSourceView | undefined) => registry.attach('text', view)
  };
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellEditor
        cell={{name: 'calculation', language: 'ts', source: code}}
        readSource={() => code}
        problems={[]}
        checkedSource={code}
        links={{...IDLE_LINKS, onViewChange: view => registry.attach('calculation', view)}}
      />
      <TextCell source="A paragraph" links={proseLinks} />
      <button type="button" onClick={() => registry.focusOnLoad('calculation')}>
        Focus calculation
      </button>
    </Provider>
  );
  await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell text'}));
  await userEvent.click(screen.getByRole('button', {name: 'Focus calculation'}));
  editorLoading.resolve();
  await vi.waitFor(() => {
    expect(registry.find('text')).toBeDefined();
    expect(registry.find('calculation')).toBeDefined();
  });
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Source of cell calculation');
});

test(
  'a Python cell reads a TypeScript export, and one that never ends offers a Stop that ends it, said in its status',
  async () => {
    const screen = await renderRunnablePage(NOTEBOOK);
    await vi.waitFor(() => expect(document.body.textContent).toContain('No type errors'), {
      timeout: PYODIDE_TIMEOUT_MS
    });
    const spin = screen.getByRole('article', {name: 'Cell spin'});

    await userEvent.click(screen.getByRole('button', {name: 'Run cell source'}));

    await waitForText(
      screen.getByRole('region', {name: 'Output of cell doubled'}),
      /doubled42/,
      PYODIDE_TIMEOUT_MS
    );
    await expect.element(spin.getByTitle('Python')).toHaveTextContent('PY');
    const stop = spin.getByRole('button', {name: 'Stop cell spin'});
    await expect.element(stop, {timeout: STILL_RUNNING_TIMEOUT_MS}).toBeVisible();
    // The status settles a task after Stop shows, since a first run's progress waits on a timer.
    await expect.poll(() => spin.element().textContent).toContain('Still running');
    await userEvent.click(stop);
    await waitForText(spin, /Stopped after 1\d s\./, STILL_RUNNING_TIMEOUT_MS);
  },
  TEST_TIMEOUT_MS
);

test('a Run button with no runtime load around it says what it needs', () => {
  expect(() => renderToString(<RunningCell language="ts" />)).toThrow(
    'A Run button needs a RuntimeLoadProvider around it, to know whether the runtime is ready.'
  );
});

test('Run keeps its name and marks itself busy until the runtime is ready', async () => {
  const runs = createRunStore();
  const screen = await renderComponent(
    <RuntimeLoadProvider runs={runs}>
      <RunningCell language="ts" runs={runs} />
    </RuntimeLoadProvider>
  );

  const run = screen.getByRole('button', {name: 'Run cell running', exact: true});
  await expect.element(run).toBeDisabled();
  await expect.element(run).toHaveAttribute('aria-busy', 'true');
  runs.update(run => applyRuntimeLoad(run, 'ready'));

  await expect.element(screen.getByRole('button', {name: 'Run cell running', exact: true})).toBeEnabled();
});

test.each(WORKER_LANGUAGES)('a %s cell offers Stop once it has run 10 s', async language => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
  try {
    const worker = await render(<RunningCell language={language} />);

    await vi.advanceTimersByTimeAsync(9999);
    await settleRender();
    expect(worker.container.textContent).not.toContain('Stop');
    await vi.advanceTimersByTimeAsync(1);

    await expect.element(worker.getByRole('button', {name: 'Stop cell running'})).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

test.each(RUNNING_IN_PAGE_LANGUAGES)('a %s cell never offers Stop, however long it runs', async language => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
  try {
    const cell = await render(<RunningCell language={language} />);

    await vi.advanceTimersByTimeAsync(STOP_OFFER_MS);
    await settleRender();

    expect(cell.container.textContent).not.toContain('Stop');
  } finally {
    vi.useRealTimers();
  }
});

test.each(WORKER_LANGUAGES)('in read mode, a %s cell offers Stop once it has run 10 s', async language => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
  try {
    const reader = await render(<ReadingCell language={language} />);

    await vi.advanceTimersByTimeAsync(9999);
    await settleRender();
    expect(reader.container.textContent).not.toContain('Stop');
    await vi.advanceTimersByTimeAsync(1);

    await expect.element(reader.getByRole('button', {name: 'Stop cell running'})).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

test(
  'an R cell that never ends offers a Stop that ends it, said in its status',
  async () => {
    const screen = await renderRunnablePage(R_NOTEBOOK);
    const spin = screen.getByRole('article', {name: 'Cell spin'});
    const run = screen.getByRole('button', {name: 'Run cell spin'});
    await expect.element(run, {timeout: WEBR_TIMEOUT_MS}).toBeEnabled();

    await userEvent.click(run);

    const stop = spin.getByRole('button', {name: 'Stop cell spin'});
    await expect.element(stop, {timeout: WEBR_TIMEOUT_MS + STILL_RUNNING_TIMEOUT_MS}).toBeVisible();
    // The status settles a task after Stop shows, since a first run's progress waits on a timer.
    await expect.poll(() => spin.element().textContent).toContain('Still running');
    await userEvent.click(stop);
    await waitForText(spin, /Stopped after \d+ s\./, STILL_RUNNING_TIMEOUT_MS);
  },
  TEST_TIMEOUT_MS
);

test('a Python execution keeps its elapsed Stop deadline across author and preview switches, but a fresh run resets it', async () => {
  const stopDelayMs = 10_000;
  const channel = 'typerion-runtime';
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
  try {
    const runs = createRunStore();
    runs.update(run => applyRuntimeMessage(run, {channel, type: 'cell-started', runId: 1, name: 'running'}));
    const execution = runs.read().cells.get('running');
    const runtime: ReaderRuntime = {
      runs,
      sandboxOrigin: location.origin,
      runtimeKey: 0,
      runId: 1,
      onReachCell: () => undefined,
      onRunCell: () => undefined,
      onStopCell: () => undefined,
      onControlChange: () => undefined,
      onInspectValue: async () => undefined,
      onQueryTable: async () => undefined,
      onRedrawChart: async () => undefined,
      onPickRows: () => 'refused',
      onMatchRows: () => 'refused',
      onRetry: () => undefined
    };
    const entry: ArticleCell = {
      id: 'running',
      cell: {
        name: 'running',
        language: 'py',
        source: '',
        read: ['output']
      }
    };
    const author = <RunningCell language="py" runs={runs} />;
    const preview = (
      <ol>
        <ReadCell
          entry={entry}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
    );
    const screen = await render(author);
    const stop = (): HTMLButtonElement | null =>
      screen.container.querySelector('button[aria-label="Stop cell running"]');

    await vi.advanceTimersByTimeAsync(stopDelayMs);
    await settleRender();
    await expect.element(screen.getByRole('button', {name: 'Stop cell running'})).toBeVisible();

    await screen.rerender(preview);
    expect(runs.read().cells.get('running')).toBe(execution);
    expect(stop()).not.toBeNull();
    await expect.element(screen.getByRole('button', {name: 'Stop cell running'})).toBeVisible();

    await screen.rerender(author);
    expect(runs.read().cells.get('running')).toBe(execution);
    expect(stop()).not.toBeNull();
    await expect.element(screen.getByRole('button', {name: 'Stop cell running'})).toBeVisible();

    runs.update(run =>
      applyRuntimeMessage(
        applyRuntimeMessage(run, {
          channel,
          type: 'cell-failed',
          runId: 1,
          name: 'running',
          durationMs: stopDelayMs,
          error: 'Execution interrupted'
        }),
        {channel, type: 'cell-started', runId: 2, name: 'running'}
      )
    );
    await settleRender();
    expect(stop()).toBeNull();
    await vi.advanceTimersByTimeAsync(stopDelayMs - 1);
    await settleRender();
    expect(stop()).toBeNull();

    await screen.rerender(preview);
    expect(stop()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await settleRender();
    await expect.element(screen.getByRole('button', {name: 'Stop cell running'})).toBeVisible();
    await screen.rerender(author);
    expect(stop()).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

test('nonempty Markdown opens as prose and follows controlled current source without reading an editor', async () => {
  const readSource = vi.fn(() => 'A buffer that is not the controlled source');
  const screen = await render(<TextCell source="## First article" readSource={readSource} />);

  await expect.element(screen.getByRole('heading', {name: 'First article'})).toBeVisible();
  expect(screen.container.querySelector('.cm-editor')).toBeNull();
  expect(readSource).not.toHaveBeenCalled();
  expect(screen.container.textContent).not.toContain('Run this cell with Run');
  expect(screen.container.textContent).not.toContain('No exports.');

  await screen.rerender(<TextCell source="## External revision" readSource={readSource} />);
  await expect.element(screen.getByRole('heading', {name: 'External revision'})).toBeVisible();
  expect(screen.container.textContent).not.toContain('First article');
  expect(readSource).not.toHaveBeenCalled();
});

test('Markdown run status follows live expressions, not literal examples or a removed expression', async () => {
  const literal = 'An example: `${value}`.\n\n```ts\n${value}\n```';
  const live = 'A value: ${1 + 1}.';
  const screen = await render(<TextCell source={literal} />);
  const readStatus = () => screen.container.querySelector('header [role="status"]')?.getAttribute('title');
  await expect.poll(readStatus).toBe('');

  await screen.rerender(<TextCell source={live} />);
  await expect.poll(readStatus).toBe('Not run');
  await screen.rerender(<TextCell source={live} run={RAN_RUN} />);
  await expect.poll(readStatus).toContain('Ran in');

  await screen.rerender(<TextCell source={literal} run={RAN_RUN} />);
  await expect.poll(readStatus).toBe('');
  await screen.rerender(
    <TextCell source={literal} run={{...IDLE_RUN, status: 'failed', error: 'The expression failed.'}} />
  );
  await expect.poll(readStatus).toBe('Failed');
});

test('a cell read mode leaves out says so in its header, and the mark stands still as the status changes', async () => {
  await holdViewport(DESKTOP_PX);
  const hidden: CellAuthoring = {...IDLE_AUTHORING, actions: {...IDLE_AUTHORING.actions, readParts: []}};
  const view = (run: CellRun, authoring: CellAuthoring = hidden) => (
    <Provider store={createEditorStore()}>
      <ReadyRuntime>
        <CellView
          cell={{name: 'shy', language: 'ts', source: 'void 0;'}}
          notebookExports={undefined}
          renderSource={() => undefined}
          links={IDLE_LINKS}
          problems={[]}
          run={run}
          runBlock={undefined}
          edits="unedited"
          view={undefined}
          figure={undefined}
          authoring={authoring}
          onStop={() => undefined}
          onControlChange={() => undefined}
          onInspectValue={async () => undefined}
        />
      </ReadyRuntime>
    </Provider>
  );
  const screen = await render(view(IDLE_RUN));
  const mark = screen.getByRole('img', {name: 'Hidden in read mode'});
  await expect.element(mark).toBeVisible();
  const left = mark.element().getBoundingClientRect().left;
  const readStatus = () => screen.container.querySelector('header [role="status"]')?.textContent;
  const idleText = readStatus();

  await screen.rerender(view(RAN_RUN));
  await expect.poll(readStatus).not.toBe(idleText);
  expect(mark.element().getBoundingClientRect().left).toBe(left);
  await screen.rerender(view(RAN_RUN, IDLE_AUTHORING));
  await expect.element(mark).not.toBeInTheDocument();
});

test.each([DESKTOP_PX, PHONE_PX])(
  'empty and single-export outputs keep their first-run height at $width px',
  async viewport => {
    await holdViewport(viewport);
    const store = createEditorStore();
    const view = (status: 'idle' | 'running' | 'finished', exports: CellRun['exports'] = []) => (
      <Provider store={store}>
        <CellView
          cell={{name: 'empty', language: 'ts', source: 'void 0;'}}
          notebookExports={undefined}
          renderSource={() => undefined}
          links={IDLE_LINKS}
          problems={[]}
          run={{...IDLE_RUN, status, exports}}
          runBlock={undefined}
          edits="unedited"
          view={undefined}
          figure={undefined}
          authoring={IDLE_AUTHORING}
          onStop={() => undefined}
          onControlChange={() => undefined}
          onInspectValue={async () => undefined}
        />
      </Provider>
    );
    const screen = await render(view('idle'));
    const output = screen.getByRole('region', {name: 'Output of cell empty'});
    expect(output.element().querySelector('[data-output-label]')!.textContent).toBe('Output');
    const before = output.element().getBoundingClientRect().height;
    await screen.rerender(view('running'));
    expect(output.element().querySelector('[data-output-label]')!.textContent).toBe('Output · Not ready');
    expect(output.element().getBoundingClientRect().height).toBe(before);
    await screen.rerender(view('finished'));
    expect(output.element().querySelector('[data-output-label]')!.textContent).toBe('Output');
    await expect.element(output.getByText('No exports.', {exact: true})).toBeVisible();
    expect(output.element().getBoundingClientRect().height).toBe(before);
    await screen.rerender(view('finished', [{name: 'answer', preview: '42'}]));
    await expect.element(output.getByText('answer', {exact: true})).toBeVisible();
    expect(output.element().getBoundingClientRect().height).toBe(before);
  }
);

test('a console result without exports draws no empty exports line, and its caption keeps its line unseen', async () => {
  const {screen} = await renderPhoneHeader({...RAN_RUN, logs: [{level: 'log', text: '81'}]}, 'console');
  const output = screen.getByRole('region', {name: 'Output of cell console'});
  await expect.element(output.getByRole('list', {name: 'Console output'})).toHaveTextContent('81');
  expect(output.getByRole('group', {name: 'Exports'}).query()).toBeNull();
  const label = output.element().querySelector<HTMLElement>('[data-output-label]')!;
  expect(getComputedStyle(label).visibility).toBe('hidden');
  expect(label.getBoundingClientRect().height).toBeGreaterThan(0);
});

test('a quick control rerun keeps its settled output and words until it outlasts the busy delay', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const settled: CellRun = {...RAN_RUN, completedRevision: 1, durationMs: QUICK_RUN_MS};
  const {screen, draw} = await renderRerunCell(settled, [UNTYPED_PACKAGE]);
  const output = screen.getByRole('region', {name: 'Output of cell quick'});
  await expect.element(output.getByText('No exports.', {exact: true})).toBeVisible();

  await screen.rerender(draw({...settled, status: 'running'}, [UNTYPED_PACKAGE]));
  await settleRender();
  expect(readCaption(output)).toBe('Output');
  expect(readHeaderStatus(screen)).toBe('1 notice');
  await expect.element(output.getByText('No exports.', {exact: true})).toBeVisible();

  await vi.advanceTimersByTimeAsync(BUSY_DELAY_MS);
  await settleRender();
  expect(readCaption(output)).toBe('Output · Updating…');
  expect(readHeaderStatus(screen)).toBe('Running…');
  await expect.element(output.getByText('No exports.', {exact: true})).toBeVisible();
});

test.each([
  {cause: 'a slow last run', durationMs: SLOW_RUN_MS, turn: 'not queued'},
  {cause: 'a press of Run', durationMs: QUICK_RUN_MS, turn: 'requested'}
] as const)('a rerun after $cause says it is updating at once', async ({durationMs, turn}) => {
  const settled: CellRun = {...RAN_RUN, completedRevision: 1, durationMs};
  const {screen, draw} = await renderRerunCell(settled, []);
  const output = screen.getByRole('region', {name: 'Output of cell quick'});

  await screen.rerender(draw({...settled, status: 'running'}, [], turn));
  await expect.poll(() => readCaption(output)).toBe('Output · Updating…');
  await expect.element(output.getByText('No exports.', {exact: true})).toBeVisible();
});

test('a slow control rerun of code edited since it ran keeps saying the code changed', async () => {
  const settled: CellRun = {...RAN_RUN, completedRevision: 1, durationMs: SLOW_RUN_MS, outdated: 'code'};
  const {screen, draw} = await renderRerunCell(settled, []);
  const output = screen.getByRole('region', {name: 'Output of cell quick'});
  expect(readCaption(output)).toBe('Output · Code changed');

  await screen.rerender(draw({...settled, status: 'running', runningOutdated: 'code'}, []));
  await expect.poll(() => readHeaderStatus(screen)).toBe('Running…');
  expect(readCaption(output)).toBe('Output · Code changed');
});

test('a code cell held by an empty file input shows the wait in place of its error, and its error once the wait ends', async () => {
  const cell = {name: 'reads', language: 'py' as const, source: 'print(missing_name)'};
  const run: CellRun = {
    ...IDLE_RUN,
    status: 'failed',
    error: "NameError: name 'missing_name' is not defined",
    waitingForFile: 'reads'
  };
  const view = (fileWait: string | undefined, shown: CellRun) => (
    <Provider store={createEditorStore()}>
      <CellView
        cell={cell}
        notebookExports={undefined}
        renderSource={() => undefined}
        links={IDLE_LINKS}
        problems={[]}
        run={shown}
        runBlock={undefined}
        fileWait={fileWait}
        edits="unedited"
        view={undefined}
        figure={undefined}
        authoring={IDLE_AUTHORING}
        onStop={() => undefined}
        onControlChange={() => undefined}
        onInspectValue={async () => undefined}
      />
    </Provider>
  );
  const output = (screen: Awaited<ReturnType<typeof render>>) =>
    screen.getByRole('region', {name: 'Output of cell reads'});

  const screen = await render(view(FILE_WAIT_WORDS.labelled('Data'), run));
  await expect
    .element(output(screen).getByText(FILE_WAIT_WORDS.labelled('Data'), {exact: true}))
    .toBeVisible();
  expect(output(screen).element().textContent).not.toContain('NameError');

  await screen.rerender(view(undefined, {...run, waitingForFile: undefined}));
  await expect
    .element(output(screen).getByText("NameError: name 'missing_name' is not defined"))
    .toBeVisible();
  expect(output(screen).element().textContent).not.toContain(FILE_WAIT_WORDS.bare);
});

test('on a phone a ran cell keeps its badge and draws no timing, while a long name gives way', async () => {
  await holdViewport(PHONE_PX);
  const {screen, header} = await renderPhoneHeader(RAN_RUN);

  const run = screen.getByRole('button', {name: `Run cell ${LONG_CELL_NAME}`});
  const box = run.element().getBoundingClientRect();
  expect([box.width, box.height]).toEqual([SMALL_BUTTON_PX, SMALL_BUTTON_PX]);
  await expect.element(screen.getByRole('button', {name: 'Notebook exports'})).toBeVisible();
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  const name = screen.getByText(LONG_CELL_NAME, {exact: true}).element();
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  expect(readSpokenStatus(header)).toBe('');
  const title = header.querySelector('[role="status"]')?.getAttribute('title');
  expect(title).toBe(`Ran in ${RAN_RUN.durationMs} ms`);

  run.element().focus();
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}{Tab}');

  await expect
    .element(screen.getByRole('tooltip', {includeHidden: true}))
    .toHaveTextContent(`Run cell ${LONG_CELL_NAME}`);
});

test('a wide exports cell shows its badge only once it shares a name, without moving its status', async () => {
  const draw = (run: CellRun, names: readonly string[]) => (
    <Provider store={createEditorStore()}>
      <ReadyRuntime>
        <CellView
          cell={{name: 'last', language: 'ts', source: ''}}
          notebookExports={{names, importText: undefined}}
          renderSource={() => undefined}
          links={IDLE_LINKS}
          problems={[]}
          run={run}
          turn="not queued"
          runBlock={undefined}
          edits="unedited"
          view={undefined}
          figure={undefined}
          authoring={IDLE_AUTHORING}
          onStop={() => undefined}
          onControlChange={() => undefined}
          onInspectValue={async () => undefined}
        />
      </ReadyRuntime>
    </Provider>
  );
  const screen = await renderComponent(draw(IDLE_RUN, []));
  await expect.element(screen.getByRole('button', {name: 'Run cell last'})).toBeVisible();
  const readStatusEnd = () =>
    screen.container.querySelector('header [role="status"]')!.getBoundingClientRect().right;
  const idleEnd = readStatusEnd();

  await screen.rerender(draw(RAN_RUN, []));
  expect(screen.getByRole('button', {name: 'Notebook exports'}).query()).toBeNull();
  expect(screen.container.querySelector('header')!.textContent).not.toContain('No exports');
  await screen.rerender(draw(RAN_RUN, ['answer']));
  await expect.element(screen.getByRole('button', {name: 'Notebook exports'})).toBeVisible();
  expect(readStatusEnd()).toBe(idleEnd);
});

test('on a phone a cell not yet run keeps its status whole, and its badge leaves for the menu', async () => {
  await holdViewport(PHONE_PX);
  const {screen, header} = await renderPhoneHeader(IDLE_RUN);

  const status = header.querySelector('[role="status"][title]')!;
  expect(status.scrollWidth).toBeLessThanOrEqual(status.clientWidth);
  expect(screen.getByRole('button', {name: 'Notebook exports'}).query()).toBeNull();
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  const name = screen.getByText(LONG_CELL_NAME, {exact: true}).element();
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  expect(readSpokenStatus(header)).toBe('Not run');
});

test('a status that must be heard is spoken as it changes, and a run outcome is not', async () => {
  const {header, rerun} = await renderPhoneHeader(RAN_RUN, 'planets');
  const speech = recordLiveSpeech();

  await rerun({...RAN_RUN, status: 'failed', durationMs: 12_400});
  await rerun({...RAN_RUN, status: 'failed', durationMs: 12_400, stop: 'stopped'});
  await expect.poll(() => speech.read()).toEqual(['Stopped after 12 s.']);
  speech.stop();
  // Heard through the page's one live region, never through the status turning live as it changes.
  expect(header.querySelector('[role="status"][title]')?.getAttribute('aria-live')).toBe('off');
});

test('a cell whose run made globals asks to share them as exports', async () => {
  const {screen} = await renderPhoneHeader({...RAN_RUN, leakedGlobals: ['sharedTotal']}, 'planets');

  await expect
    .element(screen.getByText(/^This cell sets a global: sharedTotal\. Share values with export instead/))
    .toBeVisible();
});

test('on a phone a cell held for an error above keeps Waiting whole, and says what it waits on in full', async () => {
  await holdViewport(PHONE_PX);
  const {header} = await renderPhoneHeader({...RAN_RUN, waitingOn: 'stars'});

  const status = header.querySelector('[role="status"][title]')!;
  expect(status.scrollWidth).toBeLessThanOrEqual(status.clientWidth);
  expect(header.querySelector('[role="status"] > [aria-hidden]')?.textContent).toBe('Waiting');
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  expect(readSpokenStatus(header)).toBe('Waiting on stars');
});

test('on a phone the wait pressed goes to the cell it names, in the room a plain wait takes', async () => {
  await holdViewport(PHONE_PX);
  const plain = await renderPhoneHeader({...RAN_RUN, waitingOn: 'stars'});
  const plainBox = plain.header.querySelector('[role="status"][title]')!.getBoundingClientRect();
  await plain.screen.unmount();
  const revealed: string[] = [];
  const {screen, header} = await renderPhoneHeader(
    {...RAN_RUN, waitingOn: 'stars'},
    LONG_CELL_NAME,
    'ready',
    name => revealed.push(name)
  );

  const status = header.querySelector('[role="status"][title]')!;
  expect(status.getBoundingClientRect().toJSON()).toEqual(plainBox.toJSON());
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  await userEvent.click(screen.getByRole('button', {name: 'Waiting on stars'}));
  expect(revealed).toEqual(['stars']);
});

test('a finished run draws no time in its status at any header width, and its title holds it', async () => {
  await holdViewport(PHONE_PX);
  const {header} = await renderPhoneHeader(RAN_RUN, 'planet');
  const box = header.parentElement!;
  const status = header.querySelector('[role="status"]')!;

  for (let width = HEADER_WIDEST_PX; width >= HEADER_NARROWEST_PX; width -= HEADER_STEP_PX) {
    box.style.width = `${width}px`;
    await settleRender();
    expect(status.textContent).toBe('');
    expect(status.getAttribute('title')).toBe(`Ran in ${RAN_RUN.durationMs} ms`);
  }
});

test('at desktop width Run shows its word, and no tooltip repeats it', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await holdViewport(DESKTOP_PX);
  const cell = {name: 'planets', language: 'ts' as const, source: 'export const a = 1;'};
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellView
        cell={cell}
        notebookExports={undefined}
        renderSource={() => undefined}
        links={IDLE_LINKS}
        problems={[]}
        run={IDLE_RUN}
        runBlock={undefined}
        edits="unedited"
        view={undefined}
        figure={undefined}
        authoring={IDLE_AUTHORING}
        onStop={() => undefined}
        onControlChange={() => undefined}
        onInspectValue={async () => undefined}
      />
    </Provider>
  );
  const run = screen.getByRole('button', {name: 'Run cell planets'});
  await expect.element(run.getByText('Run', {exact: true})).toBeVisible();

  run.element().focus();
  await userEvent.keyboard('{Shift>}{Tab}{/Shift}{Tab}');
  await expect.element(run).toHaveFocus();
  await vi.advanceTimersByTimeAsync(TOOLTIP_WAIT_MS);

  expect(screen.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
});

test('prose creates its pluggable source surface only while editing', async () => {
  const cell = {name: 'lazy', language: 'md' as const, source: 'A closed article'};
  const renderSource = vi.fn((links: CellEditorLinks) => (
    <CellEditor
      cell={cell}
      readSource={() => cell.source}
      problems={[]}
      checkedSource={cell.source}
      links={links}
    />
  ));
  const screen = await render(
    <Provider store={createEditorStore()}>
      <CellView
        cell={cell}
        notebookExports={undefined}
        renderSource={renderSource}
        links={IDLE_LINKS}
        problems={[]}
        run={IDLE_RUN}
        runBlock={undefined}
        edits="unedited"
        view={undefined}
        figure={undefined}
        authoring={IDLE_AUTHORING}
        onStop={() => undefined}
        onControlChange={() => undefined}
        onInspectValue={async () => undefined}
      />
    </Provider>
  );
  expect(renderSource).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell lazy'}));
  await waitForEditor(screen.container);
  expect(renderSource).toHaveBeenCalled();
  const beforeDone = renderSource.mock.calls.length;
  await userEvent.click(screen.getByRole('button', {name: 'Finish editing text of cell lazy'}));

  expect(screen.container.querySelector('.cm-editor')).toBeNull();
  expect(renderSource).toHaveBeenCalledTimes(beforeDone);
});

test('an initially empty Markdown editor does not take focus from another control', async () => {
  const screen = await render(
    <>
      <button type="button" ref={element => element?.focus()}>
        Elsewhere
      </button>
      <TextCell source="  " />
    </>
  );
  await waitForEditor(screen.container);

  await expect.element(screen.getByRole('button', {name: 'Elsewhere'})).toHaveFocus();
  await expect
    .element(screen.getByRole('button', {name: 'Finish editing text of cell text'}))
    .toHaveTextContent('Done');
});

test.each(['pointer', 'keyboard'] as const)(
  'Edit by %s focuses the loaded editor, preserves its registry callback and Done returns focus without rerunning finished output',
  async activation => {
    const onRun = vi.fn();
    const onViewChange = vi.fn();
    const links = {...IDLE_LINKS, onRun, onViewChange};
    const screen = await render(
      <TextCell source="A paragraph" links={links} run={{...IDLE_RUN, status: 'finished'}} />
    );
    const edit = screen.getByRole('button', {name: 'Edit text of cell text'});
    if (activation === 'pointer') {
      await userEvent.click(edit);
    } else {
      (edit.element() as HTMLButtonElement).focus();
      await userEvent.keyboard('{Enter}');
    }
    const content = await waitForEditor(screen.container);
    await vi.waitFor(() => expect(document.activeElement).toBe(content));
    const controller = onViewChange.mock.calls.find(([view]) => view !== undefined)?.[0] as
      | CellSourceView
      | undefined;
    expect(controller).toBeDefined();
    controller?.reveal({from: 0, to: 1}, 'focus');
    expect(document.activeElement).toBe(content);

    await userEvent.click(screen.getByRole('button', {name: 'Finish editing text of cell text'}));

    await expect.element(screen.getByRole('button', {name: 'Edit text of cell text'})).toHaveFocus();
    expect(screen.container.querySelector('.cm-editor')).toBeNull();
  }
);

test('revealing a live text reference opens and selects its source again after Done', async () => {
  const screen = await renderRunnablePage(REFERENCE_NOTEBOOK);
  await expect.element(screen.getByRole('status').filter({hasText: /^No type errors$/})).toBeVisible();
  for (const incarnation of ['initial', 'after Done']) {
    const code = screen.getByRole('textbox', {name: 'Source of cell code'});
    await userEvent.click(code);
    await userEvent.keyboard(
      '{Home}' + '{ArrowRight}'.repeat(REFERENCE_CODE.indexOf('count') + 1) + '{Shift>}{F12}{/Shift}'
    );
    await userEvent.click(screen.getByRole('button', {name: /^text, line 1:/}));
    const text = screen.getByRole('textbox', {name: 'Source of cell text'});
    await expect.element(text, {message: `Reference reveal ${incarnation}`}).toHaveFocus();
    expect(document.getSelection()?.toString()).toBe('count');
    await userEvent.click(screen.getByRole('button', {name: 'Finish editing text of cell text'}));
    expect(screen.container.querySelector('.cm-content[aria-label="Source of cell text"]')).toBeNull();
  }
});

test('prose links remain native links while a pointer tap on non-link prose enters editing', async () => {
  const screen = await render(<TextCell source="A **paragraph** with [a link](#text-link-target)." />);
  const link = screen.getByRole('link', {name: 'a link'});
  await expect.element(link).toBeVisible();
  expect(link.element().closest('[role="button"]')).toBeNull();
  const preventNavigation = (event: Event): void => event.preventDefault();
  link.element().addEventListener('click', preventNavigation);
  try {
    await userEvent.click(link);
  } finally {
    link.element().removeEventListener('click', preventNavigation);
  }
  expect(screen.container.querySelector('.cm-editor')).toBeNull();
  await expect.element(screen.getByRole('button', {name: 'Edit text of cell text'})).toBeVisible();

  await userEvent.click(screen.getByText('paragraph', {exact: true}));

  const content = await waitForEditor(screen.container);
  await vi.waitFor(() => expect(document.activeElement).toBe(content));
});

test.each(['Done', 'Mod-Enter'] as const)(
  '%s finishes Markdown editing, runs idle cells once and leaves focus on Edit',
  async action => {
    const onRun = vi.fn();
    const screen = await render(<TextCell source="" links={{...IDLE_LINKS, onRun}} />);
    const content = await waitForEditor(screen.container);
    if (action === 'Done') {
      await userEvent.click(screen.getByRole('button', {name: 'Finish editing text of cell text'}));
    } else {
      await userEvent.click(content);
      await userEvent.keyboard('{ControlOrMeta>}{Enter}{/ControlOrMeta}');
    }

    await expect.element(screen.getByRole('button', {name: 'Edit text of cell text'})).toHaveFocus();
    expect(screen.container.querySelector('.cm-editor')).toBeNull();
    expect(onRun).toHaveBeenCalledTimes(1);
  }
);

test.each(['running', 'failed', 'skipped'] as const)('Done leaves a %s Markdown run alone', async status => {
  const onRun = vi.fn();
  const screen = await render(
    <TextCell source="" links={{...IDLE_LINKS, onRun}} run={{...IDLE_RUN, status}} />
  );
  await waitForEditor(screen.container);
  await userEvent.click(screen.getByRole('button', {name: 'Finish editing text of cell text'}));

  await expect.element(screen.getByRole('button', {name: 'Edit text of cell text'})).toHaveFocus();
  expect(onRun).not.toHaveBeenCalled();
});

test('Markdown preview follows controlled edits without replacing CodeMirror or borrowing new-expression values', async () => {
  const source = 'Old ${first} and ${first}';
  const run: CellRun = {...IDLE_RUN, status: 'finished', text: captureTextOutput(source, ['one', 'two'])};
  const onViewChange = vi.fn();
  const onSourceChange = vi.fn();
  const links = {...IDLE_LINKS, onViewChange, onSourceChange};
  const screen = await render(<TextCell source={source} run={run} links={links} />);
  await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell text'}));
  const content = await waitForEditor(screen.container);
  await userEvent.click(content);
  await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}New ${{fresh} and ${{first} and ${{first}');
  const nextSource = 'New ${fresh} and ${first} and ${first}';
  expect(onSourceChange).toHaveBeenLastCalledWith(nextSource);

  await screen.rerender(<TextCell source={nextSource} run={run} links={links} />);
  const preview = screen.getByRole('region', {name: 'Output of cell text'});
  await vi.waitFor(() =>
    expect(Array.from(preview.element().querySelectorAll('data'), value => value.textContent)).toEqual([
      '…',
      'one',
      'two'
    ])
  );
  expect(screen.container.querySelector('.cm-content')).toBe(content);

  await userEvent.click(screen.getByRole('button', {name: 'Finish editing text of cell text'}));
  await vi.waitFor(() =>
    expect(Array.from(screen.container.querySelectorAll('data'), value => value.textContent)).toEqual([
      '…',
      'one',
      'two'
    ])
  );
  expect(screen.container.textContent).toContain('New');
});

test('Markdown keeps readable check, blocked-run and runtime errors in prose and editing modes', async () => {
  editorLoading.resolve();
  const problem: CellProblem = {
    from: 0,
    to: 1,
    line: 1,
    column: 1,
    severity: 'error',
    message: 'Unknown live value',
    code: undefined,
    isTypeError: false
  };
  const screen = await render(
    <TextCell
      source="## Readable prose"
      problems={[problem]}
      runBlock="Another run is active."
      run={{...IDLE_RUN, status: 'failed', error: 'The live expression failed.'}}
    />
  );
  await expect.element(screen.getByRole('heading', {name: 'Readable prose'})).toBeVisible();
  expect(screen.container.querySelector('header [role="status"]')?.getAttribute('title')).toBe('1 error');
  await expect
    .element(screen.getByRole('list', {name: 'Type errors'}))
    .toMatchTextContent(/Unknown live value/);
  await expect
    .element(screen.getByRole('note', {name: 'Run stopped for cell text'}))
    .toHaveTextContent('Another run is active.');
  await expect
    .element(screen.getByRole('group', {name: 'Error of cell text'}))
    .toHaveTextContent('The live expression failed.');

  await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell text'}));
  await waitForEditor(screen.container);
  await expect
    .element(screen.getByRole('list', {name: 'Type errors'}))
    .toMatchTextContent(/Unknown live value/);
  await expect
    .element(screen.getByRole('note', {name: 'Run stopped for cell text'}))
    .toHaveTextContent('Another run is active.');
  await expect
    .element(screen.getByRole('group', {name: 'Error of cell text'}))
    .toHaveTextContent('The live expression failed.');
});

test('Markdown forwards notebook-global marks and stable cell anchors in article and preview modes', async () => {
  const marks: TextMarks = {
    citations: new Map([['paper', 7]]),
    notes: new Map([['n', 3]]),
    idPrefix: 'notebook'
  };
  const screen = await render(
    <TextCell source={'See [@paper] and [^n].\n\n[^n]: A note.'} marks={marks} anchorPrefix="cell-text" />
  );
  const referenceId = computeTextNoteReferenceId('cell-text', 3, 1, 'notebook');
  const sourceTarget = `#${encodeURIComponent(computeTextMarkId('source', 7, 'notebook'))}`;
  await expect.element(screen.getByRole('link', {name: 'Source 7'})).toHaveAttribute('href', sourceTarget);
  await expect
    .element(screen.getByRole('link', {name: 'Note 3', exact: true}))
    .toHaveAttribute('id', referenceId);

  await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell text'}));

  await expect.element(screen.getByRole('link', {name: 'Source 7'})).toHaveAttribute('href', sourceTarget);
  await expect
    .element(screen.getByRole('link', {name: 'Note 3', exact: true}))
    .toHaveAttribute('id', referenceId);
});

test('live controls remain usable without opening prose editing and remain present in its preview', async () => {
  const onControlChange = vi.fn();
  const screen = await render(
    <TextCell
      source="## A control article"
      onControlChange={onControlChange}
      run={{
        ...IDLE_RUN,
        status: 'finished',
        controls: [
          {
            kind: 'choice',
            id: 0,
            label: 'Transport',
            options: [
              {value: 'go', label: 'Go', icon: undefined},
              {value: 'stop', label: 'Stop', icon: undefined}
            ],
            value: 'go'
          }
        ]
      }}
    />
  );
  await expect.element(screen.getByRole('heading', {name: 'A control article'})).toBeVisible();
  await userEvent.click(screen.getByRole('radio', {name: 'Stop'}), {force: true});
  expect(onControlChange).toHaveBeenCalledExactlyOnceWith(0, 'stop');
  expect(screen.container.querySelector('.cm-editor')).toBeNull();

  await userEvent.click(screen.getByRole('button', {name: 'Edit text of cell text'}));

  await expect.element(screen.getByRole('radio', {name: 'Stop'})).toBeVisible();
});

test('a retained view keeps the output height through idle, running and finished empty exports', async () => {
  const runs = createRunStore();
  const view = (
    <figure aria-label="A drawing" style={{height: VIEW_FRAME_HEIGHT_PX, margin: 0}}>
      A drawing
    </figure>
  );
  const cell = (): ReactNode => (
    <div style={{width: PHONE_PX.width}}>
      <RunningCell language="ts" runs={runs} view={view} />
    </div>
  );
  const screen = await render(cell());
  await expect.element(screen.getByRole('figure', {name: 'A drawing'})).toBeVisible();
  await document.fonts.ready;
  const output = screen.getByRole('region', {name: 'Output of cell running'});
  const height = output.element().getBoundingClientRect().height;
  const messages: readonly RuntimeMessage[] = [
    {channel: 'typerion-runtime', type: 'cell-started', runId: 1, name: 'running'},
    {
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 1,
      name: 'running',
      durationMs: 1,
      exports: [],
      controls: [],
      display: undefined
    }
  ];
  for (const message of messages) {
    runs.update(run => applyRuntimeMessage(run, message));
    await screen.rerender(cell());
    expect(output.element().getBoundingClientRect().height).toBe(height);
  }
});

test('a cell with controls and no view draws them in its output after its result, as a reader sees them', async () => {
  const runs = createRunStore();
  runs.update(run =>
    applyRuntimeMessage(run, {channel: 'typerion-runtime', type: 'cell-started', runId: 1, name: 'running'})
  );
  runs.update(run =>
    applyRuntimeMessage(run, {
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 1,
      name: 'running',
      durationMs: 1,
      exports: [{name: 'lit', preview: 'true'}],
      controls: [{kind: 'toggle', id: 0, label: 'Lit', value: true}],
      display: undefined
    })
  );
  const screen = await render(<RunningCell language="ts" runs={runs} />);

  const controls = screen.getByRole('list', {name: 'Controls of cell running'});
  await expect.element(controls).toBeVisible();
  const result = screen.getByRole('group', {name: 'Exports'}).element();
  const output = screen.getByRole('region', {name: 'Output of cell running'}).element();
  expect(controls.element().closest('figure')).toBeNull();
  expect(output.contains(controls.element())).toBe(true);
  expect(controls.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    result.getBoundingClientRect().bottom
  );
});

test('a package cost note on a first run moves nothing above the output, and stays through a rerun', async () => {
  const runs = createRunStore();
  const screen = await render(<CostCell runs={runs} />);
  const section = screen.getByRole('region', {name: 'Output of cell plot'});
  runs.update(run => [readStarted(0), PACKAGE_COST].reduce(applyRuntimeMessage, run));
  const note = await readNote(section);
  const sectionTop = section.element().getBoundingClientRect().top;

  runs.update(run => applyRuntimeMessage(run, readFinished(0)));
  const figure = screen.getByTestId('figure');
  await expect.element(figure).toBeVisible();
  expect(section.element().getBoundingClientRect().top).toBe(sectionTop);
  const figureTop = figure.element().getBoundingClientRect().top;

  runs.update(run => applyRuntimeMessage(run, readStarted(1)));
  expect(await readNote(section)).toBe(note);
  runs.update(run => applyRuntimeMessage(run, readFinished(1)));
  expect(await readNote(section)).toBe(note);
  expect(figure.element().getBoundingClientRect().top).toBe(figureTop);
});

test('a package cost arriving after output is drawn lands below it', async () => {
  const runs = createRunStore();
  runs.update(run => [readStarted(0), readFinished(0)].reduce(applyRuntimeMessage, run));
  const screen = await render(<CostCell runs={runs} />);
  const figure = screen.getByTestId('figure');
  await expect.element(figure).toBeVisible();
  const figureTop = figure.element().getBoundingClientRect().top;

  runs.update(run => applyRuntimeMessage(run, PACKAGE_COST));
  const note = await readNote(screen.getByRole('region', {name: 'Output of cell plot'}));
  expect(figure.element().getBoundingClientRect().top).toBe(figureTop);
  expect(note.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    figure.element().getBoundingClientRect().bottom
  );
});

test.each([320, 390])(
  'stale text captions stay inside the cell without moving prose at %i px',
  async width => {
    const fresh: CellRun = {
      ...IDLE_RUN,
      status: 'finished',
      completedRevision: 1,
      text: {expressions: ['cell.days.value'], values: ['18.4 °C']}
    };
    const draw = (run: CellRun) => (
      <div style={{width}}>
        <TextCell source="${cell.days.value}" run={run} />
      </div>
    );
    const screen = await render(draw(fresh));
    const prose = screen.getByText('18.4 °C', {exact: true});
    await expect.element(prose).toBeVisible();
    await document.fonts.ready;
    const before = prose.element().getBoundingClientRect().toJSON();
    const article = screen.getByRole('article', {name: 'Cell text'}).element();
    expect(article.querySelector('[data-output-label]')).toBeNull();
    // A run says nothing in words over prose, and moves nothing.
    await screen.rerender(draw({...fresh, status: 'running'}));
    expect(article.querySelector('[data-output-label]')).toBeNull();
    expect(prose.element().getBoundingClientRect().toJSON()).toEqual(before);
    await screen.rerender(draw({...fresh, outdated: [{name: LONG_CELL_NAME, kind: 'changed'}]}));
    const caption = article.querySelector<HTMLElement>('[data-output-label]')!;
    const header = article.querySelector('header')!.getBoundingClientRect();
    expect(caption.getBoundingClientRect().top).toBeGreaterThanOrEqual(header.bottom);
    expect(caption.getBoundingClientRect().bottom).toBeLessThanOrEqual(before.top);
    expect(prose.element().getBoundingClientRect().toJSON()).toEqual(before);
    expect(article.scrollWidth).toBeLessThanOrEqual(article.clientWidth);
    await screen.rerender(draw(fresh));
    expect(article.querySelector('[data-output-label]')).toBeNull();
  }
);

/*
 * Helpers.
 */

/** Draws `ui` inside a runtime that has said it's ready, as a notebook's cell list draws its cells. */
function render(ui: ReactNode) {
  return renderComponent(ui, {wrapper: ReadyRuntime});
}

/** Waits until `locator`'s text matches `pattern`, as the runtime's messages arrive. */
async function waitForText(locator: Locator, pattern: RegExp, timeout: number): Promise<void> {
  await vi.waitFor(() => expect(locator.element().textContent).toMatch(pattern), {timeout});
}

/** A cell driven by runtime messages, with a slot for its retained view. */
function RunningCell({language, runs, view}: {language: CellLanguage; runs?: RunStore; view?: ReactNode}) {
  const [store] = useState(createEditorStore);
  const [executionStore] = useState(() => {
    if (runs !== undefined) {
      return runs;
    }
    const started = createRunStore();
    started.update(run =>
      applyRuntimeMessage(run, {
        channel: 'typerion-runtime',
        type: 'cell-started',
        runId: 1,
        name: 'running'
      })
    );
    return started;
  });
  const run = useCellRun(executionStore, 'running');
  const cell = {name: 'running', language, source: ''};
  return (
    <Provider store={store}>
      <CellView
        cell={cell}
        notebookExports={undefined}
        problems={[]}
        run={run}
        runBlock={undefined}
        edits="unedited"
        view={view}
        figure={undefined}
        links={IDLE_LINKS}
        authoring={IDLE_AUTHORING}
        onStop={() => undefined}
        onControlChange={() => undefined}
        onInspectValue={async () => undefined}
        renderSource={links => (
          <CellEditor
            cell={cell}
            readSource={() => ''}
            problems={[]}
            checkedSource={undefined}
            links={links}
          />
        )}
      />
    </Provider>
  );
}

/** A read-mode cell whose run has started, as a reader's page draws it. */
function ReadingCell({language}: {language: CellLanguage}) {
  const [runs] = useState(() => {
    const started = createRunStore();
    started.update(run =>
      applyRuntimeMessage(run, {channel: 'typerion-runtime', type: 'cell-started', runId: 1, name: 'running'})
    );
    return started;
  });
  const runtime: ReaderRuntime = {
    runs,
    sandboxOrigin: location.origin,
    runtimeKey: 0,
    runId: 1,
    onReachCell: () => undefined,
    onRunCell: () => undefined,
    onStopCell: () => undefined,
    onControlChange: () => undefined,
    onInspectValue: async () => undefined,
    onQueryTable: async () => undefined,
    onRedrawChart: async () => undefined,
    onPickRows: () => 'refused',
    onMatchRows: () => 'refused',
    onRetry: () => undefined
  };
  const entry: ArticleCell = {id: 'running', cell: {name: 'running', language, source: '', read: ['output']}};
  return (
    <ol>
      <ReadCell
        entry={entry}
        prepared={undefined}
        marks={{citations: new Map(), notes: new Map()}}
        problems={[]}
        runtime={runtime}
      />
    </ol>
  );
}

/** An R cell whose figure is drawn while its run has a display, with the package cost its run reported. */
function CostCell({runs}: {runs: RunStore}) {
  const [store] = useState(createEditorStore);
  const run = useCellRun(runs, 'plot');
  const cell = {name: 'plot', language: 'r' as const, source: 'library(dplyr)'};
  return (
    <Provider store={store}>
      <CellView
        cell={cell}
        notebookExports={undefined}
        problems={[]}
        run={run}
        runBlock={undefined}
        edits="unedited"
        view={undefined}
        figure={run.display === undefined ? undefined : <div data-testid="figure" style={{height: 120}} />}
        packageCost={run.packageCost}
        links={IDLE_LINKS}
        authoring={IDLE_AUTHORING}
        onStop={() => undefined}
        onControlChange={() => undefined}
        onInspectValue={async () => undefined}
        renderSource={links => (
          <CellEditor
            cell={cell}
            readSource={() => cell.source}
            problems={[]}
            checkedSource={undefined}
            links={links}
          />
        )}
      />
    </Provider>
  );
}

/** The package cost note inside `section`, once it shows. */
async function readNote(section: Locator): Promise<Element> {
  const note = section.getByText(/the first time a reader runs this cell/);
  await expect.element(note).toBeVisible();
  return note.element();
}

function readStarted(runId: number): RuntimeMessage {
  return {channel: 'typerion-runtime', type: 'cell-started', runId, name: 'plot'};
}

function readFinished(runId: number): RuntimeMessage {
  return {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId,
    name: 'plot',
    durationMs: 1,
    exports: [],
    controls: [],
    display: {kind: 'svg', markup: '<svg></svg>'}
  };
}

function TextCell({
  source,
  readSource = () => source,
  links = IDLE_LINKS,
  run = IDLE_RUN,
  problems = [],
  runBlock,
  marks,
  anchorPrefix,
  onControlChange = () => undefined
}: {
  source: string;
  readSource?: () => string;
  links?: CellEditorLinks;
  run?: CellRun;
  problems?: readonly CellProblem[];
  runBlock?: string;
  marks?: TextMarks;
  anchorPrefix?: string;
  onControlChange?: (controlId: number, value: ControlValue) => void;
}) {
  const [store] = useState(createEditorStore);
  const cell = {name: 'text', language: 'md' as const, source};
  return (
    <Provider store={store}>
      <CellView
        cell={cell}
        notebookExports={undefined}
        renderSource={sourceLinks => (
          <CellEditor
            cell={cell}
            readSource={readSource}
            problems={problems}
            checkedSource={source}
            links={sourceLinks}
          />
        )}
        problems={problems}
        run={run}
        runBlock={runBlock}
        edits="unedited"
        view={undefined}
        figure={undefined}
        links={links}
        authoring={IDLE_AUTHORING}
        marks={marks}
        anchorPrefix={anchorPrefix}
        onStop={() => undefined}
        onControlChange={onControlChange}
        onInspectValue={async () => undefined}
      />
    </Provider>
  );
}

async function waitForEditor(container: HTMLElement): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const content = container.querySelector<HTMLElement>('.cm-content');
    if (content === null) {
      throw new Error('CodeMirror has not replaced its stand-in yet.');
    }
    return content;
  });
}

/** A finished `quick` cell, redrawn by `draw` as its run moves on. */
async function renderRerunCell(run: CellRun, problems: readonly CellProblem[]) {
  const store = createEditorStore();
  const draw = (shown: CellRun, shownProblems: readonly CellProblem[], turn: CellTurn = 'not queued') => (
    <Provider store={store}>
      <ReadyRuntime>
        <CellView
          cell={{name: 'quick', language: 'py', source: RERUN_SOURCE}}
          notebookExports={undefined}
          renderSource={() => undefined}
          links={IDLE_LINKS}
          problems={shownProblems}
          run={shown}
          turn={turn}
          runBlock={undefined}
          edits="unedited"
          view={undefined}
          figure={undefined}
          authoring={IDLE_AUTHORING}
          onStop={() => undefined}
          onControlChange={() => undefined}
          onInspectValue={async () => undefined}
        />
      </ReadyRuntime>
    </Provider>
  );
  const screen = await renderComponent(draw(run, problems));
  return {screen, draw};
}

function readCaption(output: Locator): string | undefined {
  return output.element().querySelector('[data-output-label]')?.textContent ?? undefined;
}

function readHeaderStatus(screen: {container: HTMLElement}): string | null | undefined {
  return screen.container.querySelector('header [role="status"]')?.getAttribute('title');
}

/** Two frames, by which React has drawn what a timer set. */
async function settleRender(): Promise<void> {
  for (const _frame of [0, 1]) {
    await new Promise(resolve => requestAnimationFrame(resolve));
  }
}

/** What a screen reader hears of a header's status: its parts neither hidden from it nor undrawn. */
function readSpokenStatus(header: Element): string {
  const status = header.querySelector('[role="status"][title]');
  return [...(status?.children ?? [])]
    .filter(part => part.getAttribute('aria-hidden') === null && getComputedStyle(part).display !== 'none')
    .map(part => part.textContent)
    .join('');
}
