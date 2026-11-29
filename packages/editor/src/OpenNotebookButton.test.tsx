import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createMemoryHost} from '#/host.fixture.ts';
import {OpenNotebookButton} from '#/OpenNotebookRow.tsx';
import type {EditorHost} from '#/types/host.ts';

/*
 * Constants.
 */

const REFUSAL = 'This host has set aside its remaining notebooks.';

const JUPYTER_TEXT = JSON.stringify({nbformat: 4, nbformat_minor: 5, metadata: {}, cells: []});

/*
 * Tests.
 */

test('sidebar Open follows the current store and does not open a refused picker', async () => {
  const first = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const second = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const firstListeners = new Set<() => void>();
  const secondListeners = new Set<() => void>();
  const firstPolicy: {refusal: string | undefined} = {refusal: REFUSAL};
  const secondPolicy: {refusal: string | undefined} = {refusal: undefined};
  const firstHost: EditorHost = {
    ...first,
    store: {
      ...first.store,
      readCreationRefusal: () => firstPolicy.refusal,
      subscribe: notify => {
        firstListeners.add(notify);
        return () => firstListeners.delete(notify);
      }
    }
  };
  const secondHost: EditorHost = {
    ...second,
    store: {
      ...second.store,
      readCreationRefusal: () => secondPolicy.refusal,
      subscribe: notify => {
        secondListeners.add(notify);
        return () => secondListeners.delete(notify);
      }
    }
  };
  const nativeClick = vi.spyOn(HTMLInputElement.prototype, 'click');
  onTestFinished(() => nativeClick.mockRestore());
  const query = new QueryClient();
  const screen = await render(
    <AppProvider host={firstHost} queryClient={query}>
      <OpenNotebookButton host={firstHost} />
    </AppProvider>
  );
  const button = screen.getByRole('button', {name: 'Open notebook', exact: true});
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  expect((button.element() as HTMLButtonElement).tabIndex).toBeGreaterThanOrEqual(0);
  await expect.element(button).toHaveAttribute('aria-disabled', 'true');
  button.element().focus();
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(nativeClick).not.toHaveBeenCalled();
  const retired = [...firstListeners];

  await screen.rerender(
    <AppProvider host={secondHost} queryClient={query}>
      <OpenNotebookButton host={secondHost} />
    </AppProvider>
  );
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  expect(firstListeners.size).toBe(0);
  firstPolicy.refusal = 'A retired store refuses creation.';
  for (const notify of retired) {
    notify();
  }
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  expect(screen.container.textContent).not.toContain(firstPolicy.refusal);

  secondPolicy.refusal = REFUSAL;
  for (const notify of secondListeners) {
    notify();
  }
  await expect.element(button).toHaveAttribute('aria-disabled', 'true');
  await expect.element(screen.getByText(REFUSAL, {exact: true})).toBeVisible();
  secondPolicy.refusal = undefined;
  for (const notify of secondListeners) {
    notify();
  }
  await expect.element(button).not.toHaveAttribute('aria-disabled', 'true');
  await expect.element(screen.getByText(REFUSAL, {exact: true})).not.toBeInTheDocument();
});

test("the sidebar's Open notebook shows the note too", async () => {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  const screen = await render(
    <AppProvider host={host} queryClient={new QueryClient()}>
      <OpenNotebookButton host={host} />
    </AppProvider>
  );
  const picker = screen.container.querySelector<HTMLInputElement>('input[type="file"]');

  await userEvent.upload(page.elementLocator(picker!), new File([JUPYTER_TEXT], 'stars.ipynb'));

  await expect.element(screen.getByRole('group', {name: 'Convert stars.ipynb'})).toBeVisible();
});
