import {Activity} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import type {ControlAvailability} from '#/types/controls.ts';
import {useAvailabilityFence, useDialogFence} from '#/useAvailabilityFence.ts';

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

// StrictMode runs a mount's effects twice, and a page that hydrates can replay the press that opened the
// dialog between the two. A shown Activity runs them again the same way, on demand.
test('a dialog opened before its effects run again still has its pick taken', async () => {
  const picks: boolean[] = [];
  function Probe() {
    const dialog = useDialogFence('enabled');
    return (
      <>
        <button type="button" onClick={dialog.open}>
          Open
        </button>
        <button type="button" onClick={() => picks.push(dialog.checkPickIsCurrent())}>
          Pick
        </button>
      </>
    );
  }
  const screen = await render(
    <Activity mode="visible">
      <Probe />
    </Activity>
  );
  (screen.getByRole('button', {name: 'Open'}).element() as HTMLButtonElement).click();

  await screen.rerender(
    <Activity mode="hidden">
      <Probe />
    </Activity>
  );
  await screen.rerender(
    <Activity mode="visible">
      <Probe />
    </Activity>
  );
  (screen.getByRole('button', {name: 'Pick'}).element() as HTMLButtonElement).click();

  expect(picks).toEqual([true]);
});
