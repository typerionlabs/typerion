import '#/index.css';
import {useRef, useState} from 'react';
import {expect, test} from 'vitest';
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

const OFF_CENTER_PX = 100;

/*
 * Tests.
 */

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

test("names each add-cell choice with the article its kind's name takes aloud", async () => {
  const screen = await render(<AddCellRow onAdd={() => undefined} />);
  await expect.element(screen.getByRole('button', {name: 'Add an R cell'})).toBeVisible();
  await expect.element(screen.getByRole('button', {name: 'Add a SQL cell'})).toBeVisible();
});

test('opening and closing a gap preserves scroll and recovers focus if the menu leaves it on body', async () => {
  const screen = await render(
    <div style={{paddingBlock: '100vh'}}>
      <Gap closingFocus="body" />
    </div>
  );
  const trigger = screen.getByRole('button', {name: 'Add a cell after config'});
  await expect.element(trigger).toBeEnabled();
  trigger.element().scrollIntoView({block: 'center'});
  window.scrollBy(0, -OFF_CENTER_PX);
  const before = window.scrollY;
  await userEvent.click(screen.getByRole('button', {name: 'Open from cell menu'}));
  await expect.element(screen.getByRole('menuitem', {name: 'Text', exact: true})).toBeVisible();
  expect(window.scrollY).toBe(before);
  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.activeElement).toBe(trigger.element());
  expect(window.scrollY).toBe(before);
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
