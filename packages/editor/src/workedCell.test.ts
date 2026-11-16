import {expect, test} from 'vitest';

import type {CellEntry} from '#/state/cells.ts';
import {pickWorkedCell} from '#/workedCell.ts';

/*
 * Types.
 */

type Sources = Parameters<typeof pickWorkedCell>[1];

/*
 * Tests.
 */

test('a notebook only opened picks no cell, until one is focused', () => {
  const sources: Sources = new Map();

  expect(pickWorkedCell(readEntries({a: 'one', b: 'two'}), sources, undefined, undefined)).toBeUndefined();
  expect(pickWorkedCell(readEntries({a: 'one', b: 'two'}), sources, 'b', undefined)).toBe('b');
});

test('the cell just edited wins over focus, and the last pick holds once the edit has been seen', () => {
  const sources: Sources = new Map();
  pickWorkedCell(readEntries({a: 'one', b: 'two'}), sources, undefined, undefined);

  expect(pickWorkedCell(readEntries({a: 'one!', b: 'two'}), sources, 'b', undefined)).toBe('a');
  expect(pickWorkedCell(readEntries({a: 'one!', b: 'two'}), sources, undefined, 'a')).toBe('a');
});

test('a cell edited back to how it opened counts as not edited', () => {
  const sources: Sources = new Map();
  pickWorkedCell(readEntries({a: 'one'}), sources, undefined, undefined);
  pickWorkedCell(readEntries({a: 'one!'}), sources, undefined, undefined);

  expect(pickWorkedCell(readEntries({a: 'one'}), sources, undefined, undefined)).toBeUndefined();
});

test('a source a newer saved version installed is no edit, so it picks no cell', () => {
  const sources: Sources = new Map();
  pickWorkedCell(readEntries({a: 'one'}), sources, undefined, undefined);

  expect(pickWorkedCell(readEntries({a: 'two'}, {a: 'two'}), sources, undefined, undefined)).toBeUndefined();
  expect(pickWorkedCell(readEntries({a: 'two!'}, {a: 'two'}), sources, undefined, undefined)).toBe('a');
});

/*
 * Helpers.
 */

function readEntries(
  sources: Readonly<Record<string, string>>,
  installed: Readonly<Record<string, string>> = {}
): Record<string, CellEntry> {
  return Object.fromEntries(
    Object.entries(sources).map(([name, source]) => [
      name,
      {
        name,
        isEditedSinceRun: false,
        runBlock: undefined,
        checked: {problems: [], source},
        valueExports: undefined,
        installedSource: installed[name],
        changeMark: undefined
      }
    ])
  );
}
