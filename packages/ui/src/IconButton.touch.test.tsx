import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {infoFilledGlyph, infoGlyph} from '#/glyphs.tsx';
import {IconButton} from '#/IconButton.tsx';
import {readTouchReach} from '#/pointer.fixture.ts';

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

test("on a touch screen an inline ⓘ keeps its small face, so its heading's row stays short, and reaches a finger's size", async () => {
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
