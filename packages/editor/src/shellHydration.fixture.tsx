import {QueryClient} from '@tanstack/react-query';
import {LinkProvider, TextInput} from '@typerionlabs/ui';
import {act, StrictMode} from 'react';
import {hydrateRoot} from 'react-dom/client';
import type {Root} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {onTestFinished} from 'vitest';
import {page} from 'vitest/browser';

import {AppProvider, useApp} from '#/AppProvider.tsx';
import {AppShell} from '#/AppShell.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {PageFrame} from '#/PageFrame.tsx';
import {SHELL_HEAD_SCRIPT, SHELL_SCRIPT, SIDEBAR_CHROME} from '#/shellScript.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const PHONE = {width: 390, height: 844};
const IDENTIFIER_PREFIX = 'sidebar-hydration-';
const installedDocuments = new WeakSet<Document>();

/*
 * Helpers.
 */

/** @sideEffect Renders actual server markup and installs the native bootstrap before React starts. */
export async function renderEarlyShell(
  options: {
    readonly viewport?: {readonly width: number; readonly height: number};
    readonly storedChoice?: string;
    readonly host?: EditorHost;
  } = {}
) {
  const previousViewport = {width: window.innerWidth, height: window.innerHeight};
  const previousChoice = localStorage.getItem(SIDEBAR_CHROME.storageKey);
  const previousMarkupChoice = document.documentElement.dataset.sidebar;
  const previousWidth = document.documentElement.style.getPropertyValue('--sidebar-width');
  const host = options.host ?? createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const serverQuery = new QueryClient();
  const clientQuery = new QueryClient();
  // The app's hydration entry replays effects under `StrictMode`.
  const tree = (query: QueryClient) => (
    <StrictMode>
      <LinkProvider navigate={host.navigate}>
        <AppProvider host={host} queryClient={query}>
          <HydrationPage />
        </AppProvider>
      </LinkProvider>
    </StrictMode>
  );
  let root: Root | undefined;
  const container = document.createElement('div');
  onTestFinished(async () => {
    await runAct(async () => root?.unmount());
    container.remove();
    // A page bar that unmounts holding focus hands it to a shown bar a frame later. Waiting out that
    // frame lets the handoff find no bar, rather than the next test's shell.
    await new Promise(resolve => requestAnimationFrame(resolve));
    serverQuery.clear();
    clientQuery.clear();
    if (previousChoice === null) {
      localStorage.removeItem(SIDEBAR_CHROME.storageKey);
    } else {
      localStorage.setItem(SIDEBAR_CHROME.storageKey, previousChoice);
    }
    if (previousMarkupChoice === undefined) {
      delete document.documentElement.dataset.sidebar;
    } else {
      document.documentElement.dataset.sidebar = previousMarkupChoice;
    }
    document.documentElement.style.setProperty('--sidebar-width', previousWidth);
    await page.viewport(previousViewport.width, previousViewport.height);
  });
  const viewport = options.viewport ?? PHONE;
  await page.viewport(viewport.width, viewport.height);
  const storedChoice = options.storedChoice ?? 'closed';
  if (storedChoice === 'absent') {
    localStorage.removeItem(SIDEBAR_CHROME.storageKey);
  } else {
    localStorage.setItem(SIDEBAR_CHROME.storageKey, storedChoice);
  }
  runNativeScript(SHELL_HEAD_SCRIPT);
  container.innerHTML = renderToString(tree(serverQuery), {identifierPrefix: IDENTIFIER_PREFIX});
  document.body.appendChild(container);
  if (!installedDocuments.has(document)) {
    runNativeScript(SHELL_SCRIPT);
    installedDocuments.add(document);
  }
  return {
    container,
    hydrate: async (): Promise<void> => {
      if (root !== undefined) {
        throw new Error('The shell fixture has already hydrated.');
      }
      root = await runAct(async () =>
        hydrateRoot(container, tree(clientQuery), {identifierPrefix: IDENTIFIER_PREFIX})
      );
    }
  };
}

function HydrationPage() {
  const {host} = useApp();
  const currentId = host.usePathname().endsWith('/other/edit') ? 'other' : 'sample';
  return (
    <AppShell currentId={currentId}>
      <PageFrame title={currentId} heading={<h1>{currentId}</h1>}>
        <TextInput aria-label="Notebook note" />
      </PageFrame>
    </AppShell>
  );
}

/** @sideEffect Executes the same trusted inline source that the normal document parses. */
function runNativeScript(source: string): void {
  const script = document.createElement('script');
  script.textContent = source;
  document.head.appendChild(script);
  script.remove();
}

/** @sideEffect Sets React's act environment while manually committing the server-rendered root. */
async function runAct<T>(callback: () => Promise<T>): Promise<T> {
  const previous: unknown = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  try {
    return await act(callback);
  } finally {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
}
