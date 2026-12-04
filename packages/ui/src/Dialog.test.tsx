import '#/index.css';
import axe from 'axe-core';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {page, userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {AlertDialog, Dialog} from '#/Dialog.tsx';
import {hoverMouse, moveMouse} from '#/pointer.fixture.ts';

/*
 * Tests.
 */

test('a dialog takes focus as it opens, and Escape gives it back to what opened it', async () => {
  const screen = await render(<SettingsDemo isBusy={false} />);
  const opener = screen.getByRole('button', {name: 'Settings'});

  await userEvent.keyboard('{Tab}{Enter}');
  const dialog = screen.getByRole('dialog', {name: 'Settings'});
  await expect.element(dialog).toHaveAccessibleName('Settings');
  const close = screen.getByRole('button', {name: 'Close dialog'});
  await expect.element(close).toHaveFocus();
  expect(getComputedStyle(close.element()).outlineStyle).toBe('solid');
  expect(Number.parseFloat(getComputedStyle(close.element()).outlineWidth)).toBeGreaterThan(0);
  await expect.element(close).toHaveAccessibleName('Close dialog');
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  await Promise.all(
    dialog
      .element()
      .parentElement!.parentElement!.getAnimations({subtree: true})
      .map(animation => animation.finished)
  );
  expect((await axe.run(dialog.element())).violations).toEqual([]);
  await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
  await expect.element(close).toHaveFocus();
  await expect.element(screen.getByText('Close dialog', {exact: true})).toBeVisible();
  await expect.element(close).toHaveAccessibleName('Close dialog');
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(opener).toHaveFocus();
  expect(getComputedStyle(opener.element()).outlineStyle).toBe('solid');
});

test('hover still names a dialog close button after the dialog takes initial focus', async () => {
  const screen = await render(<SettingsDemo isBusy={false} />);
  await userEvent.keyboard('{Tab}{Enter}');
  const close = screen.getByRole('button', {name: 'Close dialog'});
  await moveMouse({x: 0, y: 0});
  await hoverMouse(close.element());
  await expect.element(screen.getByText('Close dialog', {exact: true})).toBeVisible();
  await expect.element(close).toHaveAccessibleName('Close dialog');
});

test('opening by mouse focuses the first control without a keyboard ring or tooltip', async () => {
  const screen = await render(<SettingsDemo isBusy={false} />);
  await userEvent.click(screen.getByRole('button', {name: 'Settings'}));
  const close = screen.getByRole('button', {name: 'Close dialog'});
  await expect.element(close).toHaveFocus();
  expect(getComputedStyle(close.element()).outlineStyle).toBe('none');
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
});

test('a busy dialog stays open through Escape', async () => {
  const screen = await render(<SettingsDemo isBusy />);

  await userEvent.click(screen.getByRole('button', {name: 'Settings'}));
  await expect.element(screen.getByRole('dialog')).toBeVisible();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Close dialog'})).toBeDisabled();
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
  await userEvent.click(screen.getByRole('button', {name: 'Close dialog'}));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  onOpenChange.mockClear();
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

test.each([
  {width: 1280, height: 900, theme: 'light'},
  {width: 1280, height: 900, theme: 'dark'},
  {width: 390, height: 844, theme: 'light'},
  {width: 390, height: 844, theme: 'dark'}
])(
  'a $theme dialog scrolls at its outside edge without shifting content at $width px',
  async ({width, height, theme}) => {
    const previousTheme = document.documentElement.className;
    await page.viewport(width, height);
    document.documentElement.className = theme;
    onTestFinished(async () => {
      document.documentElement.className = previousTheme;
      await page.viewport(1280, 900);
    });
    const screen = await render(
      <Dialog title="Notebook details" isOpen onOpenChange={() => undefined}>
        <p>Detail 0</p>
      </Dialog>
    );
    await new Promise(requestAnimationFrame);
    await Promise.all(
      screen
        .getByRole('dialog')
        .element()
        .parentElement!.getAnimations()
        .map(animation => animation.finished)
    );
    const first = screen.getByText('Detail 0', {exact: true});
    const short = first.element().getBoundingClientRect();
    await screen.rerender(
      <Dialog title="Notebook details" isOpen onOpenChange={() => undefined}>
        {Array.from({length: 60}, (_, index) => (
          <p key={index}>Detail {index}</p>
        ))}
      </Dialog>
    );
    const dialog = screen.getByRole('dialog');
    const scroller = first.element().parentElement!;
    const long = first.element().getBoundingClientRect();
    expect(long.left).toBe(short.left);
    expect(long.right).toBe(short.right);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(
      Math.abs(scroller.getBoundingClientRect().right - dialog.element().getBoundingClientRect().right)
    ).toBeLessThan(2);
    expect(long.right).toBeLessThan(scroller.getBoundingClientRect().right);
    const close = screen.getByRole('button', {name: 'Close dialog'});
    const closeTop = close.element().getBoundingClientRect().top;
    await userEvent.click(page.elementLocator(scroller));
    await userEvent.keyboard('{PageDown}');
    await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
    expect(close.element().getBoundingClientRect().top).toBe(closeTop);
    expect((await axe.run(dialog.element())).violations).toEqual([]);
  }
);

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
      <Dialog title="Settings" isOpen={isOpen} onOpenChange={setIsOpen} isBusy={isBusy}>
        Nothing to set yet.
      </Dialog>
    </>
  );
}
