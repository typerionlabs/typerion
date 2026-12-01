import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {EARLY_INPUT_SCRIPT, LinkProvider} from '@typerionlabs/ui';
import {countLateCodeReports, withGoneExport} from '@typerionlabs/ui/testing/missing-chunk';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import type * as NotebookMenuModule from '#/NotebookMenu.tsx';
import {SIDEBAR_CHROME} from '#/shellScript.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const DESKTOP = {width: 1280, height: 900};

const chunk = vi.hoisted(() => ({isGone: true, loads: 0}));

vi.mock('#/NotebookMenu.tsx', async importOriginal =>
  withGoneExport(chunk, await importOriginal<typeof NotebookMenuModule>(), 'NotebookMenu')
);

/*
 * Tests.
 */

test('row menus whose code is gone leave the rows, say so, and a press opens the menu once it is back', async () => {
  await showSidebar();
  runNativeScript(EARLY_INPUT_SCRIPT);
  const reports = countLateCodeReports();
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(<Route host={host} />);
  const notebooks = screen.getByRole('region', {name: 'Notebooks', exact: true});
  const more = notebooks.getByRole('button', {name: `More for ${SAMPLE_ID}`});
  await expect.element(more).toBeVisible();
  await expect.poll(() => reports.count).toBeGreaterThan(0);
  await expect.element(notebooks.getByRole('link', {name: SAMPLE_ID})).toBeVisible();
  await expect.element(screen.getByRole('heading', {level: 1})).toBeVisible();

  chunk.isGone = false;
  await more.click();

  await expect.element(page.getByRole('menu')).toBeVisible();
});

/*
 * Helpers.
 */

/** @sideEffect Opens the sidebar column on a desktop viewport until the test ends. */
async function showSidebar(): Promise<void> {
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

/** @sideEffect Executes the trusted head script as the page's document would. */
function runNativeScript(source: string): void {
  const script = document.createElement('script');
  script.textContent = source;
  document.head.appendChild(script);
  script.remove();
}

function Route({host}: {host: EditorHost}) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <LinkProvider navigate={host.navigate}>
      <AppProvider host={host} queryClient={queryClient}>
        <AppShell currentId={undefined}>
          <main>
            <h1>Front page</h1>
          </main>
        </AppShell>
      </AppProvider>
    </LinkProvider>
  );
}
