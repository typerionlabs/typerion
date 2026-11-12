import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {ExpandedButton} from '#/button.fixture.tsx';
import {Button} from '#/Button.tsx';
import {Chip} from '#/Chip.tsx';
import {checkGlyph} from '#/glyphs.tsx';
import {Icon} from '#/Icon.tsx';
import {IconButton} from '#/IconButton.tsx';
import {expectOverlayFeedback} from '#/overlayFeedback.fixture.ts';
import {readTouchReach} from '#/pointer.fixture.ts';

/*
 * Constants.
 */

/** Each size's one-line height on a touch screen, in CSS pixels: a small one keeps its face. */
const HEIGHTS = {sm: 28, md: 44} as const;

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test.each(['sm', 'md'] as const)(
  'on a touch screen a one-line %s button keeps its height, with an icon or without',
  async size => {
    const screen = await render(
      <div>
        <Button size={size}>Save</Button>
        <Button size={size}>
          <Icon glyph={checkGlyph} />
          Save
        </Button>
      </div>
    );
    const buttons = screen.getByRole('button').elements();
    expect(buttons.map(button => button.getBoundingClientRect().height)).toEqual([
      HEIGHTS[size],
      HEIGHTS[size]
    ]);
  }
);

test.each(['sm', 'md'] as const)(
  'on a touch screen a %s icon button is as wide as it is tall',
  async size => {
    const screen = await render(<IconButton size={size} glyph={checkGlyph} label="Done" />);
    const box = screen.getByRole('button', {name: 'Done'}).element().getBoundingClientRect();
    expect([box.width, box.height]).toEqual([HEIGHTS[size], HEIGHTS[size]]);
  }
);

test("a small button keeps its face on a touch screen and reaches a finger's size past it", async () => {
  const screen = await render(<Button size="sm">Update</Button>);
  const button = screen.getByRole('button', {name: 'Update'}).element();

  expect(button.getBoundingClientRect().height).toBe(HEIGHTS.sm);
  expect(readTouchReach(button).height).toBe(TOUCH_TARGET_PX);
});

for (const variant of ['primary', 'secondary', 'quiet'] as const) {
  test(`an expanded ${variant} button keeps its pressed feedback after a finger opens its overlay`, async () => {
    const screen = await render(<ExpandedButton variant={variant} />);

    await expectOverlayFeedback({
      trigger: screen.getByRole('button', {name: 'Actions'}),
      overlay: screen.getByRole('dialog', {name: 'Actions'}),
      property: 'backgroundImage',
      pointer: 'touch',
      treatment: 'pressed'
    });
  });
}

test("a chip button keeps its face on a touch screen and reaches a finger's size past it", async () => {
  const screen = await render(
    <div style={{display: 'flex', alignItems: 'flex-start'}}>
      <Chip>No exports</Chip>
      <Button variant="chip" size="sm">
        Opens
      </Button>
    </div>
  );
  const chipHeight = screen.getByText('No exports').element().getBoundingClientRect().height;
  const button = screen.getByRole('button', {name: 'Opens'}).element();

  expect(button.getBoundingClientRect().height).toBe(chipHeight);
  // A chip's height isn't a whole pixel, so its reach lands within one of the target.
  expect(Math.round(readTouchReach(button).height)).toBe(TOUCH_TARGET_PX);
});
