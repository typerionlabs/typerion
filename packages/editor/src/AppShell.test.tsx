import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {readNotebookFile} from '@typerionlabs/format';
import {LinkProvider, NavigationProgress} from '@typerionlabs/ui';
import {hoverMouse, moveMouse} from '@typerionlabs/ui/testing/pointer';
import {act, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider, useApp} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {createMemoryHost, OTHER_ID, SAMPLE_ID, SAMPLE_OPENING} from '#/host.fixture.ts';
import {NavigationPending} from '#/NavigationPending.tsx';
import {PageFrame} from '#/PageFrame.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const DESKTOP = {width: 1280, height: 900};
const PHONE = {width: 390, height: 844};
const IMPORTED_ID = 'imported';

/**
 * A desktop point clear of the page bar's sidebar toggle. An earlier test's click leaves the mouse on
 * that toggle, and a toggle drawn under a resting mouse peeks the closed sidebar, as hovering it does.
 */
const AWAY_FROM_TOGGLE = {x: DESKTOP.width / 2, y: DESKTOP.height - 1};

/*
 * Tests.
 */

test.for(['core', 'extended'] as const)(
  '%s notebook status and menu share one unmoving end slot',
  async kind => {
    await prepareShell(DESKTOP, 'open');
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const host: EditorHost = {
      ...base,
      slots: kind === 'extended' ? {notebookMenuActions: () => []} : undefined,
      notebookGroups: [
        {
          key: 'account',
          label: 'Cloud',
          ownerKey: undefined,
          edit: base.paths.edit,
          store: base.store,
          initialNotebooks: [
            {
              id: SAMPLE_ID,
              title: 'Published notebook',
              editedAt: 0,
              status: {label: 'Published.', tone: 'accent'}
            }
          ]
        }
      ]
    };
    const screen = await render(<GroupedShell host={host} queryClient={new QueryClient()} />);
    const link = screen.getByRole('link', {name: 'Published notebook', exact: true});
    const menu = screen.getByRole('button', {name: 'More for Published notebook', includeHidden: true});
    await expect.element(link).toBeVisible();
    await userEvent.hover(screen.getByText('The chosen notebook is open.'));
    const dot = screen.container.querySelector<HTMLElement>('[data-tone]');
    if (dot === null) {
      throw new Error('The notebook status dot did not mount.');
    }
    const dotBounds = dot.getBoundingClientRect();
    const menuBounds = menu.element().getBoundingClientRect();
    expect(dotBounds.x + dotBounds.width / 2).toBeCloseTo(menuBounds.x + menuBounds.width / 2, 1);
    expect(dotBounds.y + dotBounds.height / 2).toBeCloseTo(menuBounds.y + menuBounds.height / 2, 1);
    const linkBounds = link.element().getBoundingClientRect();
    await userEvent.hover(link);
    await expect.element(menu).toBeVisible();
    await expect.element(dot).not.toBeVisible();
    expect(link.element().getBoundingClientRect().toJSON()).toEqual(linkBounds.toJSON());
    expect(menu.element().getBoundingClientRect().toJSON()).toEqual(menuBounds.toJSON());
  }
);

test('initial group rows render without a mount fetch, then follow store changes', async () => {
  await prepareShell(DESKTOP, 'open');
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const initialNotebooks = [{id: SAMPLE_ID, title: 'Already loaded', editedAt: 0}];
  const list = vi.fn(async () => [{id: SAMPLE_ID, title: 'Updated notebook', editedAt: 1}]);
  const listeners = new Set<() => void>();
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {
        key: 'seeded',
        label: 'Seeded',
        ownerKey: undefined,
        edit: base.paths.edit,
        initialNotebooks,
        store: {
          ...base.store,
          list,
          subscribe: listener => {
            listeners.add(listener);
            return () => {
              listeners.delete(listener);
            };
          }
        }
      }
    ]
  };
  const screen = await render(<GroupedShell host={host} queryClient={new QueryClient()} />);
  await expect.element(screen.getByRole('link', {name: 'Already loaded', exact: true})).toBeVisible();
  expect(list).not.toHaveBeenCalled();
  await act(async () => {
    for (const listener of listeners) {
      listener();
    }
  });
  await expect.element(screen.getByRole('link', {name: 'Updated notebook', exact: true})).toBeVisible();
});

test.each([DESKTOP, PHONE])(
  'a pending page keeps its existing shell responsive after completion at $width px',
  async viewport => {
    await prepareShell(viewport, 'closed');
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const queryClient = new QueryClient();
    const draw = (phase: 'pending' | 'ready') => (
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={undefined}>
          {phase === 'pending' ? (
            <NavigationPending />
          ) : (
            <PageFrame title="Ready">
              <p>The notebook is ready.</p>
            </PageFrame>
          )}
        </AppShell>
      </AppProvider>
    );
    const screen = await render(draw('pending'));
    await screen.rerender(draw('ready'));
    const opener = screen.getByRole('button', {name: 'Show sidebar', exact: true});
    await hoverMouse(opener.element());
    await opener.click();
    const role = viewport === PHONE ? 'dialog' : 'navigation';
    await expect.element(screen.getByRole(role, {name: 'Your notebooks', exact: true})).toBeVisible();
  }
);

test.each([{width: 1440, height: 960}, PHONE])(
  'floating navigation centers on the main area through sidebar changes at $width px',
  async viewport => {
    await prepareShell(viewport, 'closed');
    await moveMouse(AWAY_FROM_TOGGLE);
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const screen = await render(
      <AppProvider host={host} queryClient={new QueryClient()}>
        <AppShell currentId={undefined}>
          <NavigationPending />
        </AppShell>
      </AppProvider>
    );
    const progress = screen.getByRole('status', {name: 'Loading…', exact: true});
    await expect.element(progress).toHaveTextContent('Loading…');
    const readDrift = (): number => {
      const notice = progress.element().getBoundingClientRect();
      const main = screen.getByRole('main').element().getBoundingClientRect();
      return Math.abs(notice.x + notice.width / 2 - (main.x + main.width / 2));
    };
    await expect.poll(readDrift).toBeLessThanOrEqual(1);
    const show = screen.getByRole('button', {name: 'Show sidebar', exact: true});
    if (viewport !== PHONE) {
      await hoverMouse(show.element());
      await expect.element(document.documentElement).toHaveAttribute('data-sidebar-peek', '');
      await expect.poll(readDrift).toBeLessThanOrEqual(1);
    }
    await show.click();
    await expect.poll(readDrift).toBeLessThanOrEqual(1);
    if (viewport === PHONE) {
      await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();
      const notice = progress.element().getBoundingClientRect();
      expect(Math.abs(notice.x + notice.width / 2 - innerWidth / 2)).toBeLessThanOrEqual(1);
      await userEvent.keyboard('{Escape}');
      await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).not.toBeInTheDocument();
    } else {
      const resize = screen.getByRole('separator', {name: 'Resize sidebar'});
      resize.element().focus();
      for (const [key, width] of [
        ['{End}', '420'],
        ['{Home}', '232']
      ] as const) {
        await userEvent.keyboard(key);
        await expect.element(resize).toHaveAttribute('aria-valuenow', width);
        await expect.poll(readDrift).toBeLessThanOrEqual(1);
      }
      await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
    }
    await expect.element(show).toBeVisible();
    await expect.poll(readDrift).toBeLessThanOrEqual(1);
  }
);

test.each(['hidden', 'suspended'] as const)(
  'a notice centers on the viewport when a shell is %s',
  async state => {
    await prepareShell(DESKTOP, 'open');
    const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const screen = await render(
      <>
        <div hidden={state === 'hidden'} style={state === 'suspended' ? {display: 'none'} : undefined}>
          <AppProvider host={host} queryClient={new QueryClient()}>
            <AppShell currentId={undefined}>{undefined}</AppShell>
          </AppProvider>
        </div>
        <NavigationProgress />
      </>
    );
    const progress = screen.getByRole('status', {name: 'Loading…', exact: true}).element();
    const box = progress.getBoundingClientRect();
    expect(Math.abs(box.x + box.width / 2 - innerWidth / 2)).toBeLessThanOrEqual(1);
  }
);

test('button and shortcut sidebar choices survive a fresh shell', async () => {
  await prepareShell(DESKTOP, 'closed');
  await moveMouse(AWAY_FROM_TOGGLE);
  const screen = await render(<ShellPage currentId={undefined} />);
  const sidebar = screen.getByRole('navigation', {name: 'Your notebooks', includeHidden: true});
  await expect.element(sidebar).not.toBeVisible();
  const opener = screen.getByRole('button', {name: 'Show sidebar', exact: true});
  await hoverMouse(opener.element());
  await opener.click();
  await expect.element(sidebar).toBeVisible();
  delete document.documentElement.dataset.sidebar;
  await screen.rerender(<ShellPage key="reopened" currentId={undefined} />);
  await expect.poll(() => sidebar.element().checkVisibility({visibilityProperty: true})).toBe(true);
  await userEvent.keyboard('{ControlOrMeta>}b{/ControlOrMeta}');
  await expect.element(sidebar).not.toBeVisible();
  await moveMouse(AWAY_FROM_TOGGLE);
  delete document.documentElement.dataset.sidebar;
  await screen.rerender(<ShellPage key="reclosed" currentId={undefined} />);
  await expect.poll(() => sidebar.element().checkVisibility({visibilityProperty: true})).toBe(false);
});

test('opening a saved notebook retires the phone drawer across distinct route shells', async () => {
  await prepareShell(PHONE, 'closed');
  const screen = await render(<RoutedPage />);
  await screen.getByRole('button', {name: 'Show sidebar'}).click();
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await drawer.getByRole('link', {name: 'sample', exact: true}).click();
  await expect.poll(() => document.querySelector('main h1')?.textContent).toBe('Saved notebook');
  await expect.element(drawer).not.toBeInTheDocument();
});

test('Escape and an actual notebook change close the phone drawer and restore its trigger', async () => {
  await prepareShell(PHONE, 'closed');
  const screen = await render(<ShellPage currentId="sample" />);
  const trigger = screen.getByRole('button', {name: 'Show sidebar'});
  await trigger.click();
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer).toBeVisible();
  await expect
    .element(drawer.getByRole('link', {name: 'sample', exact: true}))
    .toHaveAttribute('aria-current', 'page');
  await userEvent.keyboard('{Escape}');
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await expect.element(drawer).toBeVisible();
  await screen.rerender(<ShellPage currentId="other" />);
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('closed');
});

test('crossing the column breakpoint keeps its desktop choice without remembering a phone drawer', async () => {
  await prepareShell(DESKTOP, 'open');
  const screen = await render(<ShellPage currentId={undefined} />);
  await expect.element(screen.getByRole('navigation', {name: 'Your notebooks'})).toBeVisible();
  await page.viewport(PHONE.width, PHONE.height);
  await screen.getByRole('button', {name: 'Show sidebar'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Your notebooks'})).toBeVisible();
  await page.viewport(DESKTOP.width, DESKTOP.height);
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('navigation', {name: 'Your notebooks'})).toBeVisible();
  await page.viewport(PHONE.width, PHONE.height);
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(screen.getByRole('button', {name: 'Show sidebar'})).toBeVisible();
  expect(localStorage.getItem(SIDEBAR_CHROME.storageKey)).toBe('open');
});

test('a retired sidebar import cannot replace the notebook opened while its file was being read', async () => {
  await prepareShell(DESKTOP, 'open');
  const memoryHost = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memoryHost,
    store: {...memoryHost.store, create: async () => ({id: IMPORTED_ID, version: '1'})}
  };
  const queryClient = new QueryClient();
  const reading = createDeferred<void>();
  const releaseRead = createDeferred<void>();
  const pendingName = 'pending.typerion.md';
  const text = vi.spyOn(File.prototype, 'text').mockImplementation(function (this: File) {
    if (this.name !== pendingName) {
      return Blob.prototype.text.call(this);
    }
    reading.resolve();
    return releaseRead.promise.then(() => Blob.prototype.text.call(this));
  });
  onTestFinished(() => {
    releaseRead.resolve();
    text.mockRestore();
  });
  host.navigate(host.paths.edit(SAMPLE_ID));
  const screen = await render(<ImportRoute host={host} queryClient={queryClient} />);
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) {
    throw new Error('The real sidebar file trigger did not mount its native input.');
  }
  await userEvent.upload(input, new File([SAMPLE_OPENING.text], pendingName, {type: 'text/markdown'}));
  await reading.promise;
  expect(queryClient.isMutating()).toBe(1);
  await screen.getByRole('link', {name: OTHER_ID, exact: true}).click();
  await expect
    .element(screen.getByRole('heading', {name: host.paths.edit(OTHER_ID), exact: true}))
    .toBeVisible();
  releaseRead.resolve();
  await expect.poll(() => queryClient.isMutating()).toBe(0);
  expect(queryClient.getMutationCache().getAll()[0]?.state.status).toBe('success');
  expect(document.querySelector('main h1')?.textContent).toBe(host.paths.edit(OTHER_ID));
});

test('replacing a shell host shows the successor store rows before deletion', async () => {
  await prepareShell(DESKTOP, 'open');
  const original = titledHost('Original notebook');
  const successor = titledHost('Successor notebook');
  const queryClient = new QueryClient();
  const screen = await render(<OwnedShell host={original} queryClient={queryClient} />);
  await expect.element(screen.getByRole('link', {name: 'Original notebook', exact: true})).toBeVisible();

  await screen.rerender(<OwnedShell host={successor} queryClient={queryClient} />);
  await expect.element(screen.getByRole('link', {name: 'Successor notebook', exact: true})).toBeVisible();
  await expect
    .element(screen.getByRole('link', {name: 'Original notebook', exact: true}))
    .not.toBeInTheDocument();
  await screen.getByRole('button', {name: 'More for Successor notebook'}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await expect.element(screen.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.poll(async () => successor.store.open(SAMPLE_ID)).toBeUndefined();
  expect((await original.store.open(SAMPLE_ID))?.text).toContain('Original notebook');
});

test('a pending New notebook cannot replace a notebook opened from the sidebar', async () => {
  await prepareShell(DESKTOP, 'open');
  const {store, heldStore, created, releases} = heldBrowserCreates();
  const existing = await createExistingNotebook(store);
  onTestFinished(async () => {
    await store.remove(existing.id);
  });
  const opening = await store.open(existing.id);
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {...router, store: heldStore};
  const screen = await render(<NewRoute host={host} queryClient={new QueryClient()} />);

  await screen.getByRole('button', {name: 'New notebook'}).click();
  const newNotebook = await created[0].promise;
  await clickNotebookLink(screen.container, host.paths.edit(existing.id));
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(existing.id)})).toBeVisible();
  await act(async () => {
    releases[0].resolve();
  });

  expect(await store.open(newNotebook.id)).toBeDefined();
  expect(await store.open(existing.id)).toEqual(opening);
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(existing.id)})).toBeVisible();
});

test('a pending New notebook cannot revive navigation or clear a later New after host A to B to A', async () => {
  await prepareShell(DESKTOP, 'open');
  const {store, heldStore, created, releases} = heldBrowserCreates();
  const existing = await createExistingNotebook(store);
  onTestFinished(async () => {
    await store.remove(existing.id);
  });
  const opening = await store.open(existing.id);
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const successor = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const hostA: EditorHost = {...router, store: heldStore};
  const hostB: EditorHost = {...successor, navigate: router.navigate, usePathname: router.usePathname};
  const successorOpening = await successor.store.open(SAMPLE_ID);
  const queryClient = new QueryClient();
  router.navigate(hostA.paths.edit(existing.id));
  const screen = await render(<NewRoute host={hostA} queryClient={queryClient} />);

  await screen.getByRole('button', {name: 'New notebook'}).click();
  const first = await created[0].promise;
  await screen.rerender(<NewRoute host={hostB} queryClient={queryClient} />);
  await screen.rerender(<NewRoute host={hostA} queryClient={queryClient} />);
  await expect.element(screen.getByRole('heading', {name: hostA.paths.edit(existing.id)})).toBeVisible();
  const button = screen.getByRole('button', {name: 'New notebook'});
  await button.click();
  const second = await created[1].promise;

  await act(async () => {
    releases[0].resolve();
  });
  await expect.element(screen.getByRole('heading', {name: hostA.paths.edit(existing.id)})).toBeVisible();
  expect(await store.open(first.id)).toBeDefined();
  expect(await store.open(second.id)).toBeDefined();
  expect(await store.open(existing.id)).toEqual(opening);
  expect(await successor.store.open(SAMPLE_ID)).toEqual(successorOpening);

  await act(async () => {
    releases[1].resolve();
  });
  await expect.element(screen.getByRole('heading', {name: hostA.paths.edit(second.id)})).toBeVisible();
});

test('groups with matching notebook ids use their own routes and stores', async () => {
  await prepareShell(DESKTOP, 'open');
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const first = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}).store;
  const second = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}).store;
  const host: EditorHost = {
    ...router,
    notebookGroups: [
      {
        key: 'first',
        label: 'First',
        store: {...first, list: async () => [{id: SAMPLE_ID, title: 'First row', editedAt: 0}]},
        edit: id => `/first/${id}`,
        ownerKey: undefined
      },
      {
        key: 'second',
        label: 'Second',
        store: {...second, list: async () => [{id: SAMPLE_ID, title: 'Second row', editedAt: 0}]},
        edit: id => `/second/${id}`,
        ownerKey: undefined
      }
    ]
  };
  host.navigate('/first/sample');
  const screen = await render(<GroupedShell host={host} queryClient={new QueryClient()} />);
  const firstLink = screen.getByRole('link', {name: 'First row'});
  const secondLink = screen.getByRole('link', {name: 'Second row'});
  await expect.element(firstLink).toHaveAttribute('aria-current', 'page');
  await expect.element(secondLink).not.toHaveAttribute('aria-current');
  await userEvent.hover(secondLink);
  await screen.getByRole('button', {name: 'More for Second row'}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.poll(async () => second.open(SAMPLE_ID)).toBeUndefined();
  expect(await first.open(SAMPLE_ID)).toBeDefined();
  await expect.element(screen.getByRole('heading', {name: '/first/sample'})).toBeVisible();
});

test('an old group list cannot paint after its owner and store change', async () => {
  await prepareShell(DESKTOP, 'open');
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const delayed = createDeferred<readonly {id: string; title: string; editedAt: number}[]>();
  const first = {...router.store, list: () => delayed.promise};
  const second = {...router.store, list: async () => [{id: SAMPLE_ID, title: 'Current row', editedAt: 0}]};
  const group = {key: 'owned', label: 'Owned', edit: (id: string) => `/owned/${id}`};
  const original: EditorHost = {...router, notebookGroups: [{...group, store: first, ownerKey: 'first'}]};
  const successor: EditorHost = {...router, notebookGroups: [{...group, store: second, ownerKey: 'second'}]};
  const queryClient = new QueryClient();
  const screen = await render(<GroupedShell host={original} queryClient={queryClient} />);
  await screen.rerender(<GroupedShell host={successor} queryClient={queryClient} />);
  await expect.element(screen.getByRole('link', {name: 'Current row'})).toBeVisible();
  await act(async () => {
    delayed.resolve([{id: SAMPLE_ID, title: 'Old row', editedAt: 0}]);
  });
  await expect.element(screen.getByRole('link', {name: 'Old row'})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('link', {name: 'Current row'})).toBeVisible();
});

test('each group reports its own errors and responds to its own store subscription', async () => {
  await prepareShell(DESKTOP, 'open');
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const listeners = new Set<() => void>();
  const rows = [{id: SAMPLE_ID, title: 'Before update', editedAt: 0}];
  const changing = {
    ...router.store,
    list: async () => [...rows],
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
  const failing = {
    ...router.store,
    list: async () => {
      throw new Error('List unavailable');
    }
  };
  const host: EditorHost = {
    ...router,
    notebookGroups: [
      {
        key: 'changing',
        label: 'Changing',
        store: changing,
        edit: id => `/changing/${id}`,
        ownerKey: undefined
      },
      {key: 'failing', label: 'Failing', store: failing, edit: id => `/failing/${id}`, ownerKey: undefined}
    ]
  };
  const queryClient = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const screen = await render(<GroupedShell host={host} queryClient={queryClient} />);
  await expect.element(screen.getByRole('link', {name: 'Before update'})).toBeVisible();
  await expect.element(screen.getByText('List unavailable')).toBeVisible();
  rows[0] = {id: SAMPLE_ID, title: 'After update', editedAt: 1};
  await act(async () => {
    for (const listener of listeners) {
      listener();
    }
  });
  await expect.element(screen.getByRole('link', {name: 'After update'})).toBeVisible();
  await expect.element(screen.getByText('List unavailable')).toBeVisible();
});

test('the phone drawer reuses the shell group queries', async () => {
  await prepareShell(PHONE, 'closed');
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const list = vi.fn(async () => [{id: SAMPLE_ID, title: 'Shared row', editedAt: 0}]);
  const host: EditorHost = {
    ...router,
    notebookGroups: [
      {
        key: 'shared',
        label: 'Shared',
        store: {...router.store, list},
        edit: id => `/shared/${id}`,
        ownerKey: undefined
      }
    ]
  };
  const screen = await render(<GroupedShell host={host} queryClient={new QueryClient()} />);
  await expect.poll(() => list.mock.calls.length).toBe(1);
  await screen.getByRole('button', {name: 'Show sidebar'}).click();
  const drawer = screen.getByRole('dialog', {name: 'Your notebooks'});
  await expect.element(drawer.getByRole('link', {name: 'Shared row'})).toBeVisible();
  expect(list).toHaveBeenCalledTimes(1);
});

test('an accepted removal cannot navigate a replacement group home', async () => {
  await prepareShell(DESKTOP, 'open');
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const release = createDeferred<void>();
  const started = createDeferred<void>();
  const oldStore = {
    ...router.store,
    list: async () => [{id: SAMPLE_ID, title: 'Old removal', editedAt: 0}],
    remove: async (id: string) => {
      started.resolve();
      await release.promise;
      return router.store.remove(id);
    }
  };
  const replacement = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}).store;
  const group = {key: 'owned', label: 'Owned', edit: (id: string) => `/owned/${id}`};
  const original: EditorHost = {...router, notebookGroups: [{...group, store: oldStore, ownerKey: 'first'}]};
  const successor: EditorHost = {
    ...router,
    notebookGroups: [{...group, store: replacement, ownerKey: 'second'}]
  };
  router.navigate('/owned/sample');
  const queryClient = new QueryClient();
  const screen = await render(<GroupedShell host={original} queryClient={queryClient} />);
  await userEvent.hover(screen.getByRole('link', {name: 'Old removal'}));
  await screen.getByRole('button', {name: 'More for Old removal'}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await started.promise;
  await screen.rerender(<GroupedShell host={successor} queryClient={queryClient} />);
  await act(async () => {
    release.resolve();
  });
  await expect.element(screen.getByRole('heading', {name: '/owned/sample'})).toBeVisible();
  expect(await replacement.open(SAMPLE_ID)).toBeDefined();
});

test('New and Open use the creation store when a different group is displayed', async () => {
  await prepareShell(DESKTOP, 'open');
  const router = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const create = vi.fn(async () => ({id: IMPORTED_ID, version: '1'}));
  const groupCreate = vi.fn(async () => ({id: 'wrong-store', version: '1'}));
  const host: EditorHost = {
    ...router,
    store: {...router.store, create},
    notebookGroups: [
      {
        key: 'other',
        label: 'Other',
        store: {...router.store, create: groupCreate},
        edit: id => `/other/${id}`,
        ownerKey: undefined
      }
    ]
  };
  const screen = await render(<GroupedShell host={host} queryClient={new QueryClient()} />);
  await screen.getByRole('button', {name: 'New notebook'}).click();
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(IMPORTED_ID)})).toBeVisible();
  const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) {
    throw new Error('The sidebar file input did not mount.');
  }
  await userEvent.upload(
    input,
    new File([SAMPLE_OPENING.text], 'import.typerion.md', {type: 'text/markdown'})
  );
  await expect.poll(() => create.mock.calls.length).toBe(2);
  expect(groupCreate).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

function GroupedShell({host, queryClient}: {host: EditorHost; queryClient: QueryClient}) {
  const pathname = host.usePathname();
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={SAMPLE_ID}>
          <PageFrame title="Current notebook" heading={<h1>{pathname}</h1>}>
            <p>The chosen notebook is open.</p>
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}
/**
 * Gives the kept control a distinct title from the pending default notebook.
 * @sideEffect Creates a real stored notebook.
 */
async function createExistingNotebook(store: EditorHost['store']): Promise<{readonly id: string}> {
  const read = readNotebookFile(SAMPLE_OPENING.text);
  if (read.notebook === undefined) {
    throw new Error('The stored notebook fixture must parse.');
  }
  return store.create({...read.notebook, title: 'New ownership control'});
}

function heldBrowserCreates() {
  const store = createBrowserStore();
  const releases = [createDeferred<void>(), createDeferred<void>()] as const;
  const created = [createDeferred<{readonly id: string}>(), createDeferred<{readonly id: string}>()] as const;
  const state: {writes: Promise<{readonly id: string}>[]; count: number} = {writes: [], count: 0};
  const heldStore: EditorHost['store'] = {
    ...store,
    create: async notebook => {
      const index = state.count++;
      const release = releases[index];
      const started = created[index];
      if (release === undefined || started === undefined) {
        throw new Error('Unexpected extra New notebook action.');
      }
      const write = store.create(notebook);
      state.writes = [...state.writes, write];
      const result = await write;
      started.resolve(result);
      await release.promise;
      return result;
    }
  };
  onTestFinished(async () => {
    for (const release of releases) {
      release.resolve();
    }
    for (const result of await Promise.all(state.writes)) {
      await store.remove(result.id);
    }
  });
  return {store, heldStore, created, releases};
}

async function clickNotebookLink(container: HTMLElement, href: string): Promise<void> {
  await expect.poll(() => container.querySelector(`a[href="${href}"]`)).not.toBeNull();
  const link = container.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
  if (link === null) {
    throw new Error(`The sidebar did not show the notebook at ${href}.`);
  }
  await userEvent.click(page.elementLocator(link));
}

function NewRoute({host, queryClient}: {host: EditorHost; queryClient: QueryClient}) {
  const pathname = host.usePathname();
  const currentId = /^\/drafts\/([^/]+)\/edit$/.exec(pathname)?.[1];
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={currentId}>
          <PageFrame title="Current notebook" heading={<h1>{pathname}</h1>}>
            <p>The chosen notebook is open.</p>
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}

function titledHost(title: string): EditorHost {
  const memory = createMemoryHost({
    sandboxOrigin: 'http://sandbox.localhost:1',
    notebooks: {[SAMPLE_ID]: `---\ntyperion: 1\ntitle: '${title}'\nsummary: ''\n---\n`}
  });
  return {
    ...memory,
    store: {
      ...memory.store,
      list: async () =>
        Promise.all(
          (await memory.store.list()).map(async summary => {
            const opening = await memory.store.open(summary.id);
            const storedTitle = opening?.text.match(/^title: '([^']+)'$/m)?.[1];
            return {...summary, title: storedTitle ?? summary.title};
          })
        )
    }
  };
}

function OwnedShell({host, queryClient}: {host: EditorHost; queryClient: QueryClient}) {
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={undefined}>
          <PageFrame title="Notebooks" heading={<h1>Notebooks</h1>}>
            <p>The current notebook page.</p>
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}

async function prepareShell(
  viewport: {width: number; height: number},
  choice: 'open' | 'closed'
): Promise<void> {
  const previous = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousChoice = document.documentElement.dataset.sidebar;
  const previousWidth = document.documentElement.style.getPropertyValue('--sidebar-width');
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  onTestFinished(async () => {
    if (previous === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, previous);
    }
    if (previousChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousChoice;
    }
    document.documentElement.style.setProperty('--sidebar-width', previousWidth);
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  localStorage.setItem(SIDEBAR_CHROME.storageKey, choice);
  document.documentElement.dataset.sidebar = choice;
  await page.viewport(viewport.width, viewport.height);
}

function ShellPage({currentId}: {currentId: string | undefined}) {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={currentId}>
        <PageFrame title="Notebooks" heading={<h1>Notebooks</h1>}>
          <p>The current notebook page.</p>
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
}

function RoutedPage() {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <RouteBody />
      </AppProvider>
    </LinkProvider>
  );
}

function RouteBody() {
  const {host} = useApp();
  return host.usePathname() === '/' ? <HomeRoute /> : <NotebookRoute />;
}

function HomeRoute() {
  return (
    <AppShell currentId={undefined}>
      <PageFrame title="Start" heading={<h1>Start</h1>}>
        <p>Choose a saved notebook.</p>
      </PageFrame>
    </AppShell>
  );
}

function NotebookRoute() {
  return (
    <AppShell currentId="sample">
      <PageFrame title="Saved notebook" heading={<h1>Saved notebook</h1>}>
        <p>The notebook is open.</p>
      </PageFrame>
    </AppShell>
  );
}

function ImportRoute({host, queryClient}: {host: EditorHost; queryClient: QueryClient}) {
  const pathname = host.usePathname();
  const currentId = [SAMPLE_ID, OTHER_ID, IMPORTED_ID].find(id => host.paths.edit(id) === pathname);
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={currentId}>
          <PageFrame title="Current notebook" heading={<h1>{pathname}</h1>}>
            <p>The chosen notebook is open.</p>
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}
