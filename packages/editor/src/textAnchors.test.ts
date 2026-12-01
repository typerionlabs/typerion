import {computeTextMarkId, computeTextNoteReferenceId} from '@typerionlabs/format/text-targets';
import {expect, it} from 'vitest';

/*
 * Tests.
 */

it('keeps note/source targets and repeated references disjoint across cells and notebook roots', () => {
  const ids = ['notebook-one', 'notebook-two'].flatMap(idPrefix => [
    computeTextMarkId('note', 1, idPrefix),
    computeTextMarkId('source', 1, idPrefix),
    ...['first-cell', 'second-cell'].flatMap(anchorPrefix =>
      [1, 2].map(occurrence => computeTextNoteReferenceId(anchorPrefix, 1, occurrence, idPrefix))
    )
  ]);
  expect(new Set(ids).size).toBe(12);
  expect(computeTextNoteReferenceId('first-cell', 1, 1, 'notebook-one')).toBe(
    computeTextNoteReferenceId('first-cell', 1, 1, 'notebook-one')
  );
});
