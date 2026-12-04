/*
 * A problem's fix, worked out again against the notebook as it stands when the author presses it. An
 * `edit` fix holds while its cell is still the source its check read. A `share` fix shares a name from
 * the cell that defines it: a Python cell lists it in `__all__`, and a TypeScript cell exports its
 * declaration. Only a name the cell plainly defines at its top level gets one, since a wrong edit to
 * another cell costs more than no edit.
 */

import type {CellEdit, ProblemFix} from '@typerionlabs/compiler';
import type {Cell} from '@typerionlabs/format';
import {LANGUAGE_SYNTAX} from '@typerionlabs/format/cells';

import {EDITING_LANGUAGES} from '#/editingLanguages.ts';
import type {LanguagePage} from '#/notebookLanguage.ts';

/*
 * Types.
 */

/** What applying a fix needs of the page: its cells, an edit, a reveal, and what each cell's check read. */
export type FixPage = Pick<LanguagePage, 'readNotebook' | 'editCell' | 'reveal'> & {
  readonly readCheckedSource: (cellName: string) => string | undefined;
  readonly addView: (cellName: string) => void;
};

/*
 * Helpers.
 */

/**
 * Applies `fix` from a problem of `cellName`. Source edits reveal and focus the changed range.
 * Does nothing once the fix no longer applies.
 * @sideEffect Edits source or adds an HTML view. Focuses source edits.
 */
export function applyProblemFix(page: FixPage, cellName: string, fix: ProblemFix): void {
  const cells = page.readNotebook().cells;
  if (fix.kind === 'view') {
    const cell = cells.find(candidate => candidate.name === cellName);
    if (
      cell !== undefined &&
      EDITING_LANGUAGES[cell.language].canAddView === true &&
      cell.shell === undefined &&
      cell.source === page.readCheckedSource(cellName)
    ) {
      page.addView(cellName);
    }
    return;
  }
  const plan = planFix(cells, cellName, fix, page.readCheckedSource(cellName));
  const last = plan?.edits.at(-1);
  if (plan === undefined || last === undefined) {
    return;
  }
  page.editCell(plan.cellName, plan.edits);
  const end = last.from + last.insert.length;
  page.reveal(plan.cellName, {from: end, to: end});
}

/**
 * The cell a fix changes and how, or `undefined` once it no longer applies. `checkedSource` is the
 * source of `cellName` its check read.
 */
export function planFix(
  cells: readonly Cell[],
  cellName: string,
  fix: Exclude<ProblemFix, {readonly kind: 'view'}>,
  checkedSource: string | undefined
): {readonly cellName: string; readonly edits: readonly CellEdit[]} | undefined {
  if (fix.kind === 'edit') {
    const cell = cells.find(candidate => candidate.name === cellName);
    return cell !== undefined && cell.source === checkedSource ? {cellName, edits: fix.edits} : undefined;
  }
  const owner = cells.find(candidate => candidate.name === fix.cell);
  const edits =
    owner === undefined
      ? undefined
      : LANGUAGE_SYNTAX[owner.language].computeShareEdits?.(owner.source, fix.name);
  return owner === undefined || edits === undefined ? undefined : {cellName: owner.name, edits};
}
