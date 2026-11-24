import '#/index.css';
import axe from 'axe-core';
import {expect, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {createDeferred} from '#/async.fixture.ts';
import {ResultOutput} from '#/ResultOutput.tsx';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {BUSY_DELAY_MS} from '#/statusSettler.ts';
import {TextProse} from '#/TextProse.tsx';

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

const STATES: readonly {readonly name: string; readonly run: CellRun; readonly reason?: string}[] = [
  {name: 'edited source', run: {...GOOD, outdated: 'Source changed since this ran'}},
  {name: 'edited input', run: {...GOOD, outdated: 'b changed since this ran'}},
  {name: 'own type errors', run: GOOD, reason: 'Fix errors to run again'},
  {name: 'upstream errors', run: {...GOOD, waitingOn: 'b'}},
  {name: 'deleted producer', run: {...GOOD, outdated: 'b was deleted'}},
  {name: 'failed replacement', run: {...GOOD, status: 'failed', error: 'Failed'}},
  {name: 'skipped replacement', run: {...GOOD, status: 'skipped', blockedBy: 'b'}}
];

/*
 * Tests.
 */

test.each(STATES)(
  '$name marks the retained result and a good run clears it without moving content',
  async ({run, reason}) => {
    for (const label of ['heading', 'overlay'] as const) {
      const draw = (shown: CellRun, why?: string) => (
        <ResultOutput cellName="a" run={shown} reason={why} label={label}>
          <p>mean: 110 ms</p>
        </ResultOutput>
      );
      const screen = await render(draw(GOOD));
      const output = screen.getByRole('region', {name: 'Output of cell a'});
      const result = screen.getByText('mean: 110 ms');
      const before = result.element().getBoundingClientRect().toJSON();
      await screen.rerender(draw(run, reason));
      await expect.element(output).toHaveAttribute('data-outdated');
      await expect.element(output).toHaveAccessibleDescription(/^From an earlier run/);
      await expect.element(screen.getByText(/^From an earlier run/)).toBeVisible();
      expect(result.element().getBoundingClientRect().toJSON()).toEqual(before);
      expect((await axe.run(screen.container)).violations).toEqual([]);
      await screen.rerender(draw(GOOD));
      await expect.element(output).not.toHaveAttribute('data-outdated');
      await expect.element(output).not.toHaveAccessibleDescription();
      expect(result.element().getBoundingClientRect().toJSON()).toEqual(before);
      await screen.unmount();
    }
  }
);

test('a quick replacement never flashes a mark, while a slow replacement marks until success', async () => {
  const draw = (run: CellRun) => (
    <ResultOutput cellName="a" run={run} label="heading">
      <p>110</p>
    </ResultOutput>
  );
  const screen = await render(draw(GOOD));
  const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
  const marks = new Set<string>();
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.attributeName === 'data-outdated' && output.hasAttribute('data-outdated')) {
        marks.add(output.textContent ?? '');
      }
    }
  });
  observer.observe(output, {attributes: true});
  try {
    await screen.rerender(draw({...GOOD, status: 'running'}));
    await screen.rerender(draw({...GOOD, completedRevision: 2}));
    const quickWindow = createDeferred<void>();
    window.setTimeout(() => quickWindow.resolve(), BUSY_DELAY_MS * 2);
    await quickWindow.promise;
    expect(marks).toEqual(new Set());
    await screen.rerender(draw({...GOOD, status: 'running'}));
    await vi.waitFor(() => expect(output).toHaveAttribute('data-outdated'));
    expect(output).toHaveAccessibleDescription('From an earlier run · Running again');
    await screen.rerender(draw({...GOOD, completedRevision: 3}));
    expect(output).not.toHaveAttribute('data-outdated');
  } finally {
    observer.disconnect();
  }
});

test('a published record stays unmarked before and during its first live run', async () => {
  const recorded = {...GOOD, completedRevision: 0, isRecorded: true};
  const draw = (run: CellRun) => (
    <ResultOutput cellName="a" run={run} label="overlay">
      <p>110</p>
    </ResultOutput>
  );
  const screen = await render(draw(recorded));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect.element(output).not.toHaveAttribute('data-outdated');
  await screen.rerender(draw({...recorded, status: 'running'}));
  const recordedWindow = createDeferred<void>();
  window.setTimeout(() => recordedWindow.resolve(), BUSY_DELAY_MS * 2);
  await recordedWindow.promise;
  await expect.element(output).not.toHaveAttribute('data-outdated');
  await screen.rerender(draw({...recorded, status: 'failed', error: 'Failed'}));
  await expect.element(output).toHaveAttribute('data-outdated');
  await screen.rerender(draw(GOOD));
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

test('prose that no longer shows a retained value is current without another run', async () => {
  const run: CellRun = {
    ...GOOD,
    outdated: 'Source changed since this ran',
    text: {expressions: ['cell.b.value'], values: ['110']}
  };
  const draw = (source: string) => (
    <ResultOutput cellName="a" run={run} label="overlay" textSource={source}>
      <TextProse source={source} output={run.text} mode="article" />
    </ResultOutput>
  );
  const screen = await render(draw('${cell.b.value}'));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect.element(screen.getByText('110', {exact: true})).toBeVisible();
  await expect.element(output).toHaveAttribute('data-outdated');
  await screen.rerender(draw('Current prose.'));
  await expect.element(screen.getByText('Current prose.', {exact: true})).toBeVisible();
  await expect.element(output).not.toHaveAttribute('data-outdated');
});
