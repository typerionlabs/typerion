import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {CopyBlock, CopyLinkBlock} from '#/CopyBlock.tsx';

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

test('the linked address and its copy action have separate finger targets', async () => {
  await page.viewport(320, 640);
  const url = 'https://example.com/@milo/notebook-with-a-long-address';
  const screen = await render(<CopyLinkBlock url={url} />);
  const link = screen
    .getByRole('link', {name: `${url} (opens in a new tab)`})
    .element()
    .getBoundingClientRect();
  const copy = screen.getByRole('button', {name: 'Copy', exact: true}).element().getBoundingClientRect();
  expect(link.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(copy.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(copy.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(link.right).toBeLessThan(copy.left);
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
});
