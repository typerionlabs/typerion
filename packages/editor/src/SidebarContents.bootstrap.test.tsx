import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {LinkProvider} from '@typerionlabs/ui';
import axe from 'axe-core';
import {renderToString} from 'react-dom/server';
import {expect, onTestFinished, test} from 'vitest';
import {page} from 'vitest/browser';

import {AppShell} from '#/AppShell.tsx';
import {EditorProvider} from '#/EditorProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {SHELL_HEAD_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';

/*
 * Constants.
 */

const CACHE_KEY = 'typerion:sidebar-cache-native-test';
const DESKTOP = {width: 1280, height: 900};
const LITERAL_TITLE = '<img src=x onerror="document.title=\'Injected\'"> & observations';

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
      <EditorProvider host={host} queryClient={query}>
        <AppShell currentId="__proto__">
          <PageFrame title="Cached notebooks" heading={<h1>Cached notebooks</h1>}>
            <p>Notebook content</p>
          </PageFrame>
        </AppShell>
      </EditorProvider>
    </LinkProvider>
  );
  document.body.appendChild(container);
  const scripts = [...container.querySelectorAll('script')].map(script => script.textContent ?? '');
  for (const source of scripts) {
    runServerScript(source);
  }
  const region = page.getByRole('region', {name: 'Notebooks'});
  await expect.element(region).toBeVisible();
  const links = [...region.element().querySelectorAll<HTMLAnchorElement>('a')];
  expect(links.map(link => [link.textContent, link.href, link.getAttribute('aria-current')])).toEqual([
    [LITERAL_TITLE, new URL(host.paths.edit('__proto__'), window.location.href).href, 'page'],
    ['Second notebook', new URL(host.paths.edit('constructor'), window.location.href).href, null]
  ]);
  expect(region.element().querySelector('img')).toBeNull();
  expect((await axe.run(container)).violations).toEqual([]);
});

/*
 * Helpers.
 */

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
