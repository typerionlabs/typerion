import '#/index.css';
import {readTouchReach} from '@typerionlabs/ui/testing/pointer';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

import {NotebookExportsBadge} from '#/NotebookExportsBadge.tsx';

/*
 * Constants.
 */

/** A finger's reach, `touchTarget`. */
const TOUCH_TARGET_PX = 44;

/*
 * Tests.
 */

test('from the keyboard the badge shows its focus ring, and on a touch screen it reaches a finger', async () => {
  const screen = await render(<NotebookExportsBadge names={['stars']} importText={undefined} />);
  const badge = screen.getByRole('button', {name: 'Notebook exports'});

  await userEvent.keyboard('{Tab}');

  await expect.element(badge).toHaveFocus();
  await expect.element(badge).toHaveAttribute('data-focus-visible');
  // A chip's height isn't a whole pixel, so its reach lands within one of the target.
  expect(Math.round(readTouchReach(badge.element()).height)).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
});
