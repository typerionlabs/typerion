import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {RecordedHeight} from '#/RecordedHeight.tsx';
import type {FrameSizing} from '#/RecordedHeight.tsx';

/*
 * Constants.
 */

const CHART_SIZING: FrameSizing = [
  {fromWidth: 200, height: 89.359, slope: 0.37144},
  {fromWidth: 696, height: 273.594, slope: 0}
];
const BREAKPOINT_SIZING: FrameSizing = [
  {fromWidth: 0, height: 100, slope: 0},
  {fromWidth: 480, height: 200, slope: 0.5}
];
const STEPPED_SIZING: FrameSizing = [
  {fromWidth: 200, height: 304, slope: 0},
  {fromWidth: 456, height: 304, slope: 0.07031},
  {fromWidth: 460, height: 304.281, slope: 0.64287},
  {fromWidth: 724, height: 474, slope: 0},
  {fromWidth: 1000, height: 474, slope: 0}
];

/*
 * Tests.
 */

test.each([
  [382.2, 382, 157],
  [382.6, 383, 158]
])('a chart reserved at %s px uses its iframe viewport width', async (width, viewportWidth, height) => {
  expect(await measureReservation(width, CHART_SIZING)).toEqual({viewportWidth, height});
});

test.each([
  [479.49, 479, 100],
  [479.5, 480, 200],
  [480.49, 480, 200],
  [480.5, 481, 201]
])(
  'a piece takes over when a %s px column reaches its frame breakpoint',
  async (width, viewportWidth, height) => {
    expect(await measureReservation(width, BREAKPOINT_SIZING)).toEqual({viewportWidth, height});
  }
);

test('a flat segment keeps its integer height after several sloped segments', async () => {
  expect(await measureReservation(926, STEPPED_SIZING)).toEqual({viewportWidth: 926, height: 474});
});

test('a fractional segment boundary waits for a viewport that reaches it', async () => {
  const sizing: FrameSizing = [
    {fromWidth: 0, height: 100, slope: 0},
    {fromWidth: 480.25, height: 200, slope: 0}
  ];
  expect(await measureReservation(480.49, sizing)).toEqual({viewportWidth: 480, height: 100});
});

/*
 * Helpers.
 */

/** @sideEffect Renders a reservation and measures its iframe. */
async function measureReservation(
  width: number,
  sizing: FrameSizing
): Promise<{viewportWidth: number; height: number}> {
  const screen = await render(
    <div style={{width, display: 'grid'}}>
      <iframe title="Measured viewport" style={{width: '100%', height: 0, border: 0, gridArea: '1 / 1'}} />
      <RecordedHeight sizingKey="chart" sizing={sizing} reportedHeight={undefined} />
    </div>
  );
  const frame = screen.container.querySelector('iframe')!;
  const reservation = screen.container.querySelector('[data-recorded-height]')!;
  const measurements = {
    viewportWidth: frame.clientWidth,
    height: reservation.getBoundingClientRect().height
  };
  await screen.unmount();
  return measurements;
}
