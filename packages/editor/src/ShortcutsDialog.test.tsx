import '#/index.css';
import {QueryClient} from '@tanstack/react-query';
import {Button} from '@typerionlabs/ui';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AppProvider} from '#/AppProvider.tsx';
import {createMemoryHost, SAMPLE_ID} from '#/host.fixture.ts';
import {NotebookMenu} from '#/NotebookMenu.tsx';

/*
 * Tests.
 */

test('the notebook menu opens accessible help and Escape restores the menu trigger', async () => {
  const screen = await render(<ShortcutPage />);
  const opener = screen.getByRole('button', {name: 'More for Shortcuts'});
  await opener.click();
  await screen.getByRole('menuitem', {name: 'Keyboard shortcuts', exact: true}).click();
  const dialog = screen.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true});
  await expect.element(dialog).toBeVisible();
  await expect.element(dialog.getByRole('region', {name: 'Running cells'})).toBeVisible();
  const leave = dialog.getByRole('listitem').filter({hasText: 'Leave a cell editor'});
  await expect.element(leave).toBeVisible();
  expect(leave.element().textContent).toMatch(/Esc then ⇥/);
  expect((await axe.run(dialog.element())).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(opener).toHaveFocus();
});

test('question mark opens help outside text fields and restores the focused control', async () => {
  const screen = await render(<ShortcutPage />);
  const opener = screen.getByRole('button', {name: 'Focus here'});
  await opener.click();
  await userEvent.keyboard('?');
  const dialog = screen.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true});
  await expect.element(dialog).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(opener).toHaveFocus();
});

test.each(['Title', 'Search', 'Cell source', 'Notes', 'Plain editable'])(
  'question mark types in %s without opening help',
  async label => {
    const screen = await render(<ShortcutPage />);
    const field = screen.getByLabelText(label, {exact: true});
    await field.click();
    await userEvent.keyboard('?');
    await expect
      .element(screen.getByRole('dialog', {name: 'Keyboard shortcuts', exact: true}))
      .not.toBeInTheDocument();
    const element = field.element();
    const text =
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element.value
        : element.textContent;
    expect(text).toBe('?');
  }
);

/*
 * Helpers.
 */

function ShortcutPage() {
  const host = createMemoryHost({sandboxOrigin: 'http://sandbox.localhost:1'});
  return (
    <AppProvider host={host} queryClient={new QueryClient()}>
      <main>
        <NotebookMenu
          notebook={{id: SAMPLE_ID, title: 'Shortcuts'}}
          store={host.store}
          ownerKey={undefined}
          onRemove={async () => undefined}
        />
        <Button>Focus here</Button>
        <input aria-label="Title" />
        <input type="search" aria-label="Search" />
        <div contentEditable role="textbox" aria-label="Cell source" />
        <textarea aria-label="Notes" />
        <div contentEditable aria-label="Plain editable" />
      </main>
    </AppProvider>
  );
}
