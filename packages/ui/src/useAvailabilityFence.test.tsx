import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import type {ControlAvailability} from '#/types/controls.ts';
import {useAvailabilityFence} from '#/useAvailabilityFence.ts';

/*
 * Tests.
 */

test('the fence holds the committed availability and moves on at each change', async () => {
  const seen: {generation: number; availability: string}[] = [];
  function Probe({availability}: {availability: ControlAvailability}) {
    const fence = useAvailabilityFence(availability);
    return <button type="button" onClick={() => seen.push({...fence.current})} />;
  }
  const screen = await render(<Probe availability="enabled" />);
  const button = screen.getByRole('button').element() as HTMLButtonElement;
  button.click();
  await screen.rerender(<Probe availability="disabled" />);
  await screen.rerender(<Probe availability="enabled" />);
  button.click();

  expect(seen[0]?.availability).toBe('enabled');
  expect(seen[1]?.availability).toBe('enabled');
  expect(seen[1]?.generation).toBe((seen[0]?.generation ?? 0) + 2);
});
