import * as v from 'valibot';
import {describe, expect, test} from 'vite-plus/test';

import {MAX_ROW_IDS, MAX_ROW_IDS_LENGTH, tableMatchSchema} from '#/schemas/tables.ts';

/*
 * Constants.
 */

const MATCH = {search: '', filters: [], exceptRowIds: []};

/*
 * Tests.
 */

describe('tableMatchSchema', () => {
  test('keeps inclusion optional, and accepts identities at the count and text boundaries', () => {
    expect(v.parse(tableMatchSchema, MATCH)).not.toHaveProperty('includeRowIds');
    const includeRowIds = Array.from({length: MAX_ROW_IDS}, () =>
      'x'.repeat(MAX_ROW_IDS_LENGTH / MAX_ROW_IDS)
    );
    expect(v.parse(tableMatchSchema, {...MATCH, includeRowIds}).includeRowIds).toEqual(includeRowIds);
  });

  test.each(['includeRowIds', 'exceptRowIds'] as const)(
    'rejects oversized %s before visiting any elements',
    field => {
      const rowIds = Array.from<unknown>({length: MAX_ROW_IDS + 1});
      Object.defineProperty(rowIds, 0, {
        get() {
          throw new Error('Oversized row identities must not be visited.');
        }
      });

      expect(v.safeParse(tableMatchSchema, {...MATCH, [field]: rowIds}).success).toBe(false);
    }
  );

  test('rejects non-string inclusions and inclusions past the text cap', () => {
    expect(v.safeParse(tableMatchSchema, {...MATCH, includeRowIds: [1]}).success).toBe(false);
    expect(
      v.safeParse(tableMatchSchema, {...MATCH, includeRowIds: ['x'.repeat(MAX_ROW_IDS_LENGTH + 1)]}).success
    ).toBe(false);
  });
});
