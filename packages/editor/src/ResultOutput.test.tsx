import '#/index.css';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {ResultOutput} from '#/ResultOutput.tsx';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';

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

test('a published result stays readable but is labeled as a replacement from the start of its first live run', async () => {
  const recorded = {...GOOD, completedRevision: 0};
  const draw = (run: CellRun) => (
    <ResultOutput cellName="a" run={run} label="overlay">
      <p>110</p>
    </ResultOutput>
  );
  const screen = await render(draw(recorded));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  expect(output.element()).not.toHaveAccessibleDescription();
  await screen.rerender(draw({...recorded, status: 'running'}));
  expect(output.element()).toHaveAccessibleDescription('Replacing previous result…');
  expect(screen.getByText('110').element().isConnected).toBe(true);
  await screen.rerender(draw(GOOD));
  expect(output.element()).not.toHaveAccessibleDescription();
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
