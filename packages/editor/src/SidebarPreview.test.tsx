import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {laptopGlyph} from '@typerionlabs/ui';
import {lazy} from 'react';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {DeferredShell} from '#/DeferredShell.tsx';
import type {DeferredSidebarProps} from '#/DeferredShell.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarPreview} from '#/SidebarPreview.tsx';
import {SidebarToggle} from '#/SidebarToggle.tsx';

/*
 * Tests.
 */

test('cached native links keep their names, keyboard reach and boxes when the full sidebar takes over', async () => {
  const previous = {width: window.innerWidth, height: window.innerHeight};
  const choice = document.documentElement.dataset.sidebar;
  const stored = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  localStorage.setItem(SIDEBAR_CHROME.storageKey, 'closed');
  const script = document.createElement('script');
  script.textContent = SHELL_SCRIPT;
  document.head.append(script);
  script.remove();
  await page.viewport(1280, 900);
  document.documentElement.dataset.sidebar = 'closed';
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const notebooks = ['Orbital observations', 'Field notes', '<b>Literal title</b>'].map((title, index) => ({
    id: String(index),
    title,
    editedAt: 1
  }));
  const group = {
    key: 'local',
    label: 'Local notebooks',
    glyph: laptopGlyph,
    info: 'Kept in this browser.',
    edit: base.paths.edit
  };
  const host = {
    ...base,
    notebookGroups: [
      {
        ...group,
        ownerKey: undefined,
        store: {...base.store, list: async () => notebooks, readKeptList: () => notebooks}
      }
    ]
  };
  const query = new QueryClient();
  const layout = {shift: 0};
  const observer = new PerformanceObserver(list => {
    layout.shift += list
      .getEntries()
      .reduce((sum, entry) => sum + (entry as PerformanceEntry & {value: number}).value, 0);
  });
  onTestFinished(async () => {
    observer.disconnect();
    query.clear();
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
  function Sidebar(props: DeferredSidebarProps) {
    return (
      <AppProvider host={host} queryClient={query}>
        <AppShell currentId={undefined} sidebarMount={props}>
          {undefined}
        </AppShell>
      </AppProvider>
    );
  }
  const pending = createDeferred<{default: typeof Sidebar}>();
  const screen = await render(
    <DeferredShell
      Sidebar={lazy(() => pending.promise)}
      Script={Script}
      sidebarPreview={<SidebarPreview groups={[{...group, notebooks}]} />}
    >
      <main>
        <header data-page-bar>
          <SidebarToggle placement="page" />
        </header>
        Reader
      </main>
    </DeferredShell>
  );
  await screen.getByRole('button', {name: 'Open sidebar', exact: true}).click();
  const sidebar = screen.getByRole('navigation', {name: 'Your notebooks'});
  sidebar.getByRole('button', {name: 'Close sidebar', exact: true}).element().focus();
  await userEvent.keyboard('{Tab}');
  await expect.element(sidebar.getByRole('link', {name: notebooks[0]!.title, exact: true})).toHaveFocus();
  await expect
    .element(sidebar.getByRole('link', {name: notebooks[2]!.title, exact: true}))
    .toHaveAttribute('href', base.paths.edit('2'));
  expect(sidebar.element().querySelector('b')).toBeNull();
  const before = readBoxes(sidebar.element());
  observer.observe({type: 'layout-shift'});
  pending.resolve({default: Sidebar});
  await expect.element(sidebar.getByRole('button', {name: 'New notebook', exact: true})).toBeVisible();
  await expect.element(sidebar.getByRole('link', {name: notebooks[2]!.title, exact: true})).toBeVisible();
  const after = readBoxes(sidebar.element());
  expect(after).toHaveLength(before.length);
  for (const [index, box] of before.entries()) {
    for (const axis of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(box[axis] - after[index]![axis]), `box ${index} ${axis}`).toBeLessThanOrEqual(1);
    }
  }
  const painted = createDeferred<void>();
  requestAnimationFrame(() => requestAnimationFrame(() => painted.resolve()));
  await painted.promise;
  observer.disconnect();
  expect(layout.shift).toBe(0);
});

/*
 * Helpers.
 */

function Script({children}: {children: string}) {
  return <script dangerouslySetInnerHTML={{__html: children}} />;
}

function readBoxes(sidebar: Element): DOMRect[] {
  return [...sidebar.querySelectorAll('section > div:first-child, section li, section li > a')].map(element =>
    element.getBoundingClientRect()
  );
}
