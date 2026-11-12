import '#/index.css';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {ViewReadout} from '#/ViewReadout.tsx';

/*
 * Constants.
 */

/** Narrow enough that the long words wrap to more lines than the short ones. */
const NARROW_WIDTH_PX = 160;

const SHORT = 'Vega';

const LONG = 'Vega, the fifth brightest star in the night sky, as blue as Rigel';

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

test('a screen reader hears only the words a readout settles on, and never takes focus', async () => {
  vi.useFakeTimers();
  const screen = await render(<ViewReadout cellName="sky" text="Sirius" />);
  // The readout's own `<output>` is a status by its tag, held quiet. Only the hidden one says so outright.
  const status = screen.container.querySelector('[role="status"]');

  for (const text of ['Canopus', 'Arcturus', 'Vega']) {
    await screen.rerender(<ViewReadout cellName="sky" text={text} />);
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(status?.textContent).toBe('');
  await vi.advanceTimersByTimeAsync(500);

  await vi.waitFor(() => expect(status?.textContent).toBe('Vega'));
  expect(screen.getByLabelText('Readout of cell sky').element().textContent).toBe('Vega');
  expect(document.activeElement).toBe(document.body);
});

test('a readout keeps the tallest height its words reach while they change, and lets go once still', async () => {
  vi.useFakeTimers();
  const screen = await render(
    <div style={{width: NARROW_WIDTH_PX}}>
      <ViewReadout cellName="sky" text={SHORT} />
    </div>
  );
  const readout = screen.getByLabelText('Readout of cell sky').element();
  const oneLine = readout.getBoundingClientRect().height;

  await screen.rerender(
    <div style={{width: NARROW_WIDTH_PX}}>
      <ViewReadout cellName="sky" text={LONG} />
    </div>
  );
  const tallest = readout.getBoundingClientRect().height;
  await vi.advanceTimersByTimeAsync(500);
  await screen.rerender(
    <div style={{width: NARROW_WIDTH_PX}}>
      <ViewReadout cellName="sky" text={SHORT} />
    </div>
  );
  await vi.advanceTimersByTimeAsync(0);

  expect(tallest).toBeGreaterThan(oneLine);
  expect(readout.getBoundingClientRect().height).toBe(tallest);
  await vi.advanceTimersByTimeAsync(1000);
  await vi.waitFor(() => expect(readout.getBoundingClientRect().height).toBe(oneLine));
});
