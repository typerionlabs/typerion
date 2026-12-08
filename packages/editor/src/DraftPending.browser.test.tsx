import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {Button, SidePanel} from '@typerionlabs/ui';
import axe from 'axe-core';
import {useLayoutEffect, useState} from 'react';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {DraftPending} from '#/DraftPending.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {computeDraftHeadingKey} from '#/lib/draftHeading.ts';
import {NotebookHero} from '#/NotebookHero.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {SaveStatus} from '#/SaveStatus.tsx';
import {ShellContext} from '#/shellContext.ts';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {draftPanelChanged} from '#/state/dependencies.ts';
import {injectEditorStore, useEditorDispatch, useEditorStore} from '#/state/store.ts';
import type {ShellChrome} from '#/types/chrome.ts';
import type {EditorHost} from '#/types/host.ts';
import {DESKTOP_WIDTH, resizeViewport} from '#/viewport.fixture.ts';

/*
 * Constants.
 */

const TITLE = 'A remembered notebook';
const SOURCE = 'export const answer = 43;';
const RESERVED_EDIT_AGE_MS = 3 * 60 * 60 * 1000;

const SHUT_SHELL: ShellChrome = {
  isSidebarShown: false,
  isDrawerOpen: false,
  mode: 'column',
  toggleSidebar: () => undefined,
  closeDrawer: () => undefined
};

/** The bar controls a pending page and its loaded page both offer, by the name each reads as. */
const SHARED_BAR_CONTROLS = ['Show sidebar', 'Dark mode'] as const;

/** More tab stops than a pending page has before its bar's last control. */
const MAX_TAB_STOPS = 12;

/*
 * Tests.
 */

test('the pending notebook keeps the host panel and lets its close button retire the selection', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    slots: {
      pendingDraftPanel: ({draft, onClose}) => (
        <SidePanel title="Publish" isOpen onClose={onClose}>
          <span>{draft.notebookId}</span>
        </SidePanel>
      )
    }
  };
  const query = new QueryClient();
  onTestFinished(() => query.clear());
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <OpenHostPanel />
      <DraftPending notebookId={SAMPLE_ID} store={host.store} />
    </AppProvider>
  );
  const panel = screen.getByRole('region', {name: 'Publish', exact: true});
  await expect.element(panel).toBeVisible();
  await panel.getByRole('button', {name: 'Close panel'}).click();
  await expect.element(panel).not.toBeInTheDocument();
});

test.each(SHARED_BAR_CONTROLS)(
  'keyboard focus on the pending bar’s %s moves to the loaded bar’s own when the notebook opens',
  async name => {
    await resizeViewport(DESKTOP_WIDTH);
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const query = new QueryClient();
    onTestFinished(() => query.clear());
    const opening = {load: (): void => undefined};
    const takeLoad = (load: () => void): void => {
      opening.load = load;
    };
    const screen = await render(
      <AppProvider host={host} queryClient={query}>
        <ShellContext value={SHUT_SHELL}>
          <OpeningPage onLoad={takeLoad} store={host.store} />
        </ShellContext>
      </AppProvider>
    );
    const pendingControl = await tabTo(name);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    opening.load();
    const loadedControl = screen.getByRole('button', {name, exact: true});
    await expect.element(screen.getByRole('heading', {name: TITLE, exact: true})).toBeVisible();
    await expect.element(loadedControl).toHaveFocus();
    expect(loadedControl.element()).not.toBe(pendingControl);
    expect((await axe.run(screen.container)).violations).toEqual([]);
  }
);

test('keyboard focus on a pending bar control that renamed itself moves to the loaded control of its new name', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const query = new QueryClient();
  onTestFinished(() => query.clear());
  const opening = {load: (): void => undefined};
  const takeLoad = (load: () => void): void => {
    opening.load = load;
  };
  const screen = await render(
    <AppProvider host={host} queryClient={query}>
      <ShellContext value={SHUT_SHELL}>
        <OpeningPage onLoad={takeLoad} store={host.store} />
      </ShellContext>
    </AppProvider>
  );
  // The early shell names the toggle for the sidebar it found, and renames it as the sidebar hides.
  const toggle = screen.getByRole('button', {name: SIDEBAR_CHROME.openLabel, exact: true}).element();
  toggle.setAttribute('aria-label', SIDEBAR_CHROME.closeLabel);
  await tabTo(SIDEBAR_CHROME.closeLabel);
  toggle.setAttribute('aria-label', SIDEBAR_CHROME.openLabel);
  opening.load();
  await expect.element(screen.getByRole('heading', {name: TITLE, exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('button', {name: SIDEBAR_CHROME.openLabel, exact: true}))
    .toHaveFocus();
});

test.each(['unknown', 'confirmed'] as const)(
  'a %s save state paints no partial status while notebook text prepares',
  async phase => {
    await resizeViewport(DESKTOP_WIDTH);
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const query = new QueryClient();
    const host: EditorHost = {
      ...base,
      usePathname: () => base.paths.edit(SAMPLE_ID),
      notebookGroups: [
        {
          key: 'local',
          label: 'Browser',
          store: base.store,
          edit: base.paths.edit,
          ownerKey: undefined,
          initialNotebooks: [{id: SAMPLE_ID, title: TITLE, editedAt: Date.now()}]
        }
      ]
    };
    const container = document.createElement('div');
    onTestFinished(() => {
      container.remove();
      query.clear();
    });
    container.innerHTML = renderToString(
      <AppProvider host={host} queryClient={query}>
        <DraftPending
          notebookId={SAMPLE_ID}
          store={base.store}
          notebook={{title: TITLE, summary: ''}}
          saveState={phase === 'confirmed' ? {kind: 'saved'} : undefined}
        />
      </AppProvider>
    );
    document.body.append(container);
    const label = container.querySelector('[data-save-label]');
    const time = container.querySelector('[data-save-time="shown"]');
    expect(label?.checkVisibility({visibilityProperty: true}) ?? false).toBe(phase === 'confirmed');
    expect(time?.checkVisibility({visibilityProperty: true}) ?? false).toBe(phase === 'confirmed');
  }
);

test('a streamed pending page reserves a known edited line at its settled width before hydration', async () => {
  await resizeViewport(DESKTOP_WIDTH);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const store = {...base.store, keptListStorageKey: 'reserved-line-list'};
  const editedAt = Date.now() - RESERVED_EDIT_AGE_MS;
  const query = new QueryClient();
  const container = document.createElement('div');
  onTestFinished(() => {
    container.remove();
    query.clear();
    localStorage.removeItem('reserved-line-list');
  });
  localStorage.setItem('reserved-line-list', JSON.stringify([{id: SAMPLE_ID, title: TITLE, editedAt}]));
  container.innerHTML = renderToString(
    <AppProvider host={{...base, store}} queryClient={query}>
      <DraftPending notebookId={SAMPLE_ID} store={store} />
    </AppProvider>
  );
  const restoration = container.querySelector('script')!;
  const script = document.createElement('script');
  script.textContent = restoration.textContent;
  restoration.remove();
  document.body.append(container);
  expect(container.querySelector('[data-save-reserved]')).toBeNull();
  container.append(script);
  const reserved = container.querySelector('[data-save-reserved]');
  expect(reserved?.checkVisibility({visibilityProperty: true})).toBe(false);
  expect(container.querySelector('[data-save-state]')).toBeNull();
  const screen = await render(
    <AppProvider host={{...base, store}} queryClient={query}>
      <SaveStatus saveState={{kind: 'saved'}} notebookId={SAMPLE_ID} store={store} confirmedAt={editedAt} />
    </AppProvider>
  );
  const settled = screen.container.querySelector('[data-save-state="saved"]')!;
  expect(reserved!.lastElementChild!.getBoundingClientRect().width).toBe(
    settled.lastElementChild!.getBoundingClientRect().width
  );
});

test.each(['cached edit', 'cached preview', 'missing'] as const)(
  'a streamed pending page reveals its heading with %s cells only after restoring the snapshot',
  snapshot => {
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const store = {...base.store, draftSnapshotKey: 'pending-paint-test'};
    const host: EditorHost = {
      ...base,
      store,
      usePathname: () => base.paths.edit(SAMPLE_ID),
      notebookGroups: [
        {
          key: 'local',
          label: 'Browser',
          store,
          edit: base.paths.edit,
          ownerKey: undefined,
          initialNotebooks: [{id: SAMPLE_ID, title: TITLE, editedAt: 0}]
        }
      ]
    };
    const key = computeDraftHeadingKey(store, SAMPLE_ID)!;
    const query = new QueryClient();
    const container = document.createElement('div');
    onTestFinished(() => {
      container.remove();
      query.clear();
      sessionStorage.removeItem(key);
      sessionStorage.removeItem(`${key}:cells`);
    });
    container.innerHTML = renderToString(
      <AppProvider host={host} queryClient={query}>
        <Button size="sm" data-status-action>
          Try again
        </Button>
        <DraftPending notebookId={SAMPLE_ID} store={store} />
      </AppProvider>
    );
    const restoration = container.querySelector('script');
    if (restoration === null) {
      throw new Error('The pending page has no snapshot-restoring script.');
    }
    const source = restoration.textContent;
    restoration.remove();
    document.body.append(container);
    const heading = container.querySelector('h1')!;
    expect(heading.textContent).toBe(TITLE);
    expect(heading.checkVisibility({visibilityProperty: true})).toBe(false);
    if (snapshot !== 'missing') {
      sessionStorage.setItem(key, JSON.stringify({title: TITLE, summary: ''}));
      sessionStorage.setItem(
        `${key}:cells`,
        snapshot === 'cached edit'
          ? `<div><div data-check-status-row><p>No type errors</p></div><article>${SOURCE}</article></div>`
          : `<div><div><article>${SOURCE}</article></div></div>`
      );
    }
    const script = document.createElement('script');
    script.textContent = source;
    container.append(script);
    expect(heading.checkVisibility({visibilityProperty: true})).toBe(true);
    const cells = container.querySelector('[data-pending-cells]')!;
    expect(container.querySelector('[data-save-state]')).toBeNull();
    const placeholders = cells.nextElementSibling!;
    if (snapshot !== 'missing') {
      expect(cells.querySelector('article')?.textContent).toBe(SOURCE);
      const row = cells.firstElementChild!.firstElementChild!;
      if (snapshot === 'cached edit') {
        const action = container.querySelector('[data-status-action]')!;
        expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(
          action.getBoundingClientRect().height
        );
      } else {
        expect(row.getBoundingClientRect().height).toBe(
          cells.querySelector('article')!.getBoundingClientRect().height
        );
      }
      expect(placeholders.checkVisibility({visibilityProperty: true})).toBe(false);
    } else {
      expect(placeholders.checkVisibility({visibilityProperty: true})).toBe(true);
    }
  }
);

test.each(['denied', 'revoked'] as const)(
  'a %s snapshot cannot expose private notebook content',
  admission => {
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const store = {
      ...base.store,
      draftSnapshotKey: 'private-pending-paint',
      keptListStorageKey: 'private-pending-list',
      snapshotAdmissionScript: '(() => localStorage.getItem("pending-admission") === "allowed")'
    };
    const key = computeDraftHeadingKey(store, SAMPLE_ID)!;
    const query = new QueryClient();
    const container = document.createElement('div');
    onTestFinished(() => {
      container.remove();
      query.clear();
      sessionStorage.removeItem(key);
      sessionStorage.removeItem(`${key}:cells`);
      localStorage.removeItem('pending-admission');
      localStorage.removeItem('private-pending-list');
    });
    sessionStorage.setItem(key, JSON.stringify({title: TITLE, summary: 'Private summary'}));
    sessionStorage.setItem(`${key}:cells`, `<article>${SOURCE}</article>`);
    localStorage.setItem('pending-admission', admission === 'denied' ? 'denied' : 'allowed');
    localStorage.setItem(
      'private-pending-list',
      JSON.stringify([{id: SAMPLE_ID, title: TITLE, editedAt: Date.now()}])
    );
    container.innerHTML = renderToString(
      <AppProvider host={{...base, store}} queryClient={query}>
        <DraftPending notebookId={SAMPLE_ID} store={store} />
      </AppProvider>
    );
    expect(container.textContent?.replace(container.querySelector('script')!.textContent, '')).not.toContain(
      TITLE
    );
    const script = document.createElement('script');
    script.textContent = container.querySelector('script')!.textContent;
    container.querySelector('script')!.remove();
    document.body.append(container);
    container.append(script);
    if (admission === 'revoked') {
      expect(container.querySelector('h1')!.textContent).toBe(TITLE);
      expect(container.querySelector('[data-pending-cells]')!.textContent).toContain(SOURCE);
      expect(container.querySelector('[data-save-state]')).toBeNull();
      localStorage.setItem('pending-admission', 'denied');
      window.dispatchEvent(new StorageEvent('storage', {key: 'pending-admission'}));
    }
    expect(container.querySelector('h1')!.textContent).not.toContain(TITLE);
    expect(container.querySelector('[data-pending-cells]')!.textContent).not.toContain(SOURCE);
    expect(container.querySelector('[data-save-state]')).toBeNull();
  }
);

test.each([
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'}
])('known empty headings retain their first frame at $width px in $theme', async ({width, theme}) => {
  await page.viewport(width, 900);
  document.documentElement.classList.add(theme);
  onTestFinished(() => document.documentElement.classList.remove(theme));
  for (const source of ['notebook', 'snapshot'] as const) {
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const store = {...base.store, draftSnapshotKey: 'empty-heading-paint'};
    const key = computeDraftHeadingKey(store, SAMPLE_ID)!;
    const query = new QueryClient();
    const container = document.createElement('div');
    const notebook = {title: '', summary: ''};
    sessionStorage.setItem(key, JSON.stringify(notebook));
    container.innerHTML = renderToString(
      <AppProvider host={{...base, store}} queryClient={query}>
        <DraftPending
          notebookId={SAMPLE_ID}
          store={store}
          notebook={source === 'notebook' ? notebook : undefined}
        />
      </AppProvider>
    );
    const restoration = container.querySelector('script');
    const script = document.createElement('script');
    script.textContent = restoration?.textContent ?? '';
    restoration?.remove();
    document.body.append(container);
    container.append(script);
    const opening = container.querySelector('h1')!.closest('header')!.parentElement!;
    const sampling = {isActive: true, frames: [] as readonly string[]};
    const sample = (): void => {
      if (!sampling.isActive) {
        return;
      }
      sampling.frames = [...sampling.frames, readHeadingFrame(opening)];
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    try {
      await nextFrame();
      const screen = await render(
        <NotebookHero {...notebook} onTitleChange={() => undefined} onSummaryChange={() => undefined} />,
        {container: opening}
      );
      await nextFrame();
      await nextFrame();
      sampling.isActive = false;
      expect(sampling.frames, source).toEqual(sampling.frames.map(() => readHeadingFrame(opening)));
      await screen.unmount();
    } finally {
      sampling.isActive = false;
      container.remove();
      query.clear();
      sessionStorage.removeItem(key);
    }
  }
});

/*
 * Helpers.
 */

/** @sideEffect Reads the visible heading's ink and layout. */
function readHeadingFrame(root: HTMLElement): string {
  return JSON.stringify(
    ['h1', 'p'].map(selector => {
      const line = root.querySelector(
        `${selector} textarea, ${selector} [data-pending-${selector === 'h1' ? 'title' : 'summary'}]`
      )!;
      const box = line.getBoundingClientRect();
      const isField = line instanceof HTMLTextAreaElement;
      return {
        text: isField ? line.placeholder : line.textContent,
        color: getComputedStyle(line, isField ? '::placeholder' : undefined).color,
        box: [box.x, box.y, box.width, box.height]
      };
    })
  );
}

/** @sideEffect Advances the frame sampler. */
function nextFrame(): Promise<void> {
  const {promise, resolve} = createDeferred<void>();
  requestAnimationFrame(() => resolve());
  return promise;
}

/** Its pending page until the load it hands `onLoad` runs, then the loaded page in its place. */
function OpeningPage({onLoad, store}: {onLoad: (load: () => void) => void; store: EditorHost['store']}) {
  const [isLoaded, setIsLoaded] = useState(false);
  useLayoutEffect(() => {
    onLoad(() => setIsLoaded(true));
  }, [onLoad]);
  if (!isLoaded) {
    return <DraftPending notebookId={SAMPLE_ID} store={store} />;
  }
  return (
    <PageFrame title={TITLE} heading={<h1>{TITLE}</h1>}>
      <p>{SOURCE}</p>
    </PageFrame>
  );
}

/** @sideEffect Presses Tab until the named control has focus. */
async function tabTo(name: string): Promise<Element> {
  for (let stop = 0; stop < MAX_TAB_STOPS; stop++) {
    await userEvent.keyboard('{Tab}');
    const active = document.activeElement;
    if (active !== null && (active.getAttribute('aria-label') ?? active.textContent).includes(name)) {
      return active;
    }
  }
  throw new Error(`Tab never reached ${name}.`);
}

function OpenHostPanel() {
  const store = useEditorStore();
  const dispatch = useEditorDispatch();
  useLayoutEffect(() => {
    injectEditorStore(store);
    dispatch(draftPanelChanged('host'));
  }, [store, dispatch]);
  return null;
}
