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
  test('keeps the real SVG while refusing retained native zoom authority in a record', () => {
    const display: DisplayValue = {
      kind: 'svg',
      markup: '<svg xmlns="http://www.w3.org/2000/svg"><circle r="3"/></svg>',
      chartId: 17,
      zoom: {
        box: {left: 0, top: 0, width: 100, height: 80},
        x: {kind: 'continuous', domain: [0, 10], range: [0, 100], scale: 'linear'},
        isZoomed: false
      }
    };

    expect(computeRecordedDisplay(display)).toEqual({kind: 'svg', markup: display.markup});
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
  });

  test('records the Vega spec without granting a live selection binding', () => {
    const display: DisplayValue = {
      kind: 'vega-lite',
      specJson: '{"mark":"point"}',
      pick: {
        controlId: 2,
        bindingId: 'live-chart',
        channels: ['x'],
        axes: [{kind: 'number', channel: 'x', title: 'Value', extent: [0, 10]}]
      }
    };
    const recorded = computeRecordedDisplay(display);

    expect(recorded).toEqual({kind: 'vega-lite', specJson: display.specJson});
    expect(v.is(recordedFigureValueSchema, display)).toBe(false);
    expect(v.is(recordedFigureValueSchema, recorded)).toBe(true);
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
