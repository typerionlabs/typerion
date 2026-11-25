import '#/index.css';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {ResultOutput} from '#/ResultOutput.tsx';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {BUSY_DELAY_MS} from '#/statusSettler.ts';

/*
 * Constants.
 */

const GOOD = applyRuntimeMessage(NO_RUN, {
  channel: 'typerion-runtime',
  type: 'cell-finished',
  runId: 0,
  name: 'a',
  durationMs: 1,
  exports: [{name: 'mean', preview: '110'}],
  controls: []
}).cells.get('a')!;

/*
 * Tests.
 */

test('a published record stays unmarked until a successful live result replaces it', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const recorded = {...GOOD, completedRevision: 0};
  const draw = (run: CellRun) => (
    <ResultOutput cellName="a" run={run} label="overlay">
      <p>110</p>
    </ResultOutput>
  );
  const screen = await render(draw(recorded));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect.element(output).not.toHaveAttribute('data-outdated');
  expect(output.element().textContent).toBe('110');
  await screen.rerender(draw({...recorded, status: 'running'}));
  vi.advanceTimersByTime(BUSY_DELAY_MS * 2);
  await expect.element(output).not.toHaveAttribute('data-outdated');
  await screen.rerender(draw({...recorded, status: 'failed', error: 'Failed'}));
  await expect.element(output).not.toHaveAttribute('data-outdated');
  await screen.rerender(draw(GOOD));
  expect(output.element().textContent).toBe('110');
  await expect.element(output).not.toHaveAttribute('data-outdated');
});

test('a first failed run has no earlier result to mark', async () => {
  const screen = await render(
    <ResultOutput
      cellName="a"
      run={{...IDLE_RUN, status: 'failed', error: 'Failed', logs: [{level: 'log', text: 'Trying'}]}}
      label="heading"
    >
      <p>Trying</p>
    </ResultOutput>
  );
  await expect
    .element(screen.getByRole('region', {name: 'Output of cell a'}))
    .not.toHaveAttribute('data-outdated');
});
