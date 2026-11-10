import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createDeferred} from '#/async.fixture.ts';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {NotebookRowMenu} from '#/NotebookRowMenu.tsx';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const NOTEBOOK = {id: SAMPLE_ID, title: 'Circle', editedAt: 0};

/*
 * Tests.
 */

test('cancelling deletion keeps the notebook and restores focus to its menu', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  await render(row(host, new QueryClient(), host.store.remove));
  const original = await host.store.open(SAMPLE_ID);
  await openDelete();
  await expect.element(page.getByText("You can't get it back.")).toBeVisible();
  await userEvent.click(page.getByRole('button', {name: 'Keep it'}));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', {name: 'More for Circle'})).toHaveFocus();
  expect(await host.store.open(SAMPLE_ID)).toEqual(original);
});

test('confirming removes the notebook while a pending deletion cannot be dismissed', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const gate = createDeferred<void>();
  onTestFinished(() => gate.resolve());
  await render(
    row(host, new QueryClient(), async id => {
      await gate.promise;
      await host.store.remove(id);
    })
  );
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await expect.element(page.getByRole('button', {name: 'Keep it'})).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('alertdialog')).toBeVisible();
  expect(await host.store.open(SAMPLE_ID)).toBeDefined();
  gate.resolve();
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
});

test('a failed deletion keeps the notebook and allows a retry', async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const remove = vi.fn(host.store.remove).mockRejectedValueOnce(new Error('Storage is unavailable.'));
  const original = await host.store.open(SAMPLE_ID);
  await render(row(host, new QueryClient(), remove));
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await expect.element(page.getByRole('alert')).toHaveTextContent('Storage is unavailable.');
  expect(await host.store.open(SAMPLE_ID)).toEqual(original);
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  expect(await host.store.open(SAMPLE_ID)).toBeUndefined();
});

test('a retired store finishing deletion cannot close its successor dialog', async () => {
  const original = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const successor = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const gate = createDeferred<void>();
  onTestFinished(() => gate.resolve());
  const query = new QueryClient();
  const kept = await successor.store.open(SAMPLE_ID);
  const screen = await render(
    row(original, query, async id => {
      await gate.promise;
      await original.store.remove(id);
    })
  );
  await openDelete();
  await userEvent.click(page.getByRole('button', {name: 'Delete', exact: true}));
  await screen.rerender(row(successor, query, successor.store.remove));
  await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  await openDelete();
  gate.resolve();
  await vi.waitFor(async () => expect(await original.store.open(SAMPLE_ID)).toBeUndefined());
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
  expect(await successor.store.open(SAMPLE_ID)).toEqual(kept);
  await userEvent.click(page.getByRole('button', {name: 'Keep it'}));
});

/*
 * Helpers.
 */

function row(host: EditorHost, query: QueryClient, onRemove: (id: string) => Promise<void>) {
  return (
    <AppProvider host={host} queryClient={query}>
      <NotebookRowMenu notebook={NOTEBOOK} onRemove={onRemove} />
    </AppProvider>
  );
}

/** @sideEffect Opens the real menu and its deletion confirmation. */
async function openDelete(): Promise<void> {
  await userEvent.click(page.getByRole('button', {name: 'More for Circle'}));
  await userEvent.click(page.getByRole('menuitem', {name: 'Delete…'}));
  await expect.element(page.getByRole('alertdialog', {name: 'Delete this notebook?'})).toBeVisible();
}
