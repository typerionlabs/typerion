import '#/index.css';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import type * as CompilerModule from '@typerionlabs/compiler/browser';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Notebook} from '@typerionlabs/format';
import type * as RuntimeModule from '@typerionlabs/runtime';
import axe from 'axe-core';
import {StrictMode} from 'react';
import {beforeEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {CHECK_DELAY_MS} from '#/cellProblems.ts';
import {FOLLOW_QUIET_MS} from '#/draftFollow.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import {pressRunAll} from '#/runtimePage.fixture.tsx';
import {createFollowedHost, withCellSource} from '#/savedInstall.fixture.ts';
import type {DraftCheckReadiness} from '#/types/draftActions.ts';
import type {EditorHost} from '#/types/host.ts';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

type PendingCheck = {readonly notebook: Notebook; readonly resolve: (outcome: CheckOutcome) => void};
type Runtime = {
  readonly frame: HTMLIFrameElement;
  readonly host: RuntimeModule.RuntimeHost;
  readonly report: (message: RuntimeModule.RuntimeMessage) => void;
};

/** React's queued selection notifications settle without consuming the typing pause. */
const RENDER_POLL = {interval: 0};

const state = vi.hoisted(() => ({
  checks: [] as readonly PendingCheck[],
  runtimes: [] as readonly Runtime[]
}));

vi.mock('@typerionlabs/compiler/browser', async importOriginal => {
  const compiler = await importOriginal<typeof CompilerModule>();
  return {
    ...compiler,
    createNotebookChecker: (...args: Parameters<typeof compiler.createNotebookChecker>) => ({
      ...compiler.createNotebookChecker(...args),
      check: (notebook: Notebook) => {
        const {promise, resolve} = createDeferred<CheckOutcome>();
        state.checks = [...state.checks, {notebook, resolve}];
        return promise;
      }
    })
  };
});

vi.mock('@typerionlabs/runtime', async importOriginal => {
  const runtime = await importOriginal<typeof RuntimeModule>();
  return {
    ...runtime,
    createRuntimeHost: (
      frame: HTMLIFrameElement,
      _origin: string,
      report: Runtime['report'],
      options: Parameters<typeof runtime.createRuntimeHost>[3]
    ) => {
      const host = {
        readRetainedRunIds: () => new Set([1]),
        run: vi.fn(() => 1),
        preloadEngine: vi.fn(),
        startCells: vi.fn(),
        dispose: vi.fn(),
        dropCells: vi.fn(),
        renameCell: vi.fn(() => true),
        remountViews: vi.fn(),
        setTheme: vi.fn(),
        setVisible: vi.fn(),
        setControl: vi.fn(),
        tick: vi.fn(),
        queryTable: vi.fn(async () => undefined),
        exportTable: vi.fn(async () => undefined),
        inspectValue: vi.fn(async () => undefined),
        readExportColumns: vi.fn(async () => undefined),
        checkSql: vi.fn(async () => ({outcome: 'unchecked' as const})),
        checkRPackages: vi.fn(async () => ({outcome: 'unchecked' as const})),
        askR: vi.fn(async () => undefined),
        redrawChart: vi.fn(async () => undefined),
        setTableSelection: vi.fn(),
        setTableMatch: vi.fn(),
        stopCell: vi.fn()
      };
      state.runtimes = [...state.runtimes, {frame, host, report}];
      // A stand-in sandbox is ready at once, as a real one says it is once it loads.
      options.onLoadChange?.('ready');
      return host;
    }
  };
});

/** Another site than the test page's, which no server answers, since these tests never run a cell. */
const SANDBOX_ORIGIN = 'http://sandbox.localhost:1';

const UNANSWERED = 'The checker stopped unexpectedly.';

const NOTEBOOK_MESSAGES = [
  "This run couldn't start. Try again. If it still won't start, reload the page.",
  'The notebook couldn’t start.',
  'Loading the type checker…',
  'Loading the runtime…',
  'Type-checking…',
  'No type errors',
  '123 type errors',
  '123 notices',
  '123 errors',
  'Fix type errors in 123 cells to run',
  'Fix errors in 123 cells to run',
  'Fix values that don’t fit in 123 cells to run',
  '123 cells import a cell below',
  'The notebook has type errors. Fix them to run it.',
  'The notebook has errors. Fix them to run it.',
  'This notebook stopped running. Reload the page to start it again.',
  'The notebook couldn’t be checked, so it can’t run: The checker stopped unexpectedly.',
  'The type checker crashed: The checker stopped unexpectedly while reading this notebook.',
  'The checker made no progress for 60 seconds.',
  'The checker stopped unexpectedly.',
  'The checker was stopped.',
  'The lock’s CRAN version for "example", "invalid", must be a valid package version.',
  '`notebook:example`: The lock’s CRAN package "example" has an invalid archive hash.',
  `The package could not load: https://example.test/${'dependency'.repeat(12)}`
] as const;

const QUERY_NOTEBOOK = `---
typerion: 1
title: 'Queries'
---

\`\`\`csv {#missions}
target,launched
Mars,1965-07-14
\`\`\`

\`\`\`sql {#launches columns="target:text"}
select target from cell.missions
\`\`\`
`;

/** A query whose file records no columns yet, and a cell to edit after it runs. */
const UNRECORDED_QUERY_NOTEBOOK = `---
typerion: 1
title: 'Unrecorded'
---

\`\`\`csv {#missions}
target,launched
Mars,1965-07-14
\`\`\`

\`\`\`sql {#launches}
select target from cell.missions
\`\`\`

\`\`\`ts {#note}
export const note = 1;
\`\`\`
`;

const LAUNCH_COLUMNS = [{name: 'target', type: 'text', hasBlank: false}] as const;

const WIDENED_LAUNCH_COLUMNS = [{name: 'target', type: 'text', hasBlank: true}] as const;

/** An R cell that names a package webR doesn't have, and nothing else wrong. */
const PACKAGE_NOTEBOOK = `---
typerion: 1
title: 'Packages'
---

\`\`\`r {#plot}
library(oddpkg)
\`\`\`
`;

/** A text cell whose Mermaid diagram can't be read past its first line. */
const DIAGRAM_NOTEBOOK = `---
typerion: 1
title: 'Diagrams'
---

<!-- cell notes -->
Steps.

\`\`\`mermaid
flowchart LR
  a --> b -->
\`\`\`
`;

const R_NOTEBOOK = `---
typerion: 1
title: 'Plots'
---

\`\`\`r {#plot}
library(dplyr)
\`\`\`
`;

const FOLLOWED_TEXT = `---
typerion: 1
title: 'Followed'
---

\`\`\`ts {#other}
export const other = 1;
\`\`\`
`;

const PREVIEW_NOTEBOOK = `---
typerion: 1
title: Other
---

<!-- cell intro -->
An opening paragraph.

\`\`\`ts {#other read="code"}
export const other = 1;
\`\`\`
`;

const PIN = {version: '2.2.0', sha256: undefined};

/** A problem of cell `other` with an edit fix, which holds only while the cell is the text it read. */
const FIXABLE_PROBLEM = {
  kind: 'cell',
  cell: 'other',
  range: undefined,
  severity: 'error',
  code: 'unimportable-name',
  message: 'Cannot find name.',
  fixes: [{kind: 'edit', title: 'Import other', edits: [{from: 0, to: 0, insert: '// fixed\n'}]}]
} as const;

/** The pins a check resolves on a package's first use, as Python's does. */
const PINNED = {packages: {pypi: {numpy: PIN}}, resolved: {pypi: {numpy: PIN}}};

/*
 * Tests.
 */

beforeEach(() => {
  state.checks = [];
  state.runtimes = [];
});

test.each(
  [1280, 390].flatMap(width =>
    (['errors', 'no errors', 'unavailable'] as const).map(outcome => ({width, outcome}))
  )
)(
  'the $outcome check row at $width px shares the title and cell edge without losing its height',
  async ({width, outcome}) => {
    await page.viewport(width, 900);
    const screen = await render(
      <Page
        host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
        queryClient={new QueryClient()}
        id={OTHER_ID}
      />
    );
    await vi.waitFor(() => expect(state.checks).toHaveLength(1));
    const status = screen.container.querySelector<HTMLElement>('[data-draft-cells] p[role="status"]')!;
    const title = screen.getByRole('textbox', {name: 'Title', exact: true}).element();
    const cell = screen.container.querySelector<HTMLElement>('[data-draft-cells] article')!;
    await document.fonts.ready;
    const height = status.parentElement!.getBoundingClientRect().height;
    assertCheckRowEdge(status, title, cell);
    const pending = state.checks[0]!;
    if (outcome === 'unavailable') {
      pending.resolve({kind: 'unanswered', message: UNANSWERED});
      await expect.element(screen.getByRole('button', {name: 'Check again'})).toBeVisible();
    } else {
      const result = successfulResult(pending.notebook);
      pending.resolve({
        kind: 'checked',
        result: {...result, problems: outcome === 'errors' ? [FIXABLE_PROBLEM] : []}
      });
      if (outcome === 'errors') {
        await expect.element(screen.getByText(FIXABLE_PROBLEM.message, {exact: true})).toBeVisible();
      } else {
        await expect.element(screen.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
      }
    }
    assertCheckRowEdge(status, title, cell);
    expect(status.parentElement!.getBoundingClientRect().height).toBeGreaterThanOrEqual(height);
  }
);

test.each([1280, 390].flatMap(width => (['clean', 'errors'] as const).map(outcome => ({width, outcome}))))(
  'Preview removes the $outcome check row at $width px and Edit restores its settled state',
  async ({width, outcome}) => {
    await page.viewport(width, 900);
    const screen = await render(
      <Page
        host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {[OTHER_ID]: PREVIEW_NOTEBOOK}})}
        queryClient={new QueryClient()}
        id={OTHER_ID}
      />
    );
    await vi.waitFor(() => expect(state.checks).toHaveLength(1));
    const pending = state.checks[0]!;
    pending.resolve({
      kind: 'checked',
      result: {...successfulResult(pending.notebook), problems: outcome === 'errors' ? [FIXABLE_PROBLEM] : []}
    });
    const statusSelector = '[data-draft-cells] p[role="status"]';
    await vi.waitFor(() =>
      expect(screen.container.querySelector(statusSelector)?.textContent).toContain(
        outcome === 'clean' ? 'No type errors' : '1 error'
      )
    );
    const settled = screen.container.querySelector(statusSelector)?.textContent;
    const checks = state.checks.length;
    await changeNotebookMode('Preview');
    await expect.element(screen.getByRole('list', {name: 'Notebook cells', exact: true})).toBeVisible();
    // The row leaves and returns with the editor's cells, once the next presentation is ready.
    await vi.waitFor(() => expect(screen.container.querySelector(statusSelector)).toBeNull());
    expect(screen.container.querySelector('h1 + p')).toBeNull();
    await changeNotebookMode('Edit');
    await expect
      .element(page.getByRole('radio', {name: 'Edit', exact: true, includeHidden: true}))
      .toBeChecked();
    await vi.waitFor(() => expect(screen.container.querySelector(statusSelector)?.textContent).toBe(settled));
    expect(state.checks.length).toBe(checks);
    if (outcome === 'errors') {
      await expect.element(screen.getByText(FIXABLE_PROBLEM.message, {exact: true})).toBeVisible();
    }
  }
);

test('Preview preparation keeps the visible Edit cells still', async () => {
  await page.viewport(1280, 900);
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {[OTHER_ID]: PREVIEW_NOTEBOOK}})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const cell = screen.getByRole('article', {name: 'Cell other', exact: true});
  await document.fonts.ready;
  const before = cell.element().getBoundingClientRect().toJSON();
  await changeNotebookMode('Preview');
  await expect
    .element(screen.getByRole('status').filter({hasText: 'Preparing preview…'}))
    .toBeInTheDocument();
  expect(cell.element().getBoundingClientRect().toJSON()).toEqual(before);
  const pending = state.checks[0]!;
  pending.resolve(successfulCheck(pending.notebook));
  await expect.element(screen.getByRole('list', {name: 'Notebook cells', exact: true})).toBeVisible();
});

test.each([390, 360, 320])('notebook messages wrap inside their row at $0 px', async width => {
  await resizeViewport(width);
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const checked = state.checks[0]!;
  checked.resolve(successfulCheck(checked.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  runtime.report({
    channel: 'typerion-runtime',
    type: 'cell-failed',
    runId: 1,
    name: 'other',
    durationMs: 1,
    error: 'The package could not load.'
  });
  await expect.element(screen.getByRole('button', {name: 'Try again'})).toBeVisible();
  const status = screen.container.querySelector<HTMLElement>('[data-draft-cells] p[role="status"]')!;
  const row = status.parentElement!;
  const cell = screen.getByRole('article', {name: 'Cell other'}).element();
  await document.fonts.ready;
  const before = {row: row.getBoundingClientRect(), cell: cell.getBoundingClientRect()};
  for (const message of NOTEBOOK_MESSAGES) {
    runtime.report({channel: 'typerion-runtime', type: 'uncaught', error: message});
    await expect.element(screen.getByRole('status').filter({hasText: message})).toBeVisible();
    const text = status.lastElementChild!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const box = status.getBoundingClientRect();
    for (const line of range.getClientRects()) {
      expect(line.left, message).toBeGreaterThanOrEqual(box.left);
      expect(line.right, message).toBeLessThanOrEqual(box.right);
      expect(line.top, message).toBeGreaterThanOrEqual(box.top);
      expect(line.bottom, message).toBeLessThanOrEqual(box.bottom);
    }
    const after = row.getBoundingClientRect();
    expect(box.bottom, message).toBeLessThanOrEqual(after.bottom);
    expect(after.bottom, message).toBeLessThanOrEqual(cell.getBoundingClientRect().top);
    expect(
      Math.abs(cell.getBoundingClientRect().top - before.cell.top - (after.height - before.row.height)),
      message
    ).toBeLessThanOrEqual(1);
    expect(document.documentElement.scrollWidth, message).toBeLessThanOrEqual(width);
    expect((await axe.run(row)).violations, message).toEqual([]);
  }
});

test("a closed notebook's late check says nothing about the notebook opened after it", async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const queryClient = new QueryClient();
  const screen = await render(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));

  await screen.rerender(<Page host={host} queryClient={queryClient} id={OTHER_ID} />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  state.checks[0]?.resolve({kind: 'crashed', message: 'The closed notebook’s checker stopped.'});

  await expect
    .element(screen.getByRole('status').filter({hasText: 'Loading the type checker…'}))
    .toBeVisible();
  expect(screen.container.textContent).not.toContain('The closed notebook’s checker stopped.');
  expect(state.runtimes[0]?.host.run).not.toHaveBeenCalled();
});

test('a notebook whose effects React closes and reopens, as strict mode does, still hears its check', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const screen = await render(
    <StrictMode>
      <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />
    </StrictMode>
  );
  await vi.waitFor(() => expect(state.checks.length).toBeGreaterThan(0));

  for (const checked of state.checks) {
    checked.resolve(successfulCheck(checked.notebook));
  }

  await expect.element(screen.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
  await vi.waitFor(() => expect(state.runtimes.at(-1)?.host.run).toHaveBeenCalledTimes(1));
  for (const runtime of state.runtimes.slice(0, -1)) {
    expect(runtime.host.run).not.toHaveBeenCalled();
  }
});

test('a check the checker never answered offers Check again, a Run checks afresh, and a host reads it as crashed', async () => {
  const seen = vi.fn<(check: DraftCheckReadiness) => void>();
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
    slots: {
      draftAction: api => {
        seen(api.check);
        return undefined;
      }
    }
  };
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={SAMPLE_ID} />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));

  state.checks[0]?.resolve({kind: 'unanswered', message: UNANSWERED});

  await expect.element(screen.getByRole('status').filter({hasText: UNANSWERED})).toBeVisible();
  await vi.waitFor(() =>
    expect(seen).toHaveBeenLastCalledWith({kind: 'crashed', cause: 'type-checker', message: UNANSWERED})
  );
  expect(seen.mock.calls.map(([check]) => check.kind)).not.toContain('checked');

  await screen.getByRole('button', {name: 'Check again'}).click();
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  const retryFailure = 'The checker stopped during the retry.';
  state.checks[1]?.resolve({kind: 'unanswered', message: retryFailure});
  await expect.element(screen.getByRole('status').filter({hasText: retryFailure})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Check again'})).toBeVisible();

  await pressRunAll();
  await vi.waitFor(() => expect(state.checks).toHaveLength(3));
  expect(state.runtimes.at(-1)?.host.run).not.toHaveBeenCalled();
});

test.each([
  {code: 'ts2322', errorCount: 1, isEveryErrorATypeError: true},
  {code: 'import-from-below', errorCount: 1, isEveryErrorATypeError: false},
  {code: 'formula-unreadable', errorCount: 1, isEveryErrorATypeError: false},
  {code: 'ty-invalid-syntax', errorCount: 1, isEveryErrorATypeError: true},
  {code: 'ty-invalid-assignment', errorCount: 0, isEveryErrorATypeError: true},
  {code: 'lua-param-type-mismatch', errorCount: 0, isEveryErrorATypeError: true}
] as const)(
  'a host counts only the compiler errors that stop a publish for $code',
  async ({code, errorCount, isEveryErrorATypeError}) => {
    const seen = vi.fn<(check: DraftCheckReadiness) => void>();
    const host: EditorHost = {
      ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
      slots: {
        draftAction: api => {
          seen(api.check);
          return undefined;
        }
      }
    };
    await render(<Page host={host} queryClient={new QueryClient()} id={SAMPLE_ID} />);
    await vi.waitFor(() => expect(state.checks).toHaveLength(1));
    const checked = state.checks[0]!;
    const result = successfulResult(checked.notebook);

    checked.resolve({
      kind: 'checked',
      result: {
        ...result,
        problems: [
          {kind: 'cell', cell: 'circle', range: undefined, severity: 'error', code, message: 'Wrong.'}
        ]
      }
    });

    await vi.waitFor(() =>
      expect(seen).toHaveBeenLastCalledWith(
        expect.objectContaining({kind: 'checked', errorCount, isEveryErrorATypeError})
      )
    );
  }
);

test('a host never reads a check as done before its diagrams are checked, and a broken one counts as an error', async () => {
  const seen = vi.fn<(check: DraftCheckReadiness) => void>();
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {diagrams: DIAGRAM_NOTEBOOK}}),
    slots: {
      draftAction: api => {
        seen(api.check);
        return undefined;
      }
    }
  };
  await render(<Page host={host} queryClient={new QueryClient()} id="diagrams" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));

  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));

  await vi.waitFor(
    () =>
      expect(seen).toHaveBeenLastCalledWith(
        expect.objectContaining({kind: 'checked', errorCount: 1, isEveryErrorATypeError: false})
      ),
    {timeout: 30_000}
  );
  const checked = seen.mock.calls.map(([check]) => check).filter(check => check.kind === 'checked');
  expect(checked.every(check => check.errorCount === 1)).toBe(true);
}, 40_000);

test('Run during the load check shares one run, and a later Run all click starts another', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={SAMPLE_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  await pressRunAll();
  await userEvent.click(screen.getByRole('button', {name: 'Run cell circle'}));
  const checked = state.checks[0]!;
  const outcome = successfulCheck(checked.notebook);
  checked.resolve(outcome);
  const runtime = state.runtimes[0]!.host;
  await vi.waitFor(() => expect(runtime.run).toHaveBeenCalledTimes(1));
  await pressRunAll();
  await vi.waitFor(() => expect(runtime.run).toHaveBeenCalledTimes(2));
});

test('Preview keeps its captured author draft when the pending check fills its Python lock', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {
      packages: [
        '---',
        'typerion: 1',
        '---',
        '```py {#values}',
        'import humanize',
        'caption = humanize.intcomma(1000)',
        '__all__ = ["caption"]',
        '```',
        '```toml {.lock}',
        '[pypi]',
        'humanize = "4.16.0"',
        '```'
      ].join('\n')
    }
  });
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id="packages" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const mode = screen.getByRole('radiogroup', {name: 'Mode', exact: true});
  await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
  const pin = {
    version: '4.16.0',
    sha256: '353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d'
  };
  state.checks[0]!.resolve({
    kind: 'checked',
    result: {
      problems: [],
      lockAdditions: {},
      lockUpdates: {
        packages: {pypi: {humanize: pin}},
        resolved: {
          pypi: {
            humanize: {
              ...pin,
              isRoot: true,
              closureSha256: 'f94742ec3ba846bc166c4aed940e5ac7cc5add1d95cc9fb4b0a987b10ae7e485'
            }
          }
        }
      },
      packageFailures: [],
      built: {
        javascriptByCell: new Map(),
        moduleUrlByPackage: new Map(),
        definitionPositionsByCell: new Map(),
        valueExportsByCell: new Map()
      }
    }
  });

  await expect.element(mode.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
});

test('opening a notebook with an unpinned PyPI import saves the pin its load check finds, with nothing pressed', async () => {
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {
      unpinned: [
        '---',
        'typerion: 1',
        '---',
        '```py {#values}',
        'import humanize',
        'caption = humanize.intcomma(1000)',
        '__all__ = ["caption"]',
        '```'
      ].join('\n')
    }
  });
  const save = vi.spyOn(host.store, 'save');
  await render(<Page host={host} queryClient={new QueryClient()} id="unpinned" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const pin = {version: '4.16.0', sha256: '353eb2f34c09d098b2880eee8bef21832eae6d174f48c5762fff7e5fcb74d01d'};
  state.checks[0]!.resolve({
    kind: 'checked',
    result: {
      ...successfulResult(state.checks[0]!.notebook),
      lockAdditions: {pypi: {humanize: pin}},
      lockUpdates: {
        packages: {pypi: {humanize: pin}},
        resolved: {pypi: {humanize: {...pin, isRoot: true, closureSha256: 'f'.repeat(64)}}}
      }
    }
  });

  await vi.waitFor(() => expect(save).toHaveBeenCalled(), {timeout: SAVE_DELAY_MS * 4});
  const saved = (await host.store.readSaved('unpinned'))?.savedText ?? '';
  expect(saved).toContain('[pypi]');
  expect(saved).toContain('humanize');
  expect(saved).toContain('4.16.0');
});

test.each(['rename', 'add', 'move', 'delete'] as const)(
  '%s during the load check rechecks the current shape before one run',
  async change => {
    const screen = await render(
      <Page
        host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
        queryClient={new QueryClient()}
        id={SAMPLE_ID}
      />
    );
    await vi.waitFor(() => expect(state.checks).toHaveLength(1));
    const opening = state.checks[0]!;
    if (change === 'rename') {
      await userEvent.click(screen.getByRole('button', {name: 'circle', exact: true}));
      await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), 'radius');
      await userEvent.keyboard('{Enter}');
    } else if (change === 'add') {
      await userEvent.click(screen.getByRole('button', {name: 'Add a TypeScript cell'}));
    } else {
      await userEvent.click(screen.getByRole('button', {name: 'Actions for cell circle'}));
      await userEvent.click(
        screen.getByRole('menuitem', {name: change === 'move' ? 'Move down' : 'Delete', exact: true})
      );
      if (change === 'delete') {
        await userEvent.click(screen.getByRole('menuitem', {name: 'Confirm delete'}));
      }
    }
    await vi.waitFor(() => expect(state.checks.length).toBeGreaterThan(1));
    const current = state.checks.at(-1)!;
    const names = {
      rename: ['radius', 'area'],
      add: ['circle', 'area', 'cell-1'],
      move: ['area', 'circle'],
      delete: ['area']
    };
    expect(current.notebook.cells.map(cell => cell.name)).toEqual(names[change]);
    if (change === 'rename') {
      expect(current.notebook.cells[1]?.source).toContain("'cell:radius'");
    }
    opening.resolve(successfulCheck(opening.notebook));
    await Promise.resolve();
    expect(state.runtimes[0]!.host.run).not.toHaveBeenCalled();
    current.resolve(successfulCheck(current.notebook));
    await vi.waitFor(() => expect(state.runtimes[0]!.host.run).toHaveBeenCalledTimes(1));
    expect(vi.mocked(state.runtimes[0]!.host.run).mock.calls[0]?.[0]).toEqual(
      current.notebook.cells.map(cell => ({name: cell.name, javascript: cell.source}))
    );
  }
);

test.each([
  ['area', 'surface'],
  ['circle', 'radius']
] as const)('renaming %s after its run moves it in the runtime and runs nothing', async (from, to) => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={SAMPLE_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  for (const name of ['circle', 'area']) {
    runtime.report({
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 1,
      name,
      durationMs: 1,
      exports: [],
      controls: []
    });
  }

  await userEvent.click(screen.getByRole('button', {name: from, exact: true}));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), to);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(state.checks.length).toBeGreaterThan(1));
  const renamed = state.checks.at(-1)!;
  renamed.resolve(successfulCheck(renamed.notebook));

  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(2));
  expect(runtime.host.renameCell).toHaveBeenCalledWith(from, to);
  expect(runtime.host.dropCells).not.toHaveBeenCalled();
  expect(vi.mocked(runtime.host.run).mock.calls[1]?.[2]?.execute).toEqual([]);
  await expect.element(screen.getByText('Code changed')).not.toBeInTheDocument();
});

test("the exports marker sits on the last code cell, follows a move, and lists the check's names", async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={SAMPLE_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const opening = state.checks[0]!;
  const checked = successfulCheck(opening.notebook);
  if (checked.kind !== 'checked' || checked.result.built === undefined) {
    throw new Error('The sample check must build.');
  }
  const valueExportsByCell = new Map([
    ['circle', {names: ['radius'], completeness: 'complete'}],
    ['area', {names: ['area'], completeness: 'complete'}]
  ] as const);
  opening.resolve({
    ...checked,
    result: {...checked.result, built: {...checked.result.built, valueExportsByCell}}
  });
  const circle = screen.getByRole('article', {name: 'Cell circle'});
  const area = screen.getByRole('article', {name: 'Cell area'});
  await expect.element(area.getByRole('button', {name: 'Notebook exports'})).toBeVisible();
  expect(circle.getByRole('button', {name: 'Notebook exports'}).query()).toBeNull();

  await userEvent.click(screen.getByRole('button', {name: 'Actions for cell area'}));
  await userEvent.click(screen.getByRole('menuitem', {name: 'Move up', exact: true}));
  await userEvent.click(circle.getByRole('button', {name: 'Notebook exports'}));

  await expect.element(screen.getByRole('list', {name: 'Exported names'})).toHaveTextContent('radius');
  expect(area.getByRole('button', {name: 'Notebook exports'}).query()).toBeNull();
  await userEvent.keyboard('{Escape}');
  const circleMenu = screen.getByRole('button', {name: 'Actions for cell circle'});
  const menuButton = circleMenu.element();
  const restingFeedback = getComputedStyle(menuButton).backgroundImage;
  await userEvent.click(circleMenu);
  await expect.element(circleMenu).toHaveAttribute('aria-expanded', 'true');
  await userEvent.click(screen.getByRole('menuitem', {name: 'Notebook exports'}));
  const card = screen.getByRole('dialog', {name: 'Notebook exports'});
  await expect.element(card.getByRole('list', {name: 'Exported names'})).toHaveTextContent('radius');
  await userEvent.hover(card.getByRole('list', {name: 'Exported names'}));
  await expect.poll(() => menuButton.hasAttribute('data-hovered')).toBe(false);
  expect(getComputedStyle(menuButton).backgroundImage).not.toBe(restingFeedback);
  expect(menuButton.getAttribute('aria-expanded')).toBe('true');
  expect(menuButton.getAttribute('aria-haspopup')).toBe('dialog');
  await userEvent.keyboard('{Escape}');
  await expect.element(card).not.toBeInTheDocument();
  await expect.element(circleMenu).toHaveFocus();
  expect(getComputedStyle(menuButton).backgroundImage).toBe(restingFeedback);
  expect(menuButton.getAttribute('aria-expanded')).toBe('false');
  expect(menuButton.getAttribute('aria-haspopup')).toBe('true');
  await userEvent.click(screen.getByRole('button', {name: 'Actions for cell area'}));
  await expect.element(screen.getByRole('menuitem', {name: 'Delete'})).toBeVisible();
  expect(screen.getByRole('menuitem', {name: 'Notebook exports'}).query()).toBeNull();
});

test("the exports card offers the line that imports the notebook by the host's address for it", async () => {
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const notebookSpecifier = vi.fn((notebookId: string) => `typerion:@milo/${notebookId}`);
  const screen = await render(
    <Page host={{...base, notebookSpecifier}} queryClient={new QueryClient()} id={SAMPLE_ID} />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const opening = state.checks[0]!;
  const checked = successfulCheck(opening.notebook);
  if (checked.kind !== 'checked' || checked.result.built === undefined) {
    throw new Error('The sample check must build.');
  }
  const valueExportsByCell = new Map([['area', {names: ['area'], completeness: 'complete'}]] as const);
  opening.resolve({
    ...checked,
    result: {...checked.result, built: {...checked.result.built, valueExportsByCell}}
  });

  await userEvent.click(screen.getByRole('button', {name: 'Notebook exports'}));

  const card = screen.getByRole('dialog', {name: 'Notebook exports'});
  await expect.element(card.getByText('A notebook that imports this one gets these names.')).toBeVisible();
  expect(card.element().querySelector('code')?.textContent).toBe(
    `import {area} from 'typerion:@milo/${SAMPLE_ID}';`
  );
  expect(notebookSpecifier).toHaveBeenCalledWith(SAMPLE_ID, base.store);
});

test('the exports marker lists a type typed into its cell once the check of that text lands', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const editor = await vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell other"]');
    expect(content).not.toBeNull();
    return content!;
  });
  await userEvent.click(editor);
  await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
  await userEvent.keyboard('export type Band = number;');
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));

  state.checks[1]!.resolve(successfulCheck(state.checks[1]!.notebook));
  await userEvent.click(screen.getByRole('button', {name: 'Notebook exports'}));

  await expect.element(screen.getByRole('list', {name: 'Exported names'})).toHaveTextContent('Band');
});

test("an edited SQL cell shows DuckDB's problem before it runs, and only opening asks DuckDB nothing", async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {queries: QUERY_NOTEBOOK}})}
      queryClient={new QueryClient()}
      id="queries"
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const host = state.runtimes[0]!.host;
  vi.mocked(host.checkSql).mockResolvedValue({
    outcome: 'problem',
    problem: {message: 'Referenced column "targt" not found in FROM clause!', name: 'targt'}
  });
  await vi.waitFor(() => expect(host.run).toHaveBeenCalledTimes(1));
  expect(host.checkSql).not.toHaveBeenCalled();

  const editor = await vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell launches"]');
    expect(content).not.toBeNull();
    return content!;
  });
  await userEvent.click(editor);
  await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}');
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', 'select targt from cell.missions');
  editor.dispatchEvent(new ClipboardEvent('paste', {clipboardData, bubbles: true, cancelable: true}));
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  state.checks[1]!.resolve(successfulCheck(state.checks[1]!.notebook));

  await vi.waitFor(() =>
    expect(host.checkSql).toHaveBeenLastCalledWith('select targt from cell.missions', {
      'cell.missions': [
        {name: 'target', type: 'text', hasBlank: false},
        {name: 'launched', type: 'date', hasBlank: false}
      ]
    })
  );
  await expect
    .element(screen.getByText('Referenced column "targt" not found in FROM clause!').first())
    .toBeVisible();
  await vi.waitFor(() => expect(editor.querySelector('.cm-lintRange-error')?.textContent).toBe('targt'));
});

test("a query's first run checks its columns but saves nothing, and the next edit's save keeps them", async () => {
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {unrecorded: UNRECORDED_QUERY_NOTEBOOK}
  });
  const save = vi.spyOn(host.store, 'save');
  await render(<Page host={host} queryClient={new QueryClient()} id="unrecorded" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));

  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  runtime.report({
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 1,
    name: 'launches',
    durationMs: 1,
    exports: [],
    controls: [],
    columns: LAUNCH_COLUMNS
  });
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  expect(state.checks[1]!.notebook.cells.find(cell => cell.name === 'launches')).toMatchObject({
    columns: LAUNCH_COLUMNS
  });
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);
  expect(save).not.toHaveBeenCalled();
  vi.useRealTimers();

  const editor = await vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell note"]');
    expect(content).not.toBeNull();
    return content!;
  });
  await userEvent.click(editor);
  await userEvent.keyboard('{End} ');
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1), {timeout: SAVE_DELAY_MS * 4});
  expect((await host.store.readSaved('unrecorded'))?.savedText).toContain('{#launches columns=target:text}');
});

test('runtime recordings cannot postpone a paused source edit indefinitely', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({
        sandboxOrigin: SANDBOX_ORIGIN,
        notebooks: {unrecorded: UNRECORDED_QUERY_NOTEBOOK}
      })}
      queryClient={new QueryClient()}
      id="unrecorded"
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  await userEvent.click(await readEditor('note'));
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    await userEvent.keyboard('{End} ');
    const recordingIntervalMs = 100;
    const answerBudgetMs = 1000;
    for (let elapsedMs = 0; elapsedMs < answerBudgetMs; elapsedMs += recordingIntervalMs) {
      runtime.report(
        finishedQuery(elapsedMs % (recordingIntervalMs * 2) === 0 ? LAUNCH_COLUMNS : WIDENED_LAUNCH_COLUMNS)
      );
      vi.advanceTimersByTime(recordingIntervalMs);
    }
    const checked = state.checks.at(-1)!;
    expect(checked.notebook.cells.find(cell => cell.name === 'note')?.source).toBe('export const note = 1; ');
    checked.resolve(successfulCheck(checked.notebook));
  } finally {
    vi.useRealTimers();
  }
  await expect.element(screen.getByRole('status').filter({hasText: 'No type errors'})).toBeVisible();
});

test("an edited query's late run saves its columns after the edit's own save, so the file never keeps older ones", async () => {
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {unrecorded: UNRECORDED_QUERY_NOTEBOOK}
  });
  const save = vi.spyOn(host.store, 'save');
  await render(<Page host={host} queryClient={new QueryClient()} id="unrecorded" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));

  await userEvent.click(await readEditor('launches'));
  await userEvent.keyboard('{End} ');
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1), {timeout: SAVE_DELAY_MS * 4});
  expect((await host.store.readSaved('unrecorded'))?.savedText).toContain('{#launches}');
  runtime.report(finishedQuery(LAUNCH_COLUMNS));

  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2), {timeout: SAVE_DELAY_MS * 4});
  expect((await host.store.readSaved('unrecorded'))?.savedText).toContain('{#launches columns=target:text}');
});

test("a recording by Preview's own run is no change by the author, so Preview opens", async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {unrecorded: UNRECORDED_QUERY_NOTEBOOK}
  });
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id="unrecorded" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  runtime.report(finishedQuery(LAUNCH_COLUMNS));
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  state.checks[1]!.resolve(successfulCheck(state.checks[1]!.notebook));
  const mode = screen.getByRole('radiogroup', {name: 'Mode', exact: true});

  // An edit since the last run makes Preview run the notebook, which finds the query's columns changed.
  await userEvent.click(await readEditor('note'));
  await userEvent.keyboard('{End} ');
  await vi.waitFor(() => expect(state.checks).toHaveLength(3));
  state.checks[2]!.resolve(successfulCheck(state.checks[2]!.notebook));
  vi.mocked(runtime.host.run).mockImplementation(() => {
    runtime.report(finishedQuery(WIDENED_LAUNCH_COLUMNS));
    return 1;
  });
  await userEvent.click(mode.getByRole('radio', {name: 'Preview', exact: true}).element());
  await vi.waitFor(() => {
    for (const checked of state.checks) {
      checked.resolve(successfulCheck(checked.notebook));
    }
    expect(mode.getByRole('radio', {name: 'Preview', exact: true}).element()).toBeChecked();
  });

  await expect.element(mode.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  expect(screen.getByText('The notebook changed. Open Preview again.').query()).toBeNull();
});

test("a missing R package reads as 1 error on the notebook's line and its cell's header, and Run all still runs", async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {packages: PACKAGE_NOTEBOOK}})}
      queryClient={new QueryClient()}
      id="packages"
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const host = state.runtimes[0]!.host;
  vi.mocked(host.checkRPackages).mockResolvedValue({outcome: 'checked', missing: ['oddpkg']});
  const editor = await vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell plot"]');
    expect(content).not.toBeNull();
    return content!;
  });
  await userEvent.click(editor);
  await userEvent.keyboard('{End} ');
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  state.checks[1]!.resolve(successfulCheck(state.checks[1]!.notebook));

  const header = screen.getByRole('article', {name: 'Cell plot'}).getByRole('status').first();
  await expect.element(header).toHaveAttribute('title', '1 error');
  await expect
    .element(document.querySelector<HTMLElement>('p[role="status"] > :last-child'))
    .toHaveTextContent('1 error');
  const runs = vi.mocked(host.run).mock.calls.length;
  await pressRunAll();
  await vi.waitFor(() => expect(host.run).toHaveBeenCalledTimes(runs + 1));
});

test('a diagram Mermaid cannot read reads as an error at its line, in the problem list and the editor', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {diagrams: DIAGRAM_NOTEBOOK}})}
      queryClient={new QueryClient()}
      id="diagrams"
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));

  const cell = screen.getByRole('article', {name: 'Cell notes'});
  // The cell's line 5 is the diagram's line 2.
  const problems = cell.getByRole('list', {name: 'Type errors'});
  await expect.element(problems).toHaveTextContent('5:1Mermaid can’t read line 2 of this diagram.');
  await expect
    .element(document.querySelector<HTMLElement>('p[role="status"] > :last-child'))
    .toHaveTextContent('1 error');

  await userEvent.click(cell.getByRole('button', {name: 'Edit text of cell notes'}));
  await vi.waitFor(() =>
    expect(cell.element().querySelector('.cm-lintRange-error')?.textContent).toBe('  a --> b -->')
  );
});

test('a saved SQL source renewal does not force DuckDB diagnostics', async () => {
  const {host, saveAsAgent} = createFollowedHost({
    id: 'queries',
    text: QUERY_NOTEBOOK,
    sandboxOrigin: SANDBOX_ORIGIN
  });
  await render(<Page host={host} queryClient={new QueryClient()} id="queries" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!.host;
  await vi.waitFor(() => expect(runtime.run).toHaveBeenCalledTimes(1));
  const installed = 'select launched from cell.missions';

  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await saveAsAgent(notebook => withCellSource(notebook, 'launches', installed));
  await vi.waitFor(() => expect(state.checks).toHaveLength(2), {timeout: FOLLOW_QUIET_MS * 6});
  state.checks[1]!.resolve(successfulCheck(state.checks[1]!.notebook));
  await expect
    .element(page.getByRole('textbox', {name: 'Source of cell launches'}))
    .toHaveTextContent(installed);
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);

  expect(runtime.checkSql).not.toHaveBeenCalled();
});

test("a newer version saved into an R cell installs without reading webR's package index", async () => {
  const {host, saveAsAgent} = createFollowedHost({
    id: 'plots',
    text: R_NOTEBOOK,
    sandboxOrigin: SANDBOX_ORIGIN
  });
  await render(<Page host={host} queryClient={new QueryClient()} id="plots" />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!.host;
  await vi.waitFor(() => expect(runtime.run).toHaveBeenCalledTimes(1));
  const installed = 'library(dplyr)\nlibrary(ggplot2)';

  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await saveAsAgent(notebook => withCellSource(notebook, 'plot', installed));
  await vi.waitFor(() => expect(state.checks).toHaveLength(2), {timeout: FOLLOW_QUIET_MS * 6});
  state.checks[1]!.resolve(successfulCheck(state.checks[1]!.notebook));
  await expect
    .poll(() => document.querySelector('.cm-content[aria-label="Source of cell plot"]')?.textContent)
    .toContain('ggplot2');
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS);

  expect(runtime.checkRPackages).not.toHaveBeenCalled();
});

test('two followers whose checks each pin the same package over an installed version save it once, with no conflict', async () => {
  const {host, store, saveAsAgent} = createFollowedHost({
    id: OTHER_ID,
    text: FOLLOWED_TEXT,
    sandboxOrigin: SANDBOX_ORIGIN
  });
  await render(
    <>
      <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />
      <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />
    </>
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  for (const checked of state.checks) {
    checked.resolve(successfulCheck(checked.notebook));
  }
  const installed = await saveAsAgent(notebook => ({...notebook, title: 'Installed'}));
  await vi.waitFor(() => expect(state.checks).toHaveLength(4), {timeout: FOLLOW_QUIET_MS * 6});
  const save = vi.spyOn(store, 'save');

  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  for (const checked of state.checks.slice(2)) {
    checked.resolve({kind: 'checked', result: {...successfulResult(checked.notebook), lockUpdates: PINNED}});
  }

  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2), {timeout: SAVE_DELAY_MS * 4});
  const answers = await Promise.all(save.mock.results.map(result => result.value));
  expect(save.mock.calls.map(([, , over]) => over)).toEqual([installed, installed]);
  expect(answers).toEqual([answers[0], answers[0]]);
  expect(answers[0]).toMatchObject({kind: 'saved'});
  expect((await store.readSaved(OTHER_ID))?.savedText).toContain('numpy');
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);
  expect(save).toHaveBeenCalledTimes(2);
  expect(page.getByRole('button', {name: 'Keep mine'}).query()).toBeNull();
});

test('an install withdraws stale fixes until a fresh check offers a working fix', async () => {
  const {host, saveAsAgent} = createFollowedHost({
    id: OTHER_ID,
    text: FOLLOWED_TEXT,
    sandboxOrigin: SANDBOX_ORIGIN
  });
  await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const opened = state.checks[0]!;
  opened.resolve({
    kind: 'checked',
    result: {...successfulResult(opened.notebook), problems: [FIXABLE_PROBLEM]}
  });
  const fix = page.getByRole('button', {name: 'Import other', exact: true});
  await expect.element(fix).toBeVisible();
  const installed = 'export const other = 2;';

  await saveAsAgent(notebook => withCellSource(notebook, 'other', installed));
  await expect.poll(() => readEditorSource('other'), {timeout: FOLLOW_QUIET_MS * 6}).toBe(installed);
  await expect.element(fix).not.toBeInTheDocument();
  expect(readEditorSource('other')).toBe(installed);

  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  const rechecked = state.checks[1]!;
  expect(rechecked.notebook.cells.find(cell => cell.name === 'other')?.source).toBe(installed);
  const insert = '\nexport const fixed = true;';
  rechecked.resolve({
    kind: 'checked',
    result: {
      ...successfulResult(rechecked.notebook),
      problems: [
        {
          ...FIXABLE_PROBLEM,
          fixes: [
            {
              ...FIXABLE_PROBLEM.fixes[0],
              edits: [{from: installed.length, to: installed.length, insert}]
            }
          ]
        }
      ]
    }
  });
  await expect.element(fix).toBeVisible();
  await userEvent.click(fix);

  const view = EditorView.findFromDOM(await readEditor('other'))!;
  expect(view.state.doc.toString()).toBe(`${installed}${insert}`);
});

test('Retry replaces both the failed host and its iframe and forwards package URLs again', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const checked = state.checks[0]!;
  checked.resolve(successfulCheck(checked.notebook));
  const first = state.runtimes[0]!;
  await vi.waitFor(() => expect(first.host.run).toHaveBeenCalledTimes(1));
  first.report({
    channel: 'typerion-runtime',
    type: 'cell-failed',
    runId: 1,
    name: 'other',
    durationMs: 1,
    error: 'The package could not load.'
  });
  await userEvent.click(screen.getByRole('button', {name: 'Try again'}));
  await vi.waitFor(() => expect(state.runtimes).toHaveLength(2));
  const second = state.runtimes[1]!;
  expect(first.host.dispose).toHaveBeenCalledTimes(1);
  expect(first.frame.isConnected).toBe(false);
  expect(second.frame).not.toBe(first.frame);
  await vi.waitFor(() => expect(second.host.run).toHaveBeenCalledTimes(1));
  expect(vi.mocked(second.host.run).mock.calls[0]?.[1]).toEqual(
    new Map([['example', 'https://esm.sh/example@1.0.0']])
  );
});

test('row picks, clearing and select-all matches share one runtime revision counter', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  const table = {
    kind: 'table' as const,
    tableId: 1,
    columns: [{name: 'name', align: 'start' as const}],
    rows: [['a'], ['b']],
    rowCount: 2,
    selection: {mode: 'many' as const, key: 'name'},
    pageRowIds: ['a', 'b']
  };
  vi.mocked(runtime.host.queryTable).mockResolvedValue({
    tableId: 1,
    rows: table.rows,
    rowCount: 2,
    pageRowIds: ['a', 'b'],
    rowIds: ['a', 'b'],
    pagePicked: [true, true],
    pickedCount: {kept: 2, total: 2}
  });
  runtime.report({
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 1,
    name: 'other',
    durationMs: 1,
    exports: [],
    controls: [],
    display: table
  });
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select a'}), {force: true});
  expect(runtime.host.setTableSelection).toHaveBeenLastCalledWith('other', ['a'], 1);
  await userEvent.click(screen.getByRole('checkbox', {name: 'Deselect all rows'}), {force: true});
  expect(runtime.host.setTableSelection).toHaveBeenLastCalledWith('other', [], 2);
  await userEvent.click(screen.getByRole('checkbox', {name: 'Select all rows'}), {force: true});
  expect(runtime.host.setTableMatch).toHaveBeenLastCalledWith(
    'other',
    {search: '', filters: [], exceptRowIds: []},
    3
  );
  await vi.waitFor(() =>
    expect(runtime.host.queryTable).toHaveBeenCalledWith('other', expect.objectContaining({withPicks: true}))
  );
});

test('a new cell does not import values from a cell whose last run failed', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const checked = state.checks[0]!;
  checked.resolve(successfulCheck(checked.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  runtime.report({
    channel: 'typerion-runtime',
    type: 'cell-failed',
    runId: 1,
    name: 'other',
    durationMs: 1,
    error: 'This cell threw before producing its exports.'
  });
  await expect.element(screen.getByRole('button', {name: 'Try again'})).toBeVisible();
  await userEvent.click(screen.getByRole('button', {name: 'Add a TypeScript cell'}));
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  expect(state.checks[1]!.notebook.cells.at(-1)?.source).toBe('');
});

test('Python syntax errors wait on the typed line, not other lines or type errors', async () => {
  const source = 'value = )\nother = )';
  const screen = await render(
    <Page
      host={createMemoryHost({
        sandboxOrigin: SANDBOX_ORIGIN,
        notebooks: {typing: `---\ntyperion: 1\ntitle: Typing\n---\n\n\`\`\`py {#code}\n${source}\n\`\`\`\n`}
      })}
      queryClient={new QueryClient()}
      id="typing"
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const opening = state.checks[0]!;
  const result = successfulResult(opening.notebook);
  opening.resolve({
    kind: 'checked',
    result: {
      ...result,
      problems: [
        {
          kind: 'cell',
          cell: 'code',
          severity: 'error',
          code: 'ty-invalid-syntax',
          message: 'Unfinished first line',
          range: {line: 1, column: 9, endLine: 1, endColumn: 10}
        },
        {
          kind: 'cell',
          cell: 'code',
          severity: 'error',
          code: 'ty-invalid-assignment',
          message: 'Wrong type on first line',
          range: {line: 1, column: 1, endLine: 1, endColumn: 6}
        },
        {
          kind: 'cell',
          cell: 'code',
          severity: 'error',
          code: 'ty-invalid-syntax',
          message: 'Unfinished second line',
          range: {line: 2, column: 9, endLine: 2, endColumn: 10}
        }
      ]
    }
  });
  const editor = await readEditor('code');
  await expect.element(screen.getByText('Unfinished first line', {exact: true})).toBeVisible();
  await userEvent.click(editor);
  const view = EditorView.findFromDOM(editor)!;
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const typeSpace = () =>
    view.dispatch({
      changes: {from: view.state.doc.line(1).to, insert: ' '},
      selection: {anchor: view.state.doc.line(1).to + 1},
      userEvent: 'input.type'
    });
  typeSpace();
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(
    () => expect(screen.container.textContent).not.toContain('Unfinished first line'),
    RENDER_POLL
  );
  expect(screen.container.textContent).toContain('Wrong type on first line');
  expect(screen.container.textContent).toContain('Unfinished second line');
  expect(editor.querySelectorAll('.cm-lintRange-error')).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(249);
  typeSpace();
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(
    () => expect(screen.container.textContent).not.toContain('Unfinished first line'),
    RENDER_POLL
  );
  await vi.advanceTimersByTimeAsync(249);
  await vi.waitFor(
    () => expect(screen.container.textContent).toContain('Unfinished first line'),
    RENDER_POLL
  );
  expect(editor.querySelectorAll('.cm-lintRange-error')).toHaveLength(3);

  typeSpace();
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(
    () => expect(screen.container.textContent).not.toContain('Unfinished first line'),
    RENDER_POLL
  );
  view.dispatch({selection: {anchor: view.state.doc.line(2).from}});
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(
    () => expect(screen.container.textContent).toContain('Unfinished first line'),
    RENDER_POLL
  );
  expect(editor.querySelectorAll('.cm-lintRange-error')).toHaveLength(3);

  typeSpace();
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(
    () => expect(screen.container.textContent).not.toContain('Unfinished first line'),
    RENDER_POLL
  );
  editor.blur();
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(
    () => expect(screen.container.textContent).toContain('Unfinished first line'),
    RENDER_POLL
  );
});

test('a source edit during the load check waits for and runs the edited build once', async () => {
  await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  const opening = state.checks[0]!;
  const editor = await vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell other"]');
    expect(content).not.toBeNull();
    return content!;
  });
  const view = EditorView.findFromDOM(editor)!;
  view.dispatch({
    changes: {from: 0, to: view.state.doc.length, insert: 'export const other = 2;'},
    userEvent: 'input.paste'
  });
  await vi.waitFor(() => expect(state.checks).toHaveLength(2));
  const edited = state.checks[1]!;
  expect(edited.notebook.cells[0]?.source).toBe('export const other = 2;');
  opening.resolve(successfulCheck(opening.notebook));
  await Promise.resolve();
  expect(state.runtimes[0]!.host.run).not.toHaveBeenCalled();
  edited.resolve(successfulCheck(edited.notebook));
  await vi.waitFor(() => expect(state.runtimes[0]!.host.run).toHaveBeenCalledTimes(1));
  expect(vi.mocked(state.runtimes[0]!.host.run).mock.calls[0]?.[0]).toEqual([
    {name: 'other', javascript: 'export const other = 2;'}
  ]);
});

test.each(['rows', 'match'] as const)(
  'Retry restores current controls and %s picks before replacement evaluation, only once',
  async selection => {
    const screen = await render(
      <Page
        host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
        queryClient={new QueryClient()}
        id={SAMPLE_ID}
      />
    );
    await vi.waitFor(() => expect(state.checks).toHaveLength(1));
    const checked = state.checks[0]!;
    checked.resolve(successfulCheck(checked.notebook));
    const first = state.runtimes[0]!;
    await vi.waitFor(() => expect(first.host.run).toHaveBeenCalledTimes(1));
    const display = {
      kind: 'table' as const,
      tableId: 1,
      columns: [{name: 'name', align: 'start' as const}],
      rows: [['a'], ['b']],
      rowCount: 2,
      selection: {mode: 'many' as const, key: 'name'},
      pageRowIds: ['a', 'b']
    };
    const finished: RuntimeModule.RuntimeMessage = {
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 1,
      name: 'circle',
      durationMs: 1,
      exports: [],
      controls: [{kind: 'play', id: 0, label: 'Clock', isPlaying: false}],
      display,
      controlState: [
        {
          kind: 'play',
          id: 0,
          label: undefined,
          exportName: 'Clock',
          value: {isPlaying: false, seconds: 17}
        }
      ]
    };
    vi.mocked(first.host.queryTable).mockResolvedValue({
      tableId: 1,
      rows: display.rows,
      rowCount: 2,
      pageRowIds: ['a', 'b'],
      rowIds: ['a', 'b'],
      pagePicked: [true, true],
      pickedCount: {kept: 2, total: 2}
    });
    first.report(finished);
    await userEvent.click(screen.getByRole('button', {name: 'Play Clock'}));
    if (selection === 'rows') {
      await userEvent.click(screen.getByRole('button', {name: 'Pause Clock'}));
    }
    await userEvent.click(
      screen.getByRole('checkbox', {
        name: selection === 'rows' ? 'Select a' : 'Select all rows'
      }),
      {force: true}
    );
    // An older run arriving after the move cannot replace the reader's latest control value.
    first.report(finished);
    first.report({
      channel: 'typerion-runtime',
      type: 'cell-failed',
      runId: 1,
      name: 'area',
      durationMs: 1,
      error: 'A package in the other cell failed to load.'
    });
    await userEvent.click(screen.getByRole('button', {name: 'Try again'}));
    await vi.waitFor(() => expect(state.runtimes).toHaveLength(2));
    const second = state.runtimes[1]!;
    await vi.waitFor(() => expect(second.host.run).toHaveBeenCalledTimes(1));
    const restored = vi.mocked(second.host.run).mock.calls[0]?.[0];
    expect(restored?.find(cell => cell.name === 'circle')?.restoreControls).toEqual([
      {
        kind: 'play',
        id: 0,
        label: undefined,
        exportName: 'Clock',
        value: {isPlaying: selection === 'match', seconds: 17}
      }
    ]);
    const sendPicks = selection === 'rows' ? second.host.setTableSelection : second.host.setTableMatch;
    const expectedPicks = selection === 'rows' ? ['a'] : {search: '', filters: [], exceptRowIds: []};
    expect(sendPicks).toHaveBeenCalledWith('circle', expectedPicks, 1);
    expect(vi.mocked(sendPicks).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(second.host.run).mock.invocationCallOrder[0]!
    );
    expect(second.host.setControl).not.toHaveBeenCalled();
    await pressRunAll();
    await vi.waitFor(() => expect(second.host.run).toHaveBeenCalledTimes(2));
    expect(
      vi.mocked(second.host.run).mock.calls[1]?.[0].every(cell => cell.restoreControls === undefined)
    ).toBe(true);
  }
);

test.each(['cell', 'all', 'shortcut'] as const)(
  'an edit followed immediately by Run via %s marks retained output while its check is pending',
  async action => {
    const screen = await render(
      <Page
        host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
        queryClient={new QueryClient()}
        id={OTHER_ID}
      />
    );
    await vi.waitFor(() => expect(state.checks).toHaveLength(1));
    state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
    const runtime = state.runtimes[0]!;
    await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
    runtime.report({
      channel: 'typerion-runtime',
      type: 'cell-finished',
      runId: 1,
      name: 'other',
      durationMs: 7,
      exports: [{name: 'answer', preview: '81'}],
      controls: []
    });
    const output = screen.getByRole('region', {name: 'Output of cell other'});
    await expect.element(output).not.toHaveAccessibleDescription();
    const editor = await readEditor('other');
    const view = EditorView.findFromDOM(editor)!;
    view.dispatch({changes: {from: view.state.doc.length, insert: '\nconsole.log(82);'}});
    expect(output.element()).not.toHaveAccessibleDescription();
    if (action === 'all') {
      await pressRunAll();
    } else if (action === 'cell') {
      await userEvent.click(screen.getByRole('button', {name: 'Run cell other', exact: true}));
    } else {
      editor.focus();
      const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Meta' : 'Control';
      await userEvent.keyboard(`{${modifier}>}{Enter}{/${modifier}}`);
    }
    await expect
      .element(output)
      .toHaveAccessibleDescription('The previous output stays visible while this cell runs.');
    const header = screen.getByRole('article', {name: 'Cell other'}).element().querySelector('header')!;
    expect(header.querySelector('[role="status"]')?.getAttribute('title')).toBe('Running…');
    expect(output.element().textContent).toContain('81');
    expect(getComputedStyle(output.element()).outlineStyle).toBe('none');
    await vi.waitFor(() => expect(state.checks.length).toBeGreaterThan(1));
    const latest = state.checks.at(-1)!;
    latest.resolve(successfulCheck(latest.notebook));
  }
);

test('retained results become edited only after the check debounce and stay edited through rechecking', async () => {
  const screen = await render(
    <Page
      host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
      queryClient={new QueryClient()}
      id={OTHER_ID}
    />
  );
  await vi.waitFor(() => expect(state.checks).toHaveLength(1));
  state.checks[0]!.resolve(successfulCheck(state.checks[0]!.notebook));
  const runtime = state.runtimes[0]!;
  await vi.waitFor(() => expect(runtime.host.run).toHaveBeenCalledTimes(1));
  runtime.report({
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 1,
    name: 'other',
    durationMs: 7,
    exports: [{name: 'answer', preview: '81'}],
    controls: []
  });
  const output = screen.getByRole('region', {name: 'Output of cell other'});
  await expect.element(output).not.toHaveAccessibleDescription();
  const view = EditorView.findFromDOM(await readEditor('other'))!;
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  view.dispatch({changes: {from: view.state.doc.length, insert: '\nconsole.log(82);'}});
  await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS - 1);
  expect(output.element()).not.toHaveAccessibleDescription();
  view.dispatch({changes: {from: view.state.doc.length, insert: '\nconsole.log(83);'}});
  await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS - 1);
  expect(output.element()).not.toHaveAccessibleDescription();
  await vi.advanceTimersByTimeAsync(1);
  await expect
    .element(output)
    .toHaveAccessibleDescription('This cell’s code changed since this output was made.');
  const latest = state.checks.at(-1)!;
  latest.resolve(successfulCheck(latest.notebook));
  await vi.advanceTimersByTimeAsync(CHECK_DELAY_MS);
  expect(output.element()).toHaveAccessibleDescription(
    'This cell’s code changed since this output was made.'
  );
});

function assertCheckRowEdge(status: HTMLElement, title: Element, cell: HTMLElement): void {
  const text = status.lastElementChild!.getBoundingClientRect();
  const titleStyle = getComputedStyle(title);
  const titleLeft =
    title.getBoundingClientRect().left +
    Number.parseFloat(titleStyle.paddingLeft) +
    Number.parseFloat(titleStyle.borderLeftWidth);
  expect(text.left).toBe(cell.getBoundingClientRect().left);
  expect(Math.abs(text.left - titleLeft)).toBeLessThanOrEqual(1);
}

/** The query's run, which found `columns`. */
function finishedQuery(
  columns: typeof LAUNCH_COLUMNS | typeof WIDENED_LAUNCH_COLUMNS
): RuntimeModule.RuntimeMessage {
  return {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 1,
    name: 'launches',
    durationMs: 1,
    exports: [],
    controls: [],
    columns
  };
}

/** @sideEffect Changes the notebook's mode. */
async function changeNotebookMode(mode: 'Edit' | 'Preview'): Promise<void> {
  const direct = page.getByRole('radio', {name: mode, exact: true});
  if (direct.query() !== null) {
    await direct.click();
    return;
  }
  await page.getByRole('button', {name: 'More actions', exact: true}).click();
  await page.getByRole('menuitemradio', {name: mode, exact: true}).click();
}

async function readEditor(cellName: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>(
      `.cm-content[aria-label="Source of cell ${cellName}"]`
    );
    expect(content).not.toBeNull();
    return content!;
  });
}

function readEditorSource(cellName: string): string | undefined {
  return (
    document.querySelector(`.cm-content[aria-label="Source of cell ${cellName}"]`)?.textContent ?? undefined
  );
}

function successfulCheck(notebook: Notebook): CheckOutcome {
  return {kind: 'checked', result: successfulResult(notebook)};
}

function successfulResult(notebook: Notebook): Extract<CheckOutcome, {kind: 'checked'}>['result'] {
  return {
    problems: [],
    lockAdditions: {},
    packageFailures: [],
    built: {
      javascriptByCell: new Map(notebook.cells.map(cell => [cell.name, cell.source])),
      moduleUrlByPackage: new Map([['example', 'https://esm.sh/example@1.0.0']]),
      definitionPositionsByCell: new Map(),
      valueExportsByCell: new Map()
    }
  };
}

/*
 * Components.
 */

function Page({host, queryClient, id}: {host: EditorHost; queryClient: QueryClient; id: string}) {
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <DraftPage id={id} />
    </AppProvider>
  );
}
