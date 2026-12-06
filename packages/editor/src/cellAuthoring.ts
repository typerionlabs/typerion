/*
 * Shape edits keep the live sources and saved notebook together. Presentation choices leave the
 * running cells alone.
 */

import type {CellEdit} from '@typerionlabs/compiler';
import type {Cell, CellLanguage, ReadPart} from '@typerionlabs/format';
import {computeCellRenameEdits} from '@typerionlabs/format/cells';

import {computeNextCellName, normalizeCellNameInput, validateCellName} from '#/cellNames.ts';
import {computeCellStarter} from '#/cellStarters.ts';
import {createEditHistoryGroup} from '#/editHistory.ts';
import type {EditHistoryGroup} from '#/editHistory.ts';
import {computeNewCell, rememberCellLanguage} from '#/newNotebook.ts';
import {
  cellAdded,
  cellMoved,
  cellReadPartsChanged,
  cellsOrdered,
  cellRemoved,
  cellRenamed,
  previewChanged,
  selectRows,
  selectShape
} from '#/state/notebook.ts';
import type {CellRow, CellStep} from '#/state/notebook.ts';
import type {EditorDispatch, EditorState} from '#/state/store.ts';

/*
 * Types.
 */

/** What authoring asks of the page its cells are on. */
export type AuthoringPage = {
  readonly notebookId: string;
  readonly readState: () => EditorState;
  readonly dispatch: EditorDispatch;
  /** A cell's live text, which its editor owns. */
  readonly readSource: (cellName: string) => string | undefined;
  /** Sets a cell's live text, or forgets it with `undefined`. */
  readonly writeSource: (cellName: string, source: string | undefined) => void;
  /** Moves what the page keeps of a cell, its live text and its editor, to its new name. */
  readonly moveCellName: (from: string, to: string) => void;
  readonly editCell: (cellName: string, edits: readonly CellEdit[], history?: EditHistoryGroup) => void;
  /** Whether a cell's check or last run failed. */
  readonly checkIsInError: (cellName: string) => boolean;
  /** Saves and checks the notebook, since its cells changed. */
  readonly noteCellsChange: () => void;
  /**
   * Finishes a rename after its readers' references were rewritten. A cell the runtime kept moves with
   * its result and its rewritten readers keep theirs, so nothing runs.
   */
  readonly finishRename: (cellName: string, rewritten: readonly string[]) => void;
  /** Saves a presentation choice without checking or rerunning the cell bodies. */
  readonly noteNotebookChange: () => void;
  /** Focuses a cell once its editor is mounted. */
  readonly focusCell: (cellName: string) => void;
};

/** An author's changes to the notebook's cells. */
export type NotebookAuthoring = {
  /** Adds and focuses a cell, with suggested source unless supplied, or returns why it cannot. */
  readonly add: (
    afterId: string | undefined,
    language: CellLanguage,
    source?: string
  ) => Promise<string | undefined>;
  /** Removes the cell and focuses its neighbour. */
  readonly remove: (row: CellRow) => void;
  readonly move: (row: CellRow, step: CellStep) => void;
  /** Adds `cell` as it is, name and source, after the row `afterId`, leaving focus where it is. */
  readonly insert: (afterId: string | undefined, cell: Cell) => void;
  /** Removes the cell, leaving focus where it is. */
  readonly drop: (row: CellRow) => void;
  /** Puts the cells in the order of `names`, which names each of them once. */
  readonly order: (names: readonly string[]) => void;
  /** Why `typed` can't name the cell, or `undefined` when it can. */
  readonly validateName: (row: CellRow, typed: string) => string | undefined;
  /**
   * Renames the cell, and points every other cell's reads of it at the new name. Returns why it
   * couldn't, or `undefined` once it has.
   */
  readonly rename: (row: CellRow, typed: string, signal: AbortSignal) => Promise<string | undefined>;
  readonly setReadParts: (row: CellRow, parts: readonly ReadPart[]) => void;
  readonly togglePreview: (row: CellRow) => void;
};

/*
 * Helpers.
 */

/** @sideEffect The returned functions change the store and the page, and save. */
export function createCellAuthoring(page: AuthoringPage): NotebookAuthoring {
  const readRows = (): readonly CellRow[] => {
    const state = page.readState();
    return selectShape(state, page.notebookId) === undefined ? [] : selectRows(state);
  };
  const readNames = (): readonly string[] => readRows().map(row => row.cell.name);
  const readCells = (rows: readonly CellRow[]): readonly Cell[] =>
    rows.map(row => ({...row.cell, source: page.readSource(row.cell.name) ?? row.cell.source}));
  const checkSameCells = (rows: readonly CellRow[], cells: readonly Cell[]): boolean => {
    const current = readRows();
    return (
      current.length === rows.length &&
      current.every(
        (row, index) =>
          row === rows[index] && (page.readSource(row.cell.name) ?? row.cell.source) === cells[index]?.source
      )
    );
  };
  const drop = (row: CellRow): void => {
    page.dispatch(cellRemoved({id: row.id, name: row.cell.name}));
    page.writeSource(row.cell.name, undefined);
    page.noteCellsChange();
  };

  return {
    add: async (afterId, language, suppliedSource): Promise<string | undefined> => {
      const rows = readRows();
      const cells = readCells(rows);
      const shape = selectShape(page.readState(), page.notebookId);
      const names = rows.map(row => row.cell.name);
      const name = computeNextCellName(names, shape?.highestIssued ?? '0');
      if (name === undefined) {
        if (computeNextCellName(names, '0') === undefined) {
          return 'Automatic cell names are exhausted. Rename the highest-numbered cell, then reopen this notebook.';
        }
        return 'Automatic cell names are exhausted. Reopen this notebook to add cells.';
      }
      const source =
        suppliedSource ??
        (await computeCellStarter(
          language,
          (afterId === undefined ? [] : rows.slice(0, rows.findIndex(row => row.id === afterId) + 1)).map(
            (row, index) => ({
              name: row.cell.name,
              language: row.cell.language,
              source: cells[index]?.source ?? row.cell.source,
              isInError: page.checkIsInError(row.cell.name)
            })
          )
        ));
      if (!checkSameCells(rows, cells)) {
        return 'The notebook changed. Try adding the cell again.';
      }
      page.writeSource(name, source);
      page.dispatch(cellAdded({afterId, cell: computeNewCell(language, name, source)}));
      rememberCellLanguage(language);
      page.noteCellsChange();
      page.focusCell(name);
      return undefined;
    },
    remove: (row: CellRow): void => {
      const rows = readRows();
      const index = rows.findIndex(candidate => candidate.id === row.id);
      const neighbour = rows[index + 1] ?? rows[index - 1];
      drop(row);
      if (neighbour !== undefined) {
        page.focusCell(neighbour.cell.name);
      }
    },
    move: (row: CellRow, step: CellStep): void => {
      page.dispatch(cellMoved({id: row.id, step}));
      page.noteCellsChange();
    },
    insert: (afterId, cell): void => {
      page.writeSource(cell.name, cell.source);
      page.dispatch(cellAdded({afterId, cell}));
      page.noteCellsChange();
    },
    drop,
    order: (names): void => {
      const idsByName = new Map(readRows().map(row => [row.cell.name, row.id]));
      page.dispatch(cellsOrdered(names.flatMap(name => idsByName.get(name) ?? [])));
      page.noteCellsChange();
    },
    validateName: (row: CellRow, typed: string): string | undefined =>
      validateCellName(normalizeCellNameInput(typed), readNames(), row.cell.name),
    rename: async (row: CellRow, typed: string, signal: AbortSignal): Promise<string | undefined> => {
      const from = row.cell.name;
      const to = normalizeCellNameInput(typed);
      const refusal = validateCellName(to, readNames(), from);
      if (refusal !== undefined || to === from) {
        return refusal;
      }
      const rows = readRows();
      const cells = readCells(rows);
      const editsByCell = (
        await Promise.all(
          rows.map(async (other, index) => {
            const cell = cells[index]!;
            const edits = other.id === row.id ? [] : await computeCellRenameEdits(cell, from, to);
            return edits.length === 0 ? [] : [{cellName: other.cell.name, edits}];
          })
        )
      ).flat();
      if (signal.aborted) {
        return undefined;
      }
      if (!checkSameCells(rows, cells)) {
        return 'The notebook changed. Try renaming the cell again.';
      }
      const history = createEditHistoryGroup();
      history.join({
        kind: 'external',
        prepare: direction => {
          const current = readRows().find(candidate => candidate.id === row.id);
          const previous = direction === 'undo' ? to : from;
          const next = direction === 'undo' ? from : to;
          if (current?.cell.name !== previous || readNames().includes(next)) {
            return undefined;
          }
          return () => {
            page.moveCellName(previous, next);
            page.dispatch(cellRenamed({id: row.id, from: previous, to: next}));
            page.noteCellsChange();
            page.finishRename(next, []);
          };
        }
      });
      page.moveCellName(from, to);
      page.dispatch(cellRenamed({id: row.id, from, to}));
      for (const {cellName, edits} of editsByCell) {
        page.editCell(cellName, edits, history);
      }
      page.editCell(to, [], history);
      page.noteCellsChange();
      page.finishRename(
        to,
        editsByCell.map(({cellName}) => cellName)
      );
      return undefined;
    },
    setReadParts: (row, parts): void => {
      const current = readRows().find(candidate => candidate.id === row.id);
      if (current === undefined) {
        return;
      }
      const read = parts.length === 1 && parts[0] === 'output' ? undefined : parts;
      page.dispatch(cellReadPartsChanged({id: current.id, read}));
      page.noteNotebookChange();
    },
    togglePreview: (row): void => {
      const shape = selectShape(page.readState(), page.notebookId);
      const current = shape?.rows.entities[row.id];
      if (current === undefined) {
        return;
      }
      page.dispatch(previewChanged(shape?.preview === current.cell.name ? undefined : current.cell.name));
      page.noteNotebookChange();
    }
  };
}
