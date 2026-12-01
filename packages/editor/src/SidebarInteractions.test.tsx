import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {act, useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';

/*
 * Constants.
 */

const DESKTOP = {width: 1280, height: 900};

// The handle's chunk is gone, as on a page left open across a deploy, and fails only once the page is up.
const loading = await vi.hoisted(async () => {
  const {createDeferred} = await import('#/async.fixture.ts');
  return {gate: createDeferred<void>(), state: {requested: false}};
});

vi.mock('@typerionlabs/ui/resize-handle', async () => {
  loading.state.requested = true;
  await loading.gate.promise;
  throw new Error('The resize handle could not load.');
});

/*
 * Tests.
 */

test('a resize handle that fails to load leaves the page and its sidebar in place', async () => {
  onTestFinished(() => loading.gate.resolve());
  await showSidebar();
  const screen = await render(<ShellPage />);
  const content = screen.getByText('The current notebook page.');
  await expect.element(content).toBeVisible();
  await expect.poll(() => loading.state.requested).toBe(true);
  await runAct(async () => {
    loading.gate.resolve();
    await expect(import('@typerionlabs/ui/resize-handle')).rejects.toThrow();
  });
  await expect.element(screen.getByRole('button', {name: 'New notebook'})).toBeVisible();
  await expect.element(content).toBeVisible();
  await expect.element(screen.getByRole('separator', {name: 'Resize sidebar'})).not.toBeInTheDocument();
});

/*
 * Helpers.
 */

/** @sideEffect Opens the sidebar column on a desktop viewport until the test ends. */
async function showSidebar(): Promise<void> {
  const previous = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousChoice = document.documentElement.dataset.sidebar;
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
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  localStorage.setItem(SIDEBAR_CHROME.storageKey, 'open');
  document.documentElement.dataset.sidebar = 'open';
  await page.viewport(DESKTOP.width, DESKTOP.height);
}

/**
 * Holds the test until React has drawn whatever `callback` leads to, Suspense retries included.
 * @sideEffect Sets React's act environment while `callback` runs.
 */
async function runAct(callback: () => Promise<void>): Promise<void> {
  const previous: unknown = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  try {
    await act(callback);
  } finally {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
}

function ShellPage() {
  const [host] = useState(() => createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'}));
  const [queryClient] = useState(() => new QueryClient());
  return (
    <AppProvider host={host} queryClient={queryClient}>
      <AppShell currentId={undefined}>
        <PageFrame title="Notebooks" heading={<h1>Notebooks</h1>}>
          <p>The current notebook page.</p>
        </PageFrame>
      </AppShell>
    </AppProvider>
  );
}
