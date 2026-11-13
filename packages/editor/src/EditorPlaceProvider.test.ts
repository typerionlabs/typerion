import {describe, expect, test} from 'vitest';

import {readEditorPlace} from '#/EditorPlaceProvider.tsx';

/*
 * Tests.
 */

describe('readEditorPlace', () => {
  test('accepts a partially visible cell with a negative offset', () => {
    expect(readEditorPlace('{"cellName":"cell-12","offset":-42.5}')).toEqual({
      cellName: 'cell-12',
      offset: -42.5
    });
  });

  test.each([
    '{',
    'null',
    '{"cellName":"value"}',
    '{"cellName":"value","offset":"0"}',
    '{"cellName":"value","offset":1e999}'
  ])('ignores an unusable saved place: %s', stored => {
    expect(readEditorPlace(stored)).toBeUndefined();
  });
});
