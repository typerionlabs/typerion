import '#/index.css';
import {useState} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {Dialog} from '#/Dialog.tsx';
import {tapFinger} from '#/pointer.fixture.ts';

/*
 * Tests.
 */

test('a tap opens a named dialog without a keyboard ring or close tooltip', async () => {
  const screen = await render(<DetailsDemo />);
  await tapFinger(screen.getByRole('button', {name: 'Details'}).element());
  await expect.element(screen.getByRole('dialog', {name: 'Details'})).toBeVisible();
  const close = screen.getByRole('button', {name: 'Close dialog'});
  await expect.element(close).toHaveFocus();
  expect(getComputedStyle(close.element()).outlineStyle).toBe('none');
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
  await tapFinger(close.element());
  await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

/*
 * Helpers.
 */

function DetailsDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Details</Button>
      <Dialog title="Details" isOpen={isOpen} onOpenChange={setIsOpen}>
        Notebook details.
      </Dialog>
    </>
  );
}
