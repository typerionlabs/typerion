import '#/index.css';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {Checkbox} from '#/Checkbox.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

test('a checkbox keeps its clipped input anchor inside the choice, and its box where it was', async () => {
  const screen = await render(
    <div style={{display: 'flex', width: '320px'}}>
      <span style={{width: '120px'}}>Before</span>
      <Checkbox isSelected={false} onChange={() => undefined}>
        Moons
      </Checkbox>
    </div>
  );
  const input = screen.getByRole('checkbox', {name: 'Moons'}).element();
  const label = input.closest('label');
  const box = label?.querySelector('.ty-checkbox__box');
  const hidden = input.parentElement;
  if (label === null || hidden === null || box === null || box === undefined) {
    throw new Error('The checkbox has no label, hidden input wrapper or box.');
  }
  const labelBox = label.getBoundingClientRect();
  const hiddenBox = hidden.getBoundingClientRect();
  const drawn = box.getBoundingClientRect();
  // The native input overflows this clipped wrapper, whose negative margin offsets its anchor.
  const hiddenMargin = Number.parseFloat(getComputedStyle(hidden).marginInlineStart);

  expect(hiddenBox.left - hiddenMargin).toBe(labelBox.left);
  expect(hiddenBox.right - hiddenMargin).toBeLessThanOrEqual(labelBox.right);
  expect(hiddenBox.top).toBeGreaterThanOrEqual(labelBox.top);
  expect(hiddenBox.bottom).toBeLessThanOrEqual(labelBox.bottom);
  // The drawn box starts the choice, past what comes before it, as it always has.
  expect(drawn.left - labelBox.left).toBe(0);
  expect(labelBox.left).toBe(screen.getByText('Before').element().getBoundingClientRect().right);
});

test('in forced colors, a disabled checkbox draws its box apart from an enabled one', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(
    <>
      <Checkbox isSelected onChange={() => undefined}>
        Enabled
      </Checkbox>
      <Checkbox isSelected isDisabled onChange={() => undefined}>
        Disabled
      </Checkbox>
    </>
  );

  const [enabled, disabled] = ['Enabled', 'Disabled'].map(name => readBox(screen.getByText(name).element()));

  expect(disabled?.backgroundColor).not.toBe(enabled?.backgroundColor);
});

test('a box over some picked items reads as mixed, and a press on it picks them all', async () => {
  const onChange = vi.fn();
  const screen = await render(
    <Checkbox isSelected={false} isIndeterminate onChange={onChange}>
      Pick all rows
    </Checkbox>
  );
  const box = screen.getByRole('checkbox', {name: 'Pick all rows'});

  await expect.element(box).toBePartiallyChecked();
  await userEvent.click(screen.getByText('Pick all rows'));

  expect(onChange).toHaveBeenCalledWith(true);
});

test('a hidden label still names the box, and takes no room beside it', async () => {
  const screen = await render(
    <Checkbox isSelected={false} isLabelHidden onChange={() => undefined}>
      Pick Mercury
    </Checkbox>
  );

  await expect.element(screen.getByRole('checkbox', {name: 'Pick Mercury'})).toBeInTheDocument();
  expect(screen.getByText('Pick Mercury').element().getBoundingClientRect().width).toBeLessThanOrEqual(1);
});

/*
 * Helpers.
 */

function readBox(label: Element): CSSStyleDeclaration {
  const box = label.closest('label')?.querySelector('.ty-checkbox__box');
  if (box === null || box === undefined) {
    throw new Error('The checkbox has no box.');
  }
  return getComputedStyle(box);
}
