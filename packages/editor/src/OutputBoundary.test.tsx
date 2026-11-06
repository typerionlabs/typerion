import '#/index.css';
import type {ControlDescriptor} from '@typerionlabs/runtime';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {CellControls} from '#/CellControls.tsx';
import {OutputBoundary} from '#/OutputBoundary.tsx';

/*
 * Constants.
 */

/** A time New York's clocks skip as summer time starts, which the date picker refuses to draw. */
const SKIPPED_TIME: ControlDescriptor = {
  kind: 'datetime',
  id: 0,
  label: 'Launch',
  value: '2026-03-08T02:30',
  defaultValue: '2026-03-08T02:30',
  timeZone: 'America/New_York'
};

const DRAWABLE_TIME: ControlDescriptor = {
  ...SKIPPED_TIME,
  value: '2026-03-08T04:30',
  defaultValue: '2026-03-08T04:30'
};

/*
 * Tests.
 */

test('a control that can’t draw says so in its cell alone, and draws again once a run fixes it', async () => {
  const screen = await render(
    <>
      <Output cellName="broken" control={SKIPPED_TIME} />
      <Output cellName="fine" control={DRAWABLE_TIME} />
    </>
  );

  const notice = screen.getByText(/^The output of cell broken can’t be drawn: .*never happens/);
  await expect.element(notice).toHaveAttribute('role', 'alert');
  await expect.element(screen.getByRole('group', {name: 'Launch', exact: true})).toBeVisible();
  await screen.rerender(
    <>
      <Output cellName="broken" control={DRAWABLE_TIME} />
      <Output cellName="fine" control={DRAWABLE_TIME} />
    </>
  );
  await expect.element(notice).not.toBeInTheDocument();
  expect(screen.container.querySelectorAll('[role="group"][aria-labelledby]')).toHaveLength(2);
});

/*
 * Helpers.
 */

function Output({cellName, control}: {cellName: string; control: ControlDescriptor}) {
  const controls = [control];
  return (
    <OutputBoundary cellName={cellName} drawnFrom={[control]}>
      <CellControls cellName={cellName} controls={controls} onChange={() => undefined} />
    </OutputBoundary>
  );
}
