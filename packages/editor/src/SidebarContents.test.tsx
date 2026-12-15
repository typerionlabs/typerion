import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {cloudGlyph, cloudOffGlyph, LinkProvider} from '@typerionlabs/ui';
import {computePointAlong, moveMouse, pressMouse, releaseMouse} from '@typerionlabs/ui/testing/pointer';
import {useState} from 'react';
import {beforeEach, expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {resetBrowserStore} from '#/browserStore.fixture.ts';
import {createBrowserStore} from '#/createBrowserStore.ts';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost, OTHER_ID, SAMPLE_ID} from '#/host.fixture.ts';
import {NOTEBOOKS_QUERY_KEY} from '#/lib/notebookList.ts';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import {SidebarToggle} from '#/SidebarToggle.tsx';
import {StoreRefusal} from '#/storeRefusal.ts';
import type {EditorHost, NotebookOpening, NotebookSummary, RemoveAnswer} from '#/types/host.ts';

/*
 * Constants.
 */

const REFUSAL = 'The host cannot make another notebook just now.';
const DESKTOP = {width: 1280, height: 900};
const PHONE = {width: 390, height: 844};
const FIRST_EDITOR = '.cm-content[aria-label="Source of cell cell-1"]';
const TITLE_FIELD = 'textarea[aria-label="Title"]';
const EDITOR_READY_MS = 10_000;
const DOUBLE_CLICK_GAP_MS = 150;
/** Past a tooltip's hover delay. */
const TOOLTIP_WAIT_MS = 400;

/*
 * Tests.
 */

beforeEach(resetBrowserStore);

test('the sidebar logo resolves home at activation while keeping its native address', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const destination = {href: '/examples'};
  const host = {...base, paths: {...base.paths, resolveHome: () => destination.href}};
  const screen = await render(<Route host={host} />);
  const logo = screen.getByRole('link', {name: 'Typerion', exact: true});
  await expect.element(logo).toHaveAttribute('href', '/');
  await logo.click();
  await expect.element(screen.getByRole('heading', {name: '/examples', exact: true})).toBeVisible();
  destination.href = '/constants';
  logo.element().focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('heading', {name: '/constants', exact: true})).toBeVisible();
  await expect.element(logo).toHaveAttribute('href', '/');
});

test('Escape returns keyboard focus to a grouped row menu whose idle control is hidden', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {
    ...base,
    notebookGroups: [
      {
        key: 'account',
        label: 'Your account notebooks',
        ownerKey: 'owner-a',
        edit: base.paths.edit,
        store: base.store
      }
    ]
  };
  const screen = await render(<Route host={host} />);
  const region = screen.getByRole('region', {name: 'Your account notebooks'});
  const link = region.getByRole('link', {name: SAMPLE_ID, exact: true});
  await expect.element(link).toBeVisible();
  await expect.poll(() => region.element().querySelector('button[data-rac]') !== null).toBe(true);
  link.element().focus();
  await userEvent.keyboard('{Tab}');
  const trigger = region.getByRole('button', {name: `More for ${SAMPLE_ID}`});
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => screen.getByRole('menu').element().contains(document.activeElement)).toBe(true);
  await userEvent.keyboard('{Escape}');
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  expect(getComputedStyle(trigger.element()).outlineStyle).toBe('solid');
  expect(getComputedStyle(trigger.element()).opacity).toBe('1');
});

test('pointer dismissal hides an idle row menu even when its trigger regains focus', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {
    ...base,
    notebookGroups: [
      {key: 'browser', label: 'Browser', ownerKey: 'browser', edit: base.paths.edit, store: base.store}
    ]
  };
  const screen = await render(<Route host={host} />);
  const link = screen.getByRole('link', {name: SAMPLE_ID, exact: true});
  const trigger = screen.getByRole('button', {name: `More for ${SAMPLE_ID}`});
  const outside = computePointAlong(screen.container.querySelector('main')!, 1 / 2);
  await userEvent.hover(link);
  await trigger.click();
  await expect.element(screen.getByRole('menu')).toBeVisible();
  await moveMouse(outside);
  expect(getComputedStyle(trigger.element()).opacity).toBe('1');
  await pressMouse(outside);
  await releaseMouse(outside);
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.poll(() => getComputedStyle(trigger.element()).opacity).toBe('0');
});

test.each(['local', 'grouped'] as const)(
  '%s row presses stay separate from their mouse and keyboard menu presses',
  async kind => {
    await prepareSidebar();
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const host: EditorHost = {
      ...base,
      notebookGroups:
        kind === 'local'
          ? undefined
          : [
              {
                key: 'browser',
                label: 'Browser',
                ownerKey: undefined,
                edit: base.paths.edit,
                store: base.store
              }
            ]
    };
    const screen = await render(<Route host={host} />);
    const link = screen.getByRole('link', {name: SAMPLE_ID, exact: true});
    const trigger = screen.getByRole('button', {name: `More for ${SAMPLE_ID}`, exact: true});
    await expect.element(trigger).toHaveAttribute('data-rac');
    const row = link.element().closest('li')!;
    const resting = getComputedStyle(row).backgroundImage;
    const menuPoint = computePointAlong(trigger.element(), 1 / 2);
    await moveMouse(menuPoint);
    const hovered = getComputedStyle(row).backgroundImage;
    expect(hovered).not.toBe(resting);
    const menuResting = getComputedStyle(trigger.element()).backgroundImage;
    await pressMouse(menuPoint);
    try {
      await expect.element(trigger).toHaveAttribute('data-pressed');
      expect(getComputedStyle(trigger.element()).backgroundImage).not.toBe(menuResting);
      expect(getComputedStyle(row).backgroundImage).toBe(row.matches(':hover') ? hovered : resting);
    } finally {
      await releaseMouse(menuPoint);
    }
    await expect.element(screen.getByRole('menu')).toBeVisible();
    await expect.element(screen.getByRole('heading', {name: host.paths.home, exact: true})).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await moveMouse(computePointAlong(screen.container.querySelector('main')!, 1 / 2));
    trigger.element().focus();
    const keyboardResting = getComputedStyle(row).backgroundImage;
    await userEvent.keyboard('{Space>}');
    try {
      expect(getComputedStyle(row).backgroundImage).toBe(keyboardResting);
    } finally {
      await userEvent.keyboard('{/Space}');
    }
    await expect.element(screen.getByRole('menu')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    const linkPoint = computePointAlong(link.element(), 1 / 2);
    await moveMouse(linkPoint);
    const linkHover = getComputedStyle(row).backgroundImage;
    await pressMouse(linkPoint);
    try {
      await expect.element(link).toHaveAttribute('data-pressed');
      expect(getComputedStyle(row).backgroundImage).not.toBe(linkHover);
    } finally {
      await releaseMouse(linkPoint);
    }
    await expect
      .element(screen.getByRole('heading', {name: host.paths.edit(SAMPLE_ID), exact: true}))
      .toBeVisible();
    await moveMouse(computePointAlong(screen.container.querySelector('main')!, 1 / 2));
    link.element().focus();
    const currentResting = getComputedStyle(row).backgroundImage;
    await userEvent.keyboard('{Enter>}');
    try {
      await expect.element(link).toHaveAttribute('data-pressed');
      expect(getComputedStyle(row).backgroundImage).not.toBe(currentResting);
    } finally {
      await userEvent.keyboard('{/Enter}');
    }
  }
);

test('copying from a row menu restores pointer focus without holding the row or trigger active', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {key: 'browser', label: 'Browser', ownerKey: 'browser', edit: base.paths.edit, store: base.store}
    ],
    slots: {notebookMenuActions: () => [{id: 'copy', label: 'Copy link', onAction: () => 'Link copied'}]}
  };
  const screen = await render(<Route host={host} />);
  const link = screen.getByRole('link', {name: SAMPLE_ID, exact: true});
  const trigger = screen.getByRole('button', {name: `More for ${SAMPLE_ID}`});
  await expect.poll(() => trigger.element().hasAttribute('data-rac')).toBe(true);
  const outside = computePointAlong(screen.container.querySelector('main')!, 1 / 2);
  await moveMouse(outside);
  const restingColor = getComputedStyle(trigger.element()).color;
  const restingRow = getComputedStyle(link.element().parentElement!).backgroundImage;
  await userEvent.hover(link);
  await trigger.click();
  await screen.getByRole('menuitem', {name: 'Copy link'}).click();
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await moveMouse(outside);
  expect(getComputedStyle(trigger.element()).outlineStyle).toBe('none');
  expect(getComputedStyle(trigger.element()).backgroundImage).toBe('none');
  expect(getComputedStyle(trigger.element()).color).toBe(restingColor);
  expect(getComputedStyle(link.element().parentElement!).backgroundImage).toBe(restingRow);
});

test('a known empty local list stays empty while storage is still being read', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const pending = createDeferred<readonly []>();
  const host = {...base, store: {...base.store, list: () => pending.promise}};
  const screen = await render(<Route host={host} />);
  await expect
    .element(screen.getByRole('region', {name: 'Notebooks', exact: true}))
    .toHaveAttribute('aria-busy', 'false');
  expect(screen.getByRole('region', {name: 'Notebooks', exact: true}).getByRole('link').elements()).toEqual(
    []
  );
  expect(screen.container.querySelector('[data-sidebar-pending]')).toBeNull();
  pending.resolve([]);
});

test('a settled empty remote list is muted and leaves Browser and the Cloud heading in place', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const pending = createDeferred<readonly []>();
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {
        key: 'browser',
        label: 'Browser',
        ownerKey: undefined,
        store: base.store,
        edit: base.paths.edit,
        initialNotebooks: [{id: SAMPLE_ID, title: 'Kept here', editedAt: 1}],
        pendingRows: 'none'
      },
      {
        key: 'cloud',
        label: 'Cloud',
        ownerKey: 'account',
        edit: base.paths.edit,
        store: {...base.store, list: () => pending.promise},
        pendingRows: 'always',
        emptyMessage: 'No remote notebooks'
      }
    ]
  };
  const screen = await render(<Route host={host} />);
  const browser = screen.getByRole('link', {name: 'Kept here', exact: true});
  const heading = screen.getByRole('heading', {name: 'Cloud', exact: true});
  const before = [browser, heading].map(part => part.element().getBoundingClientRect().toJSON());
  pending.resolve([]);
  const message = screen.getByText('No remote notebooks', {exact: true});
  await expect.element(message).toBeVisible();
  expect(getComputedStyle(message.element()).color).toBe(getComputedStyle(heading.element()).color);
  expect([browser, heading].map(part => part.element().getBoundingClientRect().toJSON())).toEqual(before);
});

test('cached rows survive a failed refresh instead of becoming a skeleton or empty list', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const refresh = createDeferred<readonly []>();
  const kept = [{id: 'kept', title: 'Cached observations', editedAt: 1}];
  const host = {...base, store: {...base.store, list: () => refresh.promise, readKeptList: () => kept}};
  const screen = await render(<Route host={host} />);
  const region = screen.getByRole('region', {name: 'Notebooks', exact: true});
  await expect.element(region.getByRole('link', {name: 'Cached observations'})).toBeVisible();
  refresh.reject(new StoreRefusal('The list could not refresh.'));
  await expect.element(region.getByRole('alert')).toHaveTextContent('The list could not refresh.');
  await expect.element(region.getByRole('link', {name: 'Cached observations'})).toBeVisible();
  expect(region.element().querySelector('[data-sidebar-pending]')).toBeNull();
});

test('a group marks failed reads in its heading without moving or losing cached rows, then recovers', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const kept = [{id: 'kept', title: 'Cached observations', editedAt: 1}];
  const state = {isFailing: false};
  const listeners = new Set<() => void>();
  const store = {
    ...base.store,
    list: async () => {
      if (state.isFailing) {
        throw new StoreRefusal('The list could not refresh.');
      }
      return kept;
    },
    readKeptList: () => kept,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {
        key: 'remote',
        label: 'Remote notebooks',
        glyph: cloudGlyph,
        ownerKey: 'owner',
        store,
        edit: base.paths.edit,
        listFailure: error => ({glyph: cloudOffGlyph, message: error.message})
      }
    ]
  };
  const screen = await render(<Route host={host} />);
  const region = screen.getByRole('region', {name: 'Remote notebooks'});
  const link = region.getByRole('link', {name: 'Cached observations'});
  await expect.element(link).toBeVisible();
  const before = link.element().getBoundingClientRect().toJSON();
  state.isFailing = true;
  for (const listener of listeners) {
    listener();
  }
  const status = region.getByRole('button', {name: 'The list could not refresh.'});
  await expect.element(status).toBeVisible();
  expect(region.getByRole('alert').elements()).toEqual([]);
  expect(link.element().getBoundingClientRect().toJSON()).toEqual(before);
  screen.getByRole('button', {name: 'Open notebook'}).element().focus();
  await userEvent.keyboard('{Tab}');
  await expect.element(status).toHaveFocus();
  await expect
    .element(screen.getByRole('tooltip', {includeHidden: true}))
    .toHaveTextContent('The list could not refresh.');
  await userEvent.keyboard('{Escape}');
  await status.click();
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toBeVisible();
  state.isFailing = false;
  for (const listener of listeners) {
    listener();
  }
  await expect.element(status).not.toBeInTheDocument();
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  expect(link.element().getBoundingClientRect().toJSON()).toEqual(before);
});

test('a group label with a description is described by it and shows it on hover, and one without shows nothing', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {
    ...base,
    notebookGroups: [
      {
        key: 'folder',
        label: 'notebooks',
        labelDescription: '~/notes/notebooks',
        ownerKey: undefined,
        edit: base.paths.edit,
        store: base.store
      },
      {key: 'plain', label: 'Plain', ownerKey: undefined, edit: base.paths.edit, store: base.store}
    ]
  };
  const screen = await render(<Route host={host} />);
  const described = screen.getByRole('heading', {name: 'notebooks'});
  const plain = screen.getByRole('heading', {name: 'Plain'});
  await expect.element(described).toHaveAccessibleDescription('~/notes/notebooks');
  await expect.element(plain).toHaveAccessibleDescription('');
  // Each group's rows push the next group down as they load, so the pointer aims only once both are listed.
  for (const group of ['notebooks', 'Plain']) {
    await expect
      .element(screen.getByRole('region', {name: group}).getByRole('link', {name: SAMPLE_ID, exact: true}))
      .toBeVisible();
  }
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await moveMouse(computePointAlong(plain.element(), 1 / 2));
  vi.advanceTimersByTime(TOOLTIP_WAIT_MS);
  await expect.poll(() => screen.getByRole('tooltip', {includeHidden: true}).query()).toBeNull();
  await moveMouse(computePointAlong(described.element(), 1 / 2));
  vi.advanceTimersByTime(TOOLTIP_WAIT_MS);
  await expect
    .element(screen.getByRole('tooltip', {includeHidden: true}))
    .toHaveTextContent('~/notes/notebooks');
});

test("the Settings gear sits at the sidebar's start, and an app's own corner at its end", async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const gear = await render(<Route host={base} />);
  const settings = gear.getByRole('button', {name: 'Settings'}).element();
  const sidebar = settings.closest('nav') ?? settings.parentElement!.parentElement!;
  const middle = sidebar.getBoundingClientRect().left + sidebar.getBoundingClientRect().width / 2;
  expect(settings.getBoundingClientRect().right).toBeLessThan(middle);
  await gear.unmount();

  const own = await render(
    <Route host={{...base, slots: {corner: <button type="button">Account</button>}}} />
  );
  const account = own.getByRole('button', {name: 'Account'}).element();
  expect(account.getBoundingClientRect().left).toBeGreaterThan(middle);
});

test('an unknown account list reserves rows until its answer arrives', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const answer = createDeferred<readonly []>();
  const host = {
    ...base,
    notebookGroups: [
      {
        key: 'account',
        label: 'Your account notebooks',
        ownerKey: 'owner-a',
        edit: base.paths.edit,
        store: {...base.store, list: () => answer.promise}
      }
    ]
  };
  const screen = await render(<Route host={host} />);
  const region = screen.getByRole('region', {name: 'Your account notebooks'});
  await expect.element(region).toHaveAttribute('aria-busy', 'true');
  expect(region.element().querySelector('[data-sidebar-pending]')).not.toBeNull();
  answer.resolve([]);
  await expect.element(region).toHaveAttribute('aria-busy', 'false');
  expect(region.getByRole('link').elements()).toEqual([]);
  expect(region.element().querySelector('[data-sidebar-pending]')).toBeNull();
});

test('New notebook honors a changing creation policy', async () => {
  const store = createBrowserStore();
  const original = await store.create();
  const source = (await store.open(original.id))!.text;
  const before = await store.list();
  const capacity: {refusal: string | undefined} = {refusal: REFUSAL};
  const listeners = new Set<() => void>();
  const memory = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...memory,
    store: {
      ...store,
      readCreationRefusal: () => capacity.refusal,
      subscribe: notify => {
        listeners.add(notify);
        const unsubscribe = store.subscribe(notify);
        return () => {
          listeners.delete(notify);
          unsubscribe();
        };
      }
    },
    notebookGroups: [
      {key: 'other', label: 'Other', store: memory.store, edit: memory.paths.edit, ownerKey: undefined}
    ]
  };
  host.navigate(host.paths.edit(original.id));
  onTestFinished(async () => {
    const existingIds = new Set(before.map(item => item.id));
    for (const item of await store.list()) {
      if (!existingIds.has(item.id) || item.id === original.id) {
        await store.remove(item.id);
      }
    }
  });
  await prepareSidebar();
  const screen = await render(<Route host={host} />);
  const button = screen.getByRole('button', {name: 'New notebook'});
  await expect.element(button).toHaveAttribute('aria-disabled', 'true');
  const explanation = document.getElementById(button.element().getAttribute('aria-describedby')!);
  expect(explanation?.textContent).toBe(REFUSAL);
  await expect.element(explanation!).toBeVisible();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(REFUSAL);
  await expect
    .element(screen.getByRole('button', {name: 'Open notebook'}))
    .toHaveAttribute('aria-describedby', explanation!.id);
  expect((button.element() as HTMLButtonElement).tabIndex).toBeGreaterThanOrEqual(0);
  button.element().focus();
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(await store.list()).toEqual(before);
  expect((await store.open(original.id))?.text).toBe(source);
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(original.id)})).toBeVisible();
  capacity.refusal = undefined;
  for (const notify of listeners) {
    notify();
  }
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  expect(button.element().getAttribute('aria-describedby')).toBeNull();
  await button.click();
  await expect
    .poll(async () => (await store.list()).some(item => !before.some(previous => previous.id === item.id)))
    .toBe(true);
  const created = (await store.list()).find(item => !before.some(previous => previous.id === item.id));
  if (created === undefined) {
    throw new Error('The accepted New action did not keep its notebook.');
  }
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(created.id)})).toBeVisible();
  expect((await store.open(original.id))?.text).toBe(source);
});

test('a pending New notebook cannot replace a successor non-notebook route', async () => {
  await prepareSidebar();
  const {store, heldStore, created, releases, writes} = heldBrowserCreates();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {...base, store: heldStore};
  host.navigate('/settings');
  const screen = await render(<Route host={host} />);
  await expect.element(screen.getByRole('heading', {name: '/settings', exact: true})).toBeVisible();

  await screen.getByRole('button', {name: 'New notebook'}).click();
  const first = await created[0].promise;
  const opening = await store.open(first.id);
  expect(opening).toBeDefined();
  host.navigate('/about');
  await expect.element(screen.getByRole('heading', {name: '/about', exact: true})).toBeVisible();
  releases[0].resolve();
  await writes[0];

  expect(await store.open(first.id)).toEqual(opening);
  await expect.element(screen.getByRole('heading', {name: '/about', exact: true})).toBeVisible();
});

test('a pending New notebook cannot revive after a non-notebook route returns', async () => {
  await prepareSidebar();
  const {store, heldStore, created, releases, writes} = heldBrowserCreates();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {...base, store: heldStore};
  host.navigate('/settings');
  const screen = await render(<Route host={host} />);
  await expect.element(screen.getByRole('heading', {name: '/settings', exact: true})).toBeVisible();
  await screen.getByRole('button', {name: 'New notebook'}).click();
  const first = await created[0].promise;

  host.navigate('/about');
  await expect.element(screen.getByRole('heading', {name: '/about', exact: true})).toBeVisible();
  host.navigate('/settings');
  await expect.element(screen.getByRole('heading', {name: '/settings', exact: true})).toBeVisible();
  const button = screen.getByRole('button', {name: 'New notebook'});
  await button.click();
  const second = await created[1].promise;

  releases[0].resolve();
  await writes[0];
  await expect.element(screen.getByRole('heading', {name: '/settings', exact: true})).toBeVisible();
  expect(await store.open(first.id)).toBeDefined();
  expect(await store.open(second.id)).toBeDefined();

  releases[1].resolve();
  await writes[1];
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(second.id)})).toBeVisible();
});

test('a store that refuses to list says so after one try, in its own words', async () => {
  await prepareSidebar();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const list = vi
    .spyOn(host.store, 'list')
    .mockRejectedValue(new StoreRefusal('This browser refuses to keep notebooks, as a private window may.'));
  const screen = await render(<Route host={host} />);
  await expect
    .element(
      screen
        .getByRole('alert')
        .filter({hasText: 'This browser refuses to keep notebooks, as a private window may.'})
    )
    .toBeVisible();
  expect(list).toHaveBeenCalledTimes(1);
});

test('deleting the current notebook returns home and preserves the other notebook', async () => {
  await prepareSidebar();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const other = await host.store.open(OTHER_ID);
  host.navigate(host.paths.edit(SAMPLE_ID));
  const screen = await render(<Route host={host} />);
  await screen.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.element(screen.getByRole('heading', {name: host.paths.home, exact: true})).toBeVisible();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
  expect(await host.store.open(OTHER_ID)).toEqual(other);
  await expect.element(screen.getByRole('link', {name: SAMPLE_ID, exact: true})).not.toBeInTheDocument();
});

test('deleting another notebook keeps the current page and focuses the surviving row', async () => {
  await prepareSidebar();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const other = await host.store.open(OTHER_ID);
  host.navigate(host.paths.edit(OTHER_ID));
  const screen = await render(<Route host={host} />);
  await screen.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.element(screen.getByRole('link', {name: SAMPLE_ID, exact: true})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('link', {name: OTHER_ID, exact: true})).toHaveFocus();
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(OTHER_ID)})).toBeVisible();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
  expect(await host.store.open(OTHER_ID)).toEqual(other);
});

test('a confirmed row disappears during deletion and a failure restores its original position', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const deletion = createDeferred<RemoveAnswer>();
  const entries = (await base.store.list()).toReversed();
  const phase = {isRemoving: false};
  const listeners = new Set<() => void>();
  const host: EditorHost = {
    ...base,
    store: {
      ...base.store,
      list: async () => entries.filter(entry => !phase.isRemoving || entry.id !== SAMPLE_ID),
      readKeptList: () => entries,
      subscribe: notify => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
      remove: () => {
        phase.isRemoving = true;
        for (const notify of listeners) {
          notify();
        }
        return deletion.promise.catch(error => {
          phase.isRemoving = false;
          for (const notify of listeners) {
            notify();
          }
          throw error;
        });
      }
    }
  };
  host.navigate(host.paths.edit(OTHER_ID));
  const queryClient = new QueryClient();
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={OTHER_ID}>
        <main>
          <h1>{host.paths.edit(OTHER_ID)}</h1>
        </main>
      </AppShell>
    </AppProvider>
  );
  const list = screen.getByRole('region', {name: 'Notebooks'}).getByRole('list');
  await expect.element(list.getByRole('link')).toHaveLength(2);
  const original = [...list.element().querySelectorAll('a')].map(link => link.textContent);
  await screen.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.element(screen.getByRole('alertdialog')).not.toBeInTheDocument();
  await expect.element(list.getByRole('link', {name: SAMPLE_ID, exact: true})).not.toBeInTheDocument();
  expect(await base.store.open(SAMPLE_ID)).toBeDefined();
  await expect
    .poll(() =>
      queryClient
        .getQueriesData<readonly NotebookSummary[]>({queryKey: NOTEBOOKS_QUERY_KEY})[0]?.[1]
        ?.map(entry => entry.id)
    )
    .toEqual([OTHER_ID]);
  deletion.reject(new Error('Check your connection and try again.'));
  await expect
    .element(screen.getByRole('alert'))
    .toHaveTextContent("The notebook wasn't deleted. Check your connection and try again.");
  await expect.element(list.getByRole('link')).toHaveLength(2);
  expect([...list.element().querySelectorAll('a')].map(link => link.textContent)).toEqual(original);
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(OTHER_ID)})).toBeVisible();
});

test('Up and Down move between the rows, and stop at either end', async () => {
  await prepareSidebar();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  host.navigate(host.paths.home);
  const screen = await render(<Route host={host} />);
  const list = screen.getByRole('region', {name: 'Notebooks'}).getByRole('list');
  await expect.element(list.getByRole('link')).toHaveLength(2);
  const [first, last] = list.getByRole('link').all();

  first!.element().focus();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(last!).toHaveFocus();
  await userEvent.keyboard('{ArrowDown}');
  await expect.element(last!).toHaveFocus();
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(first!).toHaveFocus();
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(first!).toHaveFocus();
});

test('New notebook stops typing into the notebook being left while creation waits', async () => {
  await prepareSidebar();
  const {store, heldStore, created, releases} = heldBrowserCreates();
  const opened = await store.create();
  const host: EditorHost = {
    ...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}),
    store: heldStore
  };
  host.navigate(host.paths.edit(opened.id));
  const screen = await render(<DraftRoute host={host} />);
  await expect.element(screen.getByRole('textbox', {name: 'Title'})).toBeVisible();
  const title = screen.getByRole('textbox', {name: 'Title'}).element() as HTMLTextAreaElement;
  title.focus();
  const original = title.value;
  await screen.getByRole('button', {name: 'New notebook'}).first().click();
  await created[0].promise;
  title.focus();
  await userEvent.keyboard('Language');
  expect(title.value).toBe(original);
  releases[0].resolve();
  await expect.poll(() => screen.getByRole('textbox', {name: 'Title'}).element()).not.toBe(title);
  expect((await store.open(opened.id))?.text).not.toContain('Language');
});

test('a refused New notebook restores editing in the notebook that stayed open', async () => {
  await prepareSidebar();
  const store = createBrowserStore();
  const opened = await store.create();
  vi.spyOn(store, 'create').mockRejectedValueOnce(new Error('Creation refused.'));
  const host: EditorHost = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  host.navigate(host.paths.edit(opened.id));
  const screen = await render(<DraftRoute host={host} />);
  const title = screen.getByRole('textbox', {name: 'Title'});
  await expect.element(title).toBeVisible();
  await screen.getByRole('button', {name: 'New notebook'}).first().click();
  await expect.element(screen.getByRole('alert').filter({hasText: 'Creation refused.'})).toBeVisible();
  await userEvent.fill(title, 'Still here');
  await expect.poll(async () => (await store.readSaved(opened.id))?.savedText).toContain('Still here');
});

test('a double click on New notebook creates only one notebook across navigation', async () => {
  await prepareSidebar();
  const store = createBrowserStore();
  const create = vi.spyOn(store, 'create');
  const host: EditorHost = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  host.navigate(host.paths.home);
  const screen = await render(<DraftRoute host={host} />);
  await userEvent.dblClick(screen.getByRole('button', {name: 'New notebook'}).first(), {
    delay: DOUBLE_CLICK_GAP_MS
  });
  await waitForFirstEditor();
  expect(create).toHaveBeenCalledTimes(1);
  expect(await store.list()).toHaveLength(1);
});

test('a new notebook opens its admitted text without waiting for a second store read', async () => {
  await prepareSidebar();
  const store = createBrowserStore();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const opening = createDeferred<NotebookOpening | undefined>();
  const readingStore = {...store, open: () => opening.promise};
  const host: EditorHost = {...base, store: {...readingStore}};
  host.navigate(host.paths.home);
  const screen = await render(<DraftRoute host={host} store={readingStore} />);
  onTestFinished(() => opening.resolve(undefined));
  await screen.getByRole('button', {name: 'New notebook'}).first().click();
  const source = screen.getByRole('textbox', {name: 'Source of cell cell-1', exact: true});
  await expect.element(source).toBeVisible();
  await expect.element(source).toHaveFocus();
  await expect.element(source).toHaveAccessibleName('Source of cell cell-1');
  await expect.element(screen.getByRole('textbox', {name: 'Title', exact: true})).toHaveValue('');
  await expect.element(screen.getByRole('region', {name: 'Notebook cells'})).not.toBeInTheDocument();
});

test("a new notebook's first cell takes the focus, and an opened notebook's doesn't", async () => {
  await prepareSidebar();
  const store = createBrowserStore();
  const opened = await store.create();
  const host: EditorHost = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  host.navigate(host.paths.edit(opened.id));
  const screen = await render(<DraftRoute host={host} />);
  const openedEditor = await waitForFirstEditor();
  expect(document.activeElement).not.toBe(openedEditor);

  await screen.getByRole('button', {name: 'New notebook'}).first().click();

  await vi.waitFor(() => {
    const editor = document.querySelector(FIRST_EDITOR);
    expect(editor).not.toBe(openedEditor);
    expect(document.activeElement).toBe(editor);
  });
});

test("a new notebook's title keeps the focus it took before the first cell's editor arrived", async () => {
  await prepareSidebar();
  const store = createBrowserStore();
  const opened = await store.create();
  const host: EditorHost = {...createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}), store};
  host.navigate(host.paths.edit(opened.id));
  const screen = await render(<DraftRoute host={host} />);
  const openedEditor = await waitForFirstEditor();
  const openedTitle = document.querySelector(TITLE_FIELD);
  // A screen reader or a script focuses a field without the press or key that would cancel the wait.
  const focusNewTitle = new MutationObserver(() => {
    const newTitle = document.querySelector<HTMLElement>(TITLE_FIELD);
    if (newTitle !== null && newTitle !== openedTitle) {
      focusNewTitle.disconnect();
      newTitle.focus();
    }
  });
  focusNewTitle.observe(document.body, {childList: true, subtree: true});
  onTestFinished(() => focusNewTitle.disconnect());

  await screen.getByRole('button', {name: 'New notebook'}).first().click();

  await vi.waitFor(() => {
    const editor = document.querySelector(FIRST_EDITOR);
    expect(editor).not.toBeNull();
    expect(editor).not.toBe(openedEditor);
  });
  expect(document.activeElement).toBe(document.querySelector(TITLE_FIELD));
});

test('a pending deletion cannot navigate away from a notebook opened afterwards', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const release = createDeferred<void>();
  onTestFinished(() => release.resolve());
  const host: EditorHost = {
    ...base,
    store: {
      ...base.store,
      remove: async id => {
        await release.promise;
        return base.store.remove(id);
      }
    }
  };
  const other = await host.store.open(OTHER_ID);
  host.navigate(host.paths.edit(SAMPLE_ID));
  const screen = await render(<Route host={host} />);
  await screen.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  host.navigate(host.paths.edit(OTHER_ID));
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(OTHER_ID)})).toBeVisible();
  release.resolve();
  await expect.element(screen.getByRole('link', {name: SAMPLE_ID, exact: true})).not.toBeInTheDocument();
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(OTHER_ID)})).toBeVisible();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
  expect(await host.store.open(OTHER_ID)).toEqual(other);
});

test('an accepted current deletion still returns home after its phone drawer retires', async () => {
  await prepareSidebar();
  await page.viewport(PHONE.width, PHONE.height);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const entered = createDeferred<void>();
  const release = createDeferred<void>();
  onTestFinished(() => release.resolve());
  const host: EditorHost = {
    ...base,
    store: {
      ...base.store,
      remove: async id => {
        entered.resolve();
        await release.promise;
        return base.store.remove(id);
      }
    }
  };
  const other = await host.store.open(OTHER_ID);
  host.navigate(host.paths.edit(SAMPLE_ID));
  const screen = await render(<Route host={host} />);
  await screen.getByRole('button', {name: SIDEBAR_CHROME.openLabel, exact: true}).click();
  await screen.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await entered.promise;

  await page.viewport(DESKTOP.width, DESKTOP.height);
  await expect
    .element(screen.getByRole('alertdialog', {name: 'Delete this notebook?'}))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole('heading', {name: host.paths.edit(SAMPLE_ID)})).toBeVisible();
  release.resolve();

  await expect.element(screen.getByRole('heading', {name: host.paths.home, exact: true})).toBeVisible();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
  expect(await host.store.open(OTHER_ID)).toEqual(other);
});

test('deleting an edited notebook leaves no journal containing its deleted content', async () => {
  await prepareSidebar();
  const store = createBrowserStore();
  const draft = await store.create();
  const other = await store.create();
  const otherOpening = await store.readSaved(other.id);
  if (otherOpening === undefined) {
    throw new Error('The other notebook was not saved.');
  }
  const notebookSelector = `[data-notebook-id="${CSS.escape(draft.id)}"]`;
  const marker = `deletedContent${draft.id}`;
  const entered = createDeferred<string>();
  const release = createDeferred<void>();
  const pending = new Set<Promise<unknown>>();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host: EditorHost = {
    ...base,
    store: {
      ...store,
      save: (...args) => {
        entered.resolve(args[1]);
        const save = release.promise.then(() => store.save(...args));
        pending.add(save);
        void save.then(
          () => pending.delete(save),
          () => pending.delete(save)
        );
        return save;
      }
    }
  };
  host.navigate(host.paths.edit(draft.id));
  const screen = await render(<DraftRoute host={host} />);
  onTestFinished(async () => {
    await screen.unmount();
    release.resolve();
    while (pending.size > 0) {
      await Promise.allSettled(pending);
    }
    await store.remove(draft.id);
    await store.remove(other.id);
    for (const key of Object.keys(localStorage)) {
      if (localStorage.getItem(key)?.includes(marker)) {
        localStorage.removeItem(key);
      }
    }
  });

  const editor = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('.cm-content[aria-label="Source of cell cell-1"]');
    if (found === null) {
      throw new Error('The notebook editor is not ready.');
    }
    return found;
  });
  await userEvent.click(editor);
  await userEvent.keyboard(marker);
  expect(await entered.promise).toContain(marker);
  expect((await store.open(draft.id))?.text).not.toContain(marker);
  const notebookRow = await vi.waitFor(() => {
    const row = document.querySelector(notebookSelector)?.closest('li');
    if (row === undefined || row === null) {
      throw new Error('The created notebook row is not ready.');
    }
    return row;
  });
  await page.elementLocator(notebookRow).getByRole('button', {name: 'More for Untitled'}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.element(screen.getByRole('heading', {name: host.paths.home, exact: true})).toBeVisible();
  await expect.poll(() => document.querySelector(notebookSelector)).toBeNull();
  expect(await store.open(draft.id)).toBeUndefined();
  const retainedAfterUnmount = Object.values(localStorage).some(value => value.includes(marker));
  release.resolve();
  while (pending.size > 0) {
    await Promise.allSettled(pending);
  }
  expect(await store.open(draft.id)).toBeUndefined();
  expect(retainedAfterUnmount).toBe(false);
  expect(await store.readSaved(other.id)).toEqual(otherOpening);
  expect(Object.values(localStorage).some(value => value.includes(marker))).toBe(false);
});

test('groups keep colliding notebook ids, selection, status and removal in their own stores', async () => {
  await prepareSidebar();
  const first = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const second = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const firstStore = {
    ...first.store,
    list: async () =>
      (await first.store.list()).map(item => ({
        ...item,
        status: {label: 'Pending <review>', tone: 'warning' as const},
        description: 'Expires <soon>'
      }))
  };
  const host: EditorHost = {
    ...first,
    notebookGroups: [
      {key: 'first', label: 'First', store: firstStore, edit: id => `/drafts/${id}/edit`, ownerKey: 'one'},
      {key: 'second', label: 'Second', store: second.store, edit: id => `/other/${id}/edit`, ownerKey: 'two'}
    ]
  };
  host.navigate(`/drafts/${SAMPLE_ID}/edit`);
  const screen = await render(<Route host={host} />);
  const firstGroup = screen.getByRole('region', {name: 'First'});
  const secondGroup = screen.getByRole('region', {name: 'Second'});
  const firstLink = firstGroup.getByRole('link', {name: SAMPLE_ID, exact: true});
  const secondLink = secondGroup.getByRole('link', {name: SAMPLE_ID, exact: true});
  await expect.element(firstLink).toHaveAttribute('aria-current', 'page');
  await expect.element(secondLink).not.toHaveAttribute('aria-current');
  expect(secondLink.element().getAttribute('href')).toBe(`/other/${SAMPLE_ID}/edit`);
  const descriptionId = firstLink.element().getAttribute('aria-describedby');
  expect(document.getElementById(descriptionId!)?.textContent).toBe('Pending <review> Expires <soon>');
  await userEvent.hover(secondLink);
  await secondGroup.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
  await screen.getByRole('menuitem', {name: 'Delete…'}).click();
  await screen.getByRole('button', {name: 'Delete', exact: true}).click();
  await expect.element(secondLink).not.toBeInTheDocument();
  await expect.element(secondGroup.getByRole('link', {name: OTHER_ID})).toHaveFocus();
  await expect.element(firstLink).toHaveAttribute('aria-current', 'page');
  expect(await first.store.open(SAMPLE_ID)).toBeDefined();
  expect(await second.store.open(SAMPLE_ID)).toBeUndefined();
  await expect.element(screen.getByRole('heading', {name: `/drafts/${SAMPLE_ID}/edit`})).toBeVisible();
});

test('a row with a detail shows it on a muted line under its title, as part of the link’s name', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const store = {
    ...base.store,
    list: async () =>
      (await base.store.list()).map(item =>
        item.id === SAMPLE_ID ? {...item, detail: 'notes/sample.md'} : item
      )
  };
  const host: EditorHost = {
    ...base,
    notebookGroups: [{key: 'folder', label: 'Folder', store, edit: id => `/files/${id}`, ownerKey: undefined}]
  };
  const screen = await render(<Route host={host} />);
  const group = screen.getByRole('region', {name: 'Folder'});
  const link = group.getByRole('link', {name: `${SAMPLE_ID} notes/sample.md`});
  await expect.element(link).toBeVisible();
  const [title, detail] = [...link.element().children];
  expect(detail!.getBoundingClientRect().top).toBeGreaterThanOrEqual(title!.getBoundingClientRect().bottom);
  expect(getComputedStyle(detail!).color).not.toBe(getComputedStyle(title!).color);
  expect(group.getByRole('link', {name: OTHER_ID, exact: true}).element().children).toHaveLength(0);
});

test('an empty hidden group stays hidden after its live list loads', async () => {
  await prepareSidebar();
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const list = vi.fn(async () => []);
  const store = {...base.store, list, readKeptList: () => []};
  const host: EditorHost = {
    ...base,
    notebookGroups: [
      {
        key: 'empty',
        label: 'Empty',
        store,
        edit: id => `/empty/${id}`,
        ownerKey: undefined,
        hideWhenEmpty: true
      }
    ]
  };
  const screen = await render(<Route host={host} />);
  await expect.element(screen.getByRole('heading', {name: '/'})).toBeVisible();
  await vi.waitFor(() => expect(list).toHaveBeenCalled());
  expect(document.querySelector('section[hidden]')).not.toBeNull();
});

test.each([
  {listing: 'unknown', presentation: 'inline'},
  {listing: 'unknown', presentation: 'glyph'},
  {listing: 'known-empty', presentation: 'glyph'}
] as const)(
  'the $listing group keeps its $presentation error without a visible empty heading',
  async ({listing, presentation}) => {
    await prepareSidebar();
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const message = 'The notebook list could not be read.';
    const listeners = new Set<() => void>();
    const store = {
      ...base.store,
      readKeptList: () => [],
      subscribe: (notify: () => void) => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
      list: async () => {
        throw new StoreRefusal(message);
      }
    };
    const host: EditorHost = {
      ...base,
      notebookGroups: [
        {
          key: 'kept',
          label: 'Kept',
          store,
          edit: base.paths.edit,
          ownerKey: undefined,
          hideWhenEmpty: true,
          initialNotebooks: listing === 'known-empty' ? [] : undefined,
          listFailure:
            presentation === 'glyph' ? error => ({glyph: cloudOffGlyph, message: error.message}) : undefined
        }
      ]
    };
    const screen = await render(<Route host={host} />);
    if (listing === 'known-empty') {
      for (const notify of listeners) {
        notify();
      }
    }
    const region = screen.getByRole('region', {name: 'Kept', exact: true});
    const problem =
      presentation === 'glyph' ? region.getByRole('button', {name: message}) : region.getByRole('alert');
    await expect.element(problem).toBeVisible();
    await expect.element(region.getByRole('heading')).not.toBeInTheDocument();
  }
);

test.each(['light', 'dark'])('the selected row answers hover without changing its box in %s', async theme => {
  await prepareSidebar();
  const previousTheme = document.documentElement.className;
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.classList.add(theme);
  onTestFinished(() => {
    document.documentElement.className = previousTheme;
  });
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  host.navigate(host.paths.edit(SAMPLE_ID));
  const screen = await render(<Route host={host} />);
  const link = screen.getByRole('link', {name: SAMPLE_ID, exact: true});
  await expect.element(link).toHaveAttribute('aria-current', 'page');
  const row = link.element().closest('li')!;
  await userEvent.hover(screen.getByRole('heading', {name: host.paths.edit(SAMPLE_ID)}));
  const restingTint = getComputedStyle(row).backgroundImage;
  const restingBox = row.getBoundingClientRect().toJSON();
  await userEvent.hover(link);
  expect(getComputedStyle(row).backgroundImage).not.toBe(restingTint);
  expect(row.getBoundingClientRect().toJSON()).toEqual(restingBox);
});

test.each(['selected', 'unselected'] as const)(
  'a %s row keeps only its copy tick visible without moving its title',
  async selection => {
    await prepareSidebar();
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const host: EditorHost = {
      ...base,
      slots: {
        notebookMenuActions: () => [{id: 'copy', label: 'Copy link', onAction: () => 'Link copied'}]
      },
      notebookGroups: [
        {key: 'local', label: 'Local', store: base.store, edit: base.paths.edit, ownerKey: undefined}
      ]
    };
    host.navigate(selection === 'selected' ? host.paths.edit(SAMPLE_ID) : '/');
    const screen = await render(<Route host={host} />);
    const link = screen.getByRole('link', {name: SAMPLE_ID, exact: true});
    await userEvent.hover(link);
    const row = link.element().closest('li')!;
    const before = row.getBoundingClientRect().toJSON();
    const trigger = screen.getByRole('button', {name: `More for ${SAMPLE_ID}`});
    const glyph = trigger.element().querySelector('svg')!.innerHTML;
    const titleBefore = link.element().getBoundingClientRect().toJSON();
    await screen.getByRole('button', {name: `More for ${SAMPLE_ID}`}).click();
    await screen.getByRole('menuitem', {name: 'Copy link'}).click();
    const status = row.querySelector<HTMLElement>('[role="status"]')!;
    await expect.element(status).toHaveTextContent('Link copied');
    await userEvent.hover(
      screen.getByRole('heading', {name: selection === 'selected' ? host.paths.edit(SAMPLE_ID) : '/'})
    );
    expect(trigger.element().querySelector('svg')!.innerHTML).not.toBe(glyph);
    expect(getComputedStyle(trigger.element()).opacity).toBe('1');
    expect(link.element().getBoundingClientRect().toJSON()).toEqual(titleBefore);
    expect(getComputedStyle(status).position).toBe('absolute');
    await trigger.click();
    await expect.element(screen.getByRole('menuitem', {name: 'Copy link'})).toBeVisible();
    expect(trigger.element().querySelector('svg')!.innerHTML).toBe(glyph);
    expect(row.getBoundingClientRect().toJSON()).toEqual(before);
  }
);

/*
 * Helpers.
 */

/** @sideEffect Holds accepted browser creates while their route changes. */
function heldBrowserCreates() {
  const store = createBrowserStore();
  const releases = [createDeferred<void>(), createDeferred<void>()] as const;
  const created = [createDeferred<{readonly id: string}>(), createDeferred<{readonly id: string}>()] as const;
  const state: {writes: Promise<{readonly id: string}>[]; count: number} = {writes: [], count: 0};
  const heldStore: EditorHost['store'] = {
    ...store,
    create: notebook => {
      const index = state.count++;
      const release = releases[index];
      const started = created[index];
      if (release === undefined || started === undefined) {
        throw new Error('Unexpected extra New notebook action.');
      }
      const work = store.create(notebook).then(async result => {
        started.resolve(result);
        await release.promise;
        return result;
      });
      state.writes.push(work);
      return work;
    }
  };
  onTestFinished(async () => {
    for (const release of releases) {
      release.resolve();
    }
    for (const result of await Promise.allSettled(state.writes)) {
      if (result.status === 'fulfilled') {
        await store.remove(result.value.id);
      }
    }
  });
  return {store, heldStore, created, releases, writes: state.writes};
}

async function waitForFirstEditor(): Promise<HTMLElement> {
  return vi.waitFor(
    () => {
      const found = document.querySelector<HTMLElement>(FIRST_EDITOR);
      if (found === null) {
        throw new Error('The notebook editor is not ready.');
      }
      return found;
    },
    {timeout: EDITOR_READY_MS}
  );
}

/** @sideEffect Opens the real desktop sidebar and restores its browser-owned preference afterwards. */
async function prepareSidebar(): Promise<void> {
  const previous = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousChoice = document.documentElement.dataset.sidebar;
  const viewport = {width: window.innerWidth, height: window.innerHeight};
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
    await page.viewport(viewport.width, viewport.height);
  });
  localStorage.setItem(SIDEBAR_CHROME.storageKey, 'open');
  document.documentElement.dataset.sidebar = 'open';
  await page.viewport(DESKTOP.width, DESKTOP.height);
}

function Route({host}: {host: EditorHost}) {
  const pathname = host.usePathname();
  const [queryClient] = useState(() => new QueryClient());
  const id = pathname.split('/')[2];
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={id}>
          <main>
            <SidebarToggle />
            <h1>{pathname}</h1>
          </main>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}

function DraftRoute({host, store}: {host: EditorHost; store?: EditorHost['store']}) {
  const pathname = host.usePathname();
  const [queryClient] = useState(() => new QueryClient());
  const id = pathname.split('/')[2];
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={id}>
          {id === undefined ? <h1>{pathname}</h1> : <DraftPage id={id} store={store} />}
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}
