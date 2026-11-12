import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {
  computeRecordedDisplay,
  recordedDisplayValueSchema,
  recordedFigureValueSchema
} from '#/schemas/displays.ts';
import type {DisplayValue} from '#/schemas/displays.ts';

/*
 * Tests.
 */

describe('recorded display data', () => {
  test('keeps the real SVG and its first data page while refusing native zoom and table authority', () => {
    const display: DisplayValue = {
      kind: 'svg',
      markup: '<svg xmlns="http://www.w3.org/2000/svg"><circle r="3"/></svg>',
      chartId: 17,
      zoom: {
        box: {left: 0, top: 0, width: 100, height: 80},
        x: {kind: 'continuous', domain: [0, 10], range: [0, 100], scale: 'linear'},
        isZoomed: false
      },
      data: {columns: [{name: 'x', align: 'end'}], rows: [['3']], rowCount: 12_000, tableId: 4}
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'svg',
      markup: display.markup,
      data: {columns: [{name: 'x', align: 'end'}], rows: [['3']], rowCount: 12_000}
    });
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
  });

  test('records the Vega spec and first-page data without granting a live binding or table handle', () => {
    const display: DisplayValue = {
      kind: 'vega-lite',
      specJson: '{"mark":"point"}',
      pick: {
        controlId: 2,
        bindingId: 'live-chart',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]}]
      },
      data: {
        columns: [{name: 'value', align: 'end'}],
        rows: [['8']],
        rowCount: 40,
        tableId: 9,
        pagePoints: [{series: 0, index: 0}]
      }
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'vega-lite',
      specJson: display.specJson,
      data: {columns: [{name: 'value', align: 'end'}], rows: [['8']], rowCount: 40}
    });
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
    if (recorded.kind !== 'vega-lite' || recorded.data === undefined) {
      throw new Error('The record lost its chart data.');
    }
    expect(v.is(recordedFigureValueSchema, {...recorded, data: {...recorded.data, tableId: 9}})).toBe(false);
    expect(
      v.is(recordedFigureValueSchema, {
        ...recorded,
        data: {...recorded.data, pagePoints: [{series: 0, index: 0}]}
      })
    ).toBe(false);
  });

  test('keeps raw first-page data but cannot turn it into a live table or a whole-table asset', () => {
    const display: DisplayValue = {
      kind: 'table',
      columns: [
        {name: '__proto__', align: 'start'},
        {name: '', align: 'end'}
      ],
      rows: [['first', '3']],
      rowCount: 20,
      tableId: 9,
      selection: {mode: 'many', key: '__proto__'},
      pageRowIds: ['first']
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({
      kind: 'table',
      columns: [
        {name: '__proto__', align: 'start'},
        {name: '', align: 'end'}
      ],
      rows: [['first', '3']],
      rowCount: 20,
      selection: {mode: 'many', key: '__proto__'},
      pageRowIds: ['first']
    });
    expect(v.is(recordedDisplayValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(false);
  });
});
