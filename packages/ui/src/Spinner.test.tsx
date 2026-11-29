import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';
import {page} from 'vitest/browser';

import {PendingLabel} from '#/Spinner.tsx';

/*
 * Constants.
 */

const PHONE_VIEWPORT = {width: 320, height: 800};

/*
 * Tests.
 */

test('settling a text status keeps its label and neighbor still on a narrow screen', async () => {
  await page.viewport(PHONE_VIEWPORT.width, PHONE_VIEWPORT.height);
  const screen = await render(
    <p>
      <span role="status">
        <PendingLabel isPending>
          <span>Saving…</span>
        </PendingLabel>
      </span>
      <span>Next action</span>
    </p>
  );
  await document.fonts.ready;
  const status = screen.getByRole('status').element();
  const neighbor = screen.getByText('Next action').element();
  const statusBefore = status.getBoundingClientRect();
  const neighborBefore = neighbor.getBoundingClientRect();
  const textBefore = screen.getByText('Saving…').element().getBoundingClientRect();
  await screen.rerender(
    <p>
      <span role="status">
        <PendingLabel isPending={false}>
          <span>Saving…</span>
        </PendingLabel>
      </span>
      <span>Next action</span>
    </p>
  );
  const statusAfter = status.getBoundingClientRect();
  const neighborAfter = neighbor.getBoundingClientRect();
  const textAfter = screen.getByText('Saving…').element().getBoundingClientRect();
  expect(statusAfter.width).toBe(statusBefore.width);
  expect(statusAfter.height).toBe(statusBefore.height);
  expect(neighborAfter.left).toBe(neighborBefore.left);
  expect(neighborAfter.top).toBe(neighborBefore.top);
  expect(textAfter.left).toBe(textBefore.left);
  expect(textAfter.top).toBe(textBefore.top);
  await expect.element(screen.getByRole('status')).toHaveTextContent('Saving…');
});
