import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Button} from '#/Button.tsx';
import {Popover, PopoverTrigger} from '#/Popover.tsx';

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
