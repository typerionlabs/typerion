import '#/index.css';
import {afterEach, expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {emulateReaderMode} from '#/media.fixture.ts';
import {Switch} from '#/Switch.tsx';

/*
 * Tests.
 */

afterEach(async () => {
  await emulateReaderMode('light');
});

test('in forced colors, a disabled switch draws its track apart from an enabled one', async () => {
  await emulateReaderMode('forced colors');
  const screen = await render(
    <>
      <Switch isSelected onChange={() => undefined}>
        Enabled
      </Switch>
      <Switch isSelected isDisabled onChange={() => undefined}>
        Disabled
      </Switch>
    </>
  );

  const [enabled, disabled] = ['Enabled', 'Disabled'].map(name =>
    readTrack(screen.getByText(name).element())
  );

  expect(disabled?.backgroundColor).not.toBe(enabled?.backgroundColor);
});

/*
 * Helpers.
 */

function readTrack(label: Element): CSSStyleDeclaration {
  const track = label.closest('label')?.querySelector('.ty-switch__track');
  if (track === null || track === undefined) {
    throw new Error('The switch has no track.');
  }
  return getComputedStyle(track);
}
