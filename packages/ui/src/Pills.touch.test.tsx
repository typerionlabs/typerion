import '#/index.css';
import {composeStories} from '@storybook/react-vite';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {cdp} from 'vitest/browser';

import * as singleStories from '#/ChoicePills.stories.tsx';
import * as multipleStories from '#/MultiChoicePills.stories.tsx';
import {readTouchReach} from '#/pointer.fixture.ts';

const TOUCH_TARGET_PX = 44;
const STORIES = [
  {role: 'radio', Story: composeStories(singleStories).LongLabels},
  {role: 'checkbox', Story: composeStories(multipleStories).LongLabels}
] as const;

for (const {role, Story} of STORIES) {
  test(`${role} wrapped pills keep separate finger targets and select from the last line`, async () => {
    const screen = await render(<Story />);
    const group = screen.getByRole('group').element();
    const pills = Array.from(group.querySelectorAll('label'));
    for (const [index, pill] of pills.entries()) {
      const box = pill.getBoundingClientRect();
      const reach = readTouchReach(pill);
      expect(reach.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      expect(reach.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
      expect(box.right).toBeLessThanOrEqual(group.getBoundingClientRect().right);
      const previous = pills[index - 1];
      if (previous !== undefined) {
        const previousBox = previous.getBoundingClientRect();
        const previousReach = readTouchReach(previous);
        expect(box.top - (reach.height - box.height) / 2).toBeGreaterThanOrEqual(
          previousBox.bottom + (previousReach.height - previousBox.height) / 2
        );
      }
    }
    const target = pills[2]!;
    const face = target.querySelector('span')!;
    const range = document.createRange();
    range.selectNodeContents(face);
    const lastLine = Array.from(range.getClientRects()).at(-1)!;
    const point = {x: lastLine.left + lastLine.width / 2, y: lastLine.top + lastLine.height / 2};
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [point]});
    await cdp().send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect.element(screen.getByRole(role).nth(2)).toBeChecked();
  });
}
