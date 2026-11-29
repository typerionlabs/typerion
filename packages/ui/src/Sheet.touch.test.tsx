import '#/index.css';
import {useState} from 'react';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {swipeFinger, tapFinger} from '#/pointer.fixture.ts';
import {checkIsFlush} from '#/sheet.fixture.ts';
import {Sheet} from '#/Sheet.tsx';

/*
 * Tests.
 */

test('a sheet a finger opens slides in flush with its edge', async () => {
  const screen = await render(<DrawerDemo />);

  await tapFinger(screen.getByRole('button', {name: 'Notebooks'}).element());

  const sheetContent = screen.getByRole('dialog', {name: 'Your notebooks'}).element();
  await vi.waitFor(() => expect(checkIsFlush(sheetContent)).toBe(true));
  const close = screen.getByRole('button', {name: 'Close notebooks'});
  await expect.element(close).toHaveFocus();
  expect(getComputedStyle(close.element()).outlineStyle).toBe('none');
  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).not.toBeInTheDocument();
});

test('the first swipe after closing a sheet scrolls the page during its exit', async () => {
  onTestFinished(() => window.scrollTo(0, 0));
  const screen = await render(
    <main style={{height: window.innerHeight * 3}}>
      <DrawerDemo />
    </main>
  );
  await tapFinger(screen.getByRole('button', {name: 'Notebooks'}).element());
  const dialog = screen.getByRole('dialog', {name: 'Your notebooks'}).element();
  await vi.waitFor(() => expect(checkIsFlush(dialog)).toBe(true));

  await tapFinger(screen.getByRole('button', {name: 'Close notebooks'}).element());
  await swipeFinger(
    {x: window.innerWidth / 2, y: window.innerHeight * 0.75},
    {x: window.innerWidth / 2, y: window.innerHeight * 0.25}
  );

  await vi.waitFor(() => expect(window.scrollY).toBeGreaterThan(0));
});

/*
 * Helpers.
 */

function DrawerDemo() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button onPress={() => setIsOpen(true)}>Notebooks</Button>
      <Sheet side="start" isOpen={isOpen} onOpenChange={setIsOpen} label={{text: 'Your notebooks'}}>
        <Button slot="close">Close notebooks</Button>
      </Sheet>
    </>
  );
}
