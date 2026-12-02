import {expect, test} from 'vitest';

import {createEditHistoryGroup, joinDeferredHistory} from '#/editHistory.ts';

/*
 * Tests.
 */

test('a refused member prevents every source and metadata change, then permits a complete undo and redo', () => {
  const notebook = {owner: 'settings', reader: 'manually edited'};
  const group = createEditHistoryGroup();
  group.join({
    kind: 'external',
    prepare: direction => () => {
      notebook.owner = direction === 'undo' ? 'config' : 'settings';
    }
  });
  joinDeferredHistory(group, {
    before: 'from cell.config import rate',
    after: 'from cell.settings import rate',
    read: () => notebook.reader,
    write: source => {
      notebook.reader = source;
    }
  });
  expect(group.replay('undo')).toBe(false);
  expect([notebook.owner, notebook.reader]).toEqual(['settings', 'manually edited']);
  notebook.reader = 'from cell.settings import rate';
  expect(group.replay('undo')).toBe(true);
  expect([notebook.owner, notebook.reader]).toEqual(['config', 'from cell.config import rate']);
  expect(group.replay('redo')).toBe(true);
  expect([notebook.owner, notebook.reader]).toEqual(['settings', 'from cell.settings import rate']);
});
