import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {BlockerName} from '#/BlockerName.tsx';

/*
 * Tests.
 */

test('a cell is named as a cell, and an imported cell by its import spelling alone', async () => {
  const cell = await render(
    <p>
      <BlockerName blockedBy="dep" />
    </p>
  );
  const imported = await render(
    <p>
      <BlockerName blockedBy="typerion:examples/stars/light" />
    </p>
  );

  expect(cell.container.textContent).toBe('cell dep');
  expect(imported.container.textContent).toBe('typerion:examples/stars/light');
});
