import {expect, onTestFinished, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {useRootData} from '#/lib/rootData.ts';

/*
 * Tests.
 */

test("a reader of a root data attribute with a two-word key follows it as it changes, and reads none once it's gone", async () => {
  onTestFinished(() => {
    delete document.documentElement.dataset.probeState;
  });
  const screen = await render(<Probe />);
  await expect.element(screen.getByRole('status')).toHaveTextContent('none');

  document.documentElement.dataset.probeState = 'open';
  await expect.element(screen.getByRole('status')).toHaveTextContent('open');

  delete document.documentElement.dataset.probeState;
  await expect.element(screen.getByRole('status')).toHaveTextContent('none');
});

/*
 * Helpers.
 */

function Probe() {
  return <p role="status">{useRootData('probeState') ?? 'none'}</p>;
}
