import {markCalendarDate} from '@typerionlabs/format/temporal';
import {describe, expect, test} from 'vite-plus/test';

import {createNativeTableScope} from '#/sandbox/nativeTable.ts';
import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData} from '#/sandbox/tables.ts';

/*
 * Tests.
 */

describe('native table scope', () => {
  test('uses canonical date keys and preserves table order while one keeps the latest pick', () => {
    const scope = createNativeTableScope({
      picked: {kind: 'rows', rowIds: ['2024-01-02', '2024-01-01']},
      revision: 1
    });
    try {
      const prepared = scope.prepare([
        {day: markCalendarDate(new Date('2024-01-01T00:00:00Z')), value: 7},
        {day: markCalendarDate(new Date('2024-01-02T00:00:00Z')), value: 8}
      ]);
      expect(prepared('many', 'day')).toEqual([0, 1]);
      expect(prepared('one', 'day')).toEqual([0]);
    } finally {
      scope.end();
    }
  });

  test('keeps the displayed values captured at table call across the real reply clone', () => {
    const scope = createNativeTableScope({
      picked: {kind: 'rows', rowIds: ['2024-01-01']},
      revision: 1
    });
    const day = markCalendarDate(new Date('2024-01-01T00:00:00Z'));
    try {
      const prepared = scope.prepare([{day}]);
      expect(prepared('many', 'day')).toEqual([0]);
      day.setUTCDate(2);
      const received = restoreTableColumns(structuredClone(prepareTableClone(scope.read())));
      if (typeof received !== 'object' || received === null || !('rows' in received)) {
        throw new Error('Expected the native body to have captured its table.');
      }
      const {data} = computeTableData(received.rows);
      expect(data.readCell(0, 0)).toBe('2024-01-01');
    } finally {
      scope.end();
    }
  });

  test('retired preparation callbacks refuse even while another body owns a live table', () => {
    const retired = createNativeTableScope();
    const oldPrepared = retired.prepare([{name: 'old'}]);
    oldPrepared();
    retired.end();
    const current = createNativeTableScope();
    try {
      current.prepare([{name: 'current'}])();
      expect(() => oldPrepared('many', 'name')).toThrow('while its cell body is running');
      expect(() => retired.prepare([{name: 'late'}])).toThrow('while its cell body is running');
      expect(current.read()?.rows).toEqual([{name: 'current'}]);
    } finally {
      current.end();
    }
  });
});
