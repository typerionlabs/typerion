import {computeCellAnchor} from '@typerionlabs/format/text-targets';
import {readAnchorCellName} from '@typerionlabs/format/text-targets';
import {describe, expect, test} from 'vitest';

/*
 * Tests.
 */

describe('cell anchors', () => {
  test('round-trips a name containing the anchor prefix', () => {
    const anchor = computeCellAnchor('cell-12');
    expect(anchor).toBe('cell-cell-12');
    expect(readAnchorCellName(`#${anchor}`)).toBe('cell-12');
    expect(readAnchorCellName(anchor)).toBe('cell-12');
  });

  test.each(['', '#introduction', '#other-cell-value'])('does not treat %s as a cell fragment', hash => {
    expect(readAnchorCellName(hash)).toBeUndefined();
  });
});
