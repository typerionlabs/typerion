import '#/index.css';
import {useRef, useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {CellGap} from '#/CellGap.tsx';

/*
 * Tests.
 */

test('a menu-opened gap scrolls into view and recovers focus if the closing menu leaves it on body', async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
  try {
    const screen = await render(<Gap closingFocus="body" />);
    const trigger = screen.getByRole('button', {name: 'Add a cell after config'});
    await expect.element(trigger).toBeEnabled();
    await userEvent.click(screen.getByRole('button', {name: 'Open from cell menu'}));
    await expect.element(screen.getByRole('menuitem', {name: 'Text', exact: true})).toBeVisible();
    expect(scroll.mock.contexts).toContain(trigger.element());
    await userEvent.keyboard('{Escape}');
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger.element()));
  } finally {
    scroll.mockRestore();
  }
});

test('closing a gap does not steal focus from the next control', async () => {
  const screen = await render(<Gap closingFocus="keep" />);
  await userEvent.click(screen.getByRole('button', {name: 'Add a cell after config'}));
  await expect.element(screen.getByRole('menuitem', {name: 'Text', exact: true})).toBeVisible();
  const nextControl = screen.getByRole('button', {name: 'Open from cell menu'});
  await userEvent.keyboard('{Escape}');
  await new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  expect(document.activeElement).toBe(nextControl.element());
});

/*
 * Helpers.
 */

function Gap({closingFocus}: {closingFocus: 'body' | 'keep'}) {
  const [isChoosing, setIsChoosing] = useState(false);
  const nextControl = useRef<HTMLButtonElement>(null);
  return (
    <>
      <CellGap
        cellName="config"
        isChoosing={isChoosing}
        onChoosingChange={choosing => {
          setIsChoosing(choosing === 'open');
          if (choosing === 'closed' && closingFocus === 'body') {
            requestAnimationFrame(() => {
              (document.activeElement as HTMLElement | null)?.blur();
            });
          }
          if (choosing === 'closed' && closingFocus === 'keep') {
            queueMicrotask(() => nextControl.current?.focus());
          }
        }}
        onAdd={() => setIsChoosing(false)}
      />
      <button ref={nextControl} type="button" onClick={() => setIsChoosing(true)}>
        Open from cell menu
      </button>
    </>
  );
}
