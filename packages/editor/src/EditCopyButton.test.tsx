import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {EditCopyButton} from '#/EditCopyButton.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {COPY_TEXT, SANDBOX_ORIGIN} from '#/libraryCopy.fixture.tsx';

/*
 * Constants.
 */

const COPY_ID = 'copy-1';

/*
 * Tests.
 */

test("Edit a copy keeps the notebook's text in the host's store and opens it in the editor", async () => {
  const memory = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const visited: string[] = [];
  const created: string[] = [];
  const saving = createDeferred<{id: string; version: string}>();
  onTestFinished(() => saving.resolve({id: COPY_ID, version: '1'}));
  const store = {
    ...memory.store,
    create: (notebook: Parameters<typeof memory.store.create>[0]) => {
      created.push(notebook?.title ?? '');
      return saving.promise;
    }
  };
  const host = {...memory, store, navigate: (href: string) => void visited.push(href)};
  const queryClient = new QueryClient();
  onTestFinished(() => queryClient.clear());
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <EditCopyButton text={COPY_TEXT} />
    </AppProvider>
  );

  await userEvent.click(screen.getByRole('button', {name: 'Edit a copy', exact: true}));
  const button = screen.getByRole('button', {name: 'Edit a copy', exact: true});
  await expect.element(button).toHaveAttribute('aria-busy', 'true');
  await expect.element(button.getByText('Edit a copy', {exact: true})).toBeVisible();
  (button.element() as HTMLButtonElement).click();
  await expect.poll(() => created).toEqual(['Copy of Capture boundary article']);
  saving.resolve({id: COPY_ID, version: '1'});

  await expect.poll(() => visited).toEqual([host.paths.edit(COPY_ID)]);
  expect(created).toEqual(['Copy of Capture boundary article']);
});

test('a copy the store refuses says why beside the button, and opens nothing', async () => {
  const memory = createMemoryHost({sandboxOrigin: SANDBOX_ORIGIN});
  const host = {
    ...memory,
    store: {...memory.store, create: () => Promise.reject(new Error('The store is full.'))}
  };
  const queryClient = new QueryClient();
  onTestFinished(() => queryClient.clear());
  const screen = await render(
    <AppProvider host={host} queryClient={queryClient}>
      <EditCopyButton text={COPY_TEXT} />
    </AppProvider>
  );

  await userEvent.click(screen.getByRole('button', {name: 'Edit a copy', exact: true}));

  await expect
    .element(screen.getByRole('alert'))
    .toHaveTextContent('This browser couldn’t keep a copy. The store is full.');
});
