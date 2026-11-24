import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {AlertDialog, Dialog} from '#/Dialog.tsx';

/*
 * Tests.
 */

test('a dialog takes focus as it opens, and Escape gives it back to what opened it', async () => {
  const screen = await render(<SettingsDemo isBusy={false} />);
  const opener = screen.getByRole('button', {name: 'Settings'});

  await userEvent.keyboard('{Tab}{Enter}');
  await expect.element(screen.getByRole('dialog', {name: 'Settings'})).toBeVisible();
  const done = screen.getByRole('button', {name: 'Done'});
  await expect.element(done).toHaveFocus();
  expect(getComputedStyle(done.element()).outlineStyle).toBe('solid');
  expect((await axe.run(screen.getByRole('dialog').element())).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(opener).toHaveFocus();
  expect(getComputedStyle(opener.element()).outlineStyle).toBe('solid');
});

test('a busy dialog stays open through Escape', async () => {
  const screen = await render(<SettingsDemo isBusy />);

  await userEvent.click(screen.getByRole('button', {name: 'Settings'}));
  await expect.element(screen.getByRole('dialog')).toBeVisible();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).toBeVisible();
});

test('an alert dialog closes from its cancel, and leaves its action to close it', async () => {
  const onAction = vi.fn();
  const onOpenChange = vi.fn();
  await userEvent.keyboard('{Tab}');
  const screen = await render(
    <AlertDialog
      title="Delete “Orbits”?"
      isOpen
      onOpenChange={onOpenChange}
      cancelLabel="Keep it"
      actionLabel="Delete"
      tone="danger"
      onAction={onAction}
      problem="It couldn’t be deleted. Try again."
    >
      It’s gone for good.
    </AlertDialog>
  );

  await expect.element(screen.getByRole('alertdialog', {name: 'Delete “Orbits”?'})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Keep it'})).toHaveFocus();
  expect(getComputedStyle(screen.getByRole('button', {name: 'Keep it'}).element()).outlineStyle).toBe(
    'solid'
  );
  expect((await axe.run(screen.getByRole('alertdialog').element())).violations).toEqual([]);
  await expect.element(screen.getByRole('alert')).toHaveTextContent('It couldn’t be deleted. Try again.');
  await userEvent.click(screen.getByRole('button', {name: 'Delete'}));
  expect(onAction).toHaveBeenCalledOnce();
  expect(onOpenChange).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', {name: 'Keep it'}));

  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test('a busy alert keeps focus on its pending action, and a press outside leaves it open', async () => {
  const onOpenChange = vi.fn();
  const screen = await render(<BusyDeleteDemo onOpenChange={onOpenChange} />);
  const action = screen.getByRole('button', {name: 'Delete'});

  await userEvent.click(action);

  await expect.element(action).toHaveFocus();
  await expect.element(action).toHaveAttribute('data-pending');
  await expect.element(screen.getByRole('button', {name: 'Keep it'})).toBeDisabled();
  await userEvent.click(page.elementLocator(findBackdrop()), {position: {x: 2, y: 2}});
  expect(onOpenChange).not.toHaveBeenCalled();
  await expect.element(screen.getByRole('alertdialog')).toBeVisible();
});

/*
 * Helpers.
 */

/** The dimmed page around the dialog, where a press counts as outside it. */
function findBackdrop(): Element {
  const backdrop = document.querySelector('.ty-dialog__overlay');
  if (backdrop === null) {
    throw new Error('No dialog is open.');
  }
  return backdrop;
}

/** A delete that stays busy once asked, as one waiting on the server. */
function BusyDeleteDemo({onOpenChange}: {onOpenChange: (isOpen: boolean) => void}) {
  const [isBusy, setIsBusy] = useState(false);
  return (
    <AlertDialog
      title="Delete “Orbits”?"
      isOpen
      onOpenChange={onOpenChange}
      isBusy={isBusy}
      cancelLabel="Keep it"
      actionLabel="Delete"
      tone="danger"
      onAction={() => setIsBusy(true)}
    >
      It’s gone for good.
    </AlertDialog>
  );
}

function SettingsDemo({isBusy}: {isBusy: boolean}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Settings</Button>
      <Dialog
        title="Settings"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        isBusy={isBusy}
        actions={<Button slot="close">Done</Button>}
      >
        Nothing to set yet.
      </Dialog>
    </>
  );
}
