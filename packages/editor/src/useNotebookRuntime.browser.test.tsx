import '#/index.css';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import type * as RuntimeModule from '@typerionlabs/runtime';
import type {RuntimeMessage} from '@typerionlabs/runtime';
import {RUNTIME_CHANNEL} from '@typerionlabs/runtime/schemas';
import {beforeEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {pinInstalledPackages} from '#/lib/pinInstalledPackages.ts';
import {NotebookReader} from '#/NotebookReader.tsx';
import {prepareNotebookReader} from '#/readerPreparation.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

vi.mock('#/lib/pinInstalledPackages.ts', {spy: true});

/*
 * Constants.
 */

const NOTEBOOK = `---
typerion: 1
title: 'Pins'
summary: ''
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`
`;

const PACKAGES = {glue: {version: '1.8.0', sha256: 'a'.repeat(64)}};

/** What an R run reports it installed, as the runtime sends it. */
const INSTALLED: RuntimeMessage = {
  channel: RUNTIME_CHANNEL,
  type: 'cell-packages',
  name: 'answer',
  ecosystem: 'cran',
  packages: PACKAGES
};

/** Each runtime's listener, in the order the pages started them. */
const listeners = vi.hoisted((): ((message: RuntimeMessage) => void)[] => []);

vi.mock('@typerionlabs/runtime', async original => {
  const runtime = await original<typeof RuntimeModule>();
  return {
    ...runtime,
    createRuntimeHost: (...args: Parameters<typeof runtime.createRuntimeHost>) => {
      listeners.push(args[2]);
      return runtime.createRuntimeHost(...args);
    }
  };
});

/*
 * Tests.
 */

beforeEach(() => {
  listeners.length = 0;
  vi.mocked(pinInstalledPackages).mockClear();
});

test('a draft page pins what a run reports it installed', async () => {
  await renderRunnablePage(NOTEBOOK);

  await deliverToLatestRuntime(INSTALLED);

  expect(pinInstalledPackages).toHaveBeenCalledWith(expect.anything(), 'answer', PACKAGES);
});

test('a reader page never pins, since it keeps no lock of its own', async () => {
  const source = await prepare(NOTEBOOK);
  await render(
    <NotebookReader
      source={source}
      sandboxOrigin={`http://pins.localhost:${SANDBOX_PORT}`}
      headingPlacement="pageEdge"
    />
  );

  await deliverToLatestRuntime(INSTALLED);

  expect(pinInstalledPackages).not.toHaveBeenCalled();
});

/*
 * Helpers.
 */

/** @sideEffect Hands `message` to the newest runtime's listener, once one has started. */
async function deliverToLatestRuntime(message: RuntimeMessage): Promise<void> {
  await expect.poll(() => listeners.length).toBeGreaterThan(0);
  listeners.at(-1)?.(message);
}

async function prepare(text: string): Promise<NotebookReaderSource> {
  const {notebook} = readNotebookFile(text);
  if (notebook === undefined) {
    throw new Error('The fixture notebook must read.');
  }
  const checker = createNotebookChecker({resolve: async () => ({kind: 'missing'})});
  try {
    const outcome = await checker.check(notebook);
    if (outcome.kind !== 'checked') {
      throw new Error(outcome.message);
    }
    return await prepareNotebookReader({notebook, build: outcome.result});
  } finally {
    checker.dispose();
  }
}
