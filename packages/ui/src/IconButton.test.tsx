import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {infoFilledGlyph, infoGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {emulateTouchScreen, readTouchReach} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** A small control's face, `control.sm`. */
const SMALL_FACE_PX = 28;

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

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

test("on a touch screen an inline ⓘ keeps its small face, so its heading's row stays short, and reaches a finger's size", async () => {
  await emulateTouchScreen();
  const screen = await render(
    <p style={{display: 'flex', alignItems: 'center', margin: 0}}>
      Shared with you
      <IconButton
        glyph={infoGlyph}
        activeGlyph={infoFilledGlyph}
        variant="inline"
        size="sm"
        label="About shared with you"
        tip={TIP}
      />
    </p>
  );
  const button = screen.getByRole('button', {name: 'About shared with you'}).element();

  expect(button.getBoundingClientRect().height).toBe(SMALL_FACE_PX);
  expect(readTouchReach(button).height).toBe(TOUCH_TARGET_PX);
});
