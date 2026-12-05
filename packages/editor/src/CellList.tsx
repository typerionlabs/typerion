import type {Cell, CellLanguage} from '@typerionlabs/format';
import type {Ref, ReactNode} from 'react';
import {useId, useState} from 'react';

import type {NotebookAuthoring} from '#/cellAuthoring.ts';
import {AddCellRow, CellGap, CellGapEnd} from '#/CellGap.tsx';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import type {CellRow} from '#/state/notebook.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** Finds the row that adds a cell at the notebook's end, where focus rests when no cell is left. */
export const ADD_CELL_ROW_SELECTOR = '[data-add-cell-row]';

/*
 * Components.
 */

/**
 * The notebook's cells in order, each with the + under it that adds a cell there, and the row of every
 * kind under the last. It holds which cell is being renamed and which + is open, so a cell's menu can
 * open either.
 */
export function CellList({
  rows,
  preview,
  listRef,
  authoring,
  renderCell
}: {
  readonly rows: readonly CellRow[];
  readonly preview: string | undefined;
  readonly listRef: Ref<HTMLOListElement>;
  /** Made as each change starts, since it reaches the page's live text. */
  readonly authoring: () => NotebookAuthoring;
  readonly renderCell: (row: CellRow, cell: Cell, cellAuthoring: CellAuthoring) => ReactNode;
}) {
  const [choosingAfter, setChoosingAfter] = useState<string | undefined>(undefined);
  const [renamingId, setRenamingId] = useState<string | undefined>(undefined);
  const [addRefusal, setAddRefusal] = useState<
    | {
        readonly afterId: string | undefined;
        readonly reason: string;
      }
    | undefined
  >(undefined);
  const addRowId = useId();

  const add = async (afterId: string | undefined, language: CellLanguage): Promise<void> => {
    setChoosingAfter(undefined);
    const refusal = await authoring().add(afterId, language);
    setAddRefusal(refusal === undefined ? undefined : {afterId, reason: refusal});
  };

  const computeAuthoring = (row: CellRow, index: number): CellAuthoring => ({
    isRenaming: renamingId === row.id,
    onRenamingChange: renaming => setRenamingId(renaming === 'open' ? row.id : undefined),
    validateName: typed => authoring().validateName(row, typed),
    onRename: async (typed, signal) => {
      const refusal = await authoring().rename(row, typed, signal);
      if (refusal === undefined) {
        setAddRefusal(undefined);
      }
      return refusal;
    },
    actions: {
      readParts: row.cell.read ?? DEFAULT_READ_PARTS,
      onReadPartsChange: parts => authoring().setReadParts(row, parts),
      isPreview: preview === row.cell.name,
      onTogglePreview: () => authoring().togglePreview(row),
      onRename: () => setRenamingId(row.id),
      // The last cell has no + under it, so its choice is the row of kinds.
      onAddBelow: () => {
        if (index < rows.length - 1) {
          setChoosingAfter(row.id);
          return;
        }
        document.getElementById(addRowId)?.querySelector('button')?.focus();
      },
      onMoveUp: index === 0 ? undefined : () => authoring().move(row, -1),
      onMoveDown: index === rows.length - 1 ? undefined : () => authoring().move(row, 1),
      onDelete: () => {
        authoring().remove(row);
        setAddRefusal(undefined);
        if (rows.length === 1) {
          requestAnimationFrame(() => document.getElementById(addRowId)?.querySelector('button')?.focus());
        }
      }
    }
  });

  return (
    <>
      <ol className={cellList} ref={listRef} role="list">
        {rows.map((row, index) => (
          <li key={row.id} data-cell={row.cell.name}>
            {renderCell(row, row.cell, computeAuthoring(row, index))}
            {index < rows.length - 1 && (
              <CellGap
                cellName={row.cell.name}
                isChoosing={choosingAfter === row.id}
                onChoosingChange={choosing => setChoosingAfter(choosing === 'open' ? row.id : undefined)}
                onAdd={kind => add(row.id, kind)}
              />
            )}
            {index < rows.length - 1 && addRefusal?.afterId === row.id && (
              <p role="alert">{addRefusal.reason}</p>
            )}
            {index === rows.length - 1 && <CellGapEnd />}
          </li>
        ))}
      </ol>
      <div id={addRowId} className={addRowPlace} data-add-cell-row="">
        <AddCellRow onAdd={kind => add(rows.at(-1)?.id, kind)} />
        {addRefusal !== undefined && addRefusal.afterId === rows.at(-1)?.id && (
          <p role="alert">{addRefusal.reason}</p>
        )}
      </div>
    </>
  );
}

/*
 * Styles.
 */

const cellList = css({display: 'flex', flexDirection: 'column'});

/** Drawn up against the last cell's connector, past the notebook's own gap, so the line reaches it. */
const addRowPlace = css({marginBlockStart: '-notebook'});
