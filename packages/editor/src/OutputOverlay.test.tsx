import '#/index.css';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import {announce, SWEEP_DELAY_MS} from '@typerionlabs/ui';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {OutputOverlay} from '#/OutputOverlay.tsx';
import {readRecordedRun} from '#/recordedRun.ts';
import {applyRuntimeMessage, holdUnfinishedCells, NO_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {renderTextTemplate} from '#/textRendering.ts';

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

/*
 * Tests.
 */

test('a surface with no output omits its caption, accessible description and stale announcement', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  announce('Ready.');
  await observeDeferredSpeech();
  const speech = recordLiveSpeech();
  onTestFinished(speech.stop);
  const draw = (run: CellRun, content: 'shown' | 'empty') => (
    <OutputOverlay cellName="a" run={run} hasOutput={content === 'shown'}>
      {content === 'shown' && <p>110</p>}
    </OutputOverlay>
  );
  const screen = await render(draw(GOOD, 'empty'));
  const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
  await screen.rerender(draw({...GOOD, outdated: 'code'}, 'empty'));
  await observeDeferredSpeech();
  expect(output.textContent).toBe('');
  expect(output).not.toHaveAccessibleDescription();
  expect(output.getBoundingClientRect().height).toBe(0);
  expect(speech.read()).toEqual([]);
  await screen.rerender(draw({...GOOD, outdated: 'code'}, 'shown'));
  await observeDeferredSpeech();
  expect(output.querySelector('[data-output-label]')!.textContent).toBe('Output · Code changed');
  expect(output).toHaveAccessibleDescription('This cell’s code changed since this output was made.');
  expect(speech.read()).toEqual(['Cell a. This cell’s code changed since this output was made.']);
});

test('a published result is labeled through its first live replacement and a failed replacement', async () => {
  const recorded = RECORDED.cells.get('a')!;
  const draw = (run: CellRun) => (
    <OutputOverlay cellName="a" run={run}>
      <p>110</p>
    </OutputOverlay>
  );
  const screen = await render(draw(recorded));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  expect(output.element()).not.toHaveAccessibleDescription();
  await screen.rerender(draw({...recorded, status: 'running'}));
  expect(output.element()).toHaveAccessibleDescription(
    'The previous output stays visible while this cell runs.'
  );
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
  expect(output.element()).toHaveAccessibleDescription('The last run failed. This is the previous output.');
  expect(screen.getByText('110').element().isConnected).toBe(true);
  await screen.rerender(draw(GOOD));
  expect(output.element()).not.toHaveAccessibleDescription();
});

test('starting a recorded clock stays silent, while a separate changed input is still announced', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  announce('Ready.');
  await observeDeferredSpeech();
  const speech = recordLiveSpeech();
  onTestFinished(speech.stop);
  const recorded = RECORDED.cells.get('a')!;
  const draw = (run: CellRun, runtimeLoad: 'ready' | 'unreachable' = 'ready') => (
    <OutputOverlay cellName="a" run={run} runtimeLoad={runtimeLoad}>
      <p>110</p>
    </OutputOverlay>
  );
  const screen = await render(draw(recorded));
  const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
  const clock = {name: 'a', kind: 'clock' as const};
  await screen.rerender(draw({...recorded, outdated: [clock]}));
  await observeDeferredSpeech();
  expect(output).toHaveAccessibleDescription('The previous output stays visible while this cell runs.');
  expect(output.querySelector('[data-output-label]')).toBeNull();
  expect(speech.read()).toEqual([]);
  await screen.rerender(draw({...recorded, outdated: [clock]}, 'unreachable'));
  await observeDeferredSpeech();
  expect(output).toHaveAccessibleDescription('This is the previous output.');
  expect(output.querySelector('[data-output-label]')).not.toBeNull();
  expect(speech.read()).toEqual([]);
  await screen.rerender(draw({...recorded, outdated: [clock, {name: 'days', kind: 'changed'}]}));
  await observeDeferredSpeech();
  expect(output).toHaveAccessibleDescription('Input cell days changed since this output was made.');
  expect(speech.read()).toEqual(['Cell a. Input cell days changed since this output was made.']);
});

test.each(['ts', 'md'] as const)(
  'a recorded %s input move sweeps through engine wait and queueing without words or a second delay',
  async language => {
    const prepared = language === 'md' ? await renderTextTemplate('${cell.days.value}') : undefined;
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    onTestFinished(() => {
      vi.useRealTimers();
    });
    announce('Ready.');
    await observeDeferredSpeech();
    const speech = recordLiveSpeech();
    onTestFinished(speech.stop);
    const recorded: CellRun = {
      ...RECORDED.cells.get('a')!,
      text: prepared === undefined ? undefined : {expressions: ['cell.days.value'], values: ['110']}
    };
    const draw = (run: CellRun, turn: 'not queued' | 'queued' = 'not queued') => (
      <OutputOverlay cellName="a" run={run} turn={turn} language={language} prepared={prepared}>
        {prepared === undefined ? (
          <p>110</p>
        ) : (
          <ArticleProse source={prepared.source} prepared={prepared} output={run.text} />
        )}
      </OutputOverlay>
    );
    const screen = await render(draw(recorded));
    const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
    const before = output.getBoundingClientRect().toJSON();
    const moved = {...recorded, outdated: [{name: 'days', kind: 'changed' as const}]};
    await screen.rerender(draw(moved));
    await observeDeferredSpeech();
    expect(output.querySelector('[data-output-label]')).toBeNull();
    expect(output).toHaveAccessibleDescription('Input cell days changed since this output was made.');
    expect(speech.read()).toEqual(['Cell a. Input cell days changed since this output was made.']);
    const sweep = output.querySelector('[data-sweep-line]')!;
    expect(sweep).not.toHaveAttribute('data-active');
    await vi.advanceTimersByTimeAsync(SWEEP_DELAY_MS);
    expect(sweep).toHaveAttribute('data-active');
    await screen.rerender(draw(moved, 'queued'));
    expect(sweep).toHaveAttribute('data-active');
    expect(output).toHaveAccessibleDescription('The previous output stays visible while this cell runs.');
    expect(output.querySelector('[data-output-label]')).toBeNull();
    expect(output.getBoundingClientRect().toJSON()).toEqual(before);
    await screen.rerender(draw({...moved, status: 'failed', error: 'Engine failed.'}));
    expect(output.querySelector('[data-sweep-line][data-active]')).toBeNull();
    expect(output.querySelector('[data-output-label]')).not.toBeNull();
    expect(output).toHaveAccessibleDescription('The last run failed. This is the previous output.');
  }
);

test('a recorded result held after a frame loss keeps its words rather than promising an update', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const held = holdUnfinishedCells(RECORDED, ['a'], 'frame-lost').cells.get('a')!;
  const run = {...held, outdated: [{name: 'days', kind: 'changed' as const}]};
  const screen = await render(
    <OutputOverlay cellName="a" run={run}>
      <p>110</p>
    </OutputOverlay>
  );
  const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
  await vi.advanceTimersByTimeAsync(SWEEP_DELAY_MS);
  expect(output.querySelector('[data-output-label]')).not.toBeNull();
  expect(output.querySelector('[data-sweep-line]')).not.toHaveAttribute('data-active');
  expect(output).toHaveAccessibleDescription('Input cell days changed since this output was made.');
});

test('an unreachable runtime does not promise a recorded replacement', async () => {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const run = {...RECORDED.cells.get('a')!, outdated: [{name: 'days', kind: 'changed' as const}]};
  const screen = await render(
    <OutputOverlay cellName="a" run={run} runtimeLoad="unreachable">
      <p>110</p>
    </OutputOverlay>
  );
  const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
  await vi.advanceTimersByTimeAsync(SWEEP_DELAY_MS);
  expect(output.querySelector('[data-output-label]')).not.toBeNull();
  expect(output.querySelector('[data-sweep-line]')).not.toHaveAttribute('data-active');
  expect(output).toHaveAccessibleDescription('Input cell days changed since this output was made.');
});

test('prose that no longer shows a retained value is current without another run', async () => {
  const run: CellRun = {
    ...GOOD,
    outdated: 'code' as const,
    text: {expressions: ['cell.b.value'], values: ['110']}
  };
  const draw = (prepared: PreparedTextTemplate) => (
    <OutputOverlay cellName="a" run={run} language="md" prepared={prepared}>
      <ArticleProse source={prepared.source} prepared={prepared} output={run.text} />
    </OutputOverlay>
  );
  const screen = await render(draw(await renderTextTemplate('${cell.b.value}')));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect.element(screen.getByText('110', {exact: true})).toBeVisible();
  await expect
    .element(output)
    .toHaveAccessibleDescription('This cell’s code changed since this output was made.');
  await screen.rerender(draw(await renderTextTemplate('Current prose.')));
  await expect.element(screen.getByText('Current prose.', {exact: true})).toBeVisible();
  await expect.element(output).not.toHaveAccessibleDescription();
});

test.each([
  '$${cell.b.value}$',
  '[Value](https://example.test/${cell.b.value})',
  '```mermaid\ngraph LR\n a["${cell.b.value}"]\n```'
])('prepared value slots mark only expressions still shown in %s', async source => {
  const run: CellRun = {
    ...GOOD,
    outdated: [{name: 'b', kind: 'changed' as const}],
    text: {expressions: ['cell.b.value'], values: ['110']}
  };
  const draw = (prepared: PreparedTextTemplate) => (
    <OutputOverlay cellName="a" run={run} language="md" prepared={prepared}>
      <p>Retained output</p>
    </OutputOverlay>
  );
  const screen = await render(draw(await renderTextTemplate(source)));
  const output = screen.getByRole('region', {name: 'Output of cell a'});
  await expect
    .element(output)
    .toHaveAccessibleDescription('Input cell b changed since this output was made.');
  await screen.rerender(draw(await renderTextTemplate(source.replace('cell.b.value', 'cell.c.value'))));
  await expect.element(output).not.toHaveAccessibleDescription();
});
