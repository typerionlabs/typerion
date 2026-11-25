import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {CopyBlock} from '#/CopyBlock.tsx';

/*
 * Constants.
 */

const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('the copy action reaches a finger at phone width', async () => {
  await page.viewport(320, 640);
  const screen = await render(<CopyBlock text="https://example.com/mcp" />);
  const reach = screen.getByRole('button', {name: 'Copy', exact: true}).element().getBoundingClientRect();
  expect(reach.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(reach.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
});
