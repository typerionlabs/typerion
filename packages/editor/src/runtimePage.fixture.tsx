import {QueryClient} from '@tanstack/react-query';
import {expect} from 'vitest';
import {render} from 'vitest-browser-react';
import {commands, page, userEvent} from 'vitest/browser';
import type {Locator} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {DraftPage} from '#/DraftPage.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type {EditorHost} from '#/types/host.ts';

/*
 * Types.
 */

export type ViewFrameReading = {
  readonly bodyText: string;
  readonly frameVisible: boolean;
  readonly bodyVisible: boolean;
  readonly vegaRectCount: number;
};

export type PythonPrestartScope = {
  readonly pageUrl: string;
  readonly testFrameUrl: string;
};

declare module 'vitest/browser' {
  interface BrowserCommands {
    waitForRuntimeIdle: () => Promise<void>;
    readViewFrame: (selector: string) => Promise<ViewFrameReading>;
    readDisplayRequests: (since: number) => Promise<readonly string[]>;
    watchPythonPrestart: (coreFiles: readonly string[]) => Promise<PythonPrestartScope>;
    requestPythonPrestartNoise: () => Promise<string>;
    requestPythonPrestartSibling: (url: string) => Promise<void>;
    readPythonPrestart: () => Promise<readonly string[]>;
    stopPythonPrestart: () => Promise<void>;
  }
}

/*
 * Constants.
 */

const VIEW_READ_TIMEOUT_MS = 30_000;

/*
 * Helpers.
 */

/**
 * The editor on `text`, with its cells run in the sandbox `globalSetup` serves, on the notebook's own
 * `*.localhost` origin.
 * @sideEffect Renders the page.
 */
export function renderRunnablePage(text: string, resolve?: EditorHost['resolve']): ReturnType<typeof render> {
  const host = createMemoryHost({
    sandboxOrigin: `http://runnable.localhost:${SANDBOX_PORT}`,
    notebooks: {runnable: text},
    resolve
  });
  return render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <DraftPage id="runnable" />
    </AppProvider>
  );
}

/** @sideEffect Presses Run all through the visible bar or its folded menu. */
export async function pressRunAll(): Promise<void> {
  const direct = page.getByRole('button', {name: 'Run all', exact: true});
  if (direct.query()) {
    await userEvent.click(direct);
    return;
  }
  await userEvent.click(page.getByRole('button', {name: 'More actions', exact: true}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Run all', exact: true}));
}

/**
 * Cross-origin frame assertions need the native provider, not the in-page DOM selector engine.
 * @sideEffect Reads a sandbox view.
 */
export async function expectViewFrameText(frame: Locator, text: string): Promise<void> {
  await expect
    .poll(() => commands.readViewFrame(frame.selector), {timeout: VIEW_READ_TIMEOUT_MS})
    .toMatchObject({bodyText: expect.stringContaining(text), frameVisible: true, bodyVisible: true});
}
