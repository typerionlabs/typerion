import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {StatusNotice} from '#/StatusNotice.tsx';

/*
 * Tests.
 */

test('announces page news politely', async () => {
  const screen = await render(
    <StatusNotice>
      <p>The edits made here are kept in this copy.</p>
    </StatusNotice>
  );
  const status = screen.getByRole('status');
  await expect.element(status).toHaveTextContent('The edits made here are kept in this copy.');
  expect((await axe.run(screen.container)).violations).toEqual([]);
});
