import type {RecordedCellSnapshot} from '@typerionlabs/runtime/recording';
import {expect, test, vi} from 'vitest';

import {readRecordedRun} from '#/recordedRun.ts';

/*
 * Constants.
 */

const SHOWN = {logs: [{level: 'log', text: 'three planets'}], omittedLogs: 0} as const;

/** The box widths a picture that isn't native is taken at. */
const CAPTURE_WIDTHS = [356, 734, 926];

/** A Matplotlib drawing proven to keep its box at every width, which needs no capture widths. */
const NATIVE_DRAWING = {
  version: 1,
  layout: 'fixed',
  envelope: {
    padding: 12,
    align: 'center',
    width: 'intrinsic-cap',
    height: 'aspect-ceil',
    intrinsicWidth: 672,
    intrinsicHeight: 211
  },
  fonts: [],
  eligibility: {isEligible: true, verifier: 'drawn-content-v1', widths: [200, 1000]}
} as const;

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

test("a long page's first saved pictures load with it, and each later one only as a reader nears it", () => {
  const pictured = (index: number): RecordedCellSnapshot => ({
    ...SHOWN,
    status: 'finished',
    exports: [],
    controls: [],
    display: {
      kind: 'figure',
      hash: String(index).repeat(64),
      image: {hash: String(index).repeat(64), description: `Week ${index}`, widths: CAPTURE_WIDTHS}
    }
  });
  const unpictured: RecordedCellSnapshot = {
    ...SHOWN,
    status: 'finished',
    exports: [],
    controls: [],
    display: {kind: 'figure', hash: 'f'.repeat(64)}
  };
  const names = ['w1', 'w2', 'drawn', 'w3', 'w4', 'w5', 'w6'];
  const record = {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map(names.map((name, index) => [name, name === 'drawn' ? unpictured : pictured(index)])),
    omitted: []
  } as const;

  const run = readRecordedRun(record, new Map(), 'readable', hash => `/records/${hash}.svg`);

  const loading = names.map(name => {
    const display = run?.cells.get(name)?.display;
    return display?.kind === 'figure' ? display.imageLoading : undefined;
  });
  expect(loading).toEqual(['eager', 'eager', undefined, 'eager', 'eager', 'lazy', 'lazy']);
});

test("a picture that isn't native, saved before records named its capture widths, shows nowhere, so an old page never squeezes it", () => {
  const finished = {...SHOWN, status: 'finished', exports: [], controls: []} as const;
  const oldPicture = {hash: 'a'.repeat(64), description: 'Planets by year'};
  const picture = {...oldPicture, widths: CAPTURE_WIDTHS};
  const figure = {kind: 'figure', hash: 'b'.repeat(64)} as const;
  const record = {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map<string, RecordedCellSnapshot>([
      ['plotly-old', {...finished, display: {...figure, image: oldPicture}}],
      ['plotly', {...finished, display: {...figure, image: picture}}],
      ['matplotlib-old', {...finished, display: {...figure, image: oldPicture, native: NATIVE_DRAWING}}],
      ['canvas-old', {...finished, viewImage: oldPicture}],
      ['canvas', {...finished, viewImage: picture}]
    ]),
    omitted: []
  } as const;

  const run = readRecordedRun(record, new Map(), 'readable', hash => `/records/${hash}.svg`);

  const shown = (name: string) => {
    const cell = run?.cells.get(name);
    const display = cell?.display;
    return {figure: display?.kind === 'figure' ? display.imageURL : undefined, view: cell?.viewImage?.url};
  };
  const url = `/records/${'a'.repeat(64)}.svg`;
  expect(shown('plotly-old')).toEqual({figure: undefined, view: undefined});
  expect(shown('plotly')).toEqual({figure: url, view: undefined});
  expect(shown('matplotlib-old')).toEqual({figure: url, view: undefined});
  expect(shown('canvas-old')).toEqual({figure: undefined, view: undefined});
  expect(shown('canvas')).toEqual({figure: undefined, view: url});
});
