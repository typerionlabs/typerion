import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {NewTabLink} from '#/NewTabLink.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;
const NARROW_COLUMN_PX = 160;

/*
 * Tests.
 */

test('a standalone new-tab link keeps its marker inside a narrow touch target', async () => {
  const screen = await render(
    <div style={{width: NARROW_COLUMN_PX}}>
      <NewTabLink href="https://example.com" placement="standalone">
        Setup instructions for your agent
      </NewTabLink>
    </div>
  );
  const anchor = screen
    .getByRole('link', {
      name: 'Setup instructions for your agent (opens in a new tab)'
    })
    .element();
  const box = anchor.getBoundingClientRect();
  const marker = anchor.querySelector('svg')!.getBoundingClientRect();
  expect(box.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(box.width).toBeLessThanOrEqual(NARROW_COLUMN_PX);
  expect(marker.right).toBeLessThanOrEqual(box.right);
  expect(marker.bottom).toBeLessThanOrEqual(box.bottom);
});
