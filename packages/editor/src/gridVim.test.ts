import {describe, expect, it} from 'vitest';

import {HEADER_ROW} from '#/dataGrid.ts';
import {computeVimMove, computeVimRow, IDLE_PENDING, readGridVimKey} from '#/gridVim.ts';
import type {GridVimCommand, GridVimMode, GridVimPending} from '#/gridVim.ts';

describe('readGridVimKey', () => {
  it('moves by fields and rows, with a count when one was typed', () => {
    expect(readKeys(['j']).command).toEqual({kind: 'move', move: 'down', count: undefined});
    expect(readKeys(['5', 'j']).command).toEqual({kind: 'move', move: 'down', count: 5});
    expect(readKeys(['1', '0', 'l']).command).toEqual({kind: 'move', move: 'right', count: 10});
    expect(readKeys(['0']).command).toEqual({kind: 'move', move: 'row-start', count: undefined});
    expect(readKeys(['$']).command).toEqual({kind: 'move', move: 'row-end', count: undefined});
  });

  it('goes to the first, last or a numbered row', () => {
    expect(readKeys(['g', 'g']).command).toEqual({kind: 'go-to-row', row: 'first'});
    expect(readKeys(['G']).command).toEqual({kind: 'go-to-row', row: 'last'});
    expect(readKeys(['4', 'G']).command).toEqual({kind: 'go-to-row', row: 4});
  });

  it('completes the two-key commands, with a count, and drops one broken off', () => {
    expect(readKeys(['3', 'd', 'd']).command).toEqual({kind: 'delete-rows', count: 3});
    expect(readKeys(['y', 'y']).command).toEqual({kind: 'yank-rows', count: 1});
    expect(readKeys(['c', 'c']).command).toEqual({kind: 'edit', start: 'cleared'});
    expect(readKeys(['d', 'y']).command).toBeUndefined();
    // After a broken command, the next key starts afresh.
    expect(readKeys(['d', 'y', 'j']).command).toEqual({kind: 'move', move: 'down', count: undefined});
  });

  it('takes a stray letter so it never types, and leaves the grid its own keys', () => {
    expect(readKeys(['q'])).toEqual({command: undefined, isHandled: true});
    for (const key of ['Enter', 'Escape', 'Tab', 'ArrowDown', 'Delete', ' ']) {
      expect(readKeys([key]).isHandled).toBe(false);
    }
    expect(readGridVimKey(IDLE_PENDING, {key: 'r', ctrlKey: true}, 'normal').command).toEqual({kind: 'redo'});
    expect(readGridVimKey(IDLE_PENDING, {key: 'z', ctrlKey: true}, 'normal').isHandled).toBe(false);
  });

  it('acts on the selected rows at once in visual line mode', () => {
    expect(readKeys(['d'], 'visual-line').command).toEqual({kind: 'delete-rows', count: 1});
    expect(readKeys(['y'], 'visual-line').command).toEqual({kind: 'yank-rows', count: 1});
    expect(readKeys(['2', 'k'], 'visual-line').command).toEqual({kind: 'move', move: 'up', count: 2});
    expect(readKeys(['g', 'g'], 'visual-line').command).toEqual({kind: 'go-to-row', row: 'first'});
    expect(readKeys(['h'], 'visual-line').command).toBeUndefined();
  });
});

describe('computeVimMove', () => {
  it('stays inside the grid, with the header as the row above the first', () => {
    expect(computeVimMove({row: 0, column: 1}, 'up', 5, 3, 2)).toEqual({row: HEADER_ROW, column: 1});
    expect(computeVimMove({row: 1, column: 0}, 'down', 5, 3, 2)).toEqual({row: 2, column: 0});
    expect(computeVimMove({row: 1, column: 0}, 'right', 9, 3, 2)).toEqual({row: 1, column: 1});
    expect(computeVimMove({row: 1, column: 1}, 'row-start', 1, 3, 2)).toEqual({row: 1, column: 0});
  });
});

describe('computeVimRow', () => {
  it('counts rows from 1, as the grid numbers them, and keeps to the table', () => {
    expect(computeVimRow('first', 4)).toBe(0);
    expect(computeVimRow('last', 4)).toBe(3);
    expect(computeVimRow(2, 4)).toBe(1);
    expect(computeVimRow(99, 4)).toBe(3);
    expect(computeVimRow('first', 0)).toBe(HEADER_ROW);
  });
});

function readKeys(
  keys: readonly string[],
  mode: GridVimMode = 'normal'
): {readonly command: GridVimCommand | undefined; readonly isHandled: boolean} {
  const start: {pending: GridVimPending; command: GridVimCommand | undefined; isHandled: boolean} = {
    pending: IDLE_PENDING,
    command: undefined,
    isHandled: false
  };
  const end = keys.reduce((state, key) => {
    const step = readGridVimKey(state.pending, {key, ctrlKey: false}, mode);
    return {pending: step.pending, command: step.command, isHandled: step.isHandled};
  }, start);
  return {command: end.command, isHandled: end.isHandled};
}
