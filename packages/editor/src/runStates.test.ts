import type {RuntimeMessage} from '@typerionlabs/runtime';
import {MAX_LOG_ENTRIES} from '@typerionlabs/runtime/schemas';
import {expect, test} from 'vitest';

import {applyRuntimeMessage, NO_RUN} from '#/runStates.ts';
import type {NotebookRun} from '#/runStates.ts';

/*
 * Constants.
 */

const CHANNEL = 'typerion-runtime';

/*
 * Tests.
 */

test("a re-run starts a fresh log but keeps the last run's answer until its own arrives", () => {
  const ran = applyAll([
    {channel: CHANNEL, type: 'cell-started', runId: 0, name: 'a'},
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries: [{level: 'log', text: 'first'}], omitted: 0},
    {
      channel: CHANNEL,
      type: 'cell-finished',
      runId: 0,
      name: 'a',
      durationMs: 3,
      exports: [{name: 'answer', preview: '42'}],
      controls: []
    }
  ]);

  const rerunning = applyRuntimeMessage(ran, {channel: CHANNEL, type: 'cell-started', runId: 1, name: 'a'});

  expect(rerunning.cells.get('a')).toMatchObject({
    status: 'running',
    logs: [],
    exports: [{name: 'answer', preview: '42'}]
  });
});

test('a log past its cap drops its oldest lines and counts them', () => {
  const entries = Array.from({length: MAX_LOG_ENTRIES}, (_, index) => ({
    level: 'log' as const,
    text: `${index}`
  }));

  const run = applyAll([
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries, omitted: 2},
    {channel: CHANNEL, type: 'cell-log', name: 'a', entries: [{level: 'warn', text: 'last'}], omitted: 0}
  ]);

  const cell = run.cells.get('a');
  expect(cell?.logs).toHaveLength(MAX_LOG_ENTRIES);
  expect(cell?.logs.at(0)?.text).toBe('1');
  expect(cell?.logs.at(-1)?.text).toBe('last');
  expect(cell?.omittedLogs).toBe(3);
});

test('a failed run drops the exports of the run before, which no longer hold', () => {
  const run = applyAll([
    {
      channel: CHANNEL,
      type: 'cell-finished',
      runId: 0,
      name: 'a',
      durationMs: 1,
      exports: [{name: 'answer', preview: '42'}],
      controls: []
    },
    {channel: CHANNEL, type: 'cell-failed', runId: 1, name: 'a', durationMs: 1, error: 'Boom'}
  ]);

  expect(run.cells.get('a')).toMatchObject({status: 'failed', exports: [], error: 'Boom'});
});

/*
 * Helpers.
 */

function applyAll(messages: readonly RuntimeMessage[]): NotebookRun {
  return messages.reduce(applyRuntimeMessage, NO_RUN);
}
