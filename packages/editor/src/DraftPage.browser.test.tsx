import '#/index.css';
import type {TransactionSpec} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile, writeNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {Button, Sheet, SidePanel} from '@typerionlabs/ui';
import {act, StrictMode, useEffect, useEffectEvent, useState} from 'react';
import {hydrateRoot} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import type {RenderResult} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createClosedPageStore, readVersionValue} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {FOLLOW_QUIET_MS} from '#/draftFollow.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {DraftPending} from '#/DraftPending.tsx';
import {SAVE_DELAY_MS} from '#/draftSaver.ts';
import {createHistoryDraft} from '#/history.fixture.ts';
import {createMemoryHost, OTHER_ID, SAMPLE_ID, SAMPLE_OPENING} from '#/host.fixture.ts';
import {computeDraftHeadingKey} from '#/lib/draftHeading.ts';
import {NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
import {expectViewFrameText} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import {createFollowedHost, withCellSource} from '#/savedInstall.fixture.ts';
import {SOURCE_INSTALL_USER_EVENT} from '#/signatureHelp.ts';
import {useEditorSelector} from '#/state/store.ts';
import {StoreRefusal} from '#/storeRefusal.ts';
import type {DraftActionApi, DraftPanelProps, DraftSavedSnapshot} from '#/types/draftActions.ts';
import type {DraftIdentity, EditorHost, NotebookChange, NotebookStore} from '#/types/host.ts';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

/** An unreachable cross-site sandbox keeps storage scenarios independent of runtime execution. */
const SANDBOX_ORIGIN = 'http://sandbox.localhost:1';

/** Longer than TanStack Query's first retry delay, a second. */
const RETRY_WAIT_MS = 3000;
const REPLACEMENT_TITLE = 'Replaced notebook';

/** The cell an agent adds to a followed notebook. */
const AGENT_CELL = {
  name: 'added',
  source: 'export const added = 1;',
  language: 'ts',
  read: undefined,
  classes: [],
  attributes: [],
  shell: undefined
} as const satisfies Cell;
const PHONE_WIDTH = 420;
/** The narrowest phone the bar is laid out for. */
const SMALLEST_WIDTH = 320;
const SAVE_REFUSAL = 'Storage is full.';

const LONG_TITLE_ID = 'longtitle';

/** A title far longer than the bar has room for, so it gives way to the failure. */
const LONG_TITLE_TEXT = `---
typerion: 1
title: 'The outer moons of Jupiter and Saturn, measured and compared by size'
summary: ''
---

\`\`\`ts {#other}
export const other = 1;
\`\`\`
`;

/** A bar whose content box is 36 rem: wide enough for its whole end, until a save fails. */
const FAILURE_FOLDS_END_WIDTH = 608;
const VIEWPORT_HEIGHT = 900;
const EDGE_TOLERANCE_PX = 1;

/** Wide enough for split cells, a pushing panel and the docked sidebar. */
const BESIDE_SIDEBAR_VIEWPORT = {width: 1660, height: 800};

/** The page's gap between blocks, `page.gap`. */
const PAGE_GAP_PX = 24;

/** Half a pixel, the most a box's edge rounds by. */
const EDGE_SLOP_PX = 0.5;

/** A wide window, where the bar's controls spread furthest apart. */
const WIDE_VIEWPORT = {width: 1440, height: 800};
const PANEL_BAR_VIEWPORT = {width: 1700, height: 900};

/** The PoC's readable column left visible beside a covering panel. */
const PAGE_BESIDE_PANEL_MIN_PX = 256;

/** How far under the breakpoint the panel must already be a sheet. */
const SHEET_STEP_PX = 2;

const JUST_COVERING = [
  {name: 'alone', sidebar: 'closed', width: 641},
  {name: 'with the sidebar open', sidebar: 'open', width: 641}
] as const;

/** The widths a narrowing window passes through, from a wide desktop to the narrowest phone. */
const NARROWING_WIDEST_PX = 1400;
const NARROWING_NARROWEST_PX = 320;
const NARROWING_STEP_PX = 20;

/** A frame's width and its document's can differ by a rounded pixel. */
const FRAME_WIDTH_SLOP_PX = 1;

/** A view cell's first run loads the runtime in its sandbox, which takes far longer than a render. */
const RUN_TEST_TIMEOUT_MS = 60_000;

const BESIDE_ID = 'beside';
const TOOLS_LABEL = 'Tools';
const TOOLS_TITLE = 'Notebook tools';
const CLOSE_PANEL_LABEL = 'Close panel';

/** Enough cells that the page scrolls, so a cell can sit at the window's top. */
const STEP_NAMES = ['step-1', 'step-2', 'step-3', 'step-4', 'step-5', 'step-6'] as const;

const TOP_STEP = 'step-4';

const PROSE_OPENING = 'A notebook reads as an article';

/** Long enough to wrap over several lines at the reading measure. */
const PROSE = `${PROSE_OPENING} and runs as a program, so its prose has to stay readable while a panel sits beside it. Each line of this paragraph is measured against the panel's edge, and none of it may run under the panel, whichever mode the page is in and however much room the sidebar takes from it.`;

const READING_TEXT = `---
typerion: 1
title: 'Beside the panel'
summary: ''
---

<!-- cell opening -->

${PROSE}

${STEP_NAMES.map((name, index) => `\`\`\`ts {#${name}}\nexport const step${index} = ${index};\n\`\`\``).join('\n\n')}
`;

const VIEW_TEXT = 'Drawn beside the panel';

/** What the view cell posts to the page each time it runs. */
const VIEW_RAN = 'beside-view-ran';

/** Before the width the view cell posts each time its document resizes. */
const VIEW_WIDTH_PREFIX = 'beside-view-width:';

const DRAWING_TEXT = `---
typerion: 1
title: 'A view beside the panel'
summary: ''
---

\`\`\`ts {#drawing}
import {view} from 'typerion:view';
const page = ${JSON.stringify(window.location.origin)};
const root = view.ownerDocument.documentElement;
view.textContent = '${VIEW_TEXT}';
window.parent.postMessage('${VIEW_RAN}', page);
new ResizeObserver(() => window.parent.postMessage('${VIEW_WIDTH_PREFIX}' + root.clientWidth, page)).observe(root);
export const drawn = 1;
\`\`\`

\`\`\`html {for=drawing}
<div data-view style="min-height: 80px"></div>
\`\`\`
`;

const HALF_ID = 'half';

/** Two cells a newer version changes, so an install can stop between them. */
const HALF_A = {first: 'export const first = 1;', second: 'export const second = 1;'} as const;
const HALF_B = {first: 'export const first = 2;', second: 'export const second = 2;'} as const;

const HALF_TEXT = `---
typerion: 1
title: 'Half'
summary: ''
---

\`\`\`ts {#first}
${HALF_A.first}
\`\`\`

\`\`\`ts {#second}
${HALF_A.second}
\`\`\`

\`\`\`ts {#third}
export const third = 1;
\`\`\`
`;

const HALF_LETTERS = 'typed';

const UNDER_ID = 'under';

/** Each cell's source as version A has it, and the title version B saves with any change of its own. */
const UNDER_A = {
  observations: 'name,count\nmilo,1\nVega,2',
  named: 'export const named = 1;',
  other: 'export const other = 1;'
} as const;
const UNDER_A_TITLE = 'Under an install';
const UNDER_B_TITLE = 'Saved by the agent';

const UNDER_TEXT = `---
typerion: 1
title: '${UNDER_A_TITLE}'
summary: ''
---

\`\`\`csv {#observations}
${UNDER_A.observations}
\`\`\`

\`\`\`ts {#named}
${UNDER_A.named}
\`\`\`

\`\`\`ts {#other}
${UNDER_A.other}
\`\`\`
`;

/** Milo's count, typed into the grid over version A's `1`. */
const GRID_DRAFT = '5';
const DRAFT_NAME = 'mine';

/*
 * Tests.
 */

test('a slow opening keeps its cached title fixed while unknown cells wait', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const opened = createDeferred<typeof SAMPLE_OPENING>();
  const host = {
    ...base,
    store: {
      ...base.store,
      open: () => opened.promise,
      readKeptList: () => [{id: SAMPLE_ID, title: 'Circle', editedAt: 1}]
    }
  };
  const query = new QueryClient();
  onTestFinished(() => query.clear());
  const screen = await render(<Page host={host} queryClient={query} id={SAMPLE_ID} />);
  const pendingTitle = screen.getByRole('heading', {name: 'Circle', exact: true});
  await expect.element(pendingTitle).toBeVisible();
  const titleMenu = screen.getByRole('button', {name: 'Circle', exact: true});
  await expect.element(titleMenu).toBeDisabled();
  expect(getComputedStyle(titleMenu.element()).opacity).toBe('1');
  const box = pendingTitle.element().getBoundingClientRect();
  await expect
    .element(screen.getByRole('region', {name: 'Notebook cells'}))
    .toHaveAttribute('aria-busy', 'true');
  opened.resolve(SAMPLE_OPENING);
  await expect.element(screen.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue('Circle');
  await expect.element(screen.getByRole('region', {name: 'Notebook cells'})).not.toBeInTheDocument();
  const loadedBox = screen
    .getByRole('textbox', {name: 'Title', exact: true})
    .element()
    .closest('h1')!
    .getBoundingClientRect();
  for (const axis of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(box[axis] - loadedBox[axis]), axis).toBeLessThanOrEqual(1);
  }
});

test('a browser-cached title hydrates without replacing the server tree or moving its reserved heading', async () => {
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const opened = createDeferred<typeof SAMPLE_OPENING>();
  const host = {
    ...base,
    store: {
      ...base.store,
      open: () => opened.promise,
      readKeptList: () => [{id: SAMPLE_ID, title: 'Circle', editedAt: 1}]
    }
  };
  const serverQuery = new QueryClient();
  const clientQuery = new QueryClient();
  const tree = (queryClient: QueryClient) => <Page host={host} queryClient={queryClient} id={SAMPLE_ID} />;
  const container = document.createElement('div');
  container.innerHTML = renderToString(tree(serverQuery));
  document.body.append(container);
  const pendingMenu = container.querySelector('[data-pending-title-menu]')!;
  expect(getComputedStyle(pendingMenu).visibility).toBe('hidden');
  const before = container.querySelector('h1')!.getBoundingClientRect();
  const recovered = {error: undefined as unknown};
  const previousAct: unknown = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  const root = await act(async () =>
    hydrateRoot(container, tree(clientQuery), {
      onRecoverableError: error => {
        recovered.error = error;
      }
    })
  );
  onTestFinished(async () => {
    await act(async () => root.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    container.remove();
    serverQuery.clear();
    clientQuery.clear();
  });
  const title = page.getByRole('heading', {name: 'Circle', exact: true});
  await expect.element(title).toBeVisible();
  const after = title.element().getBoundingClientRect();
  expect(recovered.error).toBeUndefined();
  for (const axis of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(before[axis] - after[axis]), axis).toBeLessThanOrEqual(1);
  }
});

test('a draft first paints text as prose rather than a differently sized Markdown source', async () => {
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {prose: '---\ntyperion: 1\ntitle: Prose\nsummary: ""\n---\n\n## First heading\n\nA paragraph.'}
  });
  const painted = createDeferred<string | undefined>();
  const pending = {frame: 0};
  const sample = (): void => {
    const prose = document.querySelector('[data-text-prose]');
    if (prose !== null) {
      painted.resolve(prose.firstElementChild?.tagName);
      return;
    }
    pending.frame = requestAnimationFrame(sample);
  };
  pending.frame = requestAnimationFrame(sample);
  onTestFinished(() => cancelAnimationFrame(pending.frame));
  await render(<Page host={host} queryClient={new QueryClient()} id="prose" />);
  expect(await painted.promise).toBe('H2');
});

test('creation confirmation updates the mounted draft state through its store subscription', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  let isPending = true;
  const listeners = new Set<() => void>();
  const observed = vi.fn();
  const selected: NotebookStore = {
    ...host.store,
    readIsCreationPending: id => id === OTHER_ID && isPending,
    subscribe: listener => {
      listeners.add(listener);
      const unsubscribe = host.store.subscribe(listener);
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    }
  };
  function StateObserver() {
    const kind = useEditorSelector(state => Object.values(state.draft.saveStates).at(0)?.kind);
    useEffect(() => {
      observed(kind);
    }, [kind]);
    return undefined;
  }
  const withObserver: EditorHost = {...host, slots: {draftNotice: StateObserver}};
  await render(<Page host={withObserver} store={selected} queryClient={new QueryClient()} id={OTHER_ID} />);
  await expect.poll(() => observed.mock.lastCall?.[0]).toBe('saving');
  isPending = false;
  for (const listener of listeners) {
    listener();
  }
  await expect.poll(() => observed.mock.lastCall?.[0]).toBe('saved');
});

test('a host-owned opening note stays dismissed through edits, saving and presentation changes', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  function OpeningNotice() {
    const [isDismissed, setIsDismissed] = useState(false);
    if (isDismissed) {
      return undefined;
    }
    return (
      <aside aria-label="Opening note">
        <p>Review the notebook before running it.</p>
        <Button onPress={() => setIsDismissed(true)}>Dismiss opening note</Button>
      </aside>
    );
  }
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
    slots: {draftNotice: OpeningNotice}
  };
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await expect.element(screen.getByRole('complementary', {name: 'Opening note'})).toBeVisible();
  await screen.getByRole('button', {name: 'Dismiss opening note'}).click();
  await userEvent.fill(screen.getByRole('textbox', {name: 'Title'}), 'After the opening note');
  await expect
    .poll(async () => (await host.store.readSaved(OTHER_ID))?.savedText)
    .toContain('After the opening note');
  await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}).element());
  await expect.element(screen.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  await userEvent.click(screen.getByRole('radio', {name: 'Edit', exact: true}).element());
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('After the opening note');
  await expect.element(screen.getByRole('complementary', {name: 'Opening note'})).not.toBeInTheDocument();
});

test('a notebook left in Preview reopens through the editor it opens in, with Edit chosen and its cells still', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const store = {...base.store, draftSnapshotKey: 'preview-departure'};
  const host: EditorHost = {...base, store};
  const key = computeDraftHeadingKey(store, SAMPLE_ID)!;
  onTestFinished(() => {
    sessionStorage.removeItem(key);
    sessionStorage.removeItem(`${key}:cells`);
  });
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={SAMPLE_ID} />);
  await expect.element(screen.getByRole('textbox', {name: 'Source of cell area', exact: true})).toBeVisible();
  await expect.element(screen.getByText('No type errors', {exact: true})).toBeVisible();
  const editBoxes = readCellBoxes(document.querySelector('[data-draft-cells]')!);
  await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}).element());
  await expect.element(screen.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  await screen.unmount();

  const pending = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftPending notebookId={SAMPLE_ID} store={store} />
    </AppProvider>
  );
  await expect.element(pending.getByRole('radio', {name: 'Edit', exact: true})).toBeChecked();
  const cells = document.querySelector('[data-pending-cells]')!;
  expect(cells.querySelector('[data-check-status-row]')).not.toBeNull();
  expect(cells.querySelector('[data-reader-id], [data-reader-section]')).toBeNull();
  expect(readCellBoxes(cells)).toEqual(editBoxes);
});

test('edit-only controls precede the mode switch and leave the remaining controls fixed in Preview', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const fixture = await createHistoryDraft(0);
  onTestFinished(async () => {
    await fixture.store.remove(fixture.id);
  });
  const host: EditorHost = {
    ...fixture.host,
    slots: {draftAction: () => ({id: 'publish', label: 'Publish', onAction: () => undefined})}
  };
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={fixture.id} />);
  const run = screen.getByRole('button', {name: /^Run all/});
  const dependencies = screen.getByRole('button', {name: 'Dependencies', exact: true});
  const history = screen.getByRole('button', {name: 'History', exact: true});
  const mode = screen.getByRole('radiogroup', {name: 'Mode'});
  const publish = screen.getByRole('button', {name: 'Publish', exact: true});
  const theme = screen.getByRole('button', {name: /mode$/});
  await expect.element(publish).toBeVisible();
  await expect.element(dependencies).toBeVisible();
  await expect.element(history).toBeEnabled();
  expect(dependencies.element().getBoundingClientRect().right).toBeLessThan(
    history.element().getBoundingClientRect().left
  );
  expect(dependencies.element().textContent).toBe('');
  expect(dependencies.element().getBoundingClientRect().right).toBeLessThan(
    mode.element().getBoundingClientRect().left
  );
  expect(dependencies.element().getBoundingClientRect().left).toBeGreaterThan(
    run.element().getBoundingClientRect().right
  );
  expect(mode.element().getBoundingClientRect().right).toBeLessThan(
    publish.element().getBoundingClientRect().left
  );
  expect(publish.element().getBoundingClientRect().right).toBeLessThan(
    theme.element().getBoundingClientRect().left
  );
  const stable = [history, mode, publish, theme];
  const fixed = stable.map(control => control.element().getBoundingClientRect().toJSON());
  await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}).element());
  await expect.element(screen.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  await expect.element(run).not.toBeInTheDocument();
  await expect.element(dependencies).not.toBeInTheDocument();
  expect(stable.map(control => control.element().getBoundingClientRect().toJSON())).toEqual(fixed);

  await page.viewport(SMALLEST_WIDTH, VIEWPORT_HEIGHT);
  const overflow = screen.getByRole('button', {name: 'More actions'});
  const phoneBox = overflow.element().getBoundingClientRect().toJSON();
  await screen.getByRole('button', {name: 'More actions'}).click();
  await expect.element(screen.getByRole('menuitem', {name: /^Run all/})).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole('menuitem', {name: 'Dependencies', exact: true}))
    .not.toBeInTheDocument();
  await screen.getByRole('menuitemradio', {name: 'Edit', exact: true}).click();
  await expect.element(overflow).toBeVisible();
  expect(overflow.element().getBoundingClientRect().toJSON()).toEqual(phoneBox);
  await screen.getByRole('button', {name: 'More actions'}).click();
  await expect.element(screen.getByRole('menuitem', {name: /^Run all/})).toBeVisible();
  await expect.element(screen.getByRole('menuitem', {name: 'Dependencies', exact: true})).toBeVisible();
});

test('the standalone title menu follows edits and deletes only the selected store notebook', async () => {
  const selected = createClosedPageStore();
  const {id: notebookId} = await selected.create();
  onTestFinished(async () => {
    await selected.remove(notebookId);
  });
  const opening = await openRequiredNotebook(selected, notebookId);
  const base = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {[notebookId]: opening.text}
  });
  const related = createDeferred<{id: string}>();
  const host: EditorHost = {
    ...base,
    slots: {
      notebookMenuActions: (notebook, store) => [
        {
          id: 'new-related',
          label: `New after ${notebook.title}`,
          onAction: () => void store.create().then(related.resolve)
        }
      ]
    }
  };
  host.navigate(host.paths.edit(notebookId));
  const screen = await render(
    <Page host={host} store={selected} queryClient={new QueryClient()} id={notebookId} />
  );
  const title = screen.getByRole('textbox', {name: 'Title'});
  await expect.element(title).toBeVisible();
  await userEvent.fill(title, 'New title');
  const trigger = screen.getByRole('button', {name: 'New title', exact: true});
  await userEvent.click(trigger);
  await screen.getByRole('menuitem', {name: 'New after New title'}).click();
  const created = await related.promise;
  onTestFinished(async () => {
    await selected.remove(created.id);
  });
  expect(await selected.readSaved(created.id)).toBeDefined();
  expect(await base.store.readSaved(created.id)).toBeUndefined();
  await userEvent.click(trigger);
  await expect.element(screen.getByRole('menuitem', {name: 'Download .typerion.md'})).toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Download', exact: true})).not.toBeInTheDocument();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.poll(() => selected.readSaved(notebookId)).toBeUndefined();
  expect(await base.store.readSaved(notebookId)).toBeDefined();
});

test('a notebook menu replaces through its same-store editor without a conflict or stale recovery journal', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const notebook = readNotebookFile(`---
typerion: 1
title: Menu source
summary: ''
---

\`\`\`ts {#menu}
export const value = 1;
\`\`\`
`).notebook!;
  const selected = createClosedPageStore();
  const {id} = await selected.create(notebook);
  const {id: otherId} = await selected.create({...notebook, title: 'Closed notebook'});
  const base = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {[id]: writeNotebookFile({...notebook, title: 'Another store'})}
  });
  const replacement = writeNotebookFile({...notebook, title: REPLACEMENT_TITLE});
  const replaced = createDeferred<void>();
  const observed =
    vi.fn<(notebookId: string, store: NotebookStore, api: DraftActionApi | undefined) => void>();
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {
        key: 'default',
        label: 'Default',
        store: base.store,
        edit: key => `/default/${key}`,
        ownerKey: undefined
      },
      {
        key: 'selected',
        label: 'Selected',
        store: selected,
        edit: key => `/selected/${key}`,
        ownerKey: undefined
      }
    ],
    slots: {
      notebookMenuActions: (summary, store, api) => {
        observed(summary.id, store, api);
        return [
          {
            id: 'replace-from-menu',
            label: 'Apply menu replacement',
            isDisabled: api === undefined,
            onAction: () => {
              if (api === undefined) {
                throw new Error('This notebook has no mounted editor.');
              }
              void api
                .replaceSaved(async saved => {
                  const answer = await store.save(summary.id, replacement, saved.version);
                  if (answer.kind !== 'saved') {
                    throw new Error('The menu replacement could not be saved.');
                  }
                  return {version: answer.version};
                })
                .then(() => replaced.resolve(), replaced.reject);
            }
          }
        ];
      }
    }
  };
  host.navigate(`/selected/${id}`);
  const queryClient = new QueryClient();
  const screen = await render(
    <StrictMode>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={id}>
          <DraftPage id={id} store={selected} />
        </AppShell>
      </AppProvider>
    </StrictMode>
  );
  onTestFinished(async () => {
    await screen.unmount();
    await selected.remove(id);
    await selected.remove(otherId);
    queryClient.clear();
  });
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Menu source');
  await typeAtEnd('Source of cell menu', ' // stale editor text');
  await screen.getByRole('button', {name: 'Menu source', exact: true}).click();
  await expect
    .element(screen.getByRole('menuitem', {name: 'Apply menu replacement'}))
    .not.toHaveAttribute('aria-disabled', 'true');
  await userEvent.keyboard('{Escape}');
  const closedToggle = screen.container.querySelector<HTMLButtonElement>(
    '[data-page-bar] [data-sidebar-toggle][aria-expanded="false"]'
  );
  if (closedToggle !== null) {
    await screen.getByRole('button', {name: 'Show sidebar', exact: true}).click();
  }
  const group = screen.getByRole('region', {name: 'Selected', exact: true});
  await userEvent.hover(group.getByRole('link', {name: 'Menu source', exact: true}));
  await group.getByRole('button', {name: 'More for Menu source', exact: true}).click();
  await expect
    .element(screen.getByRole('menuitem', {name: 'Apply menu replacement'}))
    .not.toHaveAttribute('aria-disabled', 'true');
  await screen.getByRole('menuitem', {name: 'Apply menu replacement'}).click();
  await replaced.promise;
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(REPLACEMENT_TITLE);
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
  expect(observed).toHaveBeenCalledWith(otherId, selected, undefined);
  expect(observed).toHaveBeenCalledWith(id, base.store, undefined);
  window.dispatchEvent(new Event('pagehide'));
  const reopened = await openRequiredNotebook(createClosedPageStore(), id);
  expect(reopened.text).toBe(replacement);
  expect(reopened.savedText).toBe(replacement);
  expect(reopened.conflict).toBeUndefined();
  expect(reopened.journals).toEqual([]);
  expect((await base.store.readSaved(id))?.text).toContain('Another store');
});

test('a pending title deletion cannot navigate a later route', async () => {
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const started = createDeferred<void>();
  const release = createDeferred<void>();
  const store: NotebookStore = {
    ...base.store,
    remove: async id => {
      started.resolve();
      await release.promise;
      return base.store.remove(id);
    }
  };
  const navigate = vi.fn(base.navigate);
  const host: EditorHost = {...base, store, navigate};
  base.navigate(host.paths.edit(SAMPLE_ID));
  const queryClient = new QueryClient();
  const screen = await render(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  onTestFinished(() => release.resolve());
  await screen.getByRole('button', {name: 'Circle', exact: true}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await started.promise;
  base.navigate('/another-page');
  await screen.rerender(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  release.resolve();
  await expect.poll(() => base.store.readSaved(SAMPLE_ID)).toBeUndefined();
  expect(navigate).not.toHaveBeenCalled();
});

test('moving between notebooks and back saves each edit to its own notebook, with no false conflict', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const queryClient = new QueryClient();
  const screen = await render(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await typeAtEnd('Source of cell area', ' // sample edit');
  await vi.waitFor(async () => expect((await host.store.open(SAMPLE_ID))?.text).toContain('sample edit'), {
    timeout: SAVE_DELAY_MS * 4
  });

  await screen.rerender(<Page host={host} queryClient={queryClient} id={OTHER_ID} />);
  await typeAtEnd('Source of cell other', ' // other edit');
  await vi.waitFor(async () => expect((await host.store.open(OTHER_ID))?.text).toContain('other edit'), {
    timeout: SAVE_DELAY_MS * 4
  });
  expect((await host.store.open(SAMPLE_ID))?.text).not.toContain('other');

  await screen.rerender(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await vi.waitFor(() =>
    expect(document.querySelector('.cm-content[aria-label="Source of cell area"]')?.textContent).toContain(
      'sample edit'
    )
  );
  expect(screen.container.querySelector('[role="alert"]')).toBeNull();
});

test.each(['host', 'store'] as const)(
  'switching the %s with the same notebook id keeps drafts and in-flight saves in their own stores',
  async boundary => {
    const notebookA = readNotebookFile(`---
typerion: 1
title: Host A
summary: ''
---

\`\`\`ts {#shared}
export const owner = 'A';
\`\`\`
`).notebook!;
    const notebookB = readNotebookFile(`---
typerion: 1
title: Host B
summary: ''
---

\`\`\`ts {#shared}
export const owner = 'B';
\`\`\`
`).notebook!;
    const textA = writeNotebookFile(notebookA);
    const textB = writeNotebookFile(notebookB);
    const baseA = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {[SAMPLE_ID]: textA}});
    const hostB = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {[SAMPLE_ID]: textB}});
    const saveStarted = createDeferred<void>();
    const releaseSave = createDeferred<void>();
    const hostA: EditorHost = {
      ...baseA,
      store: {
        ...baseA.store,
        save: async (id, text, version) => {
          saveStarted.resolve();
          await releaseSave.promise;
          return baseA.store.save(id, text, version);
        }
      }
    };
    const queryClient = new QueryClient();
    const renderPage = (current: EditorHost) => {
      if (boundary === 'host') {
        return <Page host={current} queryClient={queryClient} id={SAMPLE_ID} />;
      }
      return <Page host={hostA} store={current.store} queryClient={queryClient} id={SAMPLE_ID} />;
    };
    const screen = await render(renderPage(hostA));
    onTestFinished(async () => {
      releaseSave.resolve();
      await screen.unmount();
      queryClient.clear();
    });
    const source = screen.getByRole('textbox', {name: 'Source of cell shared'});
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Host A');
    await expectSourceContaining(source, "export const owner = 'A';");
    await typeAtEnd('Source of cell shared', ' // A edit');
    await saveStarted.promise;

    await screen.rerender(renderPage(hostB));
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Host B');
    await expect.poll(() => source.element().textContent).toBe(notebookB.cells[0]!.source);
    await typeAtEnd('Source of cell shared', ' // B edit');
    await vi.waitFor(
      async () => {
        const saved = readNotebookFile((await hostB.store.readSaved(SAMPLE_ID))!.text).notebook!;
        expect(saved.title).toBe('Host B');
        expect(saved.cells[0]!.source).toBe(`${notebookB.cells[0]!.source} // B edit`);
      },
      {timeout: SAVE_DELAY_MS * 4}
    );
    expect((await baseA.store.readSaved(SAMPLE_ID))?.text).toBe(textA);
    const savedB = (await hostB.store.readSaved(SAMPLE_ID))!.text;

    releaseSave.resolve();
    await vi.waitFor(async () => {
      const saved = readNotebookFile((await baseA.store.readSaved(SAMPLE_ID))!.text).notebook!;
      expect(saved.title).toBe('Host A');
      expect(saved.cells[0]!.source).toBe(`${notebookA.cells[0]!.source} // A edit`);
    });
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Host B');
    await expect.poll(() => source.element().textContent).toBe(`${notebookB.cells[0]!.source} // B edit`);
    expect((await hostB.store.readSaved(SAMPLE_ID))?.text).toBe(savedB);

    await screen.rerender(renderPage(hostA));
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Host A');
    await expect.poll(() => source.element().textContent).toBe(`${notebookA.cells[0]!.source} // A edit`);
    expect((await hostB.store.readSaved(SAMPLE_ID))?.text).toBe(savedB);
  }
);

test('removing the default store notebook preserves the selected store editor and its recovery journal', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const notebook = readNotebookFile(`---
typerion: 1
title: Selected journal
summary: ''
---

\`\`\`ts {#shared}
export const owner = 'selected';
\`\`\`
`).notebook!;
  const kept = createClosedPageStore();
  const {id} = await kept.create(notebook);
  const defaultText = writeNotebookFile({...notebook, title: 'Default journal'});
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN, notebooks: {[id]: defaultText}});
  const saveStarted = createDeferred<void>();
  const releaseSave = createDeferred<void>();
  const saveFinished = createDeferred<void>();
  const saving = {hasStarted: false};
  const selected: NotebookStore = {
    ...kept,
    save: async (notebookId, text, over) => {
      saving.hasStarted = true;
      saveStarted.resolve();
      await releaseSave.promise;
      const answer = await kept.save(notebookId, text, over);
      saveFinished.resolve();
      return answer;
    }
  };
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {
        key: 'default',
        label: 'Default',
        store: base.store,
        edit: key => `/default/${key}`,
        ownerKey: undefined
      },
      {
        key: 'selected',
        label: 'Selected',
        store: selected,
        edit: key => `/selected/${key}`,
        ownerKey: undefined
      }
    ]
  };
  host.navigate(`/selected/${id}`);
  const queryClient = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={id}>
        <DraftPage id={id} store={selected} />
      </AppShell>
    </AppProvider>
  );
  onTestFinished(async () => {
    releaseSave.resolve();
    await screen.unmount();
    if (saving.hasStarted) {
      await saveFinished.promise;
    }
    await kept.remove(id);
    queryClient.clear();
  });
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Selected journal');
  await typeAtEnd('Source of cell shared', ' // selected recovery');
  await saveStarted.promise;
  expect((await base.store.readSaved(id))?.text).toBe(defaultText);
  const closedToggle = screen.container.querySelector<HTMLButtonElement>(
    '[data-page-bar] [data-sidebar-toggle][aria-expanded="false"]'
  );
  if (closedToggle !== null) {
    await screen.getByRole('button', {name: 'Show sidebar', exact: true}).click();
  }
  const defaultGroup = screen.getByRole('region', {name: 'Default', exact: true});
  await userEvent.hover(defaultGroup.getByRole('link', {name: id, exact: true}));
  await defaultGroup.getByRole('button', {name: `More for ${id}`, exact: true}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.poll(() => base.store.open(id)).toBeUndefined();

  window.dispatchEvent(new Event('pagehide'));

  const recovered = await createClosedPageStore().open(id);
  expect(recovered?.text).toContain('selected recovery');
  expect(recovered?.savedText).not.toContain('selected recovery');
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Selected journal');
});

test('a page going out of sight journals its latest edit, before typing rests', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const journal = vi.spyOn(host.store, 'journal');
  await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await typeAtEnd('Source of cell other', ' // typed');

  // Restored once the test ends, so a later test's tab reads as seen again.
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  onTestFinished(() => hidden.mockRestore());
  document.dispatchEvent(new Event('visibilitychange'));

  expect(journal).toHaveBeenCalledWith(OTHER_ID, expect.stringContaining('// typed'), '1');
});

test('a reentrant pagehide journals the latest edit while another root renders', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const journal = vi.spyOn(host.store, 'journal');
  await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await typeAtEnd('Source of cell other', '\nexport const latest = 2;');

  await render(<PageHideDuringRender />);

  expect(journal).toHaveBeenCalledWith(OTHER_ID, expect.stringContaining('latest = 2'), '1');
});

test("a notebook another tab saved over a closed tab's edits opens asking which to keep, and saves nothing", async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const savingTab = createBrowserStore();
  const {id} = await savingTab.create();
  const opened = await savingTab.open(id);
  createClosedPageStore().journal(id, opened!.text.replace('```ts', '```ts\n// closed tab'), opened!.version);
  await savingTab.save(id, `${opened!.text}\n`, opened!.version);
  const host = {...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store: createBrowserStore()};
  const save = vi.spyOn(host.store, 'save');

  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={id} />);

  await expect.element(screen.getByRole('button', {name: 'Keep mine'})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Take theirs'})).toBeVisible();
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);
  expect(save).not.toHaveBeenCalled();
  expect((await savingTab.open(id))?.savedText).toBe(`${opened!.text}\n`);
  const latest = (await savingTab.readSaved(id))!;
  const latestNotebook = readNotebookFile(latest.text).notebook!;
  const advanced = writeNotebookFile({...latestNotebook, title: REPLACEMENT_TITLE});
  await savingTab.save(id, advanced, latest.version);
  await screen.getByRole('button', {name: 'Take theirs'}).click();
  await screen.getByRole('button', {name: 'Replace', exact: true}).click();
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(REPLACEMENT_TITLE);
  expect((await savingTab.readSaved(id))?.text).toBe(advanced);
  await savingTab.remove(id);
});

test('a clean editor follows a version an agent saved, and saves over that version from then on', async () => {
  const {id, agentTab, store, announce, saveAsAgent} = await createFollowedNotebook();
  const original = (await agentTab.readSaved(id))!.savedText;
  const save = vi.spyOn(store, 'save');
  const screen = await render(
    <Page
      host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
      queryClient={new QueryClient()}
      id={id}
    />
  );
  const title = screen.getByRole('textbox', {name: 'Title'});
  await expect.element(title).toBeVisible();
  const followed = await saveAsAgent(REPLACEMENT_TITLE);
  announce({notebookId: id, version: followed, by: {name: 'Milo’s agent'}});
  await expect.element(title).toHaveValue(REPLACEMENT_TITLE);
  expect(save).not.toHaveBeenCalled();
  const captured = (await readVersionValue(store.versions!.list(id))).at(-1)!;
  expect(await readVersionValue(store.versions!.read(id, captured.id))).toBe(original);
  await userEvent.click(title);
  await userEvent.keyboard('{End} again');
  await expect.poll(() => save.mock.lastCall?.[2], {timeout: SAVE_DELAY_MS * 4}).toBe(followed);
  await agentTab.remove(id);
});

test.each(['refused', 'conflict'] as const)(
  'a %s follow capture warns but installs the saved source and rebases the next edit',
  async kind => {
    const {id, agentTab, store, announce, saveAsAgent} = await createFollowedNotebook();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(store.versions!, 'capture').mockResolvedValue(
      kind === 'refused' ? {kind, message: 'Capture refused.'} : {kind, current: '99'}
    );
    const screen = await render(
      <Page
        host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
        queryClient={new QueryClient()}
        id={id}
      />
    );
    const title = screen.getByRole('textbox', {name: 'Title'});
    await expect.element(title).toBeVisible();
    const followed = await saveAsAgent(REPLACEMENT_TITLE);
    announce({notebookId: id, version: followed, by: {name: 'Milo’s agent'}});
    await expect.element(title).toHaveValue(REPLACEMENT_TITLE);
    expect(warning).toHaveBeenCalledWith(
      'The draft was saved without a notebook version.',
      expect.any(String)
    );
    await userEvent.fill(title, `${REPLACEMENT_TITLE} again`);
    await expect
      .poll(async () => (await agentTab.readSaved(id))?.text)
      .toContain(`${REPLACEMENT_TITLE} again`);
    expect(screen.getByRole('button', {name: 'Keep mine'}).query()).toBeNull();
    await agentTab.remove(id);
  }
);

test('a followed version’s changed cells say who changed them, and the rest say nothing', async () => {
  const {id, agentTab, store, announce, saveAsAgent} = await createFollowedNotebook();
  const screen = await render(
    <Page
      host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
      queryClient={new QueryClient()}
      id={id}
    />
  );
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  const followed = await saveAsAgent(REPLACEMENT_TITLE, notebook => ({
    ...notebook,
    cells: [...notebook.cells, AGENT_CELL]
  }));
  announce({notebookId: id, version: followed, by: {name: 'Milo’s agent'}});
  const added = screen.getByRole('article', {name: `Cell ${AGENT_CELL.name}`});
  await expect.element(added.getByTitle('Changed by Milo’s agent')).toBeVisible();
  expect(screen.getByTitle(/^Changed by/).elements()).toHaveLength(1);
  await agentTab.remove(id);
});

test('an editor with unsaved text takes nothing, and its save meets the conflict', async () => {
  const {id, agentTab, store, announce, saveAsAgent} = await createFollowedNotebook();
  const screen = await render(
    <Page
      host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
      queryClient={new QueryClient()}
      id={id}
    />
  );
  const title = screen.getByRole('textbox', {name: 'Title'});
  await userEvent.click(title);
  await userEvent.keyboard('{End} typed');
  const followed = await saveAsAgent(REPLACEMENT_TITLE);
  announce({notebookId: id, version: followed, by: {name: 'Milo’s agent'}});
  await expect.element(screen.getByRole('button', {name: 'Keep mine'})).toBeVisible();
  await expect.element(title).not.toHaveValue(REPLACEMENT_TITLE);
  await agentTab.remove(id);
});

test('the person’s own change elsewhere never follows, as before', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const {id, agentTab, store, announce, saveAsAgent} = await createFollowedNotebook();
  const screen = await render(
    <Page
      host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
      queryClient={new QueryClient()}
      id={id}
    />
  );
  const title = screen.getByRole('textbox', {name: 'Title'});
  await expect.element(title).toBeVisible();
  const saved = await saveAsAgent(REPLACEMENT_TITLE);
  announce({notebookId: id, version: saved});
  await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3);
  await expect.element(title).not.toHaveValue(REPLACEMENT_TITLE);
  await agentTab.remove(id);
});

test.each([
  {
    text: '---\ntyperion: 1\n---\n\n```ts {#a}\nexport const a = 1;\n',
    sentence:
      "Its file can't be read at line 5. This block is never closed: it needs a line of backticks at its end."
  },
  {
    text: '---\ntyperion: 1\n---\n\n```ts {#a}\nconst a = 1;\n```\n\n```ts {#a}\nconst b = 2;\n```\n',
    sentence: 'Its file can\'t be read at line 9. Two cells are named "a".'
  }
])(
  "a kept draft whose text can't be read says where and why, in its reader's own words",
  async ({text, sentence}) => {
    const store = createBrowserStore();
    const {id} = await store.create();
    const opened = await store.open(id);
    await store.save(id, text, opened!.version);
    try {
      const screen = await render(
        <Page
          host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
          queryClient={new QueryClient()}
          id={id}
        />
      );
      await expect
        .element(screen.getByRole('heading', {name: "This notebook can't be opened"}))
        .toBeVisible();
      await expect.element(screen.getByText(sentence)).toBeVisible();
    } finally {
      await store.remove(id);
    }
  }
);

test('a store that refuses says so after one try, and a failure that may pass is tried again', async () => {
  const refusing = {...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})};
  const refusedOpen = vi
    .spyOn(refusing.store, 'open')
    .mockRejectedValue(new StoreRefusal('This browser refuses to keep notebooks, as a private window may.'));
  const refused = await render(
    <Page host={refusing} queryClient={new QueryClient()} id="abcdefghijklmnop" />
  );
  await expect
    .element(refused.getByText('This browser refuses to keep notebooks, as a private window may.'))
    .toBeVisible();
  expect(refusedOpen).toHaveBeenCalledTimes(1);
  await refused.unmount();

  const failing = {...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})};
  const failedOpen = vi.spyOn(failing.store, 'open').mockRejectedValue(new Error('A read was cut off.'));
  await render(<Page host={failing} queryClient={new QueryClient()} id="abcdefghijklmnop" />);
  await vi.waitFor(() => expect(failedOpen.mock.calls.length).toBeGreaterThan(1), {timeout: RETRY_WAIT_MS});
});

test.each([
  {name: 'a broken file', text: '---\ntyperion: 1\n---\n\n```ts {#a}\nexport const a = 1;\n'},
  {name: 'a lone surrogate', text: '---\ntyperion: 1\n---\n\n```ts {#a}\nexport const a = "\uD800";\n'}
])("a kept draft that can't be read offers its text as it was kept, with $name", async ({text}) => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  await store.save(id, text, opened!.version);
  const blobs: Blob[] = [];
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => {
    blobs.push(blob as Blob);
    return 'blob:kept-text';
  });
  try {
    const screen = await render(
      <Page
        host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
        queryClient={new QueryClient()}
        id={id}
      />
    );
    await screen.getByRole('button', {name: 'Download .typerion.md'}).click();
    await vi.waitFor(() => expect(blobs).toHaveLength(1));
    // A Blob keeps text as UTF-8, which has no lone surrogate, so one is kept as the replacement character.
    expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(new TextEncoder().encode(text));
  } finally {
    createUrl.mockRestore();
    await store.remove(id);
  }
});

test('a note in place of a notebook spaces its heading, its words and its way out apart', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  await store.save(id, '---\ntyperion: 1\n---\n\n```ts {#a}\nexport const a = 1;\n', opened!.version);
  try {
    const unreadable = await render(
      <Page
        host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
        queryClient={new QueryClient()}
        id={id}
      />
    );
    await expect.element(unreadable.getByRole('button', {name: 'Download .typerion.md'})).toBeVisible();
    expect(readNoteGaps(unreadable.getByRole('button', {name: 'Download .typerion.md'}).element())).toEqual([
      PAGE_GAP_PX,
      PAGE_GAP_PX
    ]);
    await unreadable.unmount();

    const missing = await render(
      <Page
        host={createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN})}
        queryClient={new QueryClient()}
        id="missing"
      />
    );
    const home = missing.getByRole('link', {name: 'Back to the home page'});
    await expect.element(home).toBeVisible();
    expect(readNoteGaps(home.element())).toEqual([PAGE_GAP_PX, PAGE_GAP_PX]);
  } finally {
    await store.remove(id);
  }
});

test('a kept draft with no text to give offers no download', async () => {
  const store = createBrowserStore();
  const {id} = await store.create();
  const opened = await store.open(id);
  await store.save(id, '', opened!.version);
  try {
    const screen = await render(
      <Page
        host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
        queryClient={new QueryClient()}
        id={id}
      />
    );
    await expect.element(screen.getByRole('heading', {name: "This notebook can't be opened"})).toBeVisible();
    await expect.element(screen.getByRole('button', {name: 'Download .typerion.md'})).not.toBeInTheDocument();
  } finally {
    await store.remove(id);
  }
});

test('an install that throws partway takes no keys, and the page reopens on the whole saved version, focused where it was', async () => {
  const followed = createFollowedHost({id: HALF_ID, text: HALF_TEXT, sandboxOrigin: SANDBOX_ORIGIN});
  const reread = createDeferred<void>();
  const isHeld = createDeferred<void>();
  const hold = {isArmed: false};
  // Only the rebuild's re-read waits, so keys land while the half-applied cells are on screen.
  const store: NotebookStore = {
    ...followed.store,
    readSaved: async id => {
      if (hold.isArmed) {
        hold.isArmed = false;
        isHeld.resolve();
        await reread.promise;
      }
      return followed.store.readSaved(id);
    }
  };
  const screen = await render(
    <Page host={{...followed.host, store}} queryClient={new QueryClient()} id={HALF_ID} />
  );
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  await userEvent.click((await waitForView('third')).contentDOM);
  const second = await waitForView('second');
  const dispatch = second.dispatch.bind(second);
  const failing = vi.spyOn(second, 'dispatch').mockImplementation(((...specs: readonly TransactionSpec[]) => {
    if (specs.some(spec => spec.userEvent === SOURCE_INSTALL_USER_EVENT)) {
      hold.isArmed = true;
      throw new Error('The install failed partway.');
    }
    dispatch(...specs);
  }) as EditorView['dispatch']);
  onTestFinished(() => failing.mockRestore());
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  onTestFinished(() => quiet.mockRestore());

  await followed.saveAsAgent(notebook =>
    withCellSource(withCellSource(notebook, 'first', HALF_B.first), 'second', HALF_B.second)
  );
  await isHeld.promise;
  // Focus rests outside the held notebook, and nothing is said while the rebuild may still put it right.
  expect((document.activeElement as HTMLElement | null)?.tabIndex).toBe(-1);
  expect(screen.getByRole('button', {name: 'Reload page'}).query()).toBeNull();
  await userEvent.keyboard(HALF_LETTERS);
  reread.resolve();

  await expect.element(screen.getByRole('button', {name: 'Reload page'})).not.toBeInTheDocument();
  // Only the rebuild changes `second`: the failed install had already put B into `first`.
  await vi.waitFor(async () =>
    expect((await waitForView('second')).state.doc.toString()).toBe(HALF_B.second)
  );
  expect((await waitForView('first')).state.doc.toString()).toBe(HALF_B.first);
  await vi.waitFor(async () => expect(document.activeElement).toBe((await waitForView('third')).contentDOM));
  const saved = await followed.store.readSaved(HALF_ID);
  expect(saved?.savedText).not.toContain(HALF_LETTERS);
  const sources = Object.fromEntries(
    readNotebookFile(saved!.savedText).notebook!.cells.map(cell => [cell.name, cell.source])
  );
  expect([sources.first, sources.second]).toEqual([HALF_B.first, HALF_B.second]);
});

test('an open grid value holds back a version that changes the same data cell, and its commit meets the conflict', async () => {
  const {followed, screen} = await renderUnderInstall();
  await openGridDraft(screen);
  await followed.saveAsAgent(notebook => ({
    ...withCellSource(notebook, 'observations', 'name,count\nmilo,1\nVega,3'),
    title: UNDER_B_TITLE
  }));
  await expectHeldBack(screen);
  await expect.element(screen.getByRole('textbox', {name: 'Value'})).toHaveValue(GRID_DRAFT);
  await userEvent.keyboard('{Enter}');
  await screen.getByRole('button', {name: 'Keep mine'}).click();
  await expectSavedUnder(followed.store, {
    title: UNDER_A_TITLE,
    cells: {...UNDER_A, observations: `name,count\nmilo,${GRID_DRAFT}\nVega,2`}
  });
});

test('an open grid value holds back a version that changes another cell, which installs once it is cancelled', async () => {
  const {followed, screen} = await renderUnderInstall();
  await openGridDraft(screen);
  await followed.saveAsAgent(notebook => ({
    ...withCellSource(notebook, 'other', 'export const other = 2;'),
    title: UNDER_B_TITLE
  }));
  await expectHeldBack(screen);
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(UNDER_B_TITLE);
  await vi.waitFor(async () =>
    expect((await waitForView('other')).state.doc.toString()).toBe('export const other = 2;')
  );
  expect(readGridCount(screen).textContent).toBe('1');
});

test('an open rename holds back a version that renames the same cell, and its commit meets the conflict', async () => {
  const {followed, screen} = await renderUnderInstall();
  await openRenameDraft(screen);
  await followed.saveAsAgent(notebook => ({
    ...notebook,
    title: UNDER_B_TITLE,
    cells: notebook.cells.map(cell =>
      cell.name === 'named' ? {...cell, name: 'agents', source: 'export const named = 2;'} : cell
    )
  }));
  await expectHeldBack(screen);
  const field = screen.getByRole('textbox', {name: 'Cell name'});
  await expect.element(field).toHaveValue(DRAFT_NAME);
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await screen.getByRole('button', {name: 'Keep mine'}).click();
  await expectSavedUnder(followed.store, {
    title: UNDER_A_TITLE,
    cells: {observations: UNDER_A.observations, [DRAFT_NAME]: UNDER_A.named, other: UNDER_A.other}
  });
});

test('an open rename holds back a version that changes another cell, which installs once it is cancelled', async () => {
  const {followed, screen} = await renderUnderInstall();
  await openRenameDraft(screen);
  await followed.saveAsAgent(notebook => ({
    ...withCellSource(notebook, 'other', 'export const other = 2;'),
    title: UNDER_B_TITLE
  }));
  await expectHeldBack(screen);
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(UNDER_B_TITLE);
  await vi.waitFor(async () =>
    expect((await waitForView('other')).state.doc.toString()).toBe('export const other = 2;')
  );
  await expect.element(screen.getByRole('button', {name: 'Actions for cell named'})).toBeVisible();
});

test('a rename opened while a followed version is being read stops its install, and keeps the draft', async () => {
  const followed = createFollowedHost({id: UNDER_ID, text: UNDER_TEXT, sandboxOrigin: SANDBOX_ORIGIN});
  const read = createDeferred<void>();
  const isReading = createDeferred<void>();
  const hold = {isArmed: false};
  // Only the install's read waits, so the rename opens after the install has checked the draft is settled.
  const store: NotebookStore = {
    ...followed.store,
    readSaved: async id => {
      if (hold.isArmed) {
        hold.isArmed = false;
        isReading.resolve();
        await read.promise;
      }
      return followed.store.readSaved(id);
    }
  };
  const screen = await render(
    <Page host={{...followed.host, store}} queryClient={new QueryClient()} id={UNDER_ID} />
  );
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  hold.isArmed = true;
  await followed.saveAsAgent(notebook => ({
    ...withCellSource(notebook, 'other', 'export const other = 2;'),
    title: UNDER_B_TITLE
  }));
  await isReading.promise;
  await openRenameDraft(screen);
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  read.resolve();

  await expectHeldBack(screen);
  const field = screen.getByRole('textbox', {name: 'Cell name'});
  await expect.element(field).toHaveValue(DRAFT_NAME);
  await expect.element(field).toHaveFocus();
  expect((await waitForView('other')).state.doc.toString()).toBe(UNDER_A.other);
});

test('a rename opened while a version is read and then cancelled lets that version install, with focus on its name, and reads answer meanwhile', async () => {
  const followed = createFollowedHost({id: UNDER_ID, text: UNDER_TEXT, sandboxOrigin: SANDBOX_ORIGIN});
  const read = createDeferred<void>();
  const isReading = createDeferred<void>();
  const hold = {isArmed: false};
  const store: NotebookStore = {
    ...followed.store,
    readSaved: async id => {
      if (hold.isArmed) {
        hold.isArmed = false;
        isReading.resolve();
        await read.promise;
      }
      return followed.store.readSaved(id);
    }
  };
  const captured: {api: DraftActionApi | undefined} = {api: undefined};
  const host = {
    ...followed.host,
    store,
    slots: {
      draftAction: (api: DraftActionApi) => {
        captured.api = api;
        return {id: 'host-tools', label: 'Host tools', onAction: () => undefined};
      }
    }
  };
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={UNDER_ID} />);
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  hold.isArmed = true;
  await followed.saveAsAgent(notebook => ({
    ...withCellSource(notebook, 'other', 'export const other = 2;'),
    title: UNDER_B_TITLE
  }));
  await isReading.promise;
  // The saver is suspended while the follow reads, and a host's read still answers.
  expect(captured.api?.readNotebook().title).toBe(UNDER_A_TITLE);
  await openRenameDraft(screen);
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  read.resolve();
  await expectHeldBack(screen);

  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(UNDER_B_TITLE);
  await vi.waitFor(async () =>
    expect((await waitForView('other')).state.doc.toString()).toBe('export const other = 2;')
  );
  await expect.element(screen.getByRole('button', {name: 'named', exact: true})).toHaveFocus();
});

test('a notebook that is not here says so, with a way home', async () => {
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});

  const screen = await render(<Page host={host} queryClient={new QueryClient()} id="missing" />);

  await expect.element(screen.getByRole('heading', {name: "This notebook doesn't exist"})).toBeVisible();
  await expect
    .element(screen.getByRole('link', {name: 'Back to the home page'}))
    .toHaveAttribute('href', '/');
});

test('a missing-draft body acts in the selected store and does not replace read errors', async () => {
  const base = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const selected = createClosedPageStore();
  const copied = createDeferred<string>();
  function MissingDraft({notebookId, store}: DraftIdentity) {
    return (
      <>
        <h1>Unavailable draft {notebookId}</h1>
        <Button onPress={() => void store.create().then(result => copied.resolve(result.id))}>
          Create replacement
        </Button>
      </>
    );
  }
  const host: EditorHost = {...base, slots: {draftNotFound: MissingDraft}};
  const queryClient = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const screen = await render(<Page host={host} queryClient={queryClient} id="missing" store={selected} />);
  await expect.element(screen.getByRole('heading', {name: 'Unavailable draft missing'})).toBeVisible();
  await screen.getByRole('button', {name: 'Create replacement'}).click();
  const replacementId = await copied.promise;
  onTestFinished(async () => {
    await selected.remove(replacementId);
  });
  expect((await selected.list()).map(notebook => notebook.id)).toContain(replacementId);
  expect((await base.store.list()).map(notebook => notebook.id)).not.toContain(replacementId);

  const unavailable: NotebookStore = {
    ...selected,
    open: () => Promise.reject(new Error('Storage unavailable.'))
  };
  await screen.rerender(<Page host={host} queryClient={queryClient} id="missing" store={unavailable} />);
  await expect.element(screen.getByRole('alert')).toHaveTextContent('Storage unavailable.');
  await expect
    .element(screen.getByRole('heading', {name: 'Unavailable draft missing'}))
    .not.toBeInTheDocument();
});

test('a page whose effects React closes and reopens, as strict mode does, still says where its saves stand', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  vi.spyOn(host.store, 'save').mockRejectedValue(new Error('Storage is down.'));
  const screen = await render(
    <StrictMode>
      <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />
    </StrictMode>
  );

  await typeAtEnd('Source of cell other', ' // typed');

  await expect
    .poll(() => screen.container.querySelector('[data-save-state="failed"]')?.checkVisibility(), {
      timeout: SAVE_DELAY_MS * 4
    })
    .toBe(true);
});

test('a failed save folds the bar’s end sooner, so the failure keeps its room beside the title', async () => {
  await resizeViewport(FAILURE_FOLDS_END_WIDTH);
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  vi.spyOn(host.store, 'save').mockResolvedValue({kind: 'refused', message: SAVE_REFUSAL});
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  // The sandbox never answers, so Run all waits, named as loading, while the bar keeps its place.
  const runAll = screen.getByRole('button', {name: 'Run all, loading', exact: true});
  await expect.element(runAll).toBeVisible();

  await typeAtEnd('Source of cell other', ' // typed');

  await expect
    .poll(() => checkBarShows(screen, 'Couldn’t save.') || checkBarShows(screen, 'Not saved'), {
      timeout: SAVE_DELAY_MS * 4
    })
    .toBe(true);
  // Folded away, the bar's own Run all leaves the accessibility tree, and More actions holds it.
  expect(runAll.query()).toBeNull();
  const more = screen.getByRole('button', {name: 'More actions'});
  await expect.element(more).toBeVisible();
  const failure = readPageBar(screen).element().querySelector('[data-save-state="failed"]');
  const barGap = Number.parseFloat(getComputedStyle(readPageBar(screen).element()).columnGap);
  expect(
    more.element().getBoundingClientRect().left - (failure?.getBoundingClientRect().right ?? Infinity)
  ).toBeGreaterThanOrEqual(barGap - EDGE_SLOP_PX);
});

test('with room to spare, a failure’s whole sentence shows unclipped beside a long title', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createMemoryHost({
    sandboxOrigin: SANDBOX_ORIGIN,
    notebooks: {[LONG_TITLE_ID]: LONG_TITLE_TEXT}
  });
  vi.spyOn(host.store, 'save').mockResolvedValue({kind: 'refused', message: SAVE_REFUSAL});
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={LONG_TITLE_ID} />);

  await typeAtEnd('Source of cell other', ' // typed');

  await expect
    .poll(() => checkBarShows(screen, `Couldn’t save. ${SAVE_REFUSAL}`), {timeout: SAVE_DELAY_MS * 4})
    .toBe(true);
  const sentence = readPageBar(screen)
    .element()
    .querySelector('[data-save-state="failed"] > :first-child > :first-child');
  const modes = screen.getByRole('radiogroup', {name: 'Mode'}).element();
  expect(sentence?.checkVisibility()).toBe(true);
  expect(sentence?.getBoundingClientRect().right).toBeLessThanOrEqual(modes.getBoundingClientRect().left);
});

test('a failed save says so in the page bar, and no longer in the notebook', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  vi.spyOn(host.store, 'save').mockResolvedValue({kind: 'refused', message: SAVE_REFUSAL});
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);

  await typeAtEnd('Source of cell other', ' // typed');

  await expect
    .poll(() => checkBarShows(screen, `Couldn’t save. ${SAVE_REFUSAL}`), {timeout: SAVE_DELAY_MS * 4})
    .toBe(true);
  const outsideBar = [...screen.container.querySelectorAll('main *')].filter(
    element => element.closest('[data-page-bar]') === null && element.textContent?.includes(SAVE_REFUSAL)
  );
  expect(outsideBar).toEqual([]);
  await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
});

test('a conflict says Not saved in the page bar and keeps its panel in the notebook', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const {id, agentTab, store, announce, saveAsAgent} = await createFollowedNotebook();
  const queryClient = new QueryClient();
  await queryClient.prefetchQuery({queryKey: NOTEBOOKS_QUERY_KEY, queryFn: store.list});
  onTestFinished(() => queryClient.clear());
  const screen = await render(
    <Page
      host={{...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}), store}}
      queryClient={queryClient}
      id={id}
    />
  );
  await userEvent.click(screen.getByRole('textbox', {name: 'Title'}));
  await userEvent.keyboard('{End} typed');
  announce({notebookId: id, version: await saveAsAgent(REPLACEMENT_TITLE)});

  await expect.element(screen.getByRole('button', {name: 'Keep mine'})).toBeVisible();
  await expect.element(readPageBar(screen).getByText('Not saved', {exact: true})).toBeVisible();
  await agentTab.remove(id);
});

test.each([DESKTOP_WIDTH, SMALLEST_WIDTH])(
  'at %i px nothing in the page bar moves as Saving… turns to Saved',
  async width => {
    await resizeViewport(width);
    const memory = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
    // Saves wait at this gate, so the bar can be measured while it says Saving….
    const gate = createDeferred<void>();
    const held: NotebookStore = {
      ...memory.store,
      save: async (...args) => {
        await gate.promise;
        return memory.store.save(...args);
      }
    };
    const queryClient = new QueryClient();
    await queryClient.prefetchQuery({queryKey: NOTEBOOKS_QUERY_KEY, queryFn: held.list});
    onTestFinished(() => queryClient.clear());
    const screen = await render(<Page host={memory} queryClient={queryClient} id={OTHER_ID} store={held} />);
    await typeAtEnd('Source of cell other', ' // typed');
    const bar = readPageBar(screen).element();
    await vi.waitFor(() => expect(bar.querySelector('[data-save-state="saving"]')).not.toBeNull());
    const whileSaving = readControlEdges(bar);

    gate.resolve();

    await vi.waitFor(() => expect(bar.querySelector('[data-save-state="saved"]')).not.toBeNull(), {
      timeout: SAVE_DELAY_MS * 4
    });
    expect(readControlEdges(bar)).toEqual(whileSaving);
  }
);

test('the draft action opens and closes a panel that reads the current notebook and saves it', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createSlotHost();
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await userEvent.fill(screen.getByRole('textbox', {name: 'Title'}), 'Edited title');
  await typeAtEnd('Source of cell other', ' // current source');

  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await screen.getByRole('button', {name: 'Read current'}).click();
  await expect.element(screen.getByTestId('current-title')).toHaveTextContent('Edited title');
  await expectSourceContaining(screen.getByTestId('current-source'), 'current source');

  await screen.getByRole('button', {name: 'Save now'}).click();
  await expectSourceContaining(screen.getByTestId('saved-text'), 'current source');
  const stored = await host.store.open(OTHER_ID);
  expect(screen.getByTestId('saved-version').element().textContent).toBe(stored?.version);
  expect(screen.getByTestId('saved-text').element().textContent).toBe(stored?.savedText);
  expect(stored?.savedText).toContain('current source');
  expect(stored?.savedText).toContain('Edited title');

  await screen.getByRole('button', {name: 'Close draft tools'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Draft tools panel'})).not.toBeInTheDocument();
});

test('the saved snapshot is the version the store last confirmed, which typing never changes', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const memory = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  // Saves wait at this gate, so typing can't reach the store until the test lets it.
  const gate = createDeferred<void>();
  const held: NotebookStore = {
    ...memory.store,
    save: async (...args) => {
      await gate.promise;
      return memory.store.save(...args);
    }
  };
  const host = createSlotHost(SANDBOX_ORIGIN, held);
  const opened = await held.open(OTHER_ID);
  const screen = await render(
    <Page host={host} queryClient={new QueryClient()} id={OTHER_ID} store={held} />
  );
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  const confirmed = screen.getByTestId('confirmed-version');

  await screen.getByRole('button', {name: 'Read saved'}).click();
  await expect.element(confirmed).toHaveTextContent(opened?.version ?? '');
  // The panel sits over the page, so the title is typed with it closed.
  await screen.getByRole('button', {name: 'Close draft tools'}).click();
  await userEvent.fill(screen.getByRole('textbox', {name: 'Title'}), 'Edited title');
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await screen.getByRole('button', {name: 'Read saved'}).click();
  await expect.element(confirmed).toHaveTextContent(opened?.version ?? '');

  gate.resolve();
  await screen.getByRole('button', {name: 'Save now'}).click();
  await expect.element(screen.getByTestId('saved-version')).not.toBeEmptyDOMElement();
  await screen.getByRole('button', {name: 'Read saved'}).click();
  const stored = await held.open(OTHER_ID);
  expect(stored?.version).not.toBe(opened?.version);
  await expect.element(confirmed).toHaveTextContent(stored?.version ?? '');
});

test('a closed panel opens after its asynchronous answer without reviving a retired notebook', async () => {
  const first = createDeferred<void>();
  const second = createDeferred<void>();
  const firstMounted = createDeferred<void>();
  const secondMounted = createDeferred<void>();
  function Panel({api, isOpen, onOpen, onClose}: DraftPanelProps) {
    const openAfterAnswer = useEffectEvent(() => onOpen());
    useEffect(() => {
      const pending = api.notebookId === SAMPLE_ID ? first : second;
      void pending.promise.then(() => openAfterAnswer());
      (api.notebookId === SAMPLE_ID ? firstMounted : secondMounted).resolve();
    }, [api.notebookId]);
    return isOpen ? (
      <aside aria-label="Asynchronous draft tools">
        <Button onPress={onClose}>Close asynchronous tools</Button>
      </aside>
    ) : undefined;
  }
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
    slots: {draftPanel: Panel}
  };
  const queryClient = new QueryClient();
  const screen = await render(<Page host={host} queryClient={queryClient} id={SAMPLE_ID} />);
  await firstMounted.promise;
  await screen.rerender(<Page host={host} queryClient={queryClient} id={OTHER_ID} />);
  await secondMounted.promise;
  first.resolve();
  await first.promise;
  await screen.rerender(<Page host={host} queryClient={queryClient} id={OTHER_ID} />);
  await expect
    .element(screen.getByRole('complementary', {name: 'Asynchronous draft tools'}))
    .not.toBeInTheDocument();
  second.resolve();
  await expect.element(screen.getByRole('complementary', {name: 'Asynchronous draft tools'})).toBeVisible();
  await screen.getByRole('button', {name: 'Close asynchronous tools'}).click();
  await expect
    .element(screen.getByRole('complementary', {name: 'Asynchronous draft tools'}))
    .not.toBeInTheDocument();
});

test('retiring the workspace host panel closes its mode after its notebook leaves', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const retirement = createDeferred<() => void>();
  function Panel({isOpen, onClose}: DraftPanelProps) {
    useEffect(() => {
      if (isOpen) {
        retirement.resolve(onClose);
      }
    }, [isOpen, onClose]);
    return isOpen ? <aside aria-label="Workspace tools" /> : undefined;
  }
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}),
    slots: {
      draftAction: (_api, togglePanel) => ({
        id: 'tools',
        label: 'Workspace tools',
        onAction: togglePanel
      }),
      draftPanel: Panel
    }
  };
  const queryClient = new QueryClient();
  function Workspace({destination}: {readonly destination: 'editor' | 'reader'}) {
    return (
      <AppProvider host={host} queryClient={queryClient}>
        {destination === 'editor' ? <DraftPage id={SAMPLE_ID} /> : <p>Reader destination</p>}
      </AppProvider>
    );
  }
  const screen = await render(<Workspace destination="editor" />);
  await screen.getByRole('button', {name: 'Workspace tools', exact: true}).click();
  const retire = await retirement.promise;
  await screen.rerender(<Workspace destination="reader" />);
  act(() => retire());
  await screen.rerender(<Workspace destination="editor" />);
  await expect.element(screen.getByRole('button', {name: 'Workspace tools', exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('complementary', {name: 'Workspace tools', exact: true}))
    .not.toBeInTheDocument();
});

test('title focus preserves an editing selection and reveals Edit from Preview without closing the panel', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const answer = createDeferred<void>();
  function Panel({api, isOpen}: DraftPanelProps) {
    return isOpen ? (
      <aside aria-label="Title tools">
        <Button onPress={api.focusTitle}>Focus notebook title</Button>
        <Button onPress={() => void answer.promise.then(api.focusTitle)}>Focus after answer</Button>
      </aside>
    ) : undefined;
  }
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: `http://other.localhost:${SANDBOX_PORT}`}),
    slots: {
      draftAction: (_api, togglePanel) => ({id: 'title-tools', label: 'Title tools', onAction: togglePanel}),
      draftPanel: Panel
    }
  };
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  const title = screen.getByRole('textbox', {name: 'Title', exact: true});
  await userEvent.fill(title, 'A useful title');
  (title.element() as HTMLTextAreaElement).setSelectionRange(2, 5);
  await screen.getByRole('button', {name: 'Title tools', exact: true}).click();
  await screen.getByRole('button', {name: 'Focus notebook title'}).click();
  await expect.element(title).toHaveFocus();
  expect((title.element() as HTMLTextAreaElement).selectionStart).toBe(2);
  expect((title.element() as HTMLTextAreaElement).selectionEnd).toBe(5);
  await screen.getByRole('button', {name: 'Focus after answer'}).click();
  await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}).element());
  await expect.element(screen.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  await expect.element(title).not.toBeInTheDocument();
  answer.resolve();
  await expect.element(screen.getByRole('radio', {name: 'Edit', exact: true})).toBeChecked();
  await expect.element(title).toHaveFocus();
  const field = title.element() as HTMLTextAreaElement;
  expect(field.selectionStart).toBe(field.selectionEnd);
  await expect.element(screen.getByRole('complementary', {name: 'Title tools'})).toBeVisible();
});

test.each(['default', 'selected'] as const)(
  'the narrow action menu replaces and saves in the %s store',
  async boundary => {
    await resizeViewport(PHONE_WIDTH);
    const suppliedStore =
      boundary === 'selected' ? createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN}).store : undefined;
    const host = createSlotHost(SANDBOX_ORIGIN, suppliedStore);
    const store = suppliedStore ?? host.store;
    const initialDefault = await host.store.readSaved(OTHER_ID);
    const queryClient = new QueryClient();
    const screen = await render(
      <Page host={host} store={suppliedStore} queryClient={queryClient} id={OTHER_ID} />
    );
    await screen.getByRole('button', {name: 'More actions'}).click();
    await screen.getByRole('menuitem', {name: 'Draft tools'}).click();
    await expect.element(screen.getByRole('dialog', {name: 'Draft tools panel'})).toBeVisible();
    await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));

    const before = await openRequiredNotebook(store, OTHER_ID);
    await screen.getByRole('button', {name: 'Replace saved'}).click();
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(REPLACEMENT_TITLE);
    const replaced = await openRequiredNotebook(store, OTHER_ID);
    expect(replaced.version).not.toBe(before.version);
    expect(replaced.savedText).toContain(REPLACEMENT_TITLE);

    await screen.getByRole('button', {name: 'Close draft tools'}).click();
    await expect.element(screen.getByRole('dialog', {name: 'Draft tools panel'})).not.toBeInTheDocument();
    await typeAtEnd('Source of cell other', ' // after replacement');
    await screen.getByRole('button', {name: 'More actions'}).click();
    await screen.getByRole('menuitem', {name: 'Draft tools'}).click();
    await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
    await screen.getByRole('button', {name: 'Save now'}).click();
    await expectSourceContaining(screen.getByTestId('saved-text'), 'after replacement');
    const saved = await openRequiredNotebook(store, OTHER_ID);
    expect(saved.version).not.toBe(replaced.version);
    expect(saved.version).toBe(screen.getByTestId('saved-version').element().textContent);
    expect(saved.savedText).toBe(screen.getByTestId('saved-text').element().textContent);

    await screen.rerender(
      <Page host={host} store={suppliedStore} queryClient={queryClient} id={SAMPLE_ID} />
    );
    await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue('Circle');
    await screen.rerender(<Page host={host} store={suppliedStore} queryClient={queryClient} id={OTHER_ID} />);
    await vi.waitFor(() =>
      expect(document.querySelector('.cm-content[aria-label="Source of cell other"]')?.textContent).toContain(
        'after replacement'
      )
    );
    if (boundary === 'selected') {
      expect(await host.store.readSaved(OTHER_ID)).toEqual(initialDefault);
    }
  }
);

test('a failed replacement keeps the editor content and allows it to be saved', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createSlotHost();
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await typeAtEnd('Source of cell other', ' // retained edit');
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await screen.getByRole('button', {name: 'Fail replacement'}).click();
  await expect.element(screen.getByTestId('replacement-result')).toHaveTextContent('replacement failed');
  await screen.getByRole('button', {name: 'Read current'}).click();
  await expectSourceContaining(screen.getByTestId('current-source'), 'retained edit');
  await screen.getByRole('button', {name: 'Save now'}).click();
  await expectSourceContaining(screen.getByTestId('saved-text'), 'retained edit');
  const saved = await host.store.open(OTHER_ID);
  expect(saved?.savedText).toBe(screen.getByTestId('saved-text').element().textContent);
  expect(saved?.version).toBe(screen.getByTestId('saved-version').element().textContent);
});

test('an untouched cell added by Shift+Enter leaves the notebook ready for publishing', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createSlotHost(`http://other.localhost:${SANDBOX_PORT}`);
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  const source = screen.getByRole('textbox', {name: 'Source of cell other'});
  await expect.element(source).toHaveAttribute('contenteditable', 'true');
  await userEvent.click(source);
  await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
  await expect.element(screen.getByRole('textbox', {name: 'Source of cell cell-1'})).toHaveFocus();
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('current');
  await expect.element(screen.getByTestId('run-pending')).toHaveTextContent('false');
  await expect.poll(() => screen.getByTestId('run-unrun').element().textContent).toBe('');
  await expect.poll(() => screen.getByTestId('run-failed').element().textContent).toBe('');
  await screen.getByRole('button', {name: 'Save now'}).click();
  await expect.element(screen.getByTestId('saved-version')).not.toHaveTextContent('none');
  const saved = readNotebookFile(screen.getByTestId('saved-text').element().textContent ?? '').notebook;
  expect(saved?.cells.at(-1)).toMatchObject({name: 'cell-1', language: 'ts', source: ''});
});

test('adding and moving plain text keeps a single-cell run ready for publishing', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createSlotHost(`http://other.localhost:${SANDBOX_PORT}`);
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  // A cell press replaces a pending opening run, so first establish the retained result.
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('current');
  await expect.element(screen.getByTestId('run-pending')).toHaveTextContent('false');
  await expect.poll(() => screen.getByTestId('run-unrun').element().textContent).toBe('');
  await screen.getByRole('button', {name: 'Close draft tools'}).click();
  await screen.getByRole('button', {name: 'Add a TypeScript cell'}).click();
  await typeAtEnd('Source of cell cell-1', '1');
  await screen.getByRole('button', {name: 'Run cell cell-1', exact: true}).click();
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('current');
  await expect.element(screen.getByTestId('run-pending')).toHaveTextContent('false');
  await expect.poll(() => screen.getByTestId('run-unrun').element().textContent).toBe('');
  await screen.getByRole('button', {name: 'Close draft tools'}).click();
  await screen.getByRole('button', {name: 'Add a Text cell'}).click();
  await typeAtEnd('Source of cell cell-2', 'A plain text cell.');
  await screen.getByRole('button', {name: 'Actions for cell cell-2'}).click();
  await screen.getByRole('menuitem', {name: 'Move up', exact: true}).click();
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await expect.element(screen.getByTestId('check-kind')).toHaveTextContent('checked');
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('current');
  await expect.poll(() => screen.getByTestId('run-unrun').element().textContent).toBe('');
});

test('a host observes source freshness and the real runtime failure after its Run all request', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createSlotHost(`http://other.localhost:${SANDBOX_PORT}`);
  const screen = await render(<Page host={host} queryClient={new QueryClient()} id={OTHER_ID} />);
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await screen.getByRole('button', {name: 'Run from host'}).click();
  await expect.element(screen.getByTestId('check-kind')).toHaveTextContent('checked');
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('current');
  await expect.element(screen.getByTestId('run-pending')).toHaveTextContent('false');
  await vi.waitFor(() => {
    expect(screen.getByTestId('run-unrun').element().textContent).toBe('');
    expect(screen.getByTestId('run-failed').element().textContent).toBe('');
  });

  await screen.getByRole('button', {name: 'Close draft tools'}).click();
  await typeAtEnd('Source of cell other', '\nthrow new Error("Host run failed");');
  await screen.getByRole('button', {name: 'Draft tools', exact: true}).click();
  await waitForPanel(screen.getByRole('dialog', {name: 'Draft tools panel'}));
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('stale');
  await screen.getByRole('button', {name: 'Run from host'}).click();
  await expect.element(screen.getByTestId('run-failed')).toHaveTextContent(OTHER_ID);
  await expect.element(screen.getByTestId('run-freshness')).toHaveTextContent('current');
  await expect.element(screen.getByTestId('run-pending')).toHaveTextContent('false');
});

test('beside the open sidebar, no cell control or line of prose sits under an open side panel, in Edit or Preview', async () => {
  const screen = await renderBesidePanel(READING_TEXT, SANDBOX_ORIGIN);
  await expect.element(screen.getByRole('article', {name: `Cell ${TOP_STEP}`})).toBeVisible();
  const panel = await openToolsPanel(screen);

  await expect
    .poll(() => computeRightmost(readCellControlBoxes(screen.container)))
    .toBeLessThanOrEqual(readLeftEdge(panel) + EDGE_SLOP_PX);
  await expect
    .poll(() => computeRightmost(readLineBoxes(findProse(screen.container))))
    .toBeLessThanOrEqual(readLeftEdge(panel) + EDGE_SLOP_PX);

  await userEvent.click(screen.getByRole('radio', {name: 'Preview', exact: true}).element());
  await expect.element(screen.getByRole('radio', {name: 'Preview', exact: true})).toBeChecked();
  await expect
    .poll(() => computeRightmost(readLineBoxes(findProse(screen.container))))
    .toBeLessThanOrEqual(readLeftEdge(panel) + EDGE_SLOP_PX);
});

test('opening and closing a side panel hands focus back to its opener and keeps the top cell in view beside it', async () => {
  const screen = await renderBesidePanel(READING_TEXT, SANDBOX_ORIGIN);
  const topCell = screen.getByRole('article', {name: `Cell ${TOP_STEP}`});
  await expect.element(topCell).toBeVisible();
  topCell.element().scrollIntoView({block: 'start'});
  const opener = screen.getByRole('button', {name: TOOLS_LABEL, exact: true});
  await expect.element(opener).toHaveAttribute('aria-expanded', 'false');
  await expect.element(opener).not.toHaveAttribute('aria-pressed');

  const panel = await openToolsPanel(screen);
  await expect.element(screen.getByRole('heading', {name: TOOLS_TITLE})).toHaveFocus();
  await expect.element(opener).toHaveAttribute('aria-expanded', 'true');
  await expect
    .poll(() => topCell.element().getBoundingClientRect().right)
    .toBeLessThanOrEqual(readLeftEdge(panel) + EDGE_SLOP_PX);
  expectTopInWindow(topCell.element());

  await screen.getByRole('button', {name: CLOSE_PANEL_LABEL}).click();
  await expect.element(screen.getByRole('region', {name: TOOLS_TITLE})).not.toBeInTheDocument();
  await expect.element(opener).toHaveFocus();
  await expect.element(opener).toHaveAttribute('aria-expanded', 'false');
  expectTopInWindow(topCell.element());

  await opener.click();
  await expect.element(opener).toHaveAttribute('aria-expanded', 'true');
  await opener.click();
  await expect.element(screen.getByRole('region', {name: TOOLS_TITLE})).not.toBeInTheDocument();
  await expect.element(opener).toHaveAttribute('aria-expanded', 'false');
});

test(
  'a drawn view redraws at its new width as a side panel opens, without its cell running again',
  async () => {
    const heard = {runs: 0, widths: [] as readonly number[]};
    const listen = (event: MessageEvent): void => {
      if (event.data === VIEW_RAN) {
        heard.runs += 1;
      }
      if (typeof event.data === 'string' && event.data.startsWith(VIEW_WIDTH_PREFIX)) {
        heard.widths = [...heard.widths, Number(event.data.slice(VIEW_WIDTH_PREFIX.length))];
      }
    };
    window.addEventListener('message', listen);
    onTestFinished(() => window.removeEventListener('message', listen));
    const screen = await renderBesidePanel(DRAWING_TEXT, `http://${BESIDE_ID}.localhost:${SANDBOX_PORT}`);
    const frame = screen.getByTitle('View of cell drawing', {exact: true});
    await expectViewFrameText(frame, VIEW_TEXT);
    await expect.poll(() => heard.widths.length).toBeGreaterThan(0);
    expect(heard.runs).toBe(1);
    const drawnWidth = frame.element().clientWidth;

    await openToolsPanel(screen);

    await expect
      .poll(() => Math.abs(frame.element().clientWidth - drawnWidth))
      .toBeGreaterThan(FRAME_WIDTH_SLOP_PX);
    await expect
      .poll(() => Math.abs((heard.widths.at(-1) ?? 0) - frame.element().clientWidth))
      .toBeLessThanOrEqual(FRAME_WIDTH_SLOP_PX);
    // A run posts before the width its new observer reports, so any rerun has been heard by now.
    expect(heard.runs).toBe(1);
  },
  RUN_TEST_TIMEOUT_MS
);

for (const viewport of [BESIDE_SIDEBAR_VIEWPORT, WIDE_VIEWPORT]) {
  test(`at ${viewport.width} px a side panel opens under the bar, which keeps its width and its controls in place`, async () => {
    const screen = await renderBesidePanel(READING_TEXT, SANDBOX_ORIGIN);
    await resizeViewport(viewport.width, viewport.height);
    const bar = findPageBar(screen.container);
    const before = readBarLayout(bar);

    const panel = await openToolsPanel(screen);

    expect(readBarLayout(bar)).toEqual(before);
    expect(panel.getBoundingClientRect().top).toBeCloseTo(bar.getBoundingClientRect().bottom, 0);
    await screen.getByRole('button', {name: CLOSE_PANEL_LABEL}).click();
    await expect.element(screen.getByRole('region', {name: TOOLS_TITLE})).not.toBeInTheDocument();
    expect(readBarLayout(bar)).toEqual(before);
  });
}

test('mode changes and a real side panel keep the fixed bar controls in place', async () => {
  const screen = await renderBesidePanel(READING_TEXT, SANDBOX_ORIGIN);
  await resizeViewport(PANEL_BAR_VIEWPORT.width, PANEL_BAR_VIEWPORT.height);
  const prose = screen.getByRole('paragraph').filter({hasText: PROSE_OPENING});
  const preview = screen.getByRole('radio', {name: 'Preview', exact: true});
  const edit = screen.getByRole('radio', {name: 'Edit', exact: true});
  await expect.element(prose).toBeVisible();
  const before = readFixedBarBoxes(screen.container);
  const proseBefore = prose.element().getBoundingClientRect();
  const expectFixedBar = () => {
    expect(readFixedBarBoxes(screen.container)).toEqual(before);
  };

  await userEvent.click(preview.element());
  await expect.element(preview).toBeChecked();
  expectFixedBar();
  await userEvent.click(edit.element());
  await expect.element(edit).toBeChecked();
  expectFixedBar();
  await expect.element(prose).toBeVisible();

  const panel = await openToolsPanel(screen);
  expectFixedBar();
  const pushedProse = prose.element().getBoundingClientRect();
  expect({left: pushedProse.left, width: pushedProse.width}).not.toEqual({
    left: proseBefore.left,
    width: proseBefore.width
  });
  expect(pushedProse.right).toBeLessThanOrEqual(panel.getBoundingClientRect().left);
  await page.screenshot();

  await screen.getByRole('button', {name: CLOSE_PANEL_LABEL}).click();
  await expect.element(screen.getByRole('region', {name: TOOLS_TITLE})).not.toBeInTheDocument();
  expectFixedBar();
  expect(prose.element().getBoundingClientRect().left).toBe(proseBefore.left);
  expect(prose.element().getBoundingClientRect().width).toBe(proseBefore.width);

  await openToolsPanel(screen);
  await userEvent.click(preview.element());
  await expect.element(preview).toBeChecked();
  expectFixedBar();
  await userEvent.click(edit.element());
  await expect.element(edit).toBeChecked();
  expectFixedBar();
  await screen.getByRole('button', {name: CLOSE_PANEL_LABEL}).click();
  await expect.element(screen.getByRole('region', {name: TOOLS_TITLE})).not.toBeInTheDocument();
  expectFixedBar();
  await openToolsPanel(screen);
  await expect.element(screen.getByRole('heading', {name: TOOLS_TITLE})).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('region', {name: TOOLS_TITLE})).not.toBeInTheDocument();
  expectFixedBar();
});

for (const sidebar of ['closed', 'open'] as const) {
  test(`narrowing with a side panel and the sidebar ${sidebar} changes each layout only forward`, async () => {
    const screen = await renderBesidePanel(READING_TEXT, SANDBOX_ORIGIN);
    if (sidebar === 'closed') {
      await screen.getByRole('button', {name: 'Hide sidebar', exact: true}).click();
    }
    await expect.poll(() => document.documentElement.dataset.sidebar).toBe(sidebar);
    await openToolsPanel(screen);
    const seen: {width: number; cells: string; sidebar: string; panel: string}[] = [
      {
        width: BESIDE_SIDEBAR_VIEWPORT.width,
        cells: readCellLayout(screen.container),
        sidebar: sidebar === 'open' ? 'column' : 'hidden',
        panel: readPanelLayout(screen)
      }
    ];
    const widths = Array.from(
      {length: (NARROWING_WIDEST_PX - NARROWING_NARROWEST_PX) / NARROWING_STEP_PX + 1},
      (_, index) => NARROWING_WIDEST_PX - index * NARROWING_STEP_PX
    );
    for (const width of widths) {
      await resizeViewport(width, VIEWPORT_HEIGHT);
      const frame = createDeferred<void>();
      requestAnimationFrame(() => requestAnimationFrame(() => frame.resolve()));
      await frame.promise;
      const column = screen.getByRole('navigation', {name: 'Your notebooks'}).query();
      seen.push({
        width,
        cells: readCellLayout(screen.container),
        sidebar: column !== null && column.getBoundingClientRect().width > 0 ? 'column' : 'hidden',
        panel: readPanelLayout(screen)
      });
    }
    const orders = {
      cells: ['split', 'stacked'],
      sidebar: sidebar === 'open' ? ['column', 'hidden'] : ['hidden'],
      panel: ['pushes', 'covers', 'sheet']
    };
    for (const key of ['cells', 'sidebar', 'panel'] as const) {
      const changes = seen.filter((step, index) => index === 0 || seen[index - 1]?.[key] !== step[key]);
      expect(
        changes.map(step => step[key]),
        `${key}: ${changes.map(step => `${step[key]} at ${step.width}`).join(', ')}`
      ).toEqual(orders[key]);
    }
  });
}

for (const {name, sidebar, width} of JUST_COVERING) {
  test(`just wider than a sheet ${name} the covering panel leaves a readable column, then becomes a sheet`, async () => {
    const screen = await renderBesidePanel(READING_TEXT, SANDBOX_ORIGIN);
    document.documentElement.dataset.sidebar = sidebar;
    await resizeViewport(width, VIEWPORT_HEIGHT);

    const panel = await openToolsPanel(screen);

    expect(getComputedStyle(panel).position).toBe('fixed');
    const page = screen.getByRole('main').element().getBoundingClientRect();
    expect(panel.getBoundingClientRect().left - page.left).toBeGreaterThanOrEqual(PAGE_BESIDE_PANEL_MIN_PX);
    const header = screen.getByRole('article').first().element().querySelector('header')!;
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);

    await resizeViewport(width - SHEET_STEP_PX, VIEWPORT_HEIGHT);
    await expect.element(screen.getByRole('dialog', {name: TOOLS_TITLE})).toBeInTheDocument();
  });
}

/*
 * Components.
 */

function Page({
  host,
  queryClient,
  id,
  store
}: {
  host: EditorHost;
  queryClient: QueryClient;
  id: string;
  store?: NotebookStore;
}) {
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <DraftPage id={id} store={store} />
    </AppProvider>
  );
}

function ToolsPanel({isOpen, onClose}: DraftPanelProps) {
  return (
    <SidePanel title={TOOLS_TITLE} isOpen={isOpen} onClose={onClose}>
      <p>Tools for this notebook.</p>
    </SidePanel>
  );
}

function createSlotHost(sandboxOrigin: string = SANDBOX_ORIGIN, store?: NotebookStore): EditorHost {
  const host = createMemoryHost({sandboxOrigin});
  const replacementStore = store ?? host.store;
  function Panel({api, isOpen, onClose}: DraftPanelProps) {
    const [current, setCurrent] = useState<Notebook>();
    const [saved, setSaved] = useState<DraftSavedSnapshot>();
    const [confirmed, setConfirmed] = useState<DraftSavedSnapshot>();
    const [replacement, setReplacement] = useState('none');
    return (
      <Sheet
        side="end"
        isOpen={isOpen}
        onOpenChange={isNextOpen => {
          if (!isNextOpen) {
            onClose();
          }
        }}
        label={{text: 'Draft tools panel'}}
      >
        <Button onPress={onClose}>Close draft tools</Button>
        <Button onPress={() => setCurrent(api.readNotebook())}>Read current</Button>
        <Button onPress={() => void api.save().then(setSaved)}>Save now</Button>
        <Button onPress={() => setConfirmed(api.readSaved())}>Read saved</Button>
        <output data-testid="confirmed-version">{confirmed?.version}</output>
        <Button
          onPress={() =>
            void api
              .replaceSaved(async expected => {
                const read = readNotebookFile(expected.text);
                if (read.notebook === undefined) {
                  throw new Error('The saved fixture is not a notebook.');
                }
                const text = writeNotebookFile({...read.notebook, title: REPLACEMENT_TITLE});
                const result = await replacementStore.save(expected.notebookId, text, expected.version);
                if (result.kind !== 'saved') {
                  throw new Error('Replacement was not saved');
                }
                return {version: result.version};
              })
              .catch((error: Error) => setReplacement(error.message))
          }
        >
          Replace saved
        </Button>
        <Button
          onPress={() =>
            void api
              .replaceSaved(() => Promise.reject(new Error('replacement failed')))
              .catch((error: Error) => setReplacement(error.message))
          }
        >
          Fail replacement
        </Button>
        <Button onPress={() => void api.runAll()}>Run from host</Button>
        <output data-testid="check-kind">{api.check.kind}</output>
        <output data-testid="run-freshness">{api.run.freshness}</output>
        <output data-testid="run-pending">{String(api.run.isPreparing)}</output>
        <output data-testid="run-unrun">{api.run.unrun.join(',')}</output>
        <output data-testid="run-failed">{api.run.failed.join(',')}</output>
        <output data-testid="current-title">{current?.title}</output>
        <output data-testid="current-source">{current?.cells[0]?.source}</output>
        <output data-testid="saved-version">{saved?.version ?? 'none'}</output>
        <output data-testid="saved-text">{saved?.text}</output>
        <output data-testid="replacement-result">{replacement}</output>
      </Sheet>
    );
  }
  return {
    ...host,
    slots: {
      draftAction: (_api: DraftActionApi, togglePanel) => ({
        id: 'draft-tools',
        label: 'Draft tools',
        onAction: togglePanel
      }),
      draftPanel: Panel
    }
  };
}

/*
 * Helpers.
 */

function PageHideDuringRender() {
  window.dispatchEvent(new Event('pagehide'));
  return null;
}

function findPageBar(container: Element): Element {
  const bar = container.querySelector('[data-page-bar]');
  if (bar === null) {
    throw new Error('The page has a bar.');
  }
  return bar;
}

/** The bar's width and where each of its controls starts, which a panel opening must not move. */
function readBarLayout(bar: Element): {width: number; starts: number[]} {
  return {
    width: Math.round(bar.getBoundingClientRect().width),
    starts: [...bar.querySelectorAll('button, [data-segment]')].map(control =>
      Math.round(control.getBoundingClientRect().left)
    )
  };
}

function readFixedBarBoxes(container: Element) {
  const bar = page.elementLocator(findPageBar(container));
  const controls = [
    bar.getByRole('radiogroup', {name: 'Mode', exact: true}),
    bar.getByRole('button', {name: TOOLS_LABEL, exact: true}),
    bar.getByRole('button', {name: /^(Dark|Light) mode$/})
  ];
  return controls.map(control => {
    const {x, y, width, height} = control.element().getBoundingClientRect();
    return {x, y, width, height};
  });
}

/** The opening paragraph, in whichever form the page draws it: Edit's rendered cell or Preview's article. */
function findProse(container: Element): Element {
  const paragraph = [...container.querySelectorAll('p')].find(found =>
    (found.textContent ?? '').startsWith(PROSE_OPENING)
  );
  if (paragraph === undefined) {
    throw new Error(`No paragraph starts "${PROSE_OPENING}".`);
  }
  return paragraph;
}

/** @sideEffect Adopts any recovery text. */
async function openRequiredNotebook(store: NotebookStore, id: string) {
  const opening = await store.open(id);
  if (opening === undefined) {
    throw new Error('The fixture notebook must exist.');
  }
  return opening;
}

/**
 * The editor on `text` in the app's shell, with the notebooks sidebar open and a side panel the page bar's
 * Tools action opens.
 * @sideEffect Resizes the viewport, opens the sidebar and renders the page, restoring both after the test.
 */
async function renderBesidePanel(text: string, sandboxOrigin: string): Promise<RenderResult> {
  const root = document.documentElement;
  const previousSidebar = root.dataset.sidebar;
  onTestFinished(() => {
    if (previousSidebar === undefined) {
      delete root.dataset.sidebar;
    } else {
      root.dataset.sidebar = previousSidebar;
    }
  });
  root.dataset.sidebar = 'open';
  await resizeViewport(BESIDE_SIDEBAR_VIEWPORT.width, BESIDE_SIDEBAR_VIEWPORT.height);
  const base = createMemoryHost({sandboxOrigin, notebooks: {[BESIDE_ID]: text}});
  const host: EditorHost = {
    ...base,
    slots: {
      draftAction: (_api, togglePanel) => ({id: 'tools', label: TOOLS_LABEL, onAction: togglePanel}),
      draftPanel: ToolsPanel
    }
  };
  host.navigate(host.paths.edit(BESIDE_ID));
  const queryClient = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={BESIDE_ID}>
        <DraftPage id={BESIDE_ID} />
      </AppShell>
    </AppProvider>
  );
  onTestFinished(async () => {
    await screen.unmount();
    queryClient.clear();
  });
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  return screen;
}

/** @sideEffect Presses the page bar's Tools action and waits for its panel. */
async function openToolsPanel(screen: RenderResult): Promise<Element> {
  await screen.getByRole('button', {name: TOOLS_LABEL, exact: true}).click();
  const panel = screen.getByRole('region', {name: TOOLS_TITLE});
  await expect.element(panel).toBeVisible();
  return panel.element();
}

/** Whether the first code cell sets its output beside its code or under it. */
function readCellLayout(container: HTMLElement): 'split' | 'stacked' {
  const source = container.querySelector('[aria-label^="Source of cell "]');
  const cell = source?.closest('article[aria-label^="Cell "]');
  const output = cell?.querySelector('[aria-label^="Output of cell "]');
  if (source === null || source === undefined || output === null || output === undefined) {
    throw new Error('Cell layout needs visible source and output.');
  }
  return output.getBoundingClientRect().left >= source.getBoundingClientRect().right ? 'split' : 'stacked';
}

/** The tools panel's layout, measured from the rendered surface rather than the breakpoint. */
function readPanelLayout(screen: RenderResult): 'pushes' | 'covers' | 'sheet' | 'closed' {
  if (screen.getByRole('dialog', {name: TOOLS_TITLE}).query() !== null) {
    return 'sheet';
  }
  const panel = screen.getByRole('region', {name: TOOLS_TITLE}).query();
  if (panel === null) {
    return 'closed';
  }
  return getComputedStyle(panel).position === 'fixed' ? 'covers' : 'pushes';
}

function readLeftEdge(element: Element): number {
  return element.getBoundingClientRect().left;
}

/** Every button in every cell, which a person must be able to see and press. */
function readCellControlBoxes(container: HTMLElement): readonly DOMRect[] {
  return [...container.querySelectorAll('article[aria-label^="Cell "] button')].map(button =>
    button.getBoundingClientRect()
  );
}

/** One box per line `element`'s text wraps onto, so a line's own end is measured, not its block's. */
function readLineBoxes(element: Element): readonly DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(element);
  return [...range.getClientRects()];
}

/** The furthest right any of `boxes` reaches, failing when there is nothing to measure. */
function computeRightmost(boxes: readonly DOMRect[]): number {
  if (boxes.length === 0) {
    throw new Error('There must be boxes to measure.');
  }
  return Math.max(...boxes.map(box => box.right));
}

function expectTopInWindow(element: Element): void {
  const {top} = element.getBoundingClientRect();
  expect(top).toBeGreaterThanOrEqual(-EDGE_SLOP_PX);
  expect(top).toBeLessThan(window.innerHeight);
}

/** Whether the page bar shows, on screen, a line of text that starts with `opening`. */
function checkBarShows(screen: {container: HTMLElement}, opening: string): boolean {
  const bar = readPageBar(screen).element();
  return [...bar.querySelectorAll('*')].some(
    element =>
      element.children.length === 0 &&
      (element.textContent ?? '').startsWith(opening) &&
      element.checkVisibility({visibilityProperty: true})
  );
}

/** The space between each block of the note that holds `control`, from its heading down, in whole pixels. */
function readNoteGaps(control: Element): number[] {
  const blocks = [...(control.closest('p')?.parentElement?.children ?? [])];
  return blocks
    .slice(1)
    .map((block, index) =>
      Math.round(block.getBoundingClientRect().top - (blocks[index]?.getBoundingClientRect().bottom ?? 0))
    );
}

function readPageBar(screen: {container: HTMLElement}): Locator {
  const bar = screen.container.querySelector<HTMLElement>('[data-page-bar]');
  if (bar === null) {
    throw new Error('The page has no bar.');
  }
  return page.elementLocator(bar);
}

/** Where each of the bar's controls starts and ends, outside its save status. */
function readControlEdges(bar: Element): readonly {left: number; right: number}[] {
  return [...bar.querySelectorAll('button, [role="radiogroup"]')]
    .filter(control => control.closest('[data-save-state]') === null)
    .map(control => {
      const {left, right} = control.getBoundingClientRect();
      return {left, right};
    });
}

/** @sideEffect Waits for the sheet's slide before a locator can scroll its controls. */
async function waitForPanel(dialog: Locator): Promise<void> {
  await vi.waitFor(() => {
    const element = dialog.element();
    expect(element.closest('[data-entering]')).toBeNull();
    expect(Math.abs(element.getBoundingClientRect().right - window.innerWidth)).toBeLessThan(
      EDGE_TOLERANCE_PX
    );
  });
}

/**
 * A notebook in this browser's store, a second tab that saves to it as an agent would, and a store whose
 * notices the test sends, as a host that hears an agent's save does.
 * @sideEffect Writes the browser's notebook store.
 */
async function createFollowedNotebook() {
  const agentTab = createBrowserStore();
  const {id} = await agentTab.create();
  const listeners = new Set<(change?: NotebookChange) => void>();
  const base = createBrowserStore();
  const store: NotebookStore = {
    ...base,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  const announce = (change: NotebookChange): void => {
    for (const listener of listeners) {
      listener(change);
    }
  };
  const saveAsAgent = async (
    title: string,
    change: (notebook: Notebook) => Notebook = notebook => notebook
  ): Promise<string> => {
    const latest = await agentTab.readSaved(id);
    if (latest === undefined) {
      throw new Error('The notebook is missing.');
    }
    const notebook = readNotebookFile(latest.text).notebook;
    if (notebook === undefined) {
      throw new Error('The notebook does not read.');
    }
    const answer = await agentTab.save(id, writeNotebookFile(change({...notebook, title})), latest.version);
    if (answer.kind !== 'saved') {
      throw new Error(`The agent's save was refused: ${answer.kind}.`);
    }
    return answer.version;
  };
  return {id, agentTab, store, announce, saveAsAgent};
}

/**
 * Types `text` at the end of the editor labelled `label`, once CodeMirror has replaced its stand-in.
 * @sideEffect Moves focus and types.
 */
async function typeAtEnd(label: string, text: string): Promise<void> {
  const editor = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>(`.cm-content[aria-label="${label}"]`);
    if (found === null) {
      throw new Error(`No editor labelled ${label} yet.`);
    }
    return found;
  });
  await userEvent.click(editor);
  await userEvent.keyboard('{ControlOrMeta>}{End}{/ControlOrMeta}');
  await userEvent.keyboard(text);
}

/** The CodeMirror view of cell `cellName`'s source, once it has replaced its stand-in. */
async function waitForView(cellName: string): Promise<EditorView> {
  return vi.waitFor(() => {
    const content = document.querySelector<HTMLElement>(
      `.cm-content[aria-label="Source of cell ${cellName}"]`
    );
    const view = content === null ? null : EditorView.findFromDOM(content);
    if (view === null) {
      throw new Error(`No editor for cell ${cellName} yet.`);
    }
    return view;
  });
}

/**
 * The editor on version A of the notebook under an install, with an agent that saves version B.
 * @sideEffect Renders the page.
 */
async function renderUnderInstall() {
  const followed = createFollowedHost({id: UNDER_ID, text: UNDER_TEXT, sandboxOrigin: SANDBOX_ORIGIN});
  const screen = await render(<Page host={followed.host} queryClient={new QueryClient()} id={UNDER_ID} />);
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  return {followed, screen};
}

/**
 * Opens Milo's count in the grid and types the draft over it, leaving the field open.
 * @sideEffect Moves focus and types.
 */
async function openGridDraft(screen: RenderResult): Promise<void> {
  await expect.element(screen.getByRole('grid', {name: 'Data of cell observations'})).toBeVisible();
  await userEvent.dblClick(readGridCount(screen));
  await userEvent.fill(screen.getByRole('textbox', {name: 'Value'}), GRID_DRAFT);
}

function readGridCount(screen: RenderResult): HTMLElement {
  const grid = screen.getByRole('grid', {name: 'Data of cell observations'}).element();
  const count = grid.querySelector<HTMLElement>('[data-row="0"][data-column="1"]');
  if (count === null) {
    throw new Error("The grid shows Milo's count.");
  }
  return count;
}

/**
 * Waits out several follows' quiet, and finds the agent's version still not installed.
 * @sideEffect Waits.
 */
async function expectHeldBack(screen: RenderResult): Promise<void> {
  await vi.advanceTimersByTimeAsync(FOLLOW_QUIET_MS * 3);
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toHaveValue(UNDER_A_TITLE);
}

/**
 * Opens the rename of cell `named` and types the draft name, leaving the field open.
 * @sideEffect Moves focus and types.
 */
async function openRenameDraft(screen: RenderResult): Promise<void> {
  await screen.getByRole('button', {name: 'Actions for cell named'}).click();
  await screen.getByRole('menuitem', {name: 'Rename', exact: true}).click();
  await userEvent.fill(screen.getByRole('textbox', {name: 'Cell name'}), DRAFT_NAME);
}

/** @sideEffect Waits for the store's saved notebook to hold `expected`'s title and each cell's source. */
async function expectSavedUnder(
  store: NotebookStore,
  expected: {readonly title: string; readonly cells: Readonly<Record<string, string>>}
): Promise<void> {
  await vi.waitFor(
    async () => {
      const saved = await store.readSaved(UNDER_ID);
      const notebook = saved === undefined ? undefined : readNotebookFile(saved.savedText).notebook;
      expect({
        title: notebook?.title,
        cells: Object.fromEntries(notebook?.cells.map(cell => [cell.name, cell.source]) ?? [])
      }).toEqual(expected);
    },
    {timeout: SAVE_DELAY_MS * 4}
  );
}

/** @sideEffect Waits for rendered notebook source. */
async function expectSourceContaining(locator: Locator, text: string): Promise<void> {
  await expect.poll(() => locator.element().textContent).toContain(text);
}

/** Each cell's box, by name, as the page lays it out. */
function readCellBoxes(root: Element): Record<string, Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>> {
  return Object.fromEntries(
    [...root.querySelectorAll<HTMLElement>('li[data-cell]')].map(cell => {
      const {x, y, width, height} = cell.getBoundingClientRect();
      return [cell.dataset.cell, {x, y, width, height}];
    })
  );
}
