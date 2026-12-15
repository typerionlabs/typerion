import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {LinkProvider} from '@typerionlabs/ui';
import {moveMouse} from '@typerionlabs/ui/testing/pointer';
import axe from 'axe-core';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test} from 'vitest';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {renderEarlyShell} from '#/shellHydration.fixture.tsx';
import {SHELL_HEAD_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';

/*
 * Constants.
 */

const CACHE_KEY = 'typerion:sidebar-cache-native-test';
const DESKTOP = {width: 1280, height: 900};
const LITERAL_TITLE = '<img src=x onerror="document.title=\'Injected\'"> & observations';
const OWNED_ENTRY = {
  id: 'a/b',
  title: LITERAL_TITLE,
  editedAt: 1,
  status: {label: '<b>Pending</b>', tone: 'warning'},
  description: '<img src=x> expires soon'
};

/*
 * Tests.
 */

test('cached first-paint links keep prototype ids and literal titles without running authored markup', async () => {
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  const previousCache = localStorage.getItem(CACHE_KEY);
  const previousChoice = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousMarkupChoice = document.documentElement.dataset.sidebar;
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {...base, store: {...base.store, keptListStorageKey: CACHE_KEY}};
  const query = new QueryClient();
  const container = document.createElement('div');
  onTestFinished(async () => {
    container.remove();
    query.clear();
    restoreStorage(CACHE_KEY, previousCache);
    restoreStorage(SIDEBAR_CHROME.storageKey, previousChoice);
    if (previousMarkupChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousMarkupChoice;
    }
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  await page.viewport(DESKTOP.width, DESKTOP.height);
  localStorage.setItem(SIDEBAR_CHROME.storageKey, 'open');
  localStorage.setItem(
    CACHE_KEY,
    JSON.stringify([
      {id: '__proto__', title: LITERAL_TITLE, editedAt: 0},
      {id: 42, title: 'Malformed hint', editedAt: 1},
      {id: 'constructor', title: 'Second notebook', editedAt: 2}
    ])
  );
  runServerScript(SHELL_HEAD_SCRIPT);
  container.innerHTML = renderToString(
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={query}>
        <AppShell currentId="__proto__">
          <PageFrame title="Cached notebooks" heading={<h1>Cached notebooks</h1>}>
            <p>Notebook content</p>
          </PageFrame>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
  document.body.appendChild(container);
  const region = page.getByRole('region', {name: 'Notebooks'});
  expect(page.getByRole('heading', {name: 'Notebooks', exact: true}).elements()).toHaveLength(1);
  expect(region.element().querySelector('a')).toBeNull();
  const scripts = [...container.querySelectorAll('script')].map(script => script.textContent ?? '');
  for (const source of scripts) {
    runServerScript(source);
  }
  await expect.element(region).toBeVisible();
  const links = [...region.element().querySelectorAll<HTMLAnchorElement>('a')];
  expect(links.map(link => [link.textContent, link.href, link.getAttribute('aria-current')])).toEqual([
    [LITERAL_TITLE, new URL(host.paths.edit('__proto__'), window.location.href).href, 'page'],
    ['Second notebook', new URL(host.paths.edit('constructor'), window.location.href).href, null]
  ]);
  expect(region.element().querySelector('img')).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});

test.each([
  {label: 'another owner', cache: {ownerKey: 'owner-b', entries: [OWNED_ENTRY]}},
  {label: 'a missing owner', cache: {entries: [OWNED_ENTRY]}},
  {label: 'an unowned array', cache: [OWNED_ENTRY]}
])('an owned group never paints a cache from $label', ({cache}) => {
  const {section, paint} = renderOwnedGroup(cache);
  paint();
  expect(section.hidden).toBe(true);
  expect(section.querySelector('a')).toBeNull();
  expect(localStorage.getItem(CACHE_KEY)).toBe(JSON.stringify(cache));
});

test('a matching owner paints escaped row titles, descriptions and edit paths', () => {
  const {section, paint} = renderOwnedGroup({ownerKey: 'owner-a', entries: [OWNED_ENTRY]});
  expect(section.hidden).toBe(true);
  paint();
  expect(section.hidden).toBe(false);
  const link = section.querySelector('a');
  if (link === null) {
    throw new Error('The matching owner needs its cached notebook link.');
  }
  expect(link.textContent).toBe(LITERAL_TITLE);
  expect(link.href).toBe(new URL('/private/a%2Fb', window.location.href).href);
  expect(section.querySelector('img')).toBeNull();
  const descriptionId = link.getAttribute('aria-describedby');
  if (descriptionId === null) {
    throw new Error('The cached notebook needs its accessible description.');
  }
  expect(document.getElementById(descriptionId)?.textContent).toBe('<b>Pending</b> <img src=x> expires soon');
  expect(section.querySelector('[data-tone="warning"]')).not.toBeNull();
});

test('a cached row with a detail paints it under its title, keeping its description apart', () => {
  const entry = {...OWNED_ENTRY, detail: 'notes/<b>stars</b>.typerion.md'};
  const {section, paint} = renderOwnedGroup({ownerKey: 'owner-a', entries: [entry]});
  paint();
  const link = section.querySelector('a');
  if (link === null) {
    throw new Error('The matching owner needs its cached notebook link.');
  }
  expect([...link.children].map(line => line.textContent)).toEqual([LITERAL_TITLE, entry.detail]);
  expect(link.children[1]!.className).toContain(link.children[0]!.className);
  expect(link.children[1]!.className).not.toBe(link.children[0]!.className);
  const descriptionId = link.getAttribute('aria-describedby');
  expect(document.getElementById(descriptionId!)?.textContent).toBe(
    '<b>Pending</b> <img src=x> expires soon'
  );
});

test.each(['visible cache', 'native fallback'] as const)(
  'an unowned group paints only admitted rows from its %s',
  source => {
    const previous = localStorage.getItem(CACHE_KEY);
    const fallbackKey = `${CACHE_KEY}:native`;
    const previousFallback = localStorage.getItem(fallbackKey);
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const host = {
      ...base,
      notebookGroups: [
        {
          key: 'local',
          label: 'Local',
          store: {
            ...base.store,
            keptListStorageKey: CACHE_KEY,
            draftSnapshotKey: fallbackKey,
            snapshotAdmissionScript: '(id) => id === "local"'
          },
          edit: base.paths.edit,
          ownerKey: undefined,
          hideWhenEmpty: true,
          pendingRows: 'none' as const
        }
      ]
    };
    const query = new QueryClient();
    const container = document.createElement('div');
    onTestFinished(() => {
      container.remove();
      query.clear();
      restoreStorage(CACHE_KEY, previous);
      restoreStorage(fallbackKey, previousFallback);
    });
    localStorage.removeItem(CACHE_KEY);
    const storageKey = source === 'visible cache' ? CACHE_KEY : fallbackKey;
    localStorage.setItem(
      storageKey,
      JSON.stringify([
        {id: 'local', title: 'Local notebook', editedAt: 0},
        {id: 'private', title: 'Private copy', editedAt: 1}
      ])
    );
    container.innerHTML = renderToString(
      <LinkProvider navigate={host.navigate}>
        <AppProvider host={host} queryClient={query}>
          <AppShell currentId={undefined}>
            <main>Content</main>
          </AppShell>
        </AppProvider>
      </LinkProvider>
    );
    document.body.appendChild(container);
    const section = container.querySelector('section');
    const script = section?.querySelector('script');
    if (script === null || script === undefined) {
      throw new Error('The group first paint script is missing.');
    }
    runServerScript(script.textContent ?? '');
    expect(section?.hidden).toBe(false);
    expect(section?.querySelector('a')?.textContent).toBe('Local notebook');
    expect(section?.querySelectorAll('a')).toHaveLength(1);
    expect(section?.querySelector('[data-sidebar-pending]')).toBeNull();
  }
);

test('an empty live group retires its visible cached first paint after hydration', async () => {
  const previous = localStorage.getItem(CACHE_KEY);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {
    ...base,
    notebookGroups: [
      {
        key: 'kept',
        label: 'Kept',
        store: {
          ...base.store,
          keptListStorageKey: CACHE_KEY,
          readKeptList: () => [],
          list: async () => []
        },
        edit: base.paths.edit,
        ownerKey: 'first',
        hideWhenEmpty: true
      }
    ]
  };
  onTestFinished(() => restoreStorage(CACHE_KEY, previous));
  localStorage.setItem(
    CACHE_KEY,
    JSON.stringify({
      ownerKey: 'first',
      entries: [{id: 'stale', title: 'Cached notebook', editedAt: 0}]
    })
  );
  const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'open', host});
  const section = shell.container.querySelector('section');
  const script = section?.querySelector('script');
  if (script === null || script === undefined) {
    throw new Error('The group first paint script is missing.');
  }
  runServerScript(script.textContent ?? '');
  expect(section?.hidden).toBe(false);
  expect(section?.querySelector('a')?.textContent).toBe('Cached notebook');

  await shell.hydrate();

  await expect.poll(() => section?.hidden).toBe(true);
  await expect.element(page.getByRole('link', {name: 'Cached notebook'})).not.toBeInTheDocument();
});

test.each(['server', 'cache'] as const)(
  '%s row menus share their idle, hover and focus appearance before and after hydration',
  async source => {
    const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
    const entries = [
      {
        id: 'published',
        title: 'Published notebook',
        editedAt: 0,
        status: {label: 'Published.', tone: 'accent' as const}
      }
    ];
    const previousCache = localStorage.getItem(CACHE_KEY);
    onTestFinished(() => restoreStorage(CACHE_KEY, previousCache));
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
    const host = {
      ...base,
      notebookGroups: [
        {
          key: 'kept',
          label: 'Kept',
          ownerKey: undefined,
          edit: base.paths.edit,
          initialNotebooks: source === 'server' ? entries : undefined,
          store: {...base.store, keptListStorageKey: CACHE_KEY, list: async () => entries}
        }
      ]
    };
    const shell = await renderEarlyShell({viewport: DESKTOP, storedChoice: 'open', host});
    for (const script of shell.container.querySelectorAll('section script')) {
      runServerScript(script.textContent ?? '');
    }
    const link = page.getByRole('link', {name: 'Published notebook', exact: true});
    const trigger = page.getByRole('button', {name: 'More for Published notebook'});
    const dot = shell.container.querySelector<HTMLElement>('[data-tone="accent"]')!;
    await userEvent.hover(page.getByRole('main'));
    expect(getComputedStyle(trigger.element()).opacity).toBe('0');
    await expect.element(dot).toBeVisible();
    const bounds = link.element().getBoundingClientRect().toJSON();
    await userEvent.hover(link);
    expect(getComputedStyle(trigger.element()).opacity).toBe('1');
    await expect.element(dot).not.toBeVisible();
    await userEvent.hover(page.getByRole('main'));
    link.element().focus();
    await userEvent.keyboard('{Tab}');
    expect(getComputedStyle(trigger.element()).opacity).toBe('1');
    await expect.element(dot).not.toBeVisible();
    trigger.element().blur();

    await shell.hydrate();
    await expect.element(trigger).toHaveAttribute('aria-expanded', 'false');
    const liveDot = shell.container.querySelector<HTMLElement>('[data-tone="accent"]')!;
    expect(getComputedStyle(trigger.element()).opacity).toBe('0');
    await expect.element(liveDot).toBeVisible();
    await userEvent.hover(link);
    await trigger.click();
    await moveMouse({x: DESKTOP.width / 2, y: DESKTOP.height - 1});
    await expect.element(page.getByRole('menu')).toBeVisible();
    expect(getComputedStyle(trigger.element()).opacity).toBe('1');
    await expect.element(liveDot).not.toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(trigger).toHaveFocus();
    expect(getComputedStyle(trigger.element()).opacity).toBe('1');
    expect(link.element().getBoundingClientRect().toJSON()).toEqual(bounds);
  }
);

/*
 * Helpers.
 */

/** @sideEffect Renders an owned group's server shell with its saved cache. */
function renderOwnedGroup(cache: unknown) {
  const previous = localStorage.getItem(CACHE_KEY);
  const base = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const host = {
    ...base,
    notebookGroups: [
      {
        key: 'private',
        label: 'Private',
        store: {...base.store, keptListStorageKey: CACHE_KEY},
        edit: (id: string) => `/private/${encodeURIComponent(id)}`,
        ownerKey: 'owner-a',
        hideWhenEmpty: true
      }
    ]
  };
  const query = new QueryClient();
  const container = document.createElement('div');
  onTestFinished(() => {
    container.remove();
    query.clear();
    restoreStorage(CACHE_KEY, previous);
  });
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  container.innerHTML = renderToString(
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={query}>
        <AppShell currentId={undefined}>
          <main>Content</main>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
  document.body.appendChild(container);
  const section = container.querySelector('section');
  const script = section?.querySelector('script');
  if (section === null || script === null || script === undefined) {
    throw new Error('The owned group needs its first paint script.');
  }
  return {section, paint: () => runServerScript(script.textContent ?? '')};
}

/** @sideEffect Executes the server's actual trusted script text as a native browser script. */
function runServerScript(source: string): void {
  const script = document.createElement('script');
  script.textContent = source;
  document.body.appendChild(script);
  script.remove();
}

/** @sideEffect Restores the storage entry exactly as it was before this native fixture. */
function restoreStorage(key: string, value: string | null): void {
  if (value === null) {
    localStorage.removeItem(key);
  } else {
    localStorage.setItem(key, value);
  }
}
