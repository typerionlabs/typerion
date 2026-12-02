import {isCodeCell} from '#/languages.ts';
import type {CellLanguage} from '#/types/notebook.ts';

/** The cell whose exports are the notebook's: its last code cell, or `undefined` with none. */
export function findExportsCell<Cell extends {readonly language: CellLanguage}>(
  cells: readonly Cell[]
): Cell | undefined {
  return cells.findLast(isCodeCell);
}
