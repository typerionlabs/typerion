import '#/index.css';
import {announce} from '@typerionlabs/ui';
import axe from 'axe-core';
import {expect, onTestFinished, test, vi} from 'vitest';
import {render} from 'vitest-browser-react';

import {observeDeferredSpeech, recordLiveSpeech} from '#/liveSpeech.fixture.ts';
import {ResultOutput} from '#/ResultOutput.tsx';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import {TextProse} from '#/TextProse.tsx';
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

const STATES: readonly {readonly name: string; readonly run: CellRun; readonly reason?: string}[] = [
  {name: 'edited source', run: {...GOOD, outdated: 'code' as const}},
  {name: 'edited input', run: {...GOOD, outdated: [{name: 'b', kind: 'changed' as const}]}},
  {name: 'own type errors', run: GOOD, reason: 'Fix errors to run again'},
  {name: 'upstream errors', run: {...GOOD, waitingOn: 'b'}},
  {name: 'deleted producer', run: {...GOOD, outdated: [{name: 'b', kind: 'removed' as const}]}},
  {name: 'failed replacement', run: {...GOOD, status: 'failed', error: 'Failed'}},
  {name: 'skipped replacement', run: {...GOOD, status: 'skipped', blockedBy: 'b'}}
];

/*
 * Tests.
 */

test('an empty text preview holds one line without adding outer paragraph spacing', async () => {
  const draw = async (source: string) => (
    <ResultOutput cellName="text" language="md" run={IDLE_RUN}>
      <TextProse source={source} prepared={await renderTextTemplate(source)} />
    </ResultOutput>
  );
  const screen = await render(await draw(''));
  const output = screen.getByRole('region', {name: 'Output of cell text'}).element();
  const emptyHeight = output.getBoundingClientRect().height;
  await screen.rerender(await draw('Hello'));
  expect(output.getBoundingClientRect().height).toBe(emptyHeight);
  await screen.rerender(await draw('Hello\n\nAnother paragraph'));
  expect(output.getBoundingClientRect().height).toBeGreaterThan(emptyHeight);
  const [first, last] = output.querySelectorAll('p');
  expect(last!.getBoundingClientRect().top).toBeGreaterThan(first!.getBoundingClientRect().bottom);
});

test('a first failed run has no earlier result to mark', async () => {
  const screen = await render(
    <ResultOutput
      cellName="a"
      run={{...IDLE_RUN, status: 'failed', error: 'Failed', logs: [{level: 'log', text: 'Trying'}]}}
    >
      <p>Trying</p>
    </ResultOutput>
  );
  await expect
    .element(screen.getByRole('region', {name: 'Output of cell a'}))
    .not.toHaveAccessibleDescription();
});

test.each(STATES)(
  '$name marks the retained result and a good run clears it without moving content',
  async ({run, reason}) => {
    const draw = (shown: CellRun, why?: string) => (
      <ResultOutput cellName="a" run={shown} reason={why}>
        <p>mean: 110 ms</p>
      </ResultOutput>
    );
    const screen = await render(draw(GOOD));
    const output = screen.getByRole('region', {name: 'Output of cell a'});
    const result = screen.getByText('mean: 110 ms');
    const before = result.element().getBoundingClientRect().toJSON();
    await screen.rerender(draw(run, reason));
    await expect.element(output).toHaveAccessibleDescription();
    expect(getComputedStyle(output.element()).outlineStyle).toBe('none');
    expect(result.element().getBoundingClientRect().toJSON()).toEqual(before);
    expect((await axe.run(screen.container)).violations).toEqual([]);
    await screen.rerender(draw(GOOD));
    await expect.element(output).not.toHaveAccessibleDescription();
    expect(result.element().getBoundingClientRect().toJSON()).toEqual(before);
  }
);

test.each(['running', 'queued', 'requested'] as const)(
  '%s immediately replaces an edited result label and keeps its content mounted',
  async pending => {
    const edited = {...GOOD, outdated: 'code' as const};
    const draw = (run: CellRun, turn: CellTurn = 'not queued') => (
      <ResultOutput cellName="a" run={run} turn={turn}>
        <p>110</p>
      </ResultOutput>
    );
    const screen = await render(draw(edited));
    const output = screen.getByRole('region', {name: 'Output of cell a'});
    const value = screen.getByText('110').element();
    const next = pending === 'running' ? {...edited, status: 'running' as const} : edited;
    const turn = pending === 'running' ? 'not queued' : pending;
    await screen.rerender(draw(next, turn));
    expect(output.element()).toHaveAccessibleDescription(
      'The previous output stays visible while this cell runs.'
    );
    expect(value.isConnected).toBe(true);
    expect(getComputedStyle(output.element()).outlineStyle).toBe('none');
    await screen.rerender(draw({...GOOD, completedRevision: 2}));
    await expect.element(output).not.toHaveAccessibleDescription();
  }
);

test('only the flag truncates through every retained output state', async () => {
  const draw = (run: CellRun) => (
    <div style={{width: 160}}>
      <ResultOutput cellName="a" run={run}>
        <p>110</p>
      </ResultOutput>
    </div>
  );
  const screen = await render(draw(GOOD));
  await document.fonts.ready;
  const output = screen.getByRole('region', {name: 'Output of cell a'}).element();
  const word = output.querySelector('[data-output-word]')!;
  const wordBox = word.getBoundingClientRect().toJSON();
  const value = screen.getByText('110').element();
  const valueBox = value.getBoundingClientRect().toJSON();
  const inputs = ['days_with_a_long_name', 'hours', 'minutes'].map(name => ({
    name,
    kind: 'changed' as const
  }));
  await screen.rerender(draw({...GOOD, outdated: inputs}));
  expect(output.querySelector('[data-output-label]')!.textContent).toBe(
    'Output · days_with_a_long_name and 2 more changed'
  );
  expect(output).toHaveAccessibleDescription(
    inputs.map(input => `Input cell ${input.name} changed since this output was made.`).join(' ')
  );
  const flag = output.querySelector('[data-output-word]')!.nextElementSibling!;
  expect(flag.scrollWidth).toBeGreaterThan(flag.clientWidth);
  for (const run of [...STATES.map(state => state.run), {...GOOD, status: 'running' as const}, GOOD]) {
    await screen.rerender(draw(run));
    expect(word.getBoundingClientRect().toJSON()).toEqual(wordBox);
    expect(value.getBoundingClientRect().toJSON()).toEqual(valueBox);
    expect(output.scrollWidth).toBeLessThanOrEqual(output.clientWidth);
  }
});

test('changed reasons speak once through the existing page announcer, without repeating run speech', async () => {
  announce('Ready.');
  await vi.waitFor(() =>
    expect(document.querySelector('[data-live-announcer]')?.textContent).toContain('Ready.')
  );
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const speech = recordLiveSpeech();
  onTestFinished(speech.stop);
  const draw = (run: CellRun) => (
    <ResultOutput cellName="a" run={run}>
      <p>110</p>
    </ResultOutput>
  );
  const screen = await render(draw(GOOD));
  const changed: CellRun = {...GOOD, outdated: [{name: 'days', kind: 'changed'}]};
  await screen.rerender(draw(changed));
  await observeDeferredSpeech();
  await screen.rerender(draw({...changed, durationMs: 5}));
  await observeDeferredSpeech();
  await screen.rerender(draw({...GOOD, outdated: [{name: 'days', kind: 'removed'}]}));
  await observeDeferredSpeech();
  await screen.rerender(draw({...GOOD, status: 'running'}));
  await screen.rerender(draw({...GOOD, status: 'failed'}));
  await observeDeferredSpeech();
  expect(speech.read()).toEqual([
    'Cell a. Input cell days changed since this output was made.',
    'Cell a. Input cell days was removed after this output was made.'
  ]);
  expect(screen.container.querySelector('[aria-live]')).toBeNull();
  expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
});
