import '#/index.css';
import {afterEach, expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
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

test('a changing readout stays navigable without competing with the shared announcer', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  const screen = await render(<ViewReadout cellName="sky" text={SHORT} />);
  const speech = recordLiveSpeech();
  for (const text of [LONG, SHORT]) {
    await screen.rerender(<ViewReadout cellName="sky" text={text} />);
    await observeDeferredSpeech();
  }
  speech.stop();
  expect(speech.read()).toEqual([]);
  await expect.element(screen.getByRole('status', {name: 'Readout of cell sky'})).toHaveTextContent(SHORT);
  await expect
    .element(screen.getByRole('status', {name: 'Readout of cell sky'}))
    .toHaveAttribute('aria-live', 'off');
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
