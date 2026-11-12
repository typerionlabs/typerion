import '#/index.css';
import {useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {Button} from '#/Button.tsx';
import {tapFinger} from '#/pointer.fixture.ts';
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
        Your notebooks
      </Sheet>
    </>
  );
}
