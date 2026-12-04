import axe from 'axe-core';
import {useRef, useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Popover, PopoverTrigger} from '#/Popover.tsx';
import {Sheet} from '#/Sheet.tsx';

/*
 * Tests.
 */

test('a popover opens with focus inside and closes back to its button with Escape', async () => {
  const screen = await render(
    <PopoverTrigger>
      <Button>Exports</Button>
      <Popover label="Exports">
        <Button>Copy the import</Button>
      </Popover>
    </PopoverTrigger>
  );
  const button = screen.getByRole('button', {name: 'Exports'});

  await userEvent.keyboard('{Tab}');
  await userEvent.keyboard('{Enter}');
  await expect.element(screen.getByRole('dialog', {name: 'Exports'})).toBeVisible();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('button', {name: 'Copy the import'})).toHaveFocus();
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(button).toHaveFocus();
});

test('the click outside that closes a popover does nothing else', async () => {
  const onPressBehind = vi.fn();
  const screen = await render(
    <>
      <Button onPress={onPressBehind}>Run</Button>
      <PopoverTrigger defaultOpen>
        <Button>Exports</Button>
        <Popover label="Exports">The notebook exports nothing yet.</Popover>
      </PopoverTrigger>
    </>
  );
  await expect.element(screen.getByRole('dialog')).toBeVisible();

  await userEvent.click(screen.getByRole('button', {name: 'Run', includeHidden: true}), {force: true});

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  expect(onPressBehind).not.toHaveBeenCalled();
});

test('a controlled popover opens beside the given control, and Escape closes it back to that control', async () => {
  const onOpenChange = vi.fn();
  const screen = await render(<ControlledPopover onOpenChange={onOpenChange} />);
  const anchor = screen.getByRole('button', {name: 'Actions'});

  await userEvent.click(screen.getByRole('button', {name: 'Open exports'}));
  const dialog = screen.getByRole('dialog', {name: 'Exports'});
  await expect.element(dialog).toBeVisible();
  const anchorBox = anchor.element().getBoundingClientRect();
  const dialogBox = dialog.element().getBoundingClientRect();
  expect(dialogBox.top).toBeGreaterThanOrEqual(anchorBox.bottom);
  expect((await axe.run(dialog.element())).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');

  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  await expect.element(anchor).toHaveFocus();
});

test('a non-modal form keeps the page reachable and closes back to its trigger on Escape or a press on plain text', async () => {
  const screen = await render(
    <main>
      <h2>Notebook</h2>
      <Button>Notebook actions</Button>
      <PopoverTrigger>
        <Button aria-haspopup="dialog">Add</Button>
        <Popover label="Add a package" isNonModal>
          <form aria-label="Add a package">
            <input aria-label="Name" />
          </form>
        </Popover>
      </PopoverTrigger>
    </main>
  );
  const trigger = screen.getByRole('button', {name: 'Add', exact: true});
  await trigger.click();
  await userEvent.keyboard('{Tab}');
  await expect.element(screen.getByRole('textbox', {name: 'Name'})).toHaveFocus();
  expect(
    screen.getByRole('heading', {name: 'Notebook'}).element().closest('[aria-hidden="true"], [inert]')
  ).toBeNull();
  expect((await axe.run(document.body)).violations).toEqual([]);
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await screen.getByRole('heading', {name: 'Notebook'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Add a package'})).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  const next = screen.getByRole('button', {name: 'Notebook actions', exact: true});
  await next.click();
  await new Promise(requestAnimationFrame);
  await expect.element(next).toHaveFocus();
});

test('a non-modal form inside a sheet restores its trigger without taking focus from another control', async () => {
  const screen = await render(
    <Sheet isOpen onOpenChange={vi.fn()} side="end" label={{text: 'Notebook tools'}}>
      <h2>Packages</h2>
      <Button>Notebook actions</Button>
      <PopoverTrigger>
        <Button>Add</Button>
        <Popover label="Add a package" isNonModal>
          <input aria-label="Name" />
        </Popover>
      </PopoverTrigger>
    </Sheet>
  );
  const sheet = screen.getByRole('dialog', {name: 'Notebook tools'});
  await expect.poll(() => sheet.element().closest('[data-entering]')).toBeNull();
  const trigger = screen.getByRole('button', {name: 'Add', exact: true});
  await trigger.click();
  await screen.getByRole('textbox', {name: 'Name'}).click();
  await screen.getByRole('heading', {name: 'Packages'}).click();
  await expect.element(screen.getByRole('dialog', {name: 'Add a package'})).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await screen.getByRole('textbox', {name: 'Name'}).click();
  const next = screen.getByRole('button', {name: 'Notebook actions', exact: true});
  await next.click();
  await expect.element(next).toHaveFocus();
});

/*
 * Helpers.
 */

/** Opens from one button and anchors to another, as a menu's row opens a card beside the menu. */
function ControlledPopover({onOpenChange}: {onOpenChange: (isOpen: boolean) => void}) {
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" ref={anchorRef}>
        Actions
      </button>
      <Button
        onPress={() => {
          anchorRef.current?.focus();
          setIsOpen(true);
        }}
      >
        Open exports
      </Button>
      <Popover
        label="Exports"
        placement="bottom start"
        isOpen={isOpen}
        onOpenChange={next => {
          onOpenChange(next);
          setIsOpen(next);
        }}
        triggerRef={anchorRef}
      >
        <Button>Copy the import</Button>
      </Popover>
    </>
  );
}
