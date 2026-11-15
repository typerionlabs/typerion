import '#/index.css';
import {useRef, useState} from 'react';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {AddCellRow, CellGap} from '#/CellGap.tsx';

/*
 * Constants.
 */

/** A phone's page, 320 px, less its gutters: the narrowest the row gets, too narrow for every choice. */
const NARROW_ROW_PX = 288;

/** A button's one-line height, `control.md`. */
const BUTTON_PX = 32;

/*
 * Tests.
 */

test('the gap menu and bottom row offer Text, Data, TypeScript, Python, R and SQL in that order', async () => {
  const screen = await render(
    <>
      <Gap closingFocus="keep" />
      <AddCellRow onAdd={() => undefined} />
    </>
  );
  const kinds = ['Text', 'Data', 'TypeScript', 'Python', 'R', 'SQL'];
  const choices = screen.getByRole('group', {name: 'Add a cell'}).getByRole('button').elements();
  expect(choices.map(choice => choice.getAttribute('aria-label'))).toEqual(
    kinds.map(kind => `Add a ${kind} cell`)
  );

  await userEvent.click(screen.getByRole('button', {name: 'Add a cell after config'}));
  const menu = screen.getByRole('menu', {name: 'Add a cell after config'});
  await expect.element(menu).toBeVisible();
  expect(
    menu
      .getByRole('menuitem')
      .elements()
      .map(item => item.textContent)
  ).toEqual(kinds);
});

test('in a narrow row each add-cell choice stays one whole line, and the row wraps instead', async () => {
  const screen = await render(
    <div style={{width: `${NARROW_ROW_PX}px`}}>
      <AddCellRow onAdd={() => undefined} />
    </div>
  );
  const choices = screen.getByRole('group', {name: 'Add a cell'}).getByRole('button').elements();
  expect(choices.map(choice => choice.getBoundingClientRect().height)).toEqual(choices.map(() => BUTTON_PX));
  expect(new Set(choices.map(choice => choice.getBoundingClientRect().top)).size).toBeGreaterThan(1);
});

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
