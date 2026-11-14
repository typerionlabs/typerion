import {StrictMode, useEffect} from 'react';
import {expect, test} from 'vitest';
import {render} from 'vitest-browser-react';

import {FROZEN_NOTICE, LOST_NOTICE} from '#/runningRecord.ts';
import {useRunningRecord} from '#/useRunningRecord.ts';
import type {RunningSession} from '#/useRunningRecord.ts';

/*
 * Tests.
 */

test('effect replay retains consumed holds, explicit retry releases them, and reports own the running stamp', async () => {
  const prefix = `typerion:running:${encodeURIComponent(location.pathname)}:`;
  const key = `${prefix}gone`;
  localStorage.setItem(key, JSON.stringify({cells: ['stuck'], stamp: 0}));
  const captured: {session?: RunningSession} = {};
  const view = await render(
    <StrictMode>
      <RecordPage
        onReady={session => {
          captured.session = session;
        }}
      />
    </StrictMode>
  );
  const session = captured.session;
  if (session === undefined) {
    throw new Error('The record session must mount.');
  }
  const {runs} = session;
  await session.prepareRun('automatic');
  expect([...session.readFrozenCells()]).toEqual(['stuck']);
  expect(runs.read().cells.get('stuck')?.error).toBe(FROZEN_NOTICE);
  expect(localStorage.getItem(key)).toBeNull();
  await session.prepareRun(['stuck']);
  expect([...session.readFrozenCells()]).toEqual([]);
  runs.receive({channel: 'typerion-runtime', type: 'cell-started', runId: 1, name: 'stuck'}, 0, new Set());
  const runningKey = Object.keys(localStorage).find(candidate => candidate.startsWith(prefix));
  if (runningKey === undefined) {
    throw new Error('An executing body must leave its running record.');
  }
  expect(JSON.parse(localStorage.getItem(runningKey)!)).toMatchObject({cells: ['stuck']});
  runs.receive(
    {
      channel: 'typerion-runtime',
      type: 'cell-failed',
      runId: 1,
      name: 'stuck',
      durationMs: 1,
      error: 'Stopped'
    },
    0,
    new Set()
  );
  expect(localStorage.getItem(runningKey)).toBeNull();
  runs.receive({channel: 'typerion-runtime', type: 'cell-started', runId: 2, name: 'short'}, 0, new Set());
  await view.unmount();
  expect(localStorage.getItem(runningKey)).toBeNull();
});

test('a lost body stays held through remount and an explicit Run forgets the stored hold', async () => {
  const captured: {session?: RunningSession} = {};
  const capture = (session: RunningSession): void => {
    captured.session = session;
  };
  const first = await render(<RecordPage onReady={capture} />);
  const session = captured.session!;
  await session.prepareRun('automatic');
  session.runs.receive(
    {channel: 'typerion-runtime', type: 'cell-started', runId: 1, name: 'lost'},
    0,
    new Set()
  );
  session.holdLostCells(['lost']);
  expect(session.runs.read().cells.get('lost')).toMatchObject({status: 'idle', error: LOST_NOTICE});
  await first.unmount();
  const second = await render(<RecordPage onReady={capture} />);
  await captured.session!.prepareRun('automatic');
  expect([...captured.session!.readFrozenCells()]).toEqual(['lost']);
  await captured.session!.prepareRun(['lost']);
  await second.unmount();
  const third = await render(<RecordPage onReady={capture} />);
  await captured.session!.prepareRun('automatic');
  expect([...captured.session!.readFrozenCells()]).toEqual([]);
  await third.unmount();
});

test('Run forgets this visit’s lost-cell hold before another visit reads it', async () => {
  const captured: {session?: RunningSession} = {};
  const capture = (session: RunningSession): void => {
    captured.session = session;
  };
  const first = await render(<RecordPage onReady={capture} />);
  await captured.session!.prepareRun('automatic');
  captured.session!.holdLostCells(['retry']);
  await captured.session!.prepareRun(['retry']);
  await first.unmount();
  const next = await render(<RecordPage onReady={capture} />);
  await captured.session!.prepareRun('automatic');
  expect([...captured.session!.readFrozenCells()]).toEqual([]);
  await next.unmount();
});

/*
 * Helpers.
 */

function RecordPage({onReady}: {readonly onReady: (session: RunningSession) => void}) {
  const session = useRunningRecord();
  useEffect(() => {
    onReady(session);
  }, [onReady, session]);
  return null;
}
