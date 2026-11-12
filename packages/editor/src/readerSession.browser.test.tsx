import '#/index.css';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import type * as RuntimeModule from '@typerionlabs/runtime';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {NotebookReader} from '#/NotebookReader.tsx';
import {prepareNotebookReader} from '#/readerPreparation.ts';
import {renderRunnablePage} from '#/runtimePage.fixture.tsx';
import {SANDBOX_PORT} from '#/sandbox.fixture.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

/*
 * Constants.
 */

const REFUSED =
  'This notebook couldn’t start running. It’s a fault in Typerion. Reload the page and run it again.';

/** What the runtime throws here, which only the console may show. */
const THROWN = 'The runtime refused this run for the test.';

const SANDBOX_ORIGIN = `http://refused.localhost:${SANDBOX_PORT}`;

const NOTEBOOK = `---
typerion: 1
title: 'Refused'
summary: ''
---

\`\`\`ts {#answer}
export const answer = 42;
\`\`\`
`;

/*
 * Tests.
 */

// Every runtime here refuses every run, as a fault in Typerion would.
vi.mock('@typerionlabs/runtime', async original => {
  const runtime = await original<typeof RuntimeModule>();
  return {
    ...runtime,
    createRuntimeHost: (...args: Parameters<typeof runtime.createRuntimeHost>) => ({
      ...runtime.createRuntimeHost(...args),
      run: () => {
        throw new Error(THROWN);
      }
    })
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("a draft whose run the runtime refuses says so on the notebook's line, and its cells stay not run", async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await renderRunnablePage(NOTEBOOK);

  await expect.element(page.getByRole('status').filter({hasText: REFUSED})).toBeVisible();
  await expect
    .element(
      page.getByRole('article', {name: 'Cell answer'}).getByRole('status').filter({hasText: 'Not run'})
    )
    .toBeVisible();
  expect(document.body.textContent).not.toContain(THROWN);
  expect(logged).toHaveBeenCalledWith('The runtime refused a run of runnable.', expect.any(Error));
});

test('a reader page whose run the runtime refuses says so, and never shows what the runtime threw', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const source = await prepare(NOTEBOOK);
  await render(<NotebookReader source={source} sandboxOrigin={SANDBOX_ORIGIN} headingPlacement="pageEdge" />);

  await expect.element(page.getByRole('status').filter({hasText: REFUSED})).toBeVisible();
  expect(document.body.textContent).not.toContain(THROWN);
  expect(logged).toHaveBeenCalledWith(`The runtime refused a run of ${SANDBOX_ORIGIN}.`, expect.any(Error));
});

/*
 * Helpers.
 */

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
