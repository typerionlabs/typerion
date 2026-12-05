import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {windowGlyph} from '@typerionlabs/ui';
import {hoverMouse} from '@typerionlabs/ui/testing/pointer';
import {lazy} from 'react';
import {renderToString} from 'react-dom/server';
import {beforeAll, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp, page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {DeferredShell} from '#/DeferredShell.tsx';
import type {DeferredSidebarProps} from '#/DeferredShell.tsx';
import {createMemoryHost, SAMPLE_OPENING} from '#/host.fixture.ts';
import {SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const DESKTOP = {width: 1280, height: 900};

/*
 * Tests.
 */

beforeAll(() => {
  const script = document.createElement('script');
  script.textContent = SHELL_SCRIPT;
  document.head.appendChild(script);
  script.remove();
});

test('the server keeps sidebar contents outside the reader render', () => {
  const load = vi.fn(async () => ({default: Sidebar}));
  renderToString(
    <DeferredShell Sidebar={lazy(load)} Script={Script}>
      <header data-page-bar>
        <SidebarToggle />
      </header>
      <h1>Tides</h1>
    </DeferredShell>
  );
  expect(load).not.toHaveBeenCalled();
});

test.each(['pointer', 'keyboard'] as const)(
  'a %s press before the sidebar is ready opens it with a skeleton until its contents arrive',
  async input => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    const stored = localStorage.getItem(SIDEBAR_CHROME.storageKey);
    const choice = document.documentElement.dataset.sidebar;
    onTestFinished(async () => {
      await page.viewport(previous.width, previous.height);
      if (stored === null) {
        localStorage.removeItem(SIDEBAR_CHROME.storageKey);
      } else {
        localStorage.setItem(SIDEBAR_CHROME.storageKey, stored);
      }
      if (choice === undefined) {
        delete document.documentElement.dataset.sidebar;
      } else {
        document.documentElement.dataset.sidebar = choice;
      }
    });
    await page.viewport(DESKTOP.width, DESKTOP.height);
    localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    document.documentElement.dataset.sidebar = 'closed';
    const pending = createDeferred<{default: typeof Sidebar}>();
    const screen = await render(
      <DeferredShell Sidebar={lazy(() => pending.promise)} Script={Script}>
        <header data-page-bar>
          <SidebarToggle />
        </header>
      </DeferredShell>
    );
    const trigger = screen.getByRole('button', {name: 'Show sidebar', exact: true});
    if (input === 'keyboard') {
      trigger.element().focus();
      await userEvent.keyboard('{Enter}');
    } else {
      await trigger.click();
    }
    const sidebar = screen.getByRole('navigation', {name: 'Your notebooks'});
    await expect.element(sidebar).toBeVisible();
    const status = sidebar.getByRole('status');
    await expect.element(status).toHaveTextContent('Opening sidebar…');
    expect(status.element().getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect.element(sidebar.getByRole('button', {name: 'New notebook'})).toBeVisible();
    pending.resolve({default: Sidebar});
    await expect.element(sidebar.getByRole('button', {name: 'New notebook'})).toBeVisible();
    await expect.element(status).not.toBeInTheDocument();
    if (input === 'keyboard') {
      await expect.element(sidebar.getByRole('button', {name: 'Hide sidebar', exact: true})).toHaveFocus();
    }
  }
);

test.each(['new', 'open'] as const)(
  'an early %s action runs once when the deferred host arrives',
  async action => {
    const previous = document.documentElement.dataset.sidebar;
    document.documentElement.dataset.sidebar = 'open';
    await page.viewport(DESKTOP.width, DESKTOP.height);
    const store = createBrowserStore();
    const created = vi.spyOn(store, 'create');
    const host = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
    const navigate = vi.spyOn(host, 'navigate');
    const query = new QueryClient();
    onTestFinished(async () => {
      query.clear();
      if (previous === undefined) {
        delete document.documentElement.dataset.sidebar;
      } else {
        document.documentElement.dataset.sidebar = previous;
      }
      for (const result of created.mock.results) {
        if (result.type === 'return') {
          await store.remove((await result.value).id);
        }
      }
    });
    function LoadedSidebar(props: DeferredSidebarProps) {
      return (
        <AppProvider host={host} queryClient={query}>
          <AppShell currentId={undefined} sidebarMount={props}>
            {undefined}
          </AppShell>
        </AppProvider>
      );
    }
    const pending = createDeferred<{default: typeof LoadedSidebar}>();
    const screen = await render(
      <DeferredShell Sidebar={lazy(() => pending.promise)} Script={Script}>
        {undefined}
      </DeferredShell>
    );
    const sidebar = screen.getByRole('navigation', {name: 'Your notebooks', exact: true});
    if (action === 'new') {
      await sidebar.getByRole('button', {name: 'New notebook', exact: true}).click();
    } else {
      await userEvent.upload(
        sidebar.getByRole('button', {name: 'Open notebook', exact: true}),
        new File([SAMPLE_OPENING.text], 'sample.typerion.md', {type: 'text/markdown'})
      );
    }
    expect(created).not.toHaveBeenCalled();
    pending.resolve({default: LoadedSidebar});
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(created).toHaveBeenCalledOnce();
    const result = created.mock.results[0];
    if (result?.type !== 'return') {
      throw new Error('The early action did not create its notebook.');
    }
    const {id} = await result.value;
    expect(navigate).toHaveBeenCalledWith(host.paths.edit(id));
    const opened = await store.open(id);
    if (action === 'open') {
      expect(readNotebookFile(opened!.text).notebook).toEqual(readNotebookFile(SAMPLE_OPENING.text).notebook);
    }
  }
);

test.each(['hover', 'focus', 'touch', 'idle', 'pending-dialog'] as const)(
  '%s prepares the sidebar without docking it or moving the reader',
  async intent => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    const choice = document.documentElement.dataset.sidebar;
    const stored = localStorage.getItem(SIDEBAR_CHROME.storageKey);
    const idle: {run?: IdleRequestCallback} = {};
    vi.spyOn(window, 'requestIdleCallback').mockImplementation(callback => {
      idle.run = callback;
      return 1;
    });
    vi.spyOn(window, 'cancelIdleCallback').mockImplementation(() => undefined);
    onTestFinished(async () => {
      vi.restoreAllMocks();
      await page.viewport(previous.width, previous.height);
      if (stored === null) {
        localStorage.removeItem(SIDEBAR_CHROME.storageKey);
      } else {
        localStorage.setItem(SIDEBAR_CHROME.storageKey, stored);
      }
      if (choice === undefined) {
        delete document.documentElement.dataset.sidebar;
      } else {
        document.documentElement.dataset.sidebar = choice;
      }
    });
    await page.viewport(DESKTOP.width, DESKTOP.height);
    localStorage.setItem(SIDEBAR_CHROME.storageKey, 'closed');
    document.documentElement.dataset.sidebar = 'closed';
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const list = vi.spyOn(host.store, 'list');
    const SidebarContents = lazy(async () => ({
      default: (props: DeferredSidebarProps) => (
        <AppProvider host={host} queryClient={new QueryClient()}>
          <AppShell currentId={undefined} sidebarMount={props}>
            {undefined}
          </AppShell>
        </AppProvider>
      )
    }));
    const drawShell = (preparation: 'deferred' | 'requested') => (
      <DeferredShell Sidebar={SidebarContents} Script={Script} prepareHost={preparation === 'requested'}>
        <header data-page-bar>
          <SidebarToggle />
        </header>
        <input aria-label="Reader note" />
      </DeferredShell>
    );
    const screen = await render(drawShell('deferred'));
    const note = screen.getByRole('textbox', {name: 'Reader note'});
    await userEvent.hover(note);
    const before = note.element().getBoundingClientRect().toJSON();
    const trigger = screen.getByRole('button', {name: 'Show sidebar', exact: true});
    if (intent === 'hover') {
      await hoverMouse(trigger.element());
    } else if (intent === 'focus') {
      trigger.element().focus();
    } else if (intent === 'touch') {
      trigger.element().dispatchEvent(new Event('touchstart', {bubbles: true}));
    } else if (intent === 'idle') {
      await vi.waitFor(() => expect(idle.run).toBeDefined());
      idle.run!({didTimeout: false, timeRemaining: () => 50});
    } else if (intent === 'pending-dialog') {
      await screen.rerender(drawShell('requested'));
    }
    await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
    const sidebar = screen.getByRole('navigation', {name: 'Your notebooks', includeHidden: true});
    expect(document.documentElement.dataset.sidebar).toBe('closed');
    expect(note.element().getBoundingClientRect().toJSON()).toEqual(before);
    if (intent === 'hover') {
      await expect.element(sidebar).toBeVisible();
      await expect.element(sidebar).not.toHaveAttribute('aria-hidden');
      expect(document.documentElement.hasAttribute('data-sidebar-peek')).toBe(true);
    } else {
      await expect.element(sidebar).not.toBeVisible();
    }
    if (intent === 'focus') {
      await userEvent.keyboard('{Enter}');
    } else {
      await hoverMouse(trigger.element());
      await trigger.click();
    }
    await expect.element(sidebar.getByRole('button', {name: 'New notebook'})).toBeVisible();
    await expect.element(sidebar.getByRole('status')).not.toBeInTheDocument();
    if (intent === 'focus') {
      await expect.element(sidebar.getByRole('button', {name: 'Hide sidebar', exact: true})).toHaveFocus();
      note.element().focus();
      await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
      await expect.element(sidebar).not.toBeVisible();
      await expect.element(note).toHaveFocus();
    }
  }
);

test('opening the deferred sidebar keeps the reader mounted and hands the drawer to the app', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  const choice = document.documentElement.dataset.sidebar;
  onTestFinished(async () => {
    await page.viewport(previous.width, previous.height);
    if (choice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = choice;
    }
  });
  await page.viewport(390, 844);
  document.documentElement.dataset.sidebar = 'closed';
  const screen = await render(
    <DeferredShell Sidebar={lazy(async () => ({default: Sidebar}))} Script={Script}>
      <main>
        <header data-page-bar>
          <SidebarToggle />
        </header>
        <input aria-label="Reader note" defaultValue="Keep this" />
      </main>
    </DeferredShell>
  );
  const input = screen.getByRole('textbox', {name: 'Reader note'}).element();
  await userEvent.click(screen.getByRole('button', {name: 'Show sidebar', exact: true}));
  const drawer = page.getByRole('dialog', {name: 'Your notebooks', exact: true});
  await expect.element(drawer).toBeVisible();
  await expect.element(drawer.getByRole('button', {name: 'New notebook', exact: true})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', {name: 'Reader note'}).element()).toBe(input);
  await expect.element(screen.getByRole('button', {name: 'Show sidebar', exact: true})).toHaveFocus();
});

test.each(['default', 'grouped'] as const)(
  '%s pending sidebar boxes match the header, actions, label and three loaded rows within one pixel',
  async grouping => {
    const previous = {width: window.innerWidth, height: window.innerHeight};
    const choice = document.documentElement.dataset.sidebar;
    const stored = localStorage.getItem(SIDEBAR_CHROME.storageKey);
    onTestFinished(async () => {
      await page.viewport(previous.width, previous.height);
      if (stored === null) {
        localStorage.removeItem(SIDEBAR_CHROME.storageKey);
      } else {
        localStorage.setItem(SIDEBAR_CHROME.storageKey, stored);
      }
      if (choice === undefined) {
        delete document.documentElement.dataset.sidebar;
      } else {
        document.documentElement.dataset.sidebar = choice;
      }
    });
    await page.viewport(DESKTOP.width, DESKTOP.height);
    localStorage.setItem(SIDEBAR_CHROME.storageKey, 'closed');
    document.documentElement.dataset.sidebar = 'closed';
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const summaries = ['One', 'Two', 'Three'].map(title => ({id: title, title, editedAt: 1}));
    const store = {...base.store, list: async () => summaries, readKeptList: () => summaries};
    const host: EditorHost = {
      ...base,
      store,
      notebookGroups:
        grouping === 'grouped'
          ? [
              {
                key: 'local',
                label: 'Browser',
                glyph: windowGlyph,
                info: 'Kept only in this browser.',
                store,
                edit: base.paths.edit,
                ownerKey: undefined
              }
            ]
          : undefined
    };
    const query = new QueryClient();
    onTestFinished(() => query.clear());
    function LoadedSidebar(props: DeferredSidebarProps) {
      return (
        <AppProvider host={host} queryClient={query}>
          <AppShell currentId={undefined} sidebarMount={props}>
            {undefined}
          </AppShell>
        </AppProvider>
      );
    }
    const pending = createDeferred<{default: typeof LoadedSidebar}>();
    const screen = await render(
      <DeferredShell Sidebar={lazy(() => pending.promise)} Script={Script}>
        <main>
          <header data-page-bar>
            <SidebarToggle />
          </header>
          Reader
        </main>
      </DeferredShell>
    );
    await screen.getByRole('button', {name: 'Show sidebar', exact: true}).click();
    const sidebar = screen.getByRole('navigation', {name: 'Your notebooks'});
    expect(sidebar.getByRole('heading').query()).toBeNull();
    const before = readSidebarBoxes(sidebar.element());
    const pendingRow = sidebar.element().querySelector('li')!;
    const rowBox = pendingRow.getBoundingClientRect();
    await cdp().send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: rowBox.x + rowBox.width / 2,
      y: rowBox.y + rowBox.height / 2
    });
    expect(pendingRow.matches(':hover')).toBe(false);
    expect(getComputedStyle(pendingRow).backgroundImage).toBe('none');
    expect(sidebar.element().querySelector('[data-sidebar-pending]')?.closest('[inert]')).not.toBeNull();
    pending.resolve({default: LoadedSidebar});
    await expect.element(sidebar.getByRole('link', {name: 'Three', exact: true})).toBeVisible();
    const after = readSidebarBoxes(sidebar.element());
    expect(before).toHaveLength(after.length);
    for (const [index, box] of before.entries()) {
      const next = after[index]!;
      for (const axis of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(box[axis] - next[axis]), `box ${index} ${axis}`).toBeLessThanOrEqual(1);
      }
    }
  }
);

/*
 * Helpers.
 */

function Sidebar(props: DeferredSidebarProps) {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  return (
    <AppProvider host={host} queryClient={new QueryClient()}>
      <AppShell currentId={undefined} sidebarMount={props}>
        {undefined}
      </AppShell>
    </AppProvider>
  );
}

function Script({children}: {children: string}) {
  return <script dangerouslySetInnerHTML={{__html: children}} />;
}

function readSidebarBoxes(sidebar: Element): DOMRect[] {
  const children = [...sidebar.children].filter(child => child.getAttribute('role') !== 'status');
  const section = sidebar.querySelector('section')!;
  const heading = section.querySelector('h2')!;
  return [
    children[0]!,
    children[0]!.querySelector('svg')!,
    children[0]!.querySelector('svg + span')!,
    children[1]!,
    heading.parentElement?.tagName === 'DIV' ? heading.parentElement : heading,
    ...section.querySelectorAll('li'),
    children.at(-1)!
  ].map(element => element.getBoundingClientRect());
}
