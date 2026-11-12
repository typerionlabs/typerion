import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {infoFilledGlyph, infoGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';

/*
 * Constants.
 */

const TIP = 'Notebooks others shared with you by link. Only their owner can change them.';

/*
 * Tests.
 */

test('an inline ⓘ is described by its tip, opens it on a click, and shows its filled face while open', async () => {
  const screen = await render(
    <IconButton
      glyph={infoGlyph}
      activeGlyph={infoFilledGlyph}
      variant="inline"
      size="sm"
      label="About shared with you"
      tip={TIP}
    />
  );
  const button = screen.getByRole('button', {name: 'About shared with you'});
  await expect.element(button).toHaveAccessibleDescription(TIP);
  const [restFace, activeFace] = button.element().querySelectorAll('svg');
  expect(getComputedStyle(activeFace!).display).toBe('none');

  await userEvent.click(button);

  await expect.element(screen.getByRole('tooltip', {includeHidden: true})).toHaveTextContent(TIP);
  expect(getComputedStyle(restFace!).display).toBe('none');
  expect(getComputedStyle(activeFace!).display).toBe('block');
});
