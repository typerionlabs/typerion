import type {RecordedCellSnapshot} from '@typerionlabs/runtime/recording';
import {expect, test, vi} from 'vitest';

import {readRecordedRun} from '#/recordedRun.ts';

/*
 * Constants.
 */

const SHOWN = {logs: [{level: 'log', text: 'three planets'}], omittedLogs: 0} as const;

/*
 * Tests.
 */

test('a recorded cell starts as its run left it, its prose values beside the expressions they answer', () => {
  const finished: RecordedCellSnapshot = {
    ...SHOWN,
    status: 'finished',
    exports: [{name: 'count', preview: '3'}],
    controls: [],
    display: {kind: 'table', columns: [{name: 'planet', align: 'start'}], rows: [['Mars']], rowCount: 1},
    text: ['3'],
    caption: 'Counted today.'
  };
  const failed: RecordedCellSnapshot = {...SHOWN, status: 'failed', error: 'No sky.', text: ['lost']};
  const record = {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map<string, RecordedCellSnapshot>([
      ['tally', finished],
      ['broken', failed]
    ]),
    omitted: []
  } as const;

  const run = readRecordedRun(record, new Map([['tally', {expressions: ['cell.sky.count']}]]), 'unreadable');

  expect(run?.cells.get('tally')).toMatchObject({
    status: 'finished',
    exports: finished.exports,
    logs: SHOWN.logs,
    caption: 'Counted today.',
    text: {expressions: ['cell.sky.count'], values: ['3']},
    display: {kind: 'table', rows: [['Mars']]}
  });
  // Values with no expressions to answer would fill the wrong places, so they show nowhere.
  expect(run?.cells.get('broken')).toMatchObject({status: 'failed', error: 'No sky.', text: undefined});
  expect(run?.load).toBe('loading');
});

test("a record whose controls can't be drawn leaves the page to run live, and says why", () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const unreadable = {
    ...SHOWN,
    status: 'finished',
    exports: [],
    controls: [{kind: 'slider', id: 0}],
    display: undefined
  } as unknown as RecordedCellSnapshot;
  const record = {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map([['sky', unreadable]]),
    omitted: []
  } as const;

  expect(readRecordedRun(record, new Map(), 'unreadable')).toBeUndefined();
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});

test('a record that defers its figures runs live on a page whose host reads no figure files', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const deferred: RecordedCellSnapshot = {
    ...SHOWN,
    status: 'finished',
    exports: [],
    controls: [],
    display: {kind: 'figure', hash: 'c'.repeat(64), data: {columns: [], rows: [], rowCount: 0}}
  };
  const record = {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map([['chart', deferred]]),
    omitted: []
  } as const;

  expect(readRecordedRun(record, new Map(), 'unreadable')).toBeUndefined();
  expect(logged).toHaveBeenCalledOnce();
  expect(readRecordedRun(record, new Map(), 'readable')?.cells.get('chart')?.display).toEqual({
    kind: 'figure',
    hash: 'c'.repeat(64),
    data: {columns: [], rows: [], rowCount: 0, tableId: -1}
  });
  logged.mockRestore();
});
