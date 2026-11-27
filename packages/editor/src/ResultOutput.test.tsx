import '#/index.css';
import axe from 'axe-core';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {readRecordedRun} from '#/recordedRun.ts';
import {ResultOutput} from '#/ResultOutput.tsx';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import {TextProse} from '#/TextProse.tsx';
import {renderTextTemplate} from '#/textRendering.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';

/*
 * Constants.
 */

const GOOD: CellRun = {
  ...applyRuntimeMessage(NO_RUN, {
    channel: 'typerion-runtime',
    type: 'cell-finished',
    runId: 0,
    name: 'a',
    durationMs: 1,
    exports: [{name: 'mean', preview: '110'}],
    controls: []
  }).cells.get('a')!,
  completedRevision: 1
};

const RECORDED = readRecordedRun(
  {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map([
      ['a', {status: 'finished', exports: GOOD.exports, controls: [], logs: [], omittedLogs: 0}]
    ]),
    omitted: []
  },
  new Map(),
  'unreadable'
)!;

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

test('a published result is labeled through its first live replacement and a failed replacement', async () => {
  const recorded = RECORDED.cells.get('a')!;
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
  const failed = applyRuntimeMessage(RECORDED, {
    channel: 'typerion-runtime',
    type: 'cell-failed',
    name: 'a',
    runId: 1,
    durationMs: 1,
    error: 'Failed'
  }).cells.get('a')!;
  await screen.rerender(draw(failed));
  expect(output.element()).toHaveAccessibleDescription('From an earlier run · Last run failed');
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
      await expect.element(output).toHaveAccessibleDescription();
      expect(getComputedStyle(output.element()).outlineStyle).toBe('none');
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

test.each(['running', 'queued', 'requested'] as const)(
  '%s immediately replaces an edited result label and keeps its content mounted',
  async pending => {
    const edited = {...GOOD, outdated: 'Source changed since this ran'};
    const draw = (run: CellRun, turn: CellTurn = 'not queued') => (
      <ResultOutput cellName="a" run={run} turn={turn} label="heading">
        <p>110</p>
      </ResultOutput>
    );
    const screen = await render(draw(edited));
    const output = screen.getByRole('region', {name: 'Output of cell a'});
    const value = screen.getByText('110').element();
    const next = pending === 'running' ? {...edited, status: 'running' as const} : edited;
    const turn = pending === 'running' ? 'not queued' : pending;
    await screen.rerender(draw(next, turn));
    expect(output.element()).toHaveAccessibleDescription('Replacing previous result…');
    expect(value.isConnected).toBe(true);
    expect(getComputedStyle(output.element()).outlineStyle).toBe('none');
    await screen.rerender(draw({...GOOD, completedRevision: 2}));
    await expect.element(output).not.toHaveAccessibleDescription();
  }
);

test('prose that no longer shows a retained value is current without another run', async () => {
  const run: CellRun = {
    ...GOOD,
    outdated: 'Source changed since this ran',
    text: {expressions: ['cell.b.value'], values: ['110']}
  };
  const draw = (prepared: PreparedTextTemplate) => (
    <ResultOutput cellName="a" run={run} label="overlay" textSource={prepared.source} prepared={prepared}>
      <TextProse source={prepared.source} prepared={prepared} output={run.text} mode="article" />
    </ResultOutput>
  );
  const screen = await render(draw(await renderTextTemplate('${cell.b.value}')));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect.element(screen.getByText('110', {exact: true})).toBeVisible();
  await expect.element(output).toHaveAttribute('data-outdated');
  await screen.rerender(draw(await renderTextTemplate('Current prose.')));
  await expect.element(screen.getByText('Current prose.', {exact: true})).toBeVisible();
  await expect.element(output).not.toHaveAttribute('data-outdated');
});

test.each([
  '$${cell.b.value}$',
  '[Value](https://example.test/${cell.b.value})',
  '```mermaid\ngraph LR\n a["${cell.b.value}"]\n```'
])('prepared value slots mark only expressions still shown in %s', async source => {
  const run: CellRun = {
    ...GOOD,
    outdated: 'b changed since this ran',
    text: {expressions: ['cell.b.value'], values: ['110']}
  };
  const draw = (prepared: PreparedTextTemplate) => (
    <ResultOutput cellName="a" run={run} label="overlay" textSource={prepared.source} prepared={prepared}>
      <p>Retained output</p>
    </ResultOutput>
  );
  const screen = await render(draw(await renderTextTemplate(source)));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect.element(output).toHaveAccessibleDescription('From an earlier run · b changed since this ran');
  await screen.rerender(draw(await renderTextTemplate(source.replace('cell.b.value', 'cell.c.value'))));
  await expect.element(output).not.toHaveAttribute('data-outdated');
});
