import '#/index.css';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {Checkbox} from '#/Checkbox.tsx';
import {emulateReaderMode} from '#/media.fixture.ts';

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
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
